begin;

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  firebase_uid text not null unique check (length(firebase_uid) between 1 and 128 and btrim(firebase_uid) <> ''),
  email text not null check (length(email) between 3 and 320 and position('@' in email)>1),
  display_name text check (length(display_name)<=256),
  avatar_url text check (length(avatar_url)<=2048 and avatar_url like 'https://%'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.credit_accounts (
  user_id uuid primary key references public.profiles(id) on delete restrict,
  available_credits integer not null default 0 check (available_credits >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  transaction_type text not null check (transaction_type in ('welcome','grant','debit','refund')),
  amount integer not null check (case transaction_type when 'welcome' then amount=3 when 'debit' then amount<0 else amount>0 end),
  idempotency_key text not null check (length(idempotency_key) between 1 and 200),
  created_at timestamptz not null default now(),
  unique(user_id,idempotency_key)
);
create unique index one_welcome_per_profile on public.credit_ledger(user_id) where transaction_type='welcome';
create index ledger_by_profile_time on public.credit_ledger(user_id,created_at desc);

alter table public.profiles enable row level security;
alter table public.credit_accounts enable row level security;
alter table public.credit_ledger enable row level security;
revoke all on public.profiles, public.credit_accounts, public.credit_ledger from public, anon, authenticated, service_role;

-- Only the server role can call these two narrowly scoped operations.
create function public.initialize_member(p_uid text, p_email text, p_name text, p_avatar text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  member_id uuid;
begin
  insert into public.profiles(firebase_uid,email,display_name,avatar_url)
  values(p_uid,p_email,p_name,p_avatar)
  on conflict(firebase_uid) do update set email=excluded.email,
    display_name=excluded.display_name, avatar_url=excluded.avatar_url, updated_at=now()
  returning id into member_id;

  insert into public.credit_accounts(user_id) values(member_id) on conflict(user_id) do nothing;

  insert into public.credit_ledger(user_id,transaction_type,amount,idempotency_key)
  values(member_id,'welcome',3,'welcome:v1') on conflict(user_id,idempotency_key) do nothing;
  if found then
    update public.credit_accounts set available_credits=available_credits+3, updated_at=now()
    where user_id=member_id;
  end if;
end;
$$;

create function public.read_member(p_uid text)
returns table(firebase_uid text,email text,display_name text,avatar_url text,available_credits integer)
language sql stable security definer set search_path = '' as $$
  select p.firebase_uid,p.email,p.display_name,p.avatar_url,c.available_credits
  from public.profiles p join public.credit_accounts c on p.id=c.user_id
  where p.firebase_uid=p_uid
$$;
revoke all on function public.initialize_member(text,text,text,text),public.read_member(text) from public, anon, authenticated;
grant execute on function public.initialize_member(text,text,text,text),public.read_member(text) to service_role;
commit;
