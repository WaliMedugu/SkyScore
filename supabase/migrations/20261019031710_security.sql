-- Every table is private to the API, which connects with server credentials.
-- Row Level Security is on with no policies, and the client roles have no table privileges at all,
-- so the publishable key can never read or write SkyScore data directly.

do $$
declare t text;
begin
  foreach t in array array[
    'dealers', 'profiles', 'farmers', 'farms', 'analyses', 'applications', 'loans', 'vouchers', 'journal',
    'payouts', 'repayments', 'alerts', 'events', 'sms', 'ussd_sessions', 'settings', 'policy_versions', 'http_cache'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

revoke usage, select on all sequences in schema public from anon, authenticated;

-- Tables created later in this schema start private too.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
