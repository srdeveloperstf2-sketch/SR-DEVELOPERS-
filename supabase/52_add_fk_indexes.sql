-- S.R. Developers CRM: indexes for foreign-key lookup paths flagged by Supabase advisors.
-- Additive only: no row data, constraints, RLS policies, or permissions are changed.
begin;
create index if not exists admin_notifications_actor_id_fk_idx on public.admin_notifications(actor_id);
create index if not exists admin_notifications_owner_id_fk_idx on public.admin_notifications(owner_id);
create index if not exists bookings_created_by_fk_idx on public.bookings(created_by);
create index if not exists bookings_lead_id_fk_idx on public.bookings(lead_id);
create index if not exists bookings_project_id_fk_idx on public.bookings(project_id);
create index if not exists call_logs_caller_id_fk_idx on public.call_logs(caller_id);
create index if not exists call_logs_lead_id_fk_idx on public.call_logs(lead_id);
create index if not exists channel_partners_created_by_fk_idx on public.channel_partners(created_by);
create index if not exists channel_partners_relationship_manager_fk_idx on public.channel_partners(relationship_manager);
create index if not exists crm_records_created_by_fk_idx on public.crm_records(created_by);
create index if not exists followups_created_by_fk_idx on public.followups(created_by);
create index if not exists followups_lead_id_fk_idx on public.followups(lead_id);
create index if not exists leads_created_by_fk_idx on public.leads(created_by);
create index if not exists leads_project_id_fk_idx on public.leads(project_id);
create index if not exists leave_requests_reviewed_by_fk_idx on public.leave_requests(reviewed_by);
create index if not exists partner_commissions_booking_id_fk_idx on public.partner_commissions(booking_id);
create index if not exists partner_commissions_created_by_fk_idx on public.partner_commissions(created_by);
create index if not exists site_visits_assigned_to_fk_idx on public.site_visits(assigned_to);
create index if not exists site_visits_created_by_fk_idx on public.site_visits(created_by);
create index if not exists site_visits_lead_id_fk_idx on public.site_visits(lead_id);
create index if not exists staff_signup_requests_reviewed_by_fk_idx on public.staff_signup_requests(reviewed_by);
create index if not exists targets_created_by_fk_idx on public.targets(created_by);
create index if not exists targets_user_id_fk_idx on public.targets(user_id);
create index if not exists team_messages_sender_id_fk_idx on public.team_messages(sender_id);
commit;
