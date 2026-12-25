# Virtual Office IA — Technical Implementation Specification

Status: Approved baseline for the local-first implementation
Repository: jcdonayrem/virtual-office-IA
Runtime: local Node.js process launched from GitHub with npx
Cloud services: Hugging Face Inference Providers Router and Supabase

## 1. Product boundary

The existing React/Vite office remains the visual and interaction layer. Its current status API, SSE transport, file-based integrations and character animation systems must remain backward compatible.

The new business-agent runtime is a separate backend module. It must not overload the existing coding-agent status contract or treat visual/ambient character activity as evidence of business-agent execution.

## 2. Runtime topology

- CLI launcher starts the existing Vite development server and the new local API/runtime as supervised child processes.
- Browser communicates only with the local API.
- Local API owns all Hugging Face and Supabase privileged calls.
- Hugging Face Router is the initial LLM transport. Model/provider selection is explicit per agent.
- Supabase PostgreSQL is the durable source of truth for projects, tasks, runs, approvals, documents metadata, usage and audit events.
- Supabase Storage holds private uploaded files and generated artifacts.
- Supabase Realtime may publish sanitized task/agent state to the UI; secrets, prompts and full private document content must not be broadcast.
- Local filesystem remains responsible for existing coding-agent hook/status files.

## 3. Agent registry

The canonical initial registry is config/agents.json. The ten IDs are:
orchestrator, data_eng, bi_rgm, finance_pnl, brand_strategy, trade_marketing, sop_ops, qa_auditor, pmo_projects, comms_dispatch.

Each agent definition includes role, model ID, provider strategy, system prompt reference, temperature, token ceiling, permitted tools, autonomy tier and output contract.

The registry is configuration, not authorization. The Policy Engine must independently validate every tool invocation.

## 4. Hugging Face integration

Use the OpenAI-compatible Chat Completions endpoint:
https://router.huggingface.co/v1/chat/completions

Authentication uses HF_TOKEN, server-side only. The client must send the exact model ID configured for the agent and must not silently substitute another model. Capture provider/model returned by the response when available, request ID, latency, token usage, HTTP status and retry metadata.

Provider availability and gated-model access are deployment prerequisites, not assumptions. Inference Providers can route only to models/providers currently available to the account. If a model has no compatible serverless provider, mark it unavailable and require an explicitly configured Hugging Face Inference Endpoint; do not auto-select a different model.

Apply per-agent timeout, bounded retries for transient errors, request-size limits, token ceilings and a global budget. Do not retry non-idempotent tool actions as part of an LLM retry.

## 5. Supabase integration

Use Supabase Auth for user identity, PostgreSQL for structured data and Storage for private files. Browser receives only the publishable/anon key. Service-role credentials remain in the local backend environment and are never returned by an API route or sent to the browser.

All organization-owned rows carry organization_id. Enable RLS on all exposed tables. Audit records are append-only from application roles. Storage objects use private buckets and organization-scoped paths.

Initial data model is defined in supabase/migrations. The first user bootstrap flow must create or join an organization explicitly; never infer organization membership from a client-supplied organization_id alone.

## 6. Autonomy and policy

Autonomy tiers:
- L0 read authorized sources.
- L1 analyze and produce artifacts.
- L2 propose plans and recommendations.
- L3 execute reversible, allowlisted internal actions within quotas.
- L4 sensitive, external, financial, destructive or irreversible actions require human approval.

Policy evaluation happens in backend code before tool execution. LLM output is untrusted input. Agents cannot grant themselves permissions, alter policies, approve their own sensitive actions, retrieve raw secrets, or write audit history.

Default policy for first release: L0-L2 automatic; L3 disabled until tool-specific idempotency and rollback are tested; L4 approval required. External dispatch to Notion/WhatsApp is draft-only until explicit connector permissions and approval workflow are implemented.

## 7. Task lifecycle

Task states:
queued -> planning -> running -> waiting_approval -> completed | failed | cancelled

A task may return to running after an approved rework/retry transition. Every transition is validated server-side and recorded. Task creation uses an idempotency key. Runs, agent handoffs, tool calls and artifacts are correlated by task_id and run_id.

Initial orchestration uses a persisted task state machine backed by Supabase. The worker claims tasks using atomic database operations/leases, records heartbeats and can recover expired leases. Re-evaluate a dedicated durable workflow engine only after observing workload, execution duration and recovery needs.

## 8. Data and file handling

Uploads are private, size-limited and validated by extension, MIME type and file signature where feasible. Store metadata and checksum in PostgreSQL; bytes in Supabase Storage. Treat file contents and retrieved web pages as untrusted data. Do not execute uploaded files. SQL access is read-only by default and restricted to explicitly registered connections.

## 9. UI integration

Keep existing office visualization and interactions. Add a business-agent mapping layer between the ten business IDs and existing visual character IDs. Do not change the existing status role enum without a compatibility migration.

The UI should display actual task state, current assignment, last event, model/provider, elapsed time, token usage, cost (when provider pricing is known), output artifacts and approval state. Unknown cost must be shown as unknown, not zero.

## 10. Local execution and distribution

The command remains:
npx github:jcdonayrem/virtual-office-IA

The CLI must start and supervise both the Vite UI and the local API/runtime, forward shutdown signals, stop siblings on child failure and avoid exposing the API beyond loopback by default.

Runtime configuration lives outside the npx package cache, under the user's home configuration directory. A cloned development checkout may use a local .env file ignored by Git. Never create or commit real credentials.

GitHub Actions is used for tests and packaging only; it is not the long-running agent runtime.

## 11. Non-goals for the initial implementation

- No Kubernetes, Temporal, Redis, vector database or model fine-tuning.
- No automatic payments, purchasing, contracts or external messages.
- No broad SQL write access.
- No multi-region deployment.
- No replacement of the current office UI.
- No silent model fallback.
