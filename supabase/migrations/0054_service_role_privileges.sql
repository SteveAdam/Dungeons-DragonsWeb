-- 0054: the service role's privileges, stated outright.
--
-- Like 0053 for anon and authenticated: the local stack and the older hosted project give service_role every privilege
-- on new tables and sequences in public, and EXECUTE on new functions, through default privileges. A project created
-- now does not, so on production the service role could not read or write the tables it was never granted
-- (srd:import failed with "permission denied for table srd_weapons"), and the Edge Functions, which use the service
-- role, failed the same way. Nothing changes where the grants were already there.

-- 1. What every project should already have.
grant all on all tables in schema public to service_role;
grant usage, select, update on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- 2. And on whatever later migrations create.
alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant usage, select, update on sequences to service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
