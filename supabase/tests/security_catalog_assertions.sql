
BEGIN;

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'organizations',
    'organization_members',
    'workspaces',
    'projects',
    'agents',
    'tasks',
    'agent_runs',
    'tool_executions',
    'approvals',
    'documents',
    'audit_events',
    'usage_events'
  ];
  v_count integer;
BEGIN
  -- 1. RLS y privilegios de las doce tablas.
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass(format('public.%I', v_table)) IS NULL THEN
      RAISE EXCEPTION 'FAIL: tabla inexistente: %', v_table;
    END IF;

    IF (
      SELECT c.relrowsecurity
      FROM pg_class c
      WHERE c.oid = to_regclass(format('public.%I', v_table))
    ) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'FAIL: RLS deshabilitado en %', v_table;
    END IF;

    IF has_table_privilege('anon', 'public.' || v_table, 'SELECT') THEN
      RAISE EXCEPTION 'FAIL: anon tiene SELECT en %', v_table;
    END IF;

    IF NOT has_table_privilege(
      'authenticated', 'public.' || v_table, 'SELECT'
    ) THEN
      RAISE EXCEPTION 'FAIL: authenticated no tiene SELECT en %', v_table;
    END IF;

    IF has_table_privilege('authenticated', 'public.' || v_table, 'INSERT')
       OR has_table_privilege('authenticated', 'public.' || v_table, 'UPDATE')
       OR has_table_privilege('authenticated', 'public.' || v_table, 'DELETE') THEN
      RAISE EXCEPTION 'FAIL: escritura de navegador habilitada en %', v_table;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS: RLS y privilegios de 12 tablas';

  -- 2. Funciones de autorización.
  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('is_org_member', 'has_org_role')
    AND p.prosecdef
    AND p.provolatile = 's'
    AND p.proconfig @> ARRAY['search_path=""'];

  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL: funciones de autorización incompletas o inseguras';
  END IF;

  IF has_function_privilege(
    'anon', 'public.is_org_member(uuid)', 'EXECUTE'
  ) OR has_function_privilege(
    'anon', 'public.has_org_role(uuid,text[])', 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'FAIL: anon puede ejecutar funciones de autorización';
  END IF;

  IF NOT has_function_privilege(
    'authenticated', 'public.is_org_member(uuid)', 'EXECUTE'
  ) OR NOT has_function_privilege(
    'authenticated', 'public.has_org_role(uuid,text[])', 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'FAIL: authenticated no puede ejecutar funciones de autorización';
  END IF;

  RAISE NOTICE 'PASS: funciones de autorización';

  -- 2B. Protección de started_at en agent_runs.
  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'protect_agent_run_started_at'
    AND p.prorettype = 'trigger'::regtype
    AND NOT p.prosecdef
    AND p.proconfig @> ARRAY['search_path=""'];

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: función protect_agent_run_started_at ausente o insegura';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.protect_agent_run_started_at()',
    'EXECUTE'
  ) OR has_function_privilege(
    'authenticated',
    'public.protect_agent_run_started_at()',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'FAIL: roles de aplicación pueden ejecutar directamente el trigger';
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_proc p ON p.oid = t.tgfoid
  WHERE n.nspname = 'public'
    AND c.relname = 'agent_runs'
    AND t.tgname = 'agent_runs_protect_started_at'
    AND NOT t.tgisinternal
    AND t.tgenabled = 'O'
    AND t.tgtype = 23
    AND p.proname = 'protect_agent_run_started_at';

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: trigger de protección de started_at ausente o incorrecto';
  END IF;

  RAISE NOTICE 'PASS: protección de started_at';

  -- 3. Políticas RLS públicas.
  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public';

  IF v_count <> 12 THEN
    RAISE EXCEPTION 'FAIL: se esperaban 12 políticas públicas; encontradas %', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND policyname = 'organization members can read private project files'
    AND cmd = 'SELECT';

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: política de lectura Storage ausente';
  END IF;

  RAISE NOTICE 'PASS: políticas RLS públicas y Storage';

  -- 4. Bucket privado.
  IF NOT EXISTS (
    SELECT 1
    FROM storage.buckets
    WHERE id = 'virtual-office-private'
      AND public = false
  ) THEN
    RAISE EXCEPTION 'FAIL: bucket privado ausente o público';
  END IF;

  RAISE NOTICE 'PASS: bucket privado';

  -- 5. Auditoría append-only.
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'audit_events'
      AND t.tgname = 'audit_events_prevent_mutation'
      AND NOT t.tgisinternal
      AND p.proname = 'prevent_audit_event_mutation'
      AND (t.tgtype & 1) = 1
      AND (t.tgtype & 2) = 2
      AND (t.tgtype & 8) = 8
      AND (t.tgtype & 16) = 16
  ) THEN
    RAISE EXCEPTION 'FAIL: trigger UPDATE/DELETE ausente o incorrecto';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'audit_events'
      AND t.tgname = 'audit_events_prevent_truncate'
      AND NOT t.tgisinternal
      AND p.proname = 'prevent_audit_event_mutation'
      AND (t.tgtype & 2) = 2
      AND (t.tgtype & 32) = 32
  ) THEN
    RAISE EXCEPTION 'FAIL: trigger TRUNCATE ausente o incorrecto';
  END IF;

  IF has_table_privilege(
    'authenticated', 'public.audit_events', 'TRUNCATE'
  ) THEN
    RAISE EXCEPTION 'FAIL: authenticated tiene TRUNCATE en audit_events';
  END IF;

  RAISE NOTICE 'PASS: auditoría append-only';

  -- 6. Catálogo de agentes.
  SELECT count(*) INTO v_count
  FROM public.agents;

  IF v_count <> 10 THEN
    RAISE EXCEPTION 'FAIL: se esperaban 10 agentes; encontrados %', v_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.agents
    WHERE id = 'comms_dispatch'
      AND model_id IS NULL
  ) THEN
    RAISE EXCEPTION 'FAIL: comms_dispatch debe permanecer sin modelo';
  END IF;

  RAISE NOTICE 'PASS: catálogo de 10 agentes y comms_dispatch sin modelo';

END;
$$;

ROLLBACK;
