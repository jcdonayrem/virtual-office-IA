
BEGIN;

-- =========================================================
-- 1. CICLO DE VIDA DE ORGANIZACIONES
-- =========================================================

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;

ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_lifecycle_check;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_lifecycle_check
  CHECK (
    (is_active AND deactivated_at IS NULL)
    OR
    (NOT is_active AND deactivated_at IS NOT NULL)
  );

-- =========================================================
-- 2. IMPEDIR BORRADO FISICO DE ORGANIZACIONES
-- =========================================================

CREATE OR REPLACE FUNCTION public.prevent_organization_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION
    'Organizations cannot be physically deleted.'
    USING ERRCODE = '55000';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_organization_delete()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS organizations_prevent_delete
ON public.organizations;

CREATE TRIGGER organizations_prevent_delete
BEFORE DELETE ON public.organizations
FOR EACH ROW
EXECUTE FUNCTION public.prevent_organization_delete();

-- =========================================================
-- 3. BLOQUEAR NUEVO TRABAJO EN ORGANIZACIONES INACTIVAS
-- =========================================================

CREATE OR REPLACE FUNCTION public.prevent_new_work_for_inactive_organization()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_is_active boolean;
  v_deactivated_at timestamptz;
  v_run_status text;
  v_run_started_at timestamptz;
BEGIN
  SELECT o.is_active, o.deactivated_at
  INTO v_is_active, v_deactivated_at
  FROM public.organizations o
  WHERE o.id = NEW.organization_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization does not exist.'
      USING ERRCODE = '23503';
  END IF;

  IF v_is_active THEN
    RETURN NEW;
  END IF;

  -- Permitir completar una ejecución que ya estaba
  -- en curso antes de desactivar la organización.
  IF TG_TABLE_NAME = 'tool_executions'
     AND NEW.agent_run_id IS NOT NULL THEN
    SELECT ar.status, ar.started_at
    INTO v_run_status, v_run_started_at
    FROM public.agent_runs ar
    WHERE ar.organization_id = NEW.organization_id
      AND ar.id = NEW.agent_run_id
      AND ar.task_id = NEW.task_id
      AND ar.agent_id = NEW.agent_id
    FOR SHARE;

    IF v_run_status = 'running'
       AND v_run_started_at < v_deactivated_at THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION
    'Cannot create new work for an inactive organization.'
    USING ERRCODE = '55000';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_new_work_for_inactive_organization()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tasks_require_active_organization
ON public.tasks;

CREATE TRIGGER tasks_require_active_organization
BEFORE INSERT ON public.tasks
FOR EACH ROW
EXECUTE FUNCTION public.prevent_new_work_for_inactive_organization();

DROP TRIGGER IF EXISTS agent_runs_require_active_organization
ON public.agent_runs;

CREATE TRIGGER agent_runs_require_active_organization
BEFORE INSERT ON public.agent_runs
FOR EACH ROW
EXECUTE FUNCTION public.prevent_new_work_for_inactive_organization();

DROP TRIGGER IF EXISTS tool_executions_require_active_organization
ON public.tool_executions;

CREATE TRIGGER tool_executions_require_active_organization
BEFORE INSERT ON public.tool_executions
FOR EACH ROW
EXECUTE FUNCTION public.prevent_new_work_for_inactive_organization();

-- =========================================================
-- 4. PROTEGER EL INICIO REAL DE LAS EJECUCIONES
-- =========================================================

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

-- =========================================================
-- 5. REEMPLAZAR FK ORGANIZACIONALES CASCADE POR RESTRICT
-- =========================================================

DO $$
DECLARE
  v_constraint record;
  v_definition text;
BEGIN
  FOR v_constraint IN
    SELECT
      c.oid,
      c.conname,
      c.conrelid::regclass AS table_name
    FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.organizations'::regclass
      AND c.confdeltype = 'c'
      AND cardinality(c.conkey) = 1
      AND a.attname = 'organization_id'
  LOOP
    SELECT pg_get_constraintdef(v_constraint.oid)
    INTO v_definition;

    v_definition := regexp_replace(
      v_definition,
      ' ON DELETE CASCADE',
      ' ON DELETE RESTRICT',
      'i'
    );

    EXECUTE format(
      'ALTER TABLE %s DROP CONSTRAINT %I',
      v_constraint.table_name,
      v_constraint.conname
    );

    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I %s',
      v_constraint.table_name,
      v_constraint.conname,
      v_definition
    );
  END LOOP;
END;
$$;

COMMIT;
