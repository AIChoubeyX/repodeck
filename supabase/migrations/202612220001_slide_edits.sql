begin;
create function public.save_slide_edit(uid text,pid uuid,expected int,doc jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare t public.presentations; n int;
begin
 select p.* into t from public.presentations p join public.profiles u on u.id=p.owner_id
 where p.id=pid and u.firebase_uid=uid and p.status='draft' for update of p;
 if not found or doc->>'id' is distinct from pid::text or doc->>'projectId' is distinct from t.project_id::text
 or (doc->>'revision')::int is distinct from expected+1 or jsonb_typeof(doc->'slides') is distinct from 'array' then return false; end if;
 n:=jsonb_array_length(doc->'slides');
 if n not between 1 and 60 then return false; end if;
 update public.presentation_documents set body=doc,revision=expected+1,updated_at=now()
 where presentation_id=pid and revision=expected and body-'slides'-'updatedAt'-'revision'=doc-'slides'-'updatedAt'-'revision';
 if not found then return false; end if;
 update public.presentations set slide_count=n,last_saved_at=now(),updated_at=now() where id=pid;
 return true;
end $$;
revoke all on function public.save_slide_edit(text,uuid,int,jsonb) from public,anon,authenticated;
grant execute on function public.save_slide_edit(text,uuid,int,jsonb) to service_role;
commit;