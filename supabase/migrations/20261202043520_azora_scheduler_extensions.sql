-- Planificador y transporte oficiales de Supabase; solo los administra el operador.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema if not exists vault;
create extension if not exists supabase_vault with schema vault;
revoke usage on schema net,vault from public,anon,authenticated,azora_runtime,azora_auth,azora_app,azora_booking,azora_jobs;
