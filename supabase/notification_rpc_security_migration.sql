-- S.R. Developers CRM: tighten notification RPC and per-recipient update permissions.
-- Run AFTER notification_reporting_chain_migration.sql.
-- Source-only preparation: do not apply to production until backup/restore preflight and owner approval.

begin;

-- The helper is only for trusted trigger functions, never a client-callable RPC.
revoke all on function public.sr_notify_admins(
  text,text,uuid,text,text,text,text,text,uuid,text,text,text,text,text,text,uuid
) from public, anon, authenticated;

-- A recipient may mark their own notification as read, but cannot rewrite its content
-- or metadata through the Data API.
revoke update on table public.admin_notifications from authenticated;
grant update (read_at) on table public.admin_notifications to authenticated;

commit;
