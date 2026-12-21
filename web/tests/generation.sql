-- Run only in the local cluster. A parallel reservation race has just finished.
do $$
declare p public.presentations; r uuid:=gen_random_uuid(); who text:='concurrency'; job jsonb; body jsonb;
begin
 select * into strict p from public.presentations;
 if (select count(*) from public.generation_requests where state='reserved')<>1 then raise exception 'race';end if;
 if public.generation_action('reserve','another',p.id,r,null) is not null then raise exception 'cross user'; end if;
 if public.generation_action('reserve',who,p.id,r,null)->>'state' is distinct from 'busy' then raise exception 'busy'; end if;
 update public.generation_requests set expires_at=now()-interval '1 minute';
 job:=public.generation_action('reserve',who,p.id,r,null);
 if job->>'state' is distinct from 'reserved' or (select count(*) from public.generation_requests where state='released')<>1 then raise exception 'stale'; end if;
 body:=jsonb_build_object('updated',job->>'updated','config','{"count":5,"title":"Example","template":"Blueprint"}'::jsonb,
 'document',jsonb_build_object('version',1,'revision',1,'id',p.id,'projectId',p.project_id,'template','Blueprint','title','Example','slides','[1,2,3,4,5]'::jsonb));
 if public.generation_action('finish',who,p.id,r,body) is not null then raise exception 'premium'; end if;
 body:=replace(body::text,'Blueprint','Developer Minimal')::jsonb;
 -- Force failure after draft insert and debit. No partial state may survive.
 insert into public.credit_ledger(user_id,transaction_type,amount,idempotency_key) values(p.owner_id,'debit',-1,'generation:'||p.id);
 begin
   perform public.generation_action('finish',who,p.id,r,body);
   raise exception 'expected unique violation';
 exception when unique_violation then null; end;
 delete from public.credit_ledger where idempotency_key='generation:'||p.id;
 if exists(select 1 from public.presentation_documents) or (select available_credits from public.credit_accounts where user_id=p.owner_id)<>3 then raise exception 'rollback';end if;
 perform public.generation_action('release',who,p.id,r,null);
 if public.generation_action('finish',who,p.id,r,body) is not null then raise exception 'late write'; end if;
 if has_function_privilege('authenticated','public.generation_action(text,text,uuid,uuid,jsonb)','EXECUTE') or has_table_privilege('service_role','public.presentation_documents','select') then raise exception 'privileges';end if;
end $$;
