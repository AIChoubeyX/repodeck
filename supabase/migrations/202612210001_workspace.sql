begin;

create table public.projects (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id),
 fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
 context jsonb not null check (jsonb_typeof(context)='object' and context ? 'name' and length(context->>'name') between 1 and 80 and octet_length(context::text)<=65536),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(owner_id,fingerprint), unique(owner_id,id)
);
create table public.presentations (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id),
 project_id uuid not null unique,
 foreign key(owner_id,project_id) references public.projects(owner_id,id),
 title text not null check (length(btrim(title)) between 1 and 120),
 status text not null default 'configuration' check(status in ('configuration','draft','completed')),
 config jsonb check(jsonb_typeof(config)='object' and octet_length(config::text)<=4096),
 slide_count int check(slide_count>0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 last_saved_at timestamptz, completed_at timestamptz,
 check((status='configuration')=(slide_count is null)),
 check((status='completed')=(completed_at is not null))
);
create index presentation_activity on public.presentations(owner_id,updated_at desc);
create table public.cli_sessions(
 id uuid primary key default gen_random_uuid(),
 challenge text not null unique check(challenge ~ '^[0-9a-f]{64}$'),
 state text not null default 'pending' check(state in ('pending','approved','rejected','cancelled','consumed')),
 owner_id uuid references public.profiles(id),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '10 minutes',
 consumed_at timestamptz,
 check((state='consumed')=(consumed_at is not null)),
 check(state not in ('approved','consumed') or owner_id is not null)
);
create index cli_expiry on public.cli_sessions(expires_at);
alter table public.projects enable row level security;
alter table public.presentations enable row level security;
alter table public.cli_sessions enable row level security;
revoke all on public.projects,public.presentations,public.cli_sessions from public,anon,authenticated,service_role;

-- Browser decisions and private device operations share a single row lock.
create function public.device_action(op text, sid uuid, digest text, uid text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 s public.cli_sessions;
 member uuid;
 pid uuid;
 account text;
begin
 if op='start' then
   delete from public.cli_sessions where expires_at < now()-interval '1 day';
   insert into public.cli_sessions(challenge) values(digest) returning id into sid;
   return jsonb_build_object('id',sid);
 end if;
 select * into s from public.cli_sessions where id=sid for update;
 if not found or s.expires_at<=clock_timestamp() or s.state in ('consumed','cancelled') then return null; end if;
 if op in ('check','approve','reject') then
   select id into member from public.profiles where firebase_uid=uid;
   if member is null or s.state<>'pending' then return null; end if;
   if op<>'check' then
     update public.cli_sessions set owner_id=member,state=case when op='approve' then 'approved' else 'rejected' end where id=sid;
   end if;
   return '{"ok":true}';
 end if;
 if s.challenge is distinct from digest then return null; end if;
 if op='cancel' then
   update public.cli_sessions set state='cancelled' where id=sid;
   return '{"ok":true}';
 elsif op='poll' then
   if s.state='approved' then
      select email into account from public.profiles where id=s.owner_id;
      return jsonb_build_object('state',s.state,'account',account);
   end if;
   return jsonb_build_object('state',s.state);
 elsif op='transfer' and s.state='approved' then
   insert into public.projects(owner_id,fingerprint,context)
   values(s.owner_id,payload->>'fingerprint',payload-'fingerprint')
   on conflict(owner_id,fingerprint) do update set context=excluded.context, updated_at=now()
   returning id into pid;
   insert into public.presentations(owner_id,project_id,title)
   values(s.owner_id,pid,payload->>'name') on conflict(project_id) do nothing;
   update public.cli_sessions set state='consumed', consumed_at=clock_timestamp() where id=sid;
   return jsonb_build_object('projectId',pid);
 end if;
 return null;
end $$;

create function public.workspace_action(op text, uid text, target uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare member uuid; result jsonb;
begin
 select id into member from public.profiles where firebase_uid=uid;
 if member is null then return null; end if;
 if op in ('list','get') then
   select coalesce(jsonb_agg(jsonb_build_object(
     'presentation',jsonb_build_object('id',p.id,'projectId',p.project_id,'repository',j.context->>'name',
     'status',p.status,'slideCount',p.slide_count,'title',p.title,'updatedAt',p.updated_at,'config',p.config),
     'project',case when op='get' then j.context||jsonb_build_object('id',j.id) end
   ) order by p.updated_at desc),'[]') into result
   from public.presentations p join public.projects j on j.id=p.project_id and j.owner_id=p.owner_id
   where p.owner_id=member and (op='list' or j.id=target);
   return result;
 elsif op='delete' then
   delete from public.presentations where id=target and owner_id=member;
 elsif op='rename' then
   update public.presentations set title=payload->>'title',updated_at=now(),
   config=jsonb_set(config,'{title}',payload->'title') where id=target and owner_id=member;
 elsif op='save' then
   update public.presentations set title=payload->>'title',config=payload,updated_at=now(),last_saved_at=now()
   where id=target and owner_id=member and status='configuration';
 else return null;
 end if;
 if found then return '{"ok":true}'; end if;
 return null;
end $$;
revoke all on function public.device_action(text,uuid,text,text,jsonb),public.workspace_action(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.device_action(text,uuid,text,text,jsonb),public.workspace_action(text,text,uuid,jsonb) to service_role;
commit;
