-- Virtual Office IA: initial business-agent persistence schema.
-- Apply with Supabase CLI after reviewing the target project.
-- All organization data is protected by RLS. Service-role access is backend-only.

create extension if not exists pgcrypto;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  is_active boolean not null default true,
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),

  CONSTRAINT organizations_lifecycle_check
    CHECK (
      (is_active = true AND deactivated_at IS NULL)
      OR
      (is_active = false AND deactivated_at IS NOT NULL)
    )
);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member','viewer')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  workspace_id uuid not null,
  name text not null,
  objective text,
  status text not null default 'active' check (status in ('active','paused','completed','archived')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, workspace_id) references public.workspaces(organization_id, id)
);

create table if not exists public.agents (
  id text primary key,
  display_name text not null,
  role text not null,
  model_id text,
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null,
  parent_task_id uuid references public.tasks(id) on delete set null,
  objective text not null,
  description text,
  assigned_agent_id text references public.agents(id),
  status text not null default 'queued' check (status in ('queued','planning','running','waiting_approval','completed','failed','cancelled')),
  priority text not null default 'normal' check (priority in ('low','normal','high','critical')),
  input jsonb not null default '{}'::jsonb,
  expected_output jsonb not null default '{}'::jsonb,
  success_criteria jsonb not null default '[]'::jsonb,
  idempotency_key text not null,
  lease_owner text,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  unique (organization_id, idempotency_key)
);

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  agent_id text not null references public.agents(id),
  model_id text not null,
  provider text,
  status text not null default 'running' check (status in ('running','completed','failed','cancelled')),
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(14,6),
  duration_ms integer,
  result jsonb,
  error_code text,
  request_id text,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.tool_executions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  agent_run_id uuid references public.agent_runs(id) on delete set null,
  agent_id text not null references public.agents(id),
  tool_name text not null,
  action text not null,
  policy_decision text not null check (policy_decision in ('allowed','denied','approval_required')),
  status text not null default 'requested' check (status in ('requested','running','succeeded','failed','cancelled')),
  input_hash text not null,
  result_reference text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  requested_action text not null,
  risk_level text not null check (risk_level in ('low','medium','high','critical')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired','cancelled')),
  requested_by text not null,
  reviewed_by uuid references auth.users(id),
  reason text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  bucket_id text not null default 'virtual-office-private',
  object_path text not null,
  original_name text not null,
  mime_type text,
  size_bytes bigint,
  sha256 text,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (bucket_id, object_path)
);

create table if not exists public.audit_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_type text not null check (actor_type in ('user','agent','system')),
  actor_id text not null,
  action text not null,
  resource_type text not null,
  resource_id text,
  decision text check (decision in ('allowed','denied','approval_required')),
  reason text,
  correlation_id uuid not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  agent_run_id uuid references public.agent_runs(id) on delete set null,
  provider text not null,
  model_id text not null,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(14,6),
  duration_ms integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_projects_org on public.projects(organization_id, created_at desc);
create index if not exists idx_tasks_org_status on public.tasks(organization_id, status, created_at desc);
create index if not exists idx_runs_task on public.agent_runs(task_id, started_at desc);
create index if not exists idx_audit_org_created on public.audit_events(organization_id, created_at desc);
create index if not exists idx_usage_org_created on public.usage_events(organization_id, created_at desc);
create index if not exists idx_documents_org_project on public.documents(organization_id, project_id);

