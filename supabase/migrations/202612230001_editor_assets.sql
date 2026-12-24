begin;
create table public.slide_assets(
 id uuid primary key default gen_random_uuid(),
 presentation_id uuid not null references public.presentation_documents(presentation_id) on delete cascade,
 content bytea not null check(octet_length(content) between 1 and 2097152),
 created_at timestamptz not null default now()
);
create index slide_asset_parent on public.slide_assets(presentation_id);
alter table public.slide_assets enable row level security;
revoke all on public.slide_assets from public,anon,authenticated,service_role;

create function public.slide_asset(uid text,pid uuid,aid uuid,encoded text)
returns text language plpgsql security definer set search_path='' as $$
declare result text;
begin
 if encoded is null then
   select encode(a.content,'base64') into result from public.slide_assets a
   join public.presentations p on p.id=a.presentation_id join public.profiles u on u.id=p.owner_id
   where p.id=pid and u.firebase_uid=uid and a.id=aid;
   return result;
 end if;
 perform 1 from public.presentations p join public.profiles u on u.id=p.owner_id
 where p.id=pid and u.firebase_uid=uid and p.status='draft' for update of p;
 if not found then return null; end if;
 delete from public.slide_assets a where a.presentation_id=pid and a.created_at<now()-interval '1 day'
 and not exists(select 1 from public.presentation_documents d, jsonb_array_elements(d.body->'slides') s,jsonb_array_elements(s->'elements') e
 where d.presentation_id=pid and e->>'assetId'=a.id::text);
 if (select count(*) from public.slide_assets where presentation_id=pid)>=24 then return null;end if;
 insert into public.slide_assets(presentation_id,content)values(pid,decode(encoded,'base64')) returning id::text into result;
 return result;
end $$;
revoke all on function public.slide_asset(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.slide_asset(text,uuid,uuid,text) to service_role;

create function public.validate_slide_assets() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from jsonb_array_elements(new.body->'slides') s,jsonb_array_elements(s->'elements') e
 where e->>'type'='image' and not exists(select 1 from public.slide_assets a where a.presentation_id=new.presentation_id and a.id::text=e->>'assetId'))
 then raise exception 'Invalid slide asset'; end if;
 return new;
end $$;
create trigger check_slide_assets before insert or update of body on public.presentation_documents
 for each row execute function public.validate_slide_assets();
create function public.draft_covers(uid text) returns table(pid uuid,cover jsonb)
language sql stable security definer set search_path='' as $$
 select p.id,d.body->'slides'->0 from public.presentations p
 join public.presentation_documents d on d.presentation_id=p.id
 join public.profiles u on u.id=p.owner_id
 where u.firebase_uid=uid order by p.updated_at desc limit 30
$$;
revoke all on function public.draft_covers(text) from public,anon,authenticated;
grant execute on function public.draft_covers(text) to service_role;
commit;