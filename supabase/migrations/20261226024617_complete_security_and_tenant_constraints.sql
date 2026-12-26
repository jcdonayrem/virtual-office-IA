SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION public.is_org_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_org_member(uuid) TO authenticated, postgres, service_role;

REVOKE ALL ON TABLE "public"."agent_runs" FROM "anon";

REVOKE ALL ON TABLE "public"."agents" FROM "anon";

REVOKE ALL ON TABLE "public"."approvals" FROM "anon";

REVOKE ALL ON TABLE "public"."audit_events" FROM "anon";

REVOKE ALL ON TABLE "public"."documents" FROM "anon";

REVOKE ALL ON TABLE "public"."organization_members" FROM "anon";

REVOKE ALL ON TABLE "public"."organizations" FROM "anon";

REVOKE ALL ON TABLE "public"."projects" FROM "anon";

REVOKE ALL ON TABLE "public"."tasks" FROM "anon";

REVOKE ALL ON TABLE "public"."tool_executions" FROM "anon";

REVOKE ALL ON TABLE "public"."usage_events" FROM "anon";

REVOKE ALL ON TABLE "public"."workspaces" FROM "anon";

DROP POLICY "members can read agent runs" ON "public"."agent_runs";

DROP POLICY "members can read agent registry" ON "public"."agents";

DROP POLICY "members can read approvals" ON "public"."approvals";

DROP POLICY "members can read audit events" ON "public"."audit_events";

DROP POLICY "members can read tool executions" ON "public"."tool_executions";

DROP POLICY "members can read usage events" ON "public"."usage_events";

ALTER TABLE "public"."agent_runs"
  DROP CONSTRAINT "agent_runs_task_id_fkey";

ALTER TABLE "public"."approvals"
  DROP CONSTRAINT "approvals_task_id_fkey";

ALTER TABLE "public"."documents"
  DROP CONSTRAINT "documents_project_id_fkey";

ALTER TABLE "public"."tasks"
  DROP CONSTRAINT "tasks_parent_task_id_fkey";

ALTER TABLE "public"."tool_executions"
  DROP CONSTRAINT "tool_executions_agent_run_id_fkey";

ALTER TABLE "public"."tool_executions"
  DROP CONSTRAINT "tool_executions_task_id_fkey";

ALTER TABLE "public"."usage_events"
  DROP CONSTRAINT "usage_events_agent_run_id_fkey";

ALTER TABLE "public"."usage_events"
  DROP CONSTRAINT "usage_events_task_id_fkey";

CREATE OR REPLACE FUNCTION public.has_org_role (
  target_org    uuid,
  allowed_roles text[]
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_org
      and m.user_id = (select auth.uid())
      and m.role = any(coalesce(allowed_roles, array[]::text[]))
  );
$function$;

REVOKE ALL ON FUNCTION "public"."has_org_role"(uuid, text[]) FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.is_org_member (
  target_org uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_org
      and m.user_id = (select auth.uid())
  );
$function$;

CREATE OR REPLACE FUNCTION public.prevent_audit_event_mutation()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  RAISE EXCEPTION
    'audit_events is append-only: UPDATE, DELETE and TRUNCATE are prohibited'
    USING ERRCODE = '55000';

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."prevent_audit_event_mutation"() FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.prevent_organization_delete()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  RAISE EXCEPTION
    'Organizations cannot be deleted. Deactivate the organization instead.'
    USING ERRCODE = '55000';

  RETURN OLD;
END;
$function$;

ALTER TABLE "public"."agent_runs"
  ADD CONSTRAINT "agent_runs_organization_id_id_key" UNIQUE (organization_id, id);

ALTER TABLE "public"."agent_runs"
  ADD CONSTRAINT "agent_runs_organization_id_task_id_id_agent_id_key" UNIQUE (organization_id, task_id, id, agent_id);

ALTER TABLE "public"."agent_runs"
  ADD CONSTRAINT "agent_runs_organization_id_task_id_id_key" UNIQUE (organization_id, task_id, id);

