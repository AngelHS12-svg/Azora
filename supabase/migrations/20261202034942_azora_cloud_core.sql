-- Azora web: esquema privado. No se publica ningún expediente por PostgREST.
create schema if not exists azora_private;
revoke all on schema azora_private from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_roles where rolname='azora_auth') then create role azora_auth nologin nobypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='azora_app') then create role azora_app nologin nobypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='azora_booking') then create role azora_booking nologin nobypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='azora_jobs') then create role azora_jobs nologin nobypassrls; end if;
end $$;
grant usage on schema azora_private to azora_auth, azora_app, azora_booking, azora_jobs;

create table azora_private.accounts (
  id uuid primary key,
  vault_id text not null unique,
  email text not null unique check (email=lower(email) and length(email)<=150),
  name text not null check (length(name) between 1 and 120),
  role text not null check (role in ('business','client')),
  business_name text not null default '',
  slug text unique,
  salt text not null,
  verifier text not null,
  vault jsonb not null,
  credential_version integer not null default 1,
  mfa_payload text,
  mfa_step bigint not null default -1,
  created_at timestamptz not null default now()
);
create table azora_private.sessions (
  token_hash text primary key check (length(token_hash)=64),
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  csrf text not null,
  credential_version integer not null,
  created_at bigint not null, touched_at bigint not null,
  expires_at bigint not null, fresh_until bigint not null,
  agent text not null
);
create index sessions_account on azora_private.sessions(account_id);
create index sessions_expiry on azora_private.sessions(expires_at);
create table azora_private.security_events (
  id bigint generated always as identity primary key,
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  event text not null check (length(event)<=70),
  created_at timestamptz not null default now()
);
create index security_events_account on azora_private.security_events(account_id,id desc);
create table azora_private.rate_limits (
  bucket text primary key,
  hits integer not null,
  until_at bigint not null
);
create index rate_limits_expiry on azora_private.rate_limits(until_at);
create table azora_private.recovery_tickets (
  token_hash text primary key,
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  vault_digest text not null,
  credential_version integer not null,
  expires_at bigint not null
);
create index recovery_account on azora_private.recovery_tickets(account_id);
create table azora_private.mfa_pending (
  session_hash text primary key references azora_private.sessions(token_hash) on delete cascade,
  payload text not null,
  expires_at bigint not null
);
create table azora_private.workspaces (
  account_id uuid primary key references azora_private.accounts(id) on delete cascade,
  revision integer not null check (revision>0),
  payload jsonb not null check (payload->>'format'='azora-aes-gcm-v1'),
  updated_at timestamptz not null default now()
);
create table azora_private.workspace_history (
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  revision integer not null,
  payload jsonb not null check (payload->>'format'='azora-aes-gcm-v1'),
  updated_at timestamptz not null,
  primary key(account_id,revision)
);
create table azora_private.state_uploads (
  id uuid primary key,
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  metadata jsonb not null,
  total_size integer not null check (total_size between 16 and 8388608),
  digest text not null check (length(digest)=64),
  expires_at bigint not null
);
create index state_upload_account on azora_private.state_uploads(account_id);
create table azora_private.state_chunks (
  upload_id uuid not null references azora_private.state_uploads(id) on delete cascade,
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  part integer not null check (part between 0 and 3),
  content text not null check (length(content)<=3000000),
  primary key(upload_id,part)
);
create index state_chunks_account on azora_private.state_chunks(account_id);
create table azora_private.booking_settings (
  account_id uuid primary key references azora_private.accounts(id) on delete cascade,
  config jsonb not null
);
create table azora_private.busy_slots (
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  id text not null,
  date text not null, time text not null, duration integer not null,
  primary key(account_id,id)
);
create index busy_slots_calendar on azora_private.busy_slots(account_id,date);
create table azora_private.reservations (
  id uuid primary key,
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  client_id uuid references azora_private.accounts(id),
  request_id uuid not null,
  service_id text not null, service_name text not null,
  date text not null, time text not null, duration integer not null,
  price_cents integer not null, deposit_cents integer not null,
  status text not null check(status in ('reserved','cancelled')),
  contact text not null, manage_hash text not null, client_token text,
  version integer not null default 1, synced_version integer not null default 0,
  paid_cents integer not null default 0, payment_status text not null default 'none', payment_mode text,
  checkout_id text, payment_intent text,
  created_at timestamptz not null default now(),
  unique(account_id,request_id)
);
create index reservations_calendar on azora_private.reservations(account_id,date,status);
create index reservations_client on azora_private.reservations(client_id,created_at desc);
create table azora_private.push_subscriptions (
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  id text not null, payload text not null, created_at timestamptz not null default now(),
  primary key(account_id,id)
);
create table azora_private.reminder_jobs (
  account_id uuid not null references azora_private.accounts(id) on delete cascade,
  id text not null, due_at bigint not null, starts_at bigint not null,
  sent_at bigint, attempts integer not null default 0, lease_until bigint not null default 0,
  primary key(account_id,id)
);
create index reminder_due on azora_private.reminder_jobs(due_at) where sent_at is null and attempts<5;

-- El API de autenticación solo tiene acceso a sus tablas; no puede leer expedientes.
grant select,insert,update,delete on azora_private.accounts,azora_private.sessions,azora_private.security_events,azora_private.rate_limits,azora_private.recovery_tickets,azora_private.mfa_pending to azora_auth;
grant usage on sequence azora_private.security_events_id_seq to azora_auth;
do $$ declare t text; begin
  foreach t in array array['accounts','sessions','security_events','rate_limits','recovery_tickets','mfa_pending'] loop
    execute format('alter table azora_private.%I enable row level security',t);
    execute format('create policy auth_server on azora_private.%I to azora_auth using (true) with check (true)',t);
  end loop;
end $$;

-- Los datos privados se filtran por el contexto validado por el servidor.
do $$ declare t text; begin
  foreach t in array array['workspaces','workspace_history','state_uploads','state_chunks','booking_settings','busy_slots','reservations','push_subscriptions','reminder_jobs'] loop
    execute format('alter table azora_private.%I enable row level security',t);
    execute format('grant select,insert,update,delete on azora_private.%I to azora_app',t);
    execute format('create policy own_account on azora_private.%I to azora_app using (account_id::text=current_setting(''azora.account_id'',true)) with check (account_id::text=current_setting(''azora.account_id'',true))',t);
  end loop;
end $$;

-- Las reservas públicas son mediadas por el API: no hay permisos anon/authenticated.
grant select on azora_private.accounts,azora_private.booking_settings,azora_private.busy_slots to azora_booking;
grant select,insert,update on azora_private.reservations to azora_booking;
create policy booking_accounts on azora_private.accounts for select to azora_booking using (role='business');
create policy booking_config on azora_private.booking_settings for select to azora_booking using (true);
create policy booking_busy on azora_private.busy_slots for select to azora_booking using (true);
create policy booking_reservations on azora_private.reservations to azora_booking using (true) with check (true);
grant select,update,delete on azora_private.reminder_jobs,azora_private.push_subscriptions to azora_jobs;
create policy jobs_reminders on azora_private.reminder_jobs to azora_jobs using (true) with check (true);
create policy jobs_subscriptions on azora_private.push_subscriptions to azora_jobs using (true) with check (true);

revoke all on all tables in schema azora_private from public, anon, authenticated;
revoke all on all sequences in schema azora_private from public, anon, authenticated;
