-- S.R. Developers CRM: global soft-delete and Admin-only lead archive.
-- Source migration only. Back up and verify restore before production application.
begin;

create or replace function public.is_archived_crm_lead(target_id text)
returns boolean
language sql stable security definer
set search_path=public,auth
as $function$
  select exists (
    select 1 from public.crm_records r
    where r.id::text=target_id
      and r.record_type='lead'
      and coalesce((r.payload->>'_deleted')::boolean,false)=true
  );
$function$;

revoke all on function public.is_archived_crm_lead(text) from public, anon;
grant execute on function public.is_archived_crm_lead(text) to authenticated;

-- Employees receive only IDs needed to evict stale local lead/follow-up caches.
create or replace function public.get_archived_crm_lead_ids()
returns table(id uuid)
language sql stable security definer
set search_path=public,auth
as $function$
  select r.id
  from public.crm_records r
  where r.record_type='lead'
    and coalesce((r.payload->>'_deleted')::boolean,false)=true;
$function$;
revoke all on function public.get_archived_crm_lead_ids() from public, anon;
grant execute on function public.get_archived_crm_lead_ids() to authenticated;

-- Atomic, auditable archive RPC. It returns only a boolean because archived payloads
-- must not be returned to non-admin callers by PostgREST's representation SELECT.
create or replace function public.archive_crm_lead(target_id uuid)
returns boolean
language plpgsql
security definer
set search_path=public,auth
as $function$
declare
  actor uuid := auth.uid();
  actor_name text;
  actor_role text;
  changed integer := 0;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select p.full_name,p.role into actor_name,actor_role
  from public.profiles p
  where p.id=actor and p.is_active=true;
  if not found then raise exception 'Active CRM profile required'; end if;

  update public.crm_records r
  set payload=coalesce(r.payload,'{}'::jsonb) || jsonb_build_object(
        '_deleted',true,
        '_deletedAt',now(),
        '_deletedBy',actor,
        '_deletedByName',coalesce(actor_name,'CRM Staff'),
        '_deletedByRole',coalesce(actor_role,'staff')
      ),
      updated_at=now()
  where r.id=target_id
    and r.record_type='lead'
    and coalesce((r.payload->>'_deleted')::boolean,false)=false
    and (
      public.is_admin()
      or r.created_by=actor
      or r.owner_id=actor
      or public.is_in_my_team(r.owner_id)
    );
  get diagnostics changed = row_count;
  return changed=1;
end;
$function$;
revoke all on function public.archive_crm_lead(uuid) from public, anon;
grant execute on function public.archive_crm_lead(uuid) to authenticated;

drop policy if exists crm_records_read_scope on public.crm_records;
create policy crm_records_read_scope on public.crm_records
for select to authenticated
using (
  public.is_admin()
  or (
    coalesce((payload->>'_deleted')::boolean,false)=false
    and (record_type <> 'followup' or not public.is_archived_crm_lead(payload->>'lead'))
    and (created_by=auth.uid() or owner_id=auth.uid() or public.is_in_my_team(owner_id))
  )
);

-- Staff archive leads through an UPDATE. Physical deletion is reserved for Admin.
drop policy if exists crm_records_delete_scope on public.crm_records;
create policy crm_records_delete_scope on public.crm_records
for delete to authenticated
using (public.is_admin());

commit;
