begin;
-- A live reservation holds the account's single generation slot. Balance is
-- decremented only at commit. Expiry releases the slot even after a crash.
create table public.generation_requests(
 owner_id uuid not null references public.profiles(id),
 request_id uuid not null,
 presentation_id uuid not null,
 state text not null check(state in ('reserved','saved','released')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '90 seconds',
 primary key(owner_id,request_id)
);
create unique index one_generation_per_owner on public.generation_requests(owner_id) where state='reserved';
create index generation_history on public.generation_requests(owner_id,created_at);
create table public.presentation_documents(
 presentation_id uuid primary key references public.presentations(id) on delete cascade,
 revision int not null check(revision>0),
 body jsonb not null check(jsonb_typeof(body)='object' and octet_length(body::text)<=524288),
 updated_at timestamptz not null default now()
);
alter table public.generation_requests enable row level security;
alter table public.presentation_documents enable row level security;
revoke all on public.generation_requests,public.presentation_documents from public,anon,authenticated,service_role;

create function public.generation_action(op text,uid text,pid uuid,rid uuid,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 member uuid; balance int; p public.presentations; job public.generation_requests;
 doc jsonb; cfg jsonb; ctx jsonb;
begin
 select id into member from public.profiles where firebase_uid=uid;
 if member is null then return null; end if;
 if op='read' then
   select d.body into doc from public.presentation_documents d join public.presentations t on t.id=d.presentation_id
   where t.owner_id=member and t.id=pid;
   return doc;
 end if;
 if rid is null then return null; end if;
 select available_credits into balance from public.credit_accounts where user_id=member for update;
 if not found then return null; end if;
 update public.generation_requests set state='released' where owner_id=member and state='reserved' and expires_at<=clock_timestamp();
 select * into job from public.generation_requests where owner_id=member and request_id=rid;
 if job.presentation_id is not null and job.presentation_id<>pid then return null; end if;
 if op='release' then
   update public.generation_requests set state='released' where owner_id=member and request_id=rid and state='reserved';
   return '{"state":"released"}';
 end if;
 select * into p from public.presentations where id=pid and owner_id=member for update;
 if not found then return null; end if;
 if job.state='saved' then return '{"state":"saved"}'; end if;
 if p.status<>'configuration' then return '{"state":"existing"}'; end if;
 if op='reserve' then
   if job.state is not null then return '{"state":"duplicate"}'; end if;
   if balance<1 then return '{"state":"empty"}'; end if;
   if exists(select 1 from public.generation_requests where owner_id=member and state='reserved') then return '{"state":"busy"}'; end if;
   if (select count(*) from public.generation_requests where owner_id=member and created_at>now()-interval '24 hours')>=10 then return '{"state":"limit"}'; end if;
   select context||jsonb_build_object('id',id) into ctx from public.projects where id=p.project_id and owner_id=member;
   if ctx is null then return null; end if;
   insert into public.generation_requests(owner_id,request_id,presentation_id,state) values(member,rid,pid,'reserved');
   return jsonb_build_object('state','reserved','project',ctx,'updated',p.updated_at);
 elsif op='finish' and job.state='reserved' and job.expires_at>clock_timestamp() then
   doc:=payload->'document';cfg:=payload->'config';
   if (payload->>'updated')::timestamptz is distinct from p.updated_at
     or (doc->>'id') is distinct from pid::text or (doc->>'projectId') is distinct from p.project_id::text
     or (doc->>'version') is distinct from '1' or (doc->>'revision') is distinct from '1'
     or (doc->>'template') is distinct from (cfg->>'template')
     or coalesce(cfg->>'template','') not in ('Developer Minimal','Midnight Terminal','Modern Corporate')
     or coalesce((cfg->>'count')::int,0) not in (5,8,10,12,15,20)
     or jsonb_array_length(doc->'slides') is distinct from (cfg->>'count')::int
     or (doc->>'title') is distinct from (cfg->>'title') then return null; end if;
   insert into public.presentation_documents(presentation_id,revision,body) values(pid,1,doc);
   update public.presentations set status='draft',title=cfg->>'title',config=cfg,slide_count=jsonb_array_length(doc->'slides'),updated_at=now(),last_saved_at=now() where id=pid and owner_id=member;
   update public.credit_accounts set available_credits=available_credits-1,updated_at=now() where user_id=member and available_credits>0;
   if not found then raise exception 'No credit available'; end if;
   insert into public.credit_ledger(user_id,transaction_type,amount,idempotency_key) values(member,'debit',-1,'generation:'||pid::text);
   update public.generation_requests set state='saved' where owner_id=member and request_id=rid;
   return '{"state":"saved"}';
 end if;
 return null;
end $$;
revoke all on function public.generation_action(text,text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.generation_action(text,text,uuid,uuid,jsonb) to service_role;
commit;
