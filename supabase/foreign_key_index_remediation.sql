-- S.R. Developers CRM: advisor-verified missing FK indexes (27).
-- Source-only proposal. Apply only after a verified backup, review, and approval.
-- Additive, idempotent indexes only; no customer/staff rows or constraints are changed.
begin;
create index if not exists idx_fk_admin_notifications_actor_id on public.admin_notifications(actor_id);
create index if not exists idx_fk_admin_notifications_owner_id on public.admin_notifications(owner_id);
create index if not exists idx_fk_admin_notifications_recipient_id on public.admin_notifications(recipient_id);
create index if not exists idx_fk_bookings_created_by on public.bookings(created_by);
create index if not exists idx_fk_bookings_lead_id on public.bookings(lead_id);
create index if not exists idx_fk_bookings_project_id on public.bookings(project_id);
create index if not exists idx_fk_attendance_user_id on public.attendance(user_id);
create index if not exists idx_fk_call_logs_caller_id on public.call_logs(caller_id);
create index if not exists idx_fk_call_logs_lead_id on public.call_logs(lead_id);
create index if not exists idx_fk_channel_partners_created_by on public.channel_partners(created_by);
create index if not exists idx_fk_channel_partners_relationship_manager on public.channel_partners(relationship_manager);
create index if not exists idx_fk_crm_records_created_by on public.crm_records(created_by);
create index if not exists idx_fk_followups_created_by on public.followups(created_by);
create index if not exists idx_fk_followups_lead_id on public.followups(lead_id);
create index if not exists idx_fk_leads_created_by on public.leads(created_by);
create index if not exists idx_fk_leads_project_id on public.leads(project_id);
create index if not exists idx_fk_leave_requests_employee_id on public.leave_requests(employee_id);
create index if not exists idx_fk_leave_requests_reviewed_by on public.leave_requests(reviewed_by);
create index if not exists idx_fk_partner_commissions_booking_id on public.partner_commissions(booking_id);
create index if not exists idx_fk_partner_commissions_created_by on public.partner_commissions(created_by);
create index if not exists idx_fk_site_visits_assigned_to on public.site_visits(assigned_to);
create index if not exists idx_fk_site_visits_created_by on public.site_visits(created_by);
create index if not exists idx_fk_site_visits_lead_id on public.site_visits(lead_id);
create index if not exists idx_fk_staff_signup_requests_reviewed_by on public.staff_signup_requests(reviewed_by);
create index if not exists idx_fk_targets_created_by on public.targets(created_by);
create index if not exists idx_fk_targets_user_id on public.targets(user_id);
create index if not exists idx_fk_team_messages_sender_id on public.team_messages(sender_id);
commit;
