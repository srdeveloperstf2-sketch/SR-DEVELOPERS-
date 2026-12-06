-- S.R. Developers CRM: notify the responsible employee and reporting chain
-- when a follow-up is inserted directly into public.followups.
-- Apply AFTER activity_notifications_migration.sql and notification_reporting_chain_migration.sql.
-- Source-only: production application requires backup/restore preflight and owner approval.

begin;

create or replace function public.sr_notify_direct_followup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead public.leads%rowtype;
  v_actor public.profiles%rowtype;
  v_owner public.profiles%rowtype;
  v_project_name text;
  v_owner_id uuid;
  v_title text;
begin
  select * into v_lead
  from public.leads
  where id = new.lead_id;

  if not found then
    return new;
  end if;

  v_owner_id := coalesce(v_lead.assigned_to, new.created_by);

  select * into v_actor
  from public.profiles
  where id = new.created_by;

  select * into v_owner
  from public.profiles
  where id = v_owner_id;

  select name into v_project_name
  from public.projects
  where id = v_lead.project_id;

  v_title := 'नया Follow-up दर्ज हुआ · ' ||
    coalesce(nullif(v_lead.customer_name, ''), 'Lead') ||
    case when new.due_at is not null
      then ' · ' || to_char(new.due_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI')
      else ''
    end;

  perform public.sr_notify_admins(
    'followup_created',
    v_title,
    new.created_by,
    v_actor.full_name,
    v_actor.role,
    v_owner.full_name,
    v_owner.phone,
    v_owner.role,
    v_owner_id,
    v_owner.full_name,
    null,
    null,
    v_lead.customer_name,
    v_lead.phone,
    v_project_name,
    new.id
  );

  return new;
end;
$$;

drop trigger if exists sr_notify_direct_followup_trg on public.followups;
create trigger sr_notify_direct_followup_trg
after insert on public.followups
for each row
execute function public.sr_notify_direct_followup();

revoke all on function public.sr_notify_direct_followup() from public, anon, authenticated;

commit;
