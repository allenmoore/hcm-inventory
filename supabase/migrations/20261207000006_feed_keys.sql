-- Read-only JSON feeds of current inventory, one access key per feed.
-- Only a SHA-256 hash of each key is stored; the key itself is shown once when it's created.

create table public.feed_keys (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  location_id uuid not null references public.locations (id) on delete cascade,
  include_sub_locations boolean not null default false,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  key_hint text not null check (length(key_hint) <= 8),   -- last characters, to tell keys apart
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  -- simple per-key rate limit (fixed one-minute window)
  window_started_at timestamptz,
  window_count integer not null default 0
);
create index feed_keys_location_idx on public.feed_keys (location_id);

alter table public.feed_keys enable row level security;

-- Admins manage feeds. Nobody can read key hashes except through these policies (admins).
create policy "feed keys: admin read" on public.feed_keys for select to authenticated
  using (public.is_admin());
create policy "feed keys: admin insert" on public.feed_keys for insert to authenticated
  with check (public.is_admin());
create policy "feed keys: admin update" on public.feed_keys for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "feed keys: admin delete" on public.feed_keys for delete to authenticated
  using (public.is_admin());

-- Admins may only revoke or rename; the key, location and scope of a feed never change after creation
create function public.feed_keys_lock_columns()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.key_hash <> old.key_hash or new.location_id <> old.location_id
     or new.include_sub_locations <> old.include_sub_locations or new.created_at <> old.created_at then
    raise exception 'A feed''s key, location and scope can''t be changed. Create a new feed instead.';
  end if;
  if old.revoked_at is not null and new.revoked_at is null then
    raise exception 'A revoked feed can''t be turned back on. Create a new feed instead.';
  end if;
  return new;
end;
$$;
revoke execute on function public.feed_keys_lock_columns() from public, anon, authenticated;
create trigger feed_keys_lock_columns before update on public.feed_keys
  for each row execute function public.feed_keys_lock_columns();

-- Called by the inventory-feed edge function (service role only): checks a key hash,
-- applies the rate limit, records use, and returns the feed's scope.
create function public.feed_authorize(p_key_hash text, p_limit_per_minute integer default 60)
returns table (status text, feed_id uuid, feed_name text, location_id uuid, include_sub_locations boolean, retry_after integer)
language plpgsql security definer set search_path = ''
as $$
declare
  k public.feed_keys;
begin
  select * into k from public.feed_keys f where f.key_hash = p_key_hash for update;
  if not found then
    return query select 'invalid'::text, null::uuid, null::text, null::uuid, null::boolean, null::integer;
    return;
  end if;
  if k.revoked_at is not null then
    return query select 'revoked'::text, k.id, k.name, null::uuid, null::boolean, null::integer;
    return;
  end if;

  if k.window_started_at is null or k.window_started_at < now() - interval '1 minute' then
    update public.feed_keys set window_started_at = now(), window_count = 1, last_used_at = now() where id = k.id;
  elsif k.window_count >= p_limit_per_minute then
    return query select 'rate_limited'::text, k.id, k.name, null::uuid, null::boolean,
      greatest(1, ceil(extract(epoch from (k.window_started_at + interval '1 minute' - now())))::integer);
    return;
  else
    update public.feed_keys set window_count = window_count + 1, last_used_at = now() where id = k.id;
  end if;

  return query select 'ok'::text, k.id, k.name, k.location_id, k.include_sub_locations, null::integer;
end;
$$;
revoke execute on function public.feed_authorize(text, integer) from public, anon, authenticated;
grant execute on function public.feed_authorize(text, integer) to service_role;
