-- S.R. Developers CRM: distribute only Admin-created, still-unassigned-to-staff leads.
-- Source-only release migration. Review and apply only after backup/restore approval.
begin;

create or replace function public.distribute_admin_created_leads(
  p_lead_ids uuid[],
  p_employee_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_admin_id uuid := auth.uid();
  v_admin_name text;
  v_target_name text;
  v_count integer;
  v_duplicate boolean;
begin
  if v_admin_id is null or not public.is_admin() then
    raise exception 'Active Admin access required';
  end if;
  if p_employee_id is null or p_employee_id = v_admin_id then
    raise exception 'Choose an active non-Admin employee';
  end if;
  if p_lead_ids is null or cardinality(p_lead_ids) < 1 or cardinality(p_lead_ids) > 500
     or array_position(p_lead_ids, null) is not null then
    raise exception 'Select between 1 and 500 valid leads';
  end if;
  if cardinality(p_lead_ids) <> (select count(distinct u.id) from unnest(p_lead_ids) as u(id)) then
    raise exception 'Duplicate lead IDs are not allowed in one distribution';
  end if;

  select full_name into v_admin_name
  from public.profiles where id = v_admin_id and is_active = true and role = 'admin';
  select full_name into v_target_name
  from public.profiles
  where id = p_employee_id and is_active = true
    and role in ('sales_executive','team_leader','manager');
  if v_target_name is null then
    raise exception 'Target employee is not active or has an unsupported role';
  end if;

  -- Lock and validate every row. An employee-created lead can never pass this gate.
  perform r.id
  from public.crm_records r
  where r.id = any(p_lead_ids)
    and r.record_type = 'lead'
    and r.created_by = v_admin_id
    and r.owner_id = v_admin_id
    and not exists (
      select 1 from public.crm_record_tombstones t
      where t.record_id = r.id and t.record_type = 'lead'
    )
    and not exists (
      select 1 from public.crm_deleted_records d
      where d.record_id = r.id and d.record_type = 'lead'
    )
  order by r.id
  for update;

  select count(*) into v_count
  from public.crm_records r
  where r.id = any(p_lead_ids)
    and r.record_type = 'lead'
    and r.created_by = v_admin_id
    and r.owner_id = v_admin_id
    and not exists (
      select 1 from public.crm_record_tombstones t
      where t.record_id = r.id and t.record_type = 'lead'
    )
    and not exists (
      select 1 from public.crm_deleted_records d
      where d.record_id = r.id and d.record_type = 'lead'
    );
  if v_count <> cardinality(p_lead_ids) then
    raise exception 'One or more leads are not Admin-created, are already assigned, deleted, or unavailable. Nothing was distributed.';
  end if;

  -- Refuse duplicate mobile numbers inside the batch or anywhere in active CRM records.
  with selected as (
    select right(regexp_replace(coalesce(r.payload->>'phone', r.payload->>'mobile_number', ''), '[^0-9]', '', 'g'), 10) as phone
    from public.crm_records r
    where r.id = any(p_lead_ids) and r.record_type = 'lead'
  )
  select
    exists(select 1 from selected s where s.phone <> '' group by s.phone having count(*) > 1)
    or exists(
      select 1
      from selected s
      join public.crm_records other
        on other.record_type = 'lead'
       and other.id <> all(p_lead_ids)
       and right(regexp_replace(coalesce(other.payload->>'phone', other.payload->>'mobile_number', ''), '[^0-9]', '', 'g'), 10) = s.phone
      where s.phone <> ''
        and not exists(select 1 from public.crm_record_tombstones t where t.record_id=other.id and t.record_type='lead')
        and not exists(select 1 from public.crm_deleted_records d where d.record_id=other.id and d.record_type='lead')
    )
  into v_duplicate;
  if v_duplicate then
    raise exception 'Duplicate mobile number detected. Nothing was distributed; clean the duplicate records first.';
  end if;

  update public.crm_records r
  set owner_id = p_employee_id,
      payload = coalesce(r.payload, '{}'::jsonb) || jsonb_build_object(
        'owner_id', p_employee_id::text,
        'assigned', v_target_name,
        'assigned_by', v_admin_id::text,
        'assigned_by_name', coalesce(v_admin_name, 'Admin'),
        'assignment_source', 'admin_distribution'
      ),
      updated_at = now()
  where r.id = any(p_lead_ids)
    and r.record_type = 'lead'
    and r.created_by = v_admin_id
    and r.owner_id = v_admin_id;

  get diagnostics v_count = row_count;
  if v_count <> cardinality(p_lead_ids) then
    raise exception 'Distribution did not update the complete batch';
  end if;
  return v_count;
end;
$$;

revoke all on function public.distribute_admin_created_leads(uuid[], uuid) from public, anon;
grant execute on function public.distribute_admin_created_leads(uuid[], uuid) to authenticated;

commit;
