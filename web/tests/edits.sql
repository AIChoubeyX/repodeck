begin;
do $$
declare d public.presentation_documents; edited jsonb;
begin
 select * into strict d from public.presentation_documents;
 edited:=jsonb_set(d.body,'{slides}',(d.body->'slides')-2)||'{"revision":2}'::jsonb;
 if public.save_slide_edit('another',d.presentation_id,1,edited) or has_function_privilege('authenticated','public.save_slide_edit(text,uuid,int,jsonb)','execute') then raise exception 'isolation';end if;
 if not public.save_slide_edit('concurrency',d.presentation_id,1,edited) or public.save_slide_edit('concurrency',d.presentation_id,1,edited) then raise exception 'stale revision';end if;
 if public.generation_action('read','concurrency',d.presentation_id,null,null) is distinct from edited or (select slide_count from public.presentations where id=d.presentation_id)<>4 or (select count(*) from public.credit_ledger where transaction_type='debit')<>1 then raise exception 'edit persistence or credit';end if;
end $$;
rollback;