create or replace function public.is_org_member(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = target_org and m.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
grant execute on function public.is_org_member(uuid) to authenticated;

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.workspaces enable row level security;
alter table public.projects enable row level security;
alter table public.agents enable row level security;
alter table public.tasks enable row level security;
alter table public.agent_runs enable row level security;
alter table public.tool_executions enable row level security;
alter table public.approvals enable row level security;
alter table public.documents enable row level security;
alter table public.audit_events enable row level security;
alter table public.usage_events enable row level security;

-- Remove existing policies to make the migration idempotent.

DROP POLICY IF EXISTS
  "organization members can read organizations"
ON public.organizations;

DROP POLICY IF EXISTS
  "members can read membership in their organizations"
ON public.organization_members;

DROP POLICY IF EXISTS
  "members can read workspaces"
ON public.workspaces;

DROP POLICY IF EXISTS
  "members can read projects"
ON public.projects;

DROP POLICY IF EXISTS
  "members can read agent registry"
ON public.agents;

DROP POLICY IF EXISTS
  "authenticated users can read agent registry"
ON public.agents;

DROP POLICY IF EXISTS
  "members can read tasks"
ON public.tasks;

DROP POLICY IF EXISTS
  "members can read agent runs"
ON public.agent_runs;

DROP POLICY IF EXISTS
  "members can read tool executions"
ON public.tool_executions;

DROP POLICY IF EXISTS
  "members can read approvals"
ON public.approvals;

DROP POLICY IF EXISTS
  "members can read documents"
ON public.documents;

DROP POLICY IF EXISTS
  "members can read audit events"
ON public.audit_events;

DROP POLICY IF EXISTS
  "administrators can read audit events"
ON public.audit_events;

DROP POLICY IF EXISTS
  "members can read usage events"
ON public.usage_events;

DROP POLICY IF EXISTS
  "administrators can read usage events"
ON public.usage_events;

create policy "organization members can read organizations"
on public.organizations for select to authenticated
using (public.is_org_member(id));

create policy "members can read membership in their organizations"
on public.organization_members for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read workspaces"
on public.workspaces for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read projects"
on public.projects for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read agent registry"
on public.agents for select to authenticated
using (true);

create policy "members can read tasks"
on public.tasks for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read agent runs"
on public.agent_runs for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read tool executions"
on public.tool_executions for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read approvals"
on public.approvals for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read documents"
on public.documents for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read audit events"
on public.audit_events for select to authenticated
using (public.is_org_member(organization_id));

create policy "members can read usage events"
on public.usage_events for select to authenticated
using (public.is_org_member(organization_id));

-- Client-side mutations are intentionally not granted by these policies.
-- The local backend performs writes after authentication and policy checks.
-- Audit events remain append-only for authenticated clients; backend service role is
-- restricted operationally and must never be exposed to browser code.

-- PRIVATE STORAGE: browser read-only access.

INSERT INTO storage.buckets (id, name, public)
VALUES ('virtual-office-private', 'virtual-office-private', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS
  "organization members can read private project files"
ON storage.objects;

DROP POLICY IF EXISTS
  "organization members can upload private project files"
ON storage.objects;

DROP POLICY IF EXISTS
  "organization admins can delete private project files"
ON storage.objects;

CREATE POLICY "organization members can read private project files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'virtual-office-private'
  AND CASE
    WHEN (storage.foldername(name))[1] ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN public.is_org_member(
      ((storage.foldername(name))[1])::uuid
    )
    ELSE false
  END
);

-- AGENT RUNS: CONTROLAR FECHA DE INICIO DESDE LA BASE DE DATOS
CREATE OR REPLACE FUNCTION public.protect_agent_run_started_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.started_at := clock_timestamp();
    RETURN NEW;
  END IF;

  IF NEW.started_at IS DISTINCT FROM OLD.started_at THEN
    RAISE EXCEPTION
      'agent_runs.started_at cannot be modified.'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_agent_run_started_at()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS agent_runs_protect_started_at
ON public.agent_runs;

-- AGENT RUNS: PROTEGER LA FECHA REAL DE INICIO
CREATE OR REPLACE FUNCTION public.protect_agent_run_started_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.started_at := clock_timestamp();
    RETURN NEW;
  END IF;

  IF NEW.started_at IS DISTINCT FROM OLD.started_at THEN
    RAISE EXCEPTION
      'agent_runs.started_at cannot be modified.'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_agent_run_started_at()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS agent_runs_protect_started_at
ON public.agent_runs;

CREATE TRIGGER agent_runs_protect_started_at
BEFORE INSERT OR UPDATE ON public.agent_runs
FOR EACH ROW
EXECUTE FUNCTION public.protect_agent_run_started_at();
CREATE TRIGGER agent_runs_protect_started_at
BEFORE INSERT OR UPDATE ON public.agent_runs
FOR EACH ROW
EXECUTE FUNCTION public.protect_agent_run_started_at();
