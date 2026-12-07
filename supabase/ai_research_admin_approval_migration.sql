-- AI Research Admin Approval & Manual Distribution
-- Additive only: does not alter existing leads, profiles, or CRM records.
-- AI ingestion must use the service role from a server-side Edge Function only.

create table if not exists public.ai_research_batches (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'pending_admin_approval'
    check (status in ('pending_admin_approval','approved','partially_distributed','distributed','rejected')),
  region text not null default 'Gurugram',
  target_per_hour integer not null default 50 check (target_per_hour between 1 and 500),
  total_contacts integer not null default 0 check (total_contacts >= 0),
  created_by uuid references public.profiles(id),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  rejected_by uuid references public.profiles(id),
  rejected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_research_contacts (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.ai_research_batches(id) on delete cascade,
  business_name text not null,
  category text not null,
  public_phone text,
  phone_type text not null default 'unknown' check (phone_type in ('mobile','landline','unknown')),
  whatsapp_status text not null default 'unknown' check (whatsapp_status in ('unknown','verified','not_available','not_whatsapp')),
  area text,
  city text,
  full_address text,
  source_url text not null,
  verification_status text not null default 'pending' check (verification_status in ('pending','verified','needs_review','rejected')),
  status text not null default 'pending_admin_approval' check (status in ('pending_admin_approval','approved','assigned','rejected')),
  dedupe_key text not null unique,
  source_checked_at timestamptz,
  assigned_to uuid references public.profiles(id),
  crm_record_id uuid references public.crm_records(id),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  assigned_at timestamptz,
  research_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.ai_research_distribution_audit (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.ai_research_batches(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  action text not null check (action in ('batch_approved','batch_rejected','contacts_distributed')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ai_research_contacts_batch_status_idx
  on public.ai_research_contacts(batch_id, status, created_at);
create index if not exists ai_research_contacts_assigned_idx
  on public.ai_research_contacts(assigned_to, status);
create index if not exists ai_research_batches_status_created_idx
  on public.ai_research_batches(status, created_at desc);

alter table public.ai_research_batches enable row level security;
alter table public.ai_research_contacts enable row level security;
alter table public.ai_research_distribution_audit enable row level security;

drop policy if exists ai_research_batches_admin_read on public.ai_research_batches;
create policy ai_research_batches_admin_read on public.ai_research_batches
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.is_active = true));

drop policy if exists ai_research_contacts_admin_read on public.ai_research_contacts;
create policy ai_research_contacts_admin_read on public.ai_research_contacts
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.is_active = true));

drop policy if exists ai_research_contacts_assignee_read on public.ai_research_contacts;
create policy ai_research_contacts_assignee_read on public.ai_research_contacts
  for select to authenticated
  using (assigned_to = auth.uid() and status = 'assigned');

drop policy if exists ai_research_audit_admin_read on public.ai_research_distribution_audit;
create policy ai_research_audit_admin_read on public.ai_research_distribution_audit
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.is_active = true));

-- No authenticated INSERT/UPDATE/DELETE policies are granted on staging/audit tables.
-- Ingestion and approval are server-side only; the approval RPC is added in the next reviewed migration.
