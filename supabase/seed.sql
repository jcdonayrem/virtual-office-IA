-- Seed the canonical initial business-agent registry.
-- All agents remain disabled until provider access, prompts, tool policies and tests pass.
insert into public.agents (id, display_name, role, model_id, enabled, config)
values
('orchestrator','Director','Orchestrator','Qwen/Qwen2.5-72B-Instruct',false,'{"status":"planned","autonomy":"L2"}'::jsonb),
('data_eng','Data & Systems','Data Engineering','Qwen/Qwen2.5-Coder-32B-Instruct',false,'{"status":"planned","autonomy":"L1"}'::jsonb),
('bi_rgm','Diego','BI & Revenue Growth Management','Qwen/Qwen2.5-72B-Instruct',false,'{"status":"planned","autonomy":"L1"}'::jsonb),
('finance_pnl','Laura','Finance & P&L','deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',false,'{"status":"planned","autonomy":"L1"}'::jsonb),
('brand_strategy','Francisco','Brand Strategy','meta-llama/Llama-3.3-70B-Instruct',false,'{"status":"planned","autonomy":"L1"}'::jsonb),
('trade_marketing','Lorena','Trade Marketing','meta-llama/Llama-3.3-70B-Instruct',false,'{"status":"planned","autonomy":"L2"}'::jsonb),
('sop_ops','Alfonso','S&OP Operations','Qwen/Qwen2.5-32B-Instruct',false,'{"status":"planned","autonomy":"L1"}'::jsonb),
('qa_auditor','Clarita','QA & Risk','deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',false,'{"status":"planned","autonomy":"L1"}'::jsonb),
('pmo_projects','PMO / Projects','Project Management','Qwen/Qwen2.5-32B-Instruct',false,'{"status":"planned","autonomy":"L2"}'::jsonb),
('comms_dispatch','You','Communications Gate',null,false,'{"status":"planned","autonomy":"L2","model_selection":"pending"}'::jsonb)
on conflict (id) do update set
  display_name = excluded.display_name,
  role = excluded.role,
  model_id = excluded.model_id,
  config = excluded.config;
