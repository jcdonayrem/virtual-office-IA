BEGIN;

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
  FROM public.organizations AS o
  WHERE o.id = NEW.organization_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization does not exist.'
      USING ERRCODE = '23503';
  END IF;

  IF v_is_active THEN
    RETURN NEW;
  END IF;

  -- Solo tool_executions tiene agent_run_id.
  -- La condición se separa para evitar referencias
  -- a columnas inexistentes en otras tablas.
  IF TG_TABLE_NAME = 'tool_executions' THEN
    IF NEW.agent_run_id IS NOT NULL THEN
      SELECT ar.status, ar.started_at
      INTO v_run_status, v_run_started_at
      FROM public.agent_runs AS ar
      WHERE ar.organization_id = NEW.organization_id
        AND ar.id = NEW.agent_run_id
        AND ar.task_id = NEW.task_id
        AND ar.agent_id = NEW.agent_id
      FOR SHARE;

      IF FOUND
         AND v_run_status = 'running'
         AND v_run_started_at < v_deactivated_at THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;

  RAISE EXCEPTION
    'Cannot create new work for an inactive organization.'
    USING ERRCODE = '55000';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_new_work_for_inactive_organization()
FROM PUBLIC, anon, authenticated;

COMMIT;
