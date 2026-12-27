-- The parts of a Supabase database that our migrations and tests rely on, for PGlite.
-- Runs before the migrations. Keep it no stricter than the real thing.

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

grant usage on schema public to anon, authenticated, service_role;

-- The older, open default: every new object is reachable until a migration says otherwise.
-- A migration that forgets to close something fails here, whatever the hosted project's default is.
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (
  id                  uuid primary key,
  aud                 varchar(255),
  role                varchar(255),
  email               varchar(255),
  email_confirmed_at  timestamptz,
  phone               text unique,
  phone_confirmed_at  timestamptz,
  raw_app_meta_data   jsonb,
  raw_user_meta_data  jsonb,
  created_at          timestamptz,
  updated_at          timestamptz
);

create table auth.identities (
  id               uuid primary key default gen_random_uuid(),
  provider_id      text not null,
  user_id          uuid not null references auth.users (id) on delete cascade,
  identity_data    jsonb not null,
  provider         text not null,
  last_sign_in_at  timestamptz,
  created_at       timestamptz,
  updated_at       timestamptz,
  email            text generated always as (lower(identity_data ->> 'email')) stored,
  unique (provider_id, provider)
);

create function auth.uid() returns uuid language sql stable as $$
  select nullif(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', ''
  )::uuid;
$$;

create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb;
$$;

-- Imitations of pg_cron, pg_net and Vault, which PGlite has not got: tables that show what was
-- asked for. Nothing runs on a clock and nothing is sent. `pnpm test:db` uses the real ones.
create schema extensions;

create schema cron;
create table cron.job (
  jobid bigint generated always as identity primary key,
  schedule text not null, command text not null, jobname text unique, active boolean default true
);
create table cron.job_run_details (
  runid bigint primary key, jobid bigint, status text, start_time timestamptz, end_time timestamptz
);
create function cron.schedule(job_name text, schedule text, command text)
returns bigint language sql as $$
  insert into cron.job as j (jobname, schedule, command) values ($1, $2, $3)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning j.jobid;
$$;

create schema net;
create table net.http_request_queue (
  id bigint generated always as identity primary key,
  method text, url text, headers jsonb, timeout_milliseconds integer
);
create table net._http_response (
  id bigint, status_code integer, content text, created timestamptz not null default now()
);
create function net.http_post(
  url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{}', timeout_milliseconds integer default 2000
)
returns bigint language sql as $$
  insert into net.http_request_queue as q (method, url, headers, timeout_milliseconds)
  values ('POST', $1, $4, $5) returning q.id;
$$;

create schema vault;
create table vault.decrypted_secrets (
  id uuid primary key default gen_random_uuid(), name text unique, decrypted_secret text
);
create function vault.create_secret(new_secret text, new_name text)
returns uuid language sql as $$
  insert into vault.decrypted_secrets as s (name, decrypted_secret) values ($2, $1) returning s.id;
$$;

-- Realtime sends the changes of the tables in this list. Supabase starts it empty.
create publication supabase_realtime;
