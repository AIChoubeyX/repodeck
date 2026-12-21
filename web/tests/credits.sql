-- Disposable local PostgreSQL only. Roles emulate the Supabase Data API roles.
do $$
begin
 if (select count(*) from public.profiles where firebase_uid='concurrency') <> 1
 or (select count(*) from public.credit_ledger) <> 1
 or (select sum(available_credits) from public.credit_accounts) <> 3
 then raise exception 'welcome grant invariant'; end if;
 if exists (select 1 from pg_class where oid in ('public.profiles'::regclass,'public.credit_accounts'::regclass,'public.credit_ledger'::regclass) and not relrowsecurity) then raise exception 'RLS disabled'; end if;
end $$;
set role service_role;
select public.initialize_member('concurrency','updated@example.test',null,null);
select public.initialize_member('another','updated@example.test',null,null);
do $$
begin
 if (select count(*) from public.read_member('another'))<>1 or
 (select available_credits from public.read_member('concurrency'))<>3 or
 (select email from public.read_member('concurrency'))<>'updated@example.test' or
 exists(select 1 from public.read_member('absent')) then raise exception 'isolation'; end if;
 begin
 update public.credit_accounts set available_credits=300;
 raise exception 'service role may directly change credits';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare r text;
begin
 foreach r in array array['anon','authenticated'] loop
 if has_function_privilege(r,'public.initialize_member(text,text,text,text)','EXECUTE') or
 has_function_privilege(r,'public.read_member(text)','EXECUTE') or
 has_table_privilege(r,'public.credit_ledger','INSERT') or
 has_table_privilege(r,'public.credit_accounts','UPDATE') or
 has_table_privilege(r,'public.profiles','SELECT') then raise exception 'excess grants'; end if;
 end loop;
 begin
 update public.credit_accounts set available_credits=-1;
 raise exception 'negative balance';
 exception when check_violation then null; end;
end $$;
-- Force a failure at the last step, after profile, account and ledger inserts.
create function public.fail_test() returns trigger language plpgsql as $$begin raise exception 'rollback-test' using errcode='P1001'; end$$;
create trigger fail_test before update on public.credit_accounts for each row execute function public.fail_test();
do $$begin
 begin
 perform public.initialize_member('rollback','rollback@example.test',null,null);
 raise exception 'test should have failed';
 exception when sqlstate 'P1001' then null; end;
 if exists(select 1 from public.profiles where firebase_uid='rollback') or
 (select count(*) from public.credit_ledger)<>2 or (select sum(available_credits) from public.credit_accounts)<>6 then raise exception 'rollback failed'; end if;
end$$;

drop trigger fail_test on public.credit_accounts;
drop function public.fail_test();
