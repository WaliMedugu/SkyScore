-- SkyScore core schema: staff, farmers, fields, analyses, lending, ledger, settlement, messaging, audit.
-- Money is integer naira (bigint). Business dates are `date`; event times are `timestamptz`.

create table public.dealers (
  id text primary key,
  name text not null,
  owner text,
  phone text,
  address text,
  state text,
  lng double precision,
  lat double precision,
  bank_name text,
  account_no text,
  account_name text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Staff accounts. Identity lives in auth.users; role and dealer link live here.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  email text not null unique,
  phone text,
  role text not null check (role in ('officer', 'agent', 'dealer', 'admin')),
  dealer_id text references public.dealers (id),
  title text,
  active boolean not null default true,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dealer_profiles_have_dealer check (role <> 'dealer' or dealer_id is not null)
);

-- Farmers. The BVN itself is never stored: only a salted hash (to stop duplicate registrations) and its last 4 digits.
create table public.farmers (
  id text primary key,
  first_name text not null,
  last_name text not null,
  phone text not null unique,
  gender text check (gender in ('female', 'male')),
  birth_year integer,
  bvn_hash text,
  bvn_last4 text,
  bvn_verified boolean not null default false,
  bvn_checked_at timestamptz,
  bvn_provider text,
  bvn_reference text,
  nin_last4 text,
  hub text,
  trained boolean not null default false,
  cooperative text,
  language text not null default 'en',
  account_no text,
  consent_at timestamptz,
  prior_on_time integer not null default 0,
  ussd_pin_hash text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create unique index farmers_bvn_hash on public.farmers (bvn_hash) where bvn_hash is not null;

create table public.farms (
  id text primary key,
  farmer_id text not null references public.farmers (id),
  name text not null,
  polygon jsonb not null,
  polygon_key text not null,
  area_ha double precision not null,
  lng double precision not null,
  lat double precision not null,
  crop text not null,
  planting_month integer check (planting_month between 1 and 12),
  tenure text,
  place text,
  state text,
  map_method text,
  mapped_by uuid references public.profiles (id),
  analysis_id text,
  created_at timestamptz not null default now()
);
create index farms_farmer on public.farms (farmer_id);
create index farms_polygon on public.farms (polygon_key);

-- One satellite analysis of a boundary as of a date. `bundle` holds every reading the score was built from.
create table public.analyses (
  id text primary key,
  farm_id text references public.farms (id) on delete set null,
  polygon_key text not null,
  status text not null check (status in ('running', 'done', 'error')),
  as_of date not null,
  from_year integer not null,
  source text not null default 'live',
  bundle jsonb,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index analyses_polygon on public.analyses (polygon_key, as_of desc);
create index analyses_farm on public.analyses (farm_id);

create table public.applications (
  id text primary key,
  farm_id text not null references public.farms (id),
  farmer_id text not null references public.farmers (id),
  analysis_id text references public.analyses (id),
  status text not null check (status in ('ANALYZING', 'APPROVED', 'REVIEW', 'DECLINED', 'ACCEPTED', 'ERROR')),
  season_year integer not null,
  score integer,
  band text,
  decision text,
  ghost boolean,
  offer jsonb,
  assessment jsonb,
  officer_id uuid references public.profiles (id),
  officer_note text,
  decided_at timestamptz,
  otp_hash text,
  otp_expires timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index applications_farm on public.applications (farm_id);
create index applications_farmer on public.applications (farmer_id);
create index applications_status on public.applications (status, created_at desc);

create table public.loans (
  id text primary key,
  application_id text not null unique references public.applications (id),
  farmer_id text not null references public.farmers (id),
  farm_id text not null references public.farms (id),
  state text not null,
  crop text not null,
  principal bigint not null check (principal > 0),
  interest bigint not null,
  insurance bigint not null,
  total bigint not null,
  tranche1 bigint not null,
  tranche2 bigint not null,
  season_year integer not null,
  planting_date date not null,
  due_date date not null,
  payment_ref text not null unique,
  health text not null default 'NO_DATA',
  monitor jsonb,
  monitored_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index loans_farmer on public.loans (farmer_id);
create index loans_state on public.loans (state, due_date);

create table public.vouchers (
  code text primary key,
  loan_id text not null references public.loans (id),
  tranche integer not null check (tranche in (1, 2)),
  amount bigint not null,
  items jsonb not null,
  status text not null check (status in ('ISSUED', 'HELD', 'REDEEMED', 'EXPIRED', 'CANCELLED')),
  dealer_id text references public.dealers (id),
  issued_at timestamptz,
  expires_at date,
  redeemed_at timestamptz,
  settled_at timestamptz
);
create index vouchers_loan on public.vouchers (loan_id);
create index vouchers_dealer on public.vouchers (dealer_id, redeemed_at desc);

-- Double-entry journal. Each entry's postings sum to zero.
create table public.journal (
  id bigint generated always as identity primary key,
  loan_id text references public.loans (id),
  kind text not null,
  memo text not null,
  postings jsonb not null,
  created_at timestamptz not null default now()
);
create index journal_loan on public.journal (loan_id, id);

-- Settlement instructions for the bank: what SkyScore owes dealers, and insurance claims to collect.
create table public.payouts (
  id text primary key,
  kind text not null check (kind in ('DEALER_PAYOUT', 'INSURANCE_CLAIM')),
  loan_id text references public.loans (id),
  dealer_id text references public.dealers (id),
  voucher_code text references public.vouchers (code),
  amount bigint not null check (amount > 0),
  beneficiary_name text,
  bank_name text,
  account_no text,
  status text not null default 'PENDING' check (status in ('PENDING', 'SETTLED', 'FAILED')),
  bank_reference text,
  note text,
  settled_by uuid references public.profiles (id),
  settled_at timestamptz,
  created_at timestamptz not null default now()
);
create index payouts_status on public.payouts (status, created_at);

-- Money received from farmers, as confirmed by bank staff or an agent, with the bank's reference.
create table public.repayments (
  id text primary key,
  loan_id text not null references public.loans (id),
  amount bigint not null check (amount > 0),
  channel text not null check (channel in ('BRANCH', 'TRANSFER', 'AGENT', 'USSD', 'APP')),
  bank_reference text,
  recorded_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index repayments_loan on public.repayments (loan_id, created_at);
create unique index repayments_reference on public.repayments (bank_reference) where bank_reference is not null;

create table public.alerts (
  id text primary key,
  loan_id text references public.loans (id),
  farm_id text references public.farms (id),
  type text not null,
  severity text not null check (severity in ('INFO', 'WARN', 'CRITICAL')),
  title text not null,
  detail text not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
  created_at timestamptz not null default now(),
  ack_by uuid references public.profiles (id),
  ack_at timestamptz
);
create index alerts_loan on public.alerts (loan_id, type, status);
create index alerts_open on public.alerts (status, created_at desc);

-- Audit trail of every action.
create table public.events (
  id bigint generated always as identity primary key,
  entity text not null,
  entity_id text not null,
  type text not null,
  message text not null,
  actor uuid,
  data jsonb,
  created_at timestamptz not null default now()
);
create index events_entity on public.events (entity, entity_id, id desc);

-- Outgoing SMS with delivery status. One-time codes are stored redacted.
create table public.sms (
  id bigint generated always as identity primary key,
  to_phone text not null,
  kind text not null,
  body text not null,
  provider text,
  provider_message_id text,
  status text not null default 'QUEUED' check (status in ('QUEUED', 'SENT', 'FAILED')),
  error text,
  created_at timestamptz not null default now()
);
create index sms_phone on public.sms (to_phone, id desc);

create table public.ussd_sessions (
  id text primary key,
  phone text not null,
  state text not null,
  updated_at timestamptz not null default now()
);

-- Settings, including the live credit policy.
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);

create table public.policy_versions (
  version integer primary key,
  policy jsonb not null,
  note text,
  changed_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

-- Responses from the satellite archives (immutable for past dates) and rendered image frames.
create table public.http_cache (
  key text primary key,
  value text not null,
  created_at timestamptz not null default now()
);
