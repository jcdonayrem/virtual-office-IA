# Repository Audit — Virtual Office IA

Audit date: 2026-12-24
Audited branch: main
Repository: jcdonayrem/virtual-office-IA

## Scope and method

Read-only review of repository metadata, recursive Git tree, package.json, package-lock.json, bin/cli.js, server.mjs, vite.config.mjs, README.md, docs/ARCHITECTURE.md, docs/INTEGRATIONS.md, docs/deployment/DEPLOYMENT.md and .gitignore. No local build, test suite, runtime deployment or credential scan was executed through a checked-out working tree.

## Confirmed findings

1. The current product is a visual observer for coding-agent activity. Documentation states that it has no business-agent backend of its own.
2. bin/cli.js starts Vite in development mode and has setup/uninstall/serve commands. The GitHub npx installation does not include a prebuilt dist bundle; production serve requires a clone and build.
3. server.mjs is a standalone Node HTTP server for the existing status, language, event and health APIs. It is not a business-agent orchestrator.
4. vite.config.mjs exposes the existing status API in dev mode, including GET status and SSE status streaming. OFFICE_API_TOKEN protects writes when configured; it does not authenticate status reads or the SSE stream. Default loopback binding is therefore an important existing safety boundary. Do not expose with --host on an untrusted network.
5. package.json still identifies the upstream project: name agent-virtual-office, author KbWen, homepage and repository URL point to KbWen/agent-virtual-office. The README and CLI help also contain upstream install references.
6. package.json has a files allowlist for published package contents. New backend, configuration and Supabase migration directories must be included before an npm package release. GitHub's git-based npx path reads the repository, but packaging rules still matter for future distribution.
7. Existing visual agent roles and status enums represent coding-tool roles. Business agent IDs must be mapped separately rather than replacing existing status role identifiers.
8. The repository has substantial existing test, CI, security and deployment infrastructure. This audit did not run those tests and makes no claim that the current branch passes them.

## Risks and required remediation

- Keep current office status API backward compatible.
- Add a separate authenticated local API for business-agent operations.
- Bind the new API to loopback by default; validate Origin/Host and use CSRF-safe request handling for browser calls.
- Keep HF_TOKEN and Supabase service-role key server-side.
- Add Supabase RLS policies to every organization-scoped table and private Storage policies.
- Do not expose raw prompts, documents, secrets or full tool outputs through Realtime.
- Implement policy checks in code, not only in prompts.
- Keep tool execution disabled until allowlists, idempotency, timeouts and audit records are tested.
- Avoid silent model/provider fallback; provider availability must be checked and surfaced.
- Correct downstream repository metadata and CLI/README references while preserving MIT license and upstream attribution.

## Recommended implementation order

1. Documentation, repository identity metadata and agent registry.
2. Supabase migration, RLS and private Storage policies.
3. Hugging Face Router adapter and model availability diagnostic.
4. Local API and task state machine.
5. Agent execution contracts and orchestration.
6. UI mapping and realtime status.
7. Tool permissions, approvals and end-to-end tests.

## Limitations

The audit was performed through GitHub file/tree reads. No repository checkout, dependency installation, build, test run, live Supabase project inspection or live Hugging Face inference request was performed. Model access and provider availability must be verified using the user's own Hugging Face account.
