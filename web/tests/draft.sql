do $$
declare p public.presentations; rid uuid; other uuid:=gen_random_uuid(); body jsonb;
begin
 select * into strict p from public.presentations;
 select request_id into strict rid from public.generation_requests where state='saved';
 if p.status<>'draft' or p.slide_count<>5 or public.generation_action('read','another',p.id,null,null) is not null then raise exception 'draft'; end if;
 if public.generation_action('finish','concurrency',p.id,rid,null)->>'state' is distinct from 'saved' or (select available_credits from public.credit_accounts where user_id=p.owner_id)<>2 or (select count(*) from public.credit_ledger where transaction_type='debit')<>1 then raise exception 'double debit'; end if;
 update public.credit_accounts set available_credits=0 where user_id=p.owner_id;
 if public.generation_action('read','concurrency',p.id,null,null) is null then raise exception 'zero read'; end if;
 perform public.workspace_action('delete','concurrency',p.id,null);
 if exists(select 1 from public.presentation_documents) or (select available_credits from public.credit_accounts where user_id=p.owner_id)<>0 then raise exception 'refund';end if;
 insert into public.presentations(id,project_id,owner_id,title) values(other,p.project_id,p.owner_id,'New');
 if public.generation_action('reserve','concurrency',other,gen_random_uuid(),null)->>'state' is distinct from 'empty' then raise exception 'zero reserve';end if;
end $$;
