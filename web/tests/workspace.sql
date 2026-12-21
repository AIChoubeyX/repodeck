-- Disposable test cluster, following credits.sql and the parallel decision race.
do $$
declare sid uuid; pid uuid; deck uuid; body jsonb; h text:=repeat('a',64); winner text;
begin
 if (select count(*) from public.cli_sessions where state='approved')<>1 then raise exception 'race'; end if;
 select s.id,p.firebase_uid into sid,winner from public.cli_sessions s join public.profiles p on p.id=s.owner_id;
 if public.device_action('approve',sid,null,'another',null) is not null
 or public.device_action('poll',sid,'bad',null,null) is not null
 or public.device_action('poll',sid,h,null,null)->>'state' is distinct from 'approved' then raise exception 'approval'; end if;
 body:=jsonb_build_object('fingerprint',repeat('1',64),'name','fixture','languages','["TypeScript"]'::jsonb,'frameworks','[]'::jsonb,'findings','[]'::jsonb,'coverage','{"selected":1,"total":1}'::jsonb);
 if public.device_action('transfer',sid,'bad',null,body) is not null then raise exception 'bad device'; end if;
 pid:=(public.device_action('transfer',sid,h,null,body)->>'projectId')::uuid;
 if pid is null or public.device_action('transfer',sid,h,null,body) is not null then raise exception 'replay'; end if;
 select id into deck from public.presentations where project_id=pid;
 if public.workspace_action('get',winner,pid,null)->0->'project'->>'name' is distinct from 'fixture'
 or public.workspace_action('list',winner,null,null)->0->'presentation'->>'status' is distinct from 'configuration'
 then raise exception 'retrieval'; end if;
 if public.workspace_action('get','another',pid,null)<>'[]' or public.workspace_action('rename','another',deck,'{"title":"intruder"}') is not null
 or public.workspace_action('save','another',deck,'{"title":"intruder"}') is not null or public.workspace_action('delete','another',deck,null) is not null then raise exception 'isolation'; end if;
 perform public.workspace_action('save',winner,deck,'{"title":"Saved"}');
 perform public.workspace_action('rename',winner,deck,'{"title":"Renamed"}');
 h:=repeat('b',64);
 sid:=(public.device_action('start',null,h,null,null)->>'id')::uuid;
 if public.device_action('transfer',sid,h,null,body) is not null then raise exception 'pending'; end if;
 perform public.device_action('approve',sid,null,winner,null);
 if public.device_action('transfer',sid,h,null,body)->>'projectId' is distinct from pid::text
 or (select config->>'title' from public.presentations where id=deck) is distinct from 'Renamed'
 or (select count(*) from public.presentations)<>1 then raise exception 'reconnection'; end if;
 perform public.workspace_action('delete',winner,deck,null);
 if exists(select 1 from public.presentations) or (select sum(available_credits) from public.credit_accounts)<>6 then raise exception 'balance'; end if;
 h:=repeat('c',64);
 sid:=(public.device_action('start',null,h,null,null)->>'id')::uuid;
 perform public.device_action('reject',sid,null,winner,null);
 if public.device_action('poll',sid,h,null,null)->>'state' is distinct from 'rejected' or public.device_action('transfer',sid,h,null,body) is not null then raise exception 'reject'; end if;
 h:=repeat('d',64);
 sid:=(public.device_action('start',null,h,null,null)->>'id')::uuid;
 perform public.device_action('cancel',sid,h,null,null);
 if public.device_action('approve',sid,null,winner,null) is not null then raise exception 'cancel'; end if;
 h:=repeat('e',64);
 sid:=(public.device_action('start',null,h,null,null)->>'id')::uuid;
 update public.cli_sessions set expires_at=now() where id=sid;
 if public.device_action('approve',sid,null,winner,null) is not null or public.device_action('poll',sid,h,null,null) is not null then raise exception 'expiry'; end if;
 if has_function_privilege('anon','public.device_action(text,uuid,text,text,jsonb)','EXECUTE') or has_table_privilege('service_role','public.projects','SELECT') or has_function_privilege('authenticated','public.workspace_action(text,text,uuid,jsonb)','EXECUTE') then raise exception 'grants'; end if;
end $$;
