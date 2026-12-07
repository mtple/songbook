-- Songbook: database setup.
--
-- Run this once in a new Supabase project (SQL Editor -> paste -> Run) to make it ready for Songbook.
-- It is safe to run again; it never deletes songs.
--
-- What it creates:
--   * a "songs" table that holds your songbook;
--   * a password lock. The first device to connect chooses the password. After that, a device that
--     enters the right password is handed a long random token, and the database refuses to show or
--     change any song unless a request carries that token.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.songs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist text not null default '',
  content text not null default '',
  capo int,
  key text,
  tuning text,
  source_url text,
  shapes jsonb,
  transpose int not null default 0,
  favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.songs enable row level security;

-- The password (stored scrambled, never as typed) and the token live in a schema the API cannot read.
create schema if not exists private;

create table if not exists private.auth (
  id boolean primary key default true check (id), -- only ever one row
  password_hash text not null,
  app_key text not null
);

create table if not exists private.login_failures (at timestamptz not null default now());

-- Does this request carry the right token?
create or replace function private.key_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.auth a
    where a.app_key = coalesce(current_setting('request.headers', true)::json->>'x-app-key', '')
  );
$$;

grant usage on schema private to anon;
revoke all on function private.key_ok() from public;
grant execute on function private.key_ok() to anon;

drop policy if exists signed_in_only on public.songs;
create policy signed_in_only on public.songs for all to anon
  using (private.key_ok()) with check (private.key_ok());

grant select, insert, update, delete on public.songs to anon;

-- Has a password been set, and is this request's token accepted?
create or replace function public.auth_state() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('configured', exists (select 1 from private.auth), 'authed', private.key_ok());
$$;

-- Sets the password. Only works once, while no password exists. Returns the token.
create or replace function public.auth_setup(password text) returns text
language plpgsql security definer set search_path = '' as $$
declare new_key text;
begin
  if length(password) < 8 then raise exception 'Password must be at least 8 characters.'; end if;
  if exists (select 1 from private.auth) then raise exception 'A password is already set.'; end if;
  new_key := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.auth (password_hash, app_key)
    values (extensions.crypt(password, extensions.gen_salt('bf', 10)), new_key);
  return new_key;
end $$;

-- Checks the password and returns the token, or nothing if the password is wrong.
-- Ten wrong guesses lock sign-in for ten minutes.
create or replace function public.auth_login(password text) returns text
language plpgsql security definer set search_path = '' as $$
declare stored private.auth;
begin
  select * into stored from private.auth;
  if not found then raise exception 'No password has been set yet.'; end if;
  delete from private.login_failures where at < now() - interval '1 day';
  if (select count(*) from private.login_failures where at > now() - interval '10 minutes') >= 10 then
    raise exception 'Too many wrong passwords. Try again in a few minutes.';
  end if;
  if stored.password_hash = extensions.crypt(password, stored.password_hash) then
    return stored.app_key;
  end if;
  insert into private.login_failures default values;
  return null;
end $$;

grant execute on function public.auth_state(), public.auth_setup(text), public.auth_login(text) to anon;
