begin;
do $$
declare d public.presentation_documents; edited jsonb; aid text;
begin
 select * into strict d from public.presentation_documents;
 if exists(select 1 from public.draft_covers('another')) or not exists(select 1 from public.draft_covers('concurrency')) then raise exception 'covers';end if;
 aid:=public.slide_asset('concurrency',d.presentation_id,null,'YWJj');
 if aid is null or public.slide_asset('concurrency',d.presentation_id,aid::uuid,null) is distinct from 'YWJj'
 or public.slide_asset('another',d.presentation_id,aid::uuid,null) is not null
 or public.slide_asset('another',d.presentation_id,null,'YWJj') is not null
 or has_table_privilege('authenticated','public.slide_assets','select') then raise exception 'private image';end if;
 begin
 update public.presentation_documents set body=jsonb_set(body,'{slides,0,elements,0}','{"type":"image","assetId":"invalid"}') where presentation_id=d.presentation_id;
 raise exception 'invalid asset accepted';
 exception when raise_exception then if sqlerrm<>'Invalid slide asset' then raise;end if; end;
 edited:=jsonb_set(d.body,'{slides}',(d.body->'slides')-2)||'{"revision":2}'::jsonb;
 if public.save_slide_edit('another',d.presentation_id,1,edited) or has_function_privilege('authenticated','public.save_slide_edit(text,uuid,int,jsonb)','execute') then raise exception 'isolation';end if;
 if not public.save_slide_edit('concurrency',d.presentation_id,1,edited) or public.save_slide_edit('concurrency',d.presentation_id,1,edited) then raise exception 'stale revision';end if;
 if public.generation_action('read','concurrency',d.presentation_id,null,null) is distinct from edited or (select slide_count from public.presentations where id=d.presentation_id)<>4 or (select count(*) from public.credit_ledger where transaction_type='debit')<>1 then raise exception 'edit persistence or credit';end if;
end $$;
rollback;
