-- The API server's own database login. It reads and writes the public schema and bypasses row level
-- security (clients never reach the tables directly). Its password is set separately with
-- `alter role skyscore_api password '...'` and is never stored in the repository.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'skyscore_api') then
    create role skyscore_api login bypassrls;
  end if;
end
$$;

grant usage on schema public to skyscore_api;
grant select, insert, update, delete on all tables in schema public to skyscore_api;
grant usage, select on all sequences in schema public to skyscore_api;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to skyscore_api;
alter default privileges for role postgres in schema public grant usage, select on sequences to skyscore_api;