ALTER TABLE "public"."documents"
  ADD CONSTRAINT "documents_organization_id_project_id_fkey" FOREIGN KEY (organization_id, project_id) REFERENCES public.projects(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE "public"."tasks"
  ADD CONSTRAINT "tasks_organization_id_id_key" UNIQUE (organization_id, id);

ALTER TABLE "public"."agent_runs"
  ADD CONSTRAINT "agent_runs_organization_id_task_id_fkey" FOREIGN KEY (organization_id, task_id) REFERENCES public.tasks(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE "public"."approvals"
  ADD CONSTRAINT "approvals_organization_id_task_id_fkey" FOREIGN KEY (organization_id, task_id) REFERENCES public.tasks(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE "public"."tasks"
  ADD CONSTRAINT "tasks_organization_id_parent_task_id_fkey" FOREIGN KEY (organization_id, parent_task_id) REFERENCES public.tasks(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE "public"."tool_executions"
  ADD CONSTRAINT "tool_executions_organization_id_task_id_agent_run_id_agent_fkey" FOREIGN KEY (organization_id, task_id, agent_run_id, agent_id)
    REFERENCES public.agent_runs(organization_id, task_id, id, agent_id) ON DELETE RESTRICT;

ALTER TABLE "public"."tool_executions"
  ADD CONSTRAINT "tool_executions_organization_id_task_id_fkey" FOREIGN KEY (organization_id, task_id) REFERENCES public.tasks(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE "public"."usage_events"
  ADD CONSTRAINT "usage_events_check" CHECK (((agent_run_id IS NULL) OR (task_id IS NOT NULL)));

ALTER TABLE "public"."usage_events"
  ADD CONSTRAINT "usage_events_organization_id_task_id_agent_run_id_fkey" FOREIGN KEY (organization_id, task_id, agent_run_id)
    REFERENCES public.agent_runs(organization_id, task_id, id) ON DELETE RESTRICT;

ALTER TABLE "public"."usage_events"
  ADD CONSTRAINT "usage_events_organization_id_task_id_fkey" FOREIGN KEY (organization_id, task_id) REFERENCES public.tasks(organization_id, id) ON DELETE RESTRICT;

CREATE INDEX idx_approvals_org_task ON public.approvals USING btree (organization_id, task_id);

CREATE INDEX idx_runs_org_task ON public.agent_runs USING btree (organization_id, task_id);

CREATE INDEX idx_tasks_org_parent ON public.tasks USING btree (organization_id, parent_task_id)
  WHERE (parent_task_id IS NOT NULL);

CREATE INDEX idx_tool_executions_org_task_run_agent ON public.tool_executions USING btree (organization_id, task_id, agent_run_id, agent_id);

CREATE INDEX idx_tool_executions_org_task_run ON public.tool_executions USING btree (organization_id, task_id, agent_run_id);

CREATE INDEX idx_usage_org_task_run ON public.usage_events USING btree (organization_id, task_id, agent_run_id);

CREATE TRIGGER audit_events_prevent_mutation
  BEFORE DELETE OR UPDATE ON public.audit_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_event_mutation();

CREATE TRIGGER audit_events_prevent_truncate
  BEFORE TRUNCATE ON public.audit_events
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_audit_event_mutation();

CREATE POLICY "members can read agent runs" ON "public"."agent_runs"
  FOR SELECT
  TO "authenticated"
  USING (public.has_org_role(organization_id, ARRAY['owner'::text, 'admin'::text, 'member'::text]));

CREATE POLICY "authenticated users can read agent registry" ON "public"."agents"
  FOR SELECT
  TO "authenticated"
  USING (true);

CREATE POLICY "members can read approvals" ON "public"."approvals"
  FOR SELECT
  TO "authenticated"
  USING (public.has_org_role(organization_id, ARRAY['owner'::text, 'admin'::text, 'member'::text]));

CREATE POLICY "administrators can read audit events" ON "public"."audit_events"
  FOR SELECT
  TO "authenticated"
  USING (public.has_org_role(organization_id, ARRAY['owner'::text, 'admin'::text]));

CREATE POLICY "members can read tool executions" ON "public"."tool_executions"
  FOR SELECT
  TO "authenticated"
  USING (public.has_org_role(organization_id, ARRAY['owner'::text, 'admin'::text, 'member'::text]));

CREATE POLICY "administrators can read usage events" ON "public"."usage_events"
  FOR SELECT
  TO "authenticated"
  USING (public.has_org_role(organization_id, ARRAY['owner'::text, 'admin'::text]));

GRANT EXECUTE ON FUNCTION "public"."has_org_role"(uuid, text[]) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."has_org_role"(uuid, text[]) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."has_org_role"(uuid, text[]) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."has_org_role"(uuid, text[]) TO "service_role";

REVOKE ALL ON FUNCTION "public"."prevent_audit_event_mutation"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."prevent_audit_event_mutation"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."prevent_audit_event_mutation"() TO "service_role";

REVOKE ALL ON TABLE "public"."agent_runs" FROM "authenticated";

GRANT SELECT ON TABLE "public"."agent_runs" TO "authenticated";

REVOKE ALL ON TABLE "public"."agents" FROM "authenticated";

GRANT SELECT ON TABLE "public"."agents" TO "authenticated";

REVOKE ALL ON TABLE "public"."approvals" FROM "authenticated";

GRANT SELECT ON TABLE "public"."approvals" TO "authenticated";

REVOKE ALL ON TABLE "public"."audit_events" FROM "authenticated";

GRANT SELECT ON TABLE "public"."audit_events" TO "authenticated";

REVOKE ALL ON TABLE "public"."documents" FROM "authenticated";

GRANT SELECT ON TABLE "public"."documents" TO "authenticated";

REVOKE ALL ON TABLE "public"."organization_members" FROM "authenticated";

GRANT SELECT ON TABLE "public"."organization_members" TO "authenticated";

REVOKE ALL ON TABLE "public"."organizations" FROM "authenticated";

GRANT SELECT ON TABLE "public"."organizations" TO "authenticated";

REVOKE ALL ON TABLE "public"."projects" FROM "authenticated";

GRANT SELECT ON TABLE "public"."projects" TO "authenticated";

REVOKE ALL ON TABLE "public"."tasks" FROM "authenticated";

GRANT SELECT ON TABLE "public"."tasks" TO "authenticated";

REVOKE ALL ON TABLE "public"."tool_executions" FROM "authenticated";

GRANT SELECT ON TABLE "public"."tool_executions" TO "authenticated";

REVOKE ALL ON TABLE "public"."usage_events" FROM "authenticated";

GRANT SELECT ON TABLE "public"."usage_events" TO "authenticated";

REVOKE ALL ON TABLE "public"."workspaces" FROM "authenticated";

GRANT SELECT ON TABLE "public"."workspaces" TO "authenticated";
