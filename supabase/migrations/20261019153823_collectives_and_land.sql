-- Farmers borrow through a registered collective (a cooperative society, a farmers' association or an
-- aggregator company), never alone. The collective is the borrower of record, answers for its members'
-- loans, and attests which member farms which field. Each field also carries the paper that shows the
-- member may farm it, checked by a loan officer before any loan on it opens.

create table public.collectives (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('COOPERATIVE', 'ASSOCIATION', 'COMPANY')),
  -- Who registered it (a state Director of Cooperatives, the Corporate Affairs Commission) and its number there.
  registrar text,
  reg_no text,
  registered_on date,
  -- Cooperative Verification Number from the National Cooperative Smart Registry, where issued.
  cvn text,
  members_declared integer check (members_declared > 0),
  state text,
  lga text,
  address text,
  chair_name text,
  chair_phone text,
  secretary_name text,
  secretary_phone text,
  bank_name text,
  account_no text,
  account_name text,
  -- The processor or aggregator that buys the members' harvest, where there is one.
  offtaker text,
  status text not null default 'PENDING' check (status in ('PENDING', 'VERIFIED', 'SUSPENDED')),
  status_note text,
  created_by uuid references public.profiles (id),
  verified_by uuid references public.profiles (id),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index collectives_registration on public.collectives (kind, lower(reg_no)) where reg_no is not null;
create unique index collectives_name on public.collectives (lower(name), coalesce(lower(state), ''));
create index collectives_created_by on public.collectives (created_by);
create index collectives_verified_by on public.collectives (verified_by);

alter table public.farmers
  add column collective_id text references public.collectives (id),
  add column member_role text not null default 'MEMBER' check (member_role in ('MEMBER', 'CHAIR', 'SECRETARY', 'TREASURER')),
  add column joined_at date;
create index farmers_collective on public.farmers (collective_id);

alter table public.applications add column collective_id text references public.collectives (id);
create index applications_collective on public.applications (collective_id);

alter table public.loans add column collective_id text references public.collectives (id);
create index loans_collective on public.loans (collective_id, state);

-- A collective can pay a member's arrears on the member's behalf (joint responsibility).
alter table public.repayments add column collective_id text references public.collectives (id);
create index repayments_collective on public.repayments (collective_id);
alter table public.repayments drop constraint repayments_channel_check;
alter table public.repayments add constraint repayments_channel_check check (channel in ('BRANCH', 'TRANSFER', 'AGENT', 'USSD', 'APP', 'COLLECTIVE'));

-- Evidence that a member may farm a field. One record is live per field; a new capture replaces the old one.
create table public.land_records (
  id text primary key,
  farm_id text not null references public.farms (id),
  tenure text not null check (tenure in ('CERTIFICATE_OF_OCCUPANCY', 'CUSTOMARY_RIGHT', 'ALLOCATION_LETTER', 'FAMILY_LAND', 'LEASE', 'COLLECTIVE_LAND')),
  document_ref text,
  issued_by text not null,
  issued_on date,
  -- Leases and rentals end; a loan's season must finish before they do.
  valid_until date,
  -- The person named on the document. When it isn't the farmer (a husband, a parent, a landlord), that person consents in writing.
  holder_name text not null,
  holder_relation text,
  holder_consent boolean not null default false,
  -- The collective executive who confirms that this member farms this field.
  attested_by text not null,
  -- The neighbour or village head who walked the boundary with the field agent.
  boundary_witness text not null,
  status text not null default 'SUBMITTED' check (status in ('SUBMITTED', 'VERIFIED', 'REJECTED', 'REPLACED')),
  note text,
  captured_by uuid references public.profiles (id),
  captured_at timestamptz not null default now(),
  checked_by uuid references public.profiles (id),
  checked_at timestamptz
);
create index land_records_farm on public.land_records (farm_id, captured_at desc);
create unique index land_records_live on public.land_records (farm_id) where status in ('SUBMITTED', 'VERIFIED');
create index land_records_captured_by on public.land_records (captured_by);
create index land_records_checked_by on public.land_records (checked_by);

-- Private to the API, like every other table.
alter table public.collectives enable row level security;
alter table public.land_records enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.collectives, public.land_records from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'skyscore_api') then
    grant select, insert, update, delete on table public.collectives, public.land_records to skyscore_api;
  end if;
end
$$;

-- Cooperatives already named at farmer registration become collectives awaiting verification. Nothing about
-- their registration is known yet, so those fields stay empty until an officer records them from the certificate.
with named as (
  select lower(trim(cooperative)) as k, min(trim(cooperative)) as name, min(created_at) as first_at
    from public.farmers
   where cooperative is not null and trim(cooperative) <> ''
   group by 1
)
insert into public.collectives (id, name, kind, state, status, status_note, created_at, updated_at)
select 'col_' || substr(md5(n.k), 1, 12),
       n.name,
       'COOPERATIVE',
       (select fa.state
          from public.farms fa
          join public.farmers f2 on f2.id = fa.farmer_id
         where lower(trim(f2.cooperative)) = n.k and fa.state is not null
         group by fa.state
         order by count(*) desc, fa.state
         limit 1),
       'PENDING',
       'Named by its members at registration. Registration details not recorded yet.',
       n.first_at,
       now()
  from named n
on conflict do nothing;

update public.farmers f
   set collective_id = c.id, joined_at = f.created_at::date
  from public.collectives c
 where f.collective_id is null and f.cooperative is not null and lower(trim(f.cooperative)) = lower(c.name);

update public.applications a set collective_id = f.collective_id
  from public.farmers f
 where f.id = a.farmer_id and a.collective_id is null and f.collective_id is not null;

update public.loans l set collective_id = f.collective_id
  from public.farmers f
 where f.id = l.farmer_id and l.collective_id is null and f.collective_id is not null;
