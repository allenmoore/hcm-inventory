-- Hope Center Ministries inventory: initial schema
-- Roles: admin (everything), location_manager (own location), staff (view + remove at own location)

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('admin', 'location_manager', 'staff');
create type public.storage_code as enum ('dry', 'cooler', 'freezer');
create type public.movement_type as enum ('received', 'removed', 'transfer_out', 'transfer_in', 'adjusted');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  address text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index locations_name_key on public.locations (lower(name));
-- Only one primary storage location
create unique index locations_one_primary on public.locations (is_primary) where is_primary;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  role public.app_role not null default 'staff',
  location_id uuid references public.locations (id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));
create index profiles_location_idx on public.profiles (location_id);

create table public.units (
  code text primary key,
  label text not null,
  sort_order int not null default 0
);

insert into public.units (code, label, sort_order) values
  ('each', 'Each', 1),
  ('case', 'Cases', 2),
  ('box', 'Boxes', 3),
  ('bag', 'Bags', 4),
  ('can', 'Cans', 5),
  ('bottle', 'Bottles', 6),
  ('oz', 'Ounces (oz)', 10),
  ('lb', 'Pounds (lb)', 11),
  ('g', 'Grams (g)', 12),
  ('kg', 'Kilograms (kg)', 13),
  ('fl_oz', 'Fluid ounces (fl oz)', 20),
  ('ml', 'Milliliters (mL)', 21),
  ('l', 'Liters (L)', 22),
  ('gal', 'Gallons (gal)', 23);

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  contact_name text,
  phone text,
  email text,
  notes text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index vendors_name_key on public.vendors (lower(name));

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);
create unique index tags_name_key on public.tags (lower(name));

create table public.items (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  barcode text,
  quantity numeric(12, 3) not null default 0 check (quantity >= 0),
  unit text not null default 'each' references public.units (code),
  unit_value numeric(12, 2) not null default 0 check (unit_value >= 0),
  total_value numeric(14, 2) generated always as (round(quantity * unit_value, 2)) stored,
  weight numeric(12, 3) check (weight >= 0),
  weight_unit text check (weight_unit in ('oz', 'lb', 'g', 'kg')),
  storage_code public.storage_code not null default 'dry',
  vendor_id uuid references public.vendors (id) on delete set null,
  notes text,
  image_path text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index items_location_idx on public.items (location_id);
create index items_barcode_idx on public.items (barcode);
create index items_vendor_idx on public.items (vendor_id);

create table public.item_tags (
  item_id uuid not null references public.items (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  primary key (item_id, tag_id)
);
create index item_tags_tag_idx on public.item_tags (tag_id);

create table public.inventory_movements (
  id bigint generated always as identity primary key,
  item_id uuid references public.items (id) on delete set null,
  item_name text not null,
  type public.movement_type not null,
  quantity numeric(12, 3) not null,
  unit text,
  from_location_id uuid references public.locations (id) on delete set null,
  to_location_id uuid references public.locations (id) on delete set null,
  reason text,
  performed_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index movements_item_idx on public.inventory_movements (item_id);
create index movements_from_idx on public.inventory_movements (from_location_id);
create index movements_to_idx on public.inventory_movements (to_location_id);
create index movements_by_idx on public.inventory_movements (performed_by);

-- ---------------------------------------------------------------------------
-- Permission helpers (used by RLS). Inactive users get no role and no location.
-- ---------------------------------------------------------------------------
create function public.current_app_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.active;
$$;

create function public.current_location_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select p.location_id from public.profiles p where p.id = auth.uid() and p.active;
$$;

create function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.current_app_role() = 'admin', false);
$$;

create function public.is_manager_or_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.current_app_role() in ('admin', 'location_manager'), false);
$$;

create function public.can_view_location(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin()
      or (loc is not null and loc = public.current_location_id());
$$;

create function public.can_manage_location(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin()
      or (public.current_app_role() = 'location_manager'
          and loc is not null and loc = public.current_location_id());
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- New auth user -> profile (staff, no location, so they see nothing until an admin assigns them)
create function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, lower(new.email), nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep profile email in sync if it changes in auth
create function public.handle_user_email_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set email = lower(new.email) where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- Never leave the system without an active admin
create function public.protect_last_admin()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'admin' and old.active
     and (new.role <> 'admin' or not new.active)
     and not exists (
       select 1 from public.profiles
       where role = 'admin' and active and id <> old.id
     ) then
    raise exception 'At least one active admin is required';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_last_admin
  before update of role, active on public.profiles
  for each row execute function public.protect_last_admin();

-- updated_at
create function public.set_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger items_set_updated_at
  before update on public.items
  for each row execute function public.set_updated_at();

-- Movement log for direct inserts/edits. The RPCs below log their own movements
-- and set app.in_rpc so these triggers stay quiet.
create function public.log_item_changes()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(current_setting('app.in_rpc', true), '') = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.quantity > 0 then
      insert into public.inventory_movements (item_id, item_name, type, quantity, unit, to_location_id, reason)
      values (new.id, new.name, 'received', new.quantity, new.unit, new.location_id, 'Item added');
    end if;
  elsif tg_op = 'UPDATE' then
    if new.location_id <> old.location_id then
      raise exception 'Use a transfer to move inventory between locations';
    end if;
    if new.quantity <> old.quantity then
      insert into public.inventory_movements (item_id, item_name, type, quantity, unit, to_location_id, reason)
      values (new.id, new.name, 'adjusted', new.quantity - old.quantity, new.unit, new.location_id, 'Quantity edited');
    end if;
  end if;
  return new;
end;
$$;

create trigger items_log_insert
  after insert on public.items
  for each row execute function public.log_item_changes();

create trigger items_log_update
  before update on public.items
  for each row execute function public.log_item_changes();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Remove a quantity from an item (any active user at that location, or admin)
create function public.remove_quantity(p_item_id uuid, p_quantity numeric, p_reason text default null)
returns public.items
language plpgsql security definer set search_path = ''
as $$
declare
  v_item public.items;
begin
  if public.current_app_role() is null then
    raise exception 'Not allowed';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero';
  end if;

  select * into v_item from public.items where id = p_item_id for update;
  if not found or not public.can_view_location(v_item.location_id) then
    raise exception 'Item not found';
  end if;
  if p_quantity > v_item.quantity then
    raise exception 'Cannot remove more than the % on hand', v_item.quantity;
  end if;

  perform set_config('app.in_rpc', 'on', true);
  update public.items set quantity = quantity - p_quantity
  where id = p_item_id
  returning * into v_item;
  perform set_config('app.in_rpc', 'off', true);

  insert into public.inventory_movements (item_id, item_name, type, quantity, unit, from_location_id, reason)
  values (v_item.id, v_item.name, 'removed', p_quantity, v_item.unit, v_item.location_id, nullif(trim(p_reason), ''));

  return v_item;
end;
$$;

-- Move a quantity of an item to another location (admin, or manager of the source location).
-- Adds to a matching item at the destination (same barcode, or same name + unit), otherwise creates one.
create function public.transfer_item(p_item_id uuid, p_to_location_id uuid, p_quantity numeric, p_reason text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_src public.items;
  v_dest_id uuid;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero';
  end if;

  select * into v_src from public.items where id = p_item_id for update;
  if not found or not public.can_view_location(v_src.location_id) then
    raise exception 'Item not found';
  end if;
  if not public.can_manage_location(v_src.location_id) then
    raise exception 'Only admins and location managers can transfer inventory';
  end if;
  if not exists (select 1 from public.locations where id = p_to_location_id) then
    raise exception 'Destination location not found';
  end if;
  if p_to_location_id = v_src.location_id then
    raise exception 'Choose a different destination location';
  end if;
  if p_quantity > v_src.quantity then
    raise exception 'Cannot transfer more than the % on hand', v_src.quantity;
  end if;

  select id into v_dest_id
  from public.items
  where location_id = p_to_location_id
    and (
      (v_src.barcode is not null and barcode = v_src.barcode)
      or (v_src.barcode is null and barcode is null
          and lower(name) = lower(v_src.name) and unit = v_src.unit)
    )
  order by created_at
  limit 1
  for update;

  perform set_config('app.in_rpc', 'on', true);

  if v_dest_id is null then
    insert into public.items (location_id, name, barcode, quantity, unit, unit_value, weight, weight_unit,
                              storage_code, vendor_id, notes, image_path)
    values (p_to_location_id, v_src.name, v_src.barcode, p_quantity, v_src.unit, v_src.unit_value, v_src.weight,
            v_src.weight_unit, v_src.storage_code, v_src.vendor_id, v_src.notes, v_src.image_path)
    returning id into v_dest_id;

    insert into public.item_tags (item_id, tag_id)
    select v_dest_id, tag_id from public.item_tags where item_id = v_src.id;
  else
    update public.items set quantity = quantity + p_quantity where id = v_dest_id;
  end if;

  update public.items set quantity = quantity - p_quantity where id = v_src.id;

  perform set_config('app.in_rpc', 'off', true);

  insert into public.inventory_movements (item_id, item_name, type, quantity, unit, from_location_id, to_location_id, reason)
  values
    (v_src.id, v_src.name, 'transfer_out', p_quantity, v_src.unit, v_src.location_id, p_to_location_id, nullif(trim(p_reason), '')),
    (v_dest_id, v_src.name, 'transfer_in', p_quantity, v_src.unit, v_src.location_id, p_to_location_id, nullif(trim(p_reason), ''));

  return v_dest_id;
end;
$$;

-- Functions are callable by signed-in users only
revoke execute on function public.remove_quantity(uuid, numeric, text) from public, anon;
revoke execute on function public.transfer_item(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.remove_quantity(uuid, numeric, text) to authenticated;
grant execute on function public.transfer_item(uuid, uuid, numeric, text) to authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_email_change() from public, anon, authenticated;
revoke execute on function public.protect_last_admin() from public, anon, authenticated;
revoke execute on function public.log_item_changes() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.locations enable row level security;
alter table public.profiles enable row level security;
alter table public.units enable row level security;
alter table public.vendors enable row level security;
alter table public.tags enable row level security;
alter table public.items enable row level security;
alter table public.item_tags enable row level security;
alter table public.inventory_movements enable row level security;

-- locations: everyone sees the locations they belong to; admins see and manage all.
-- Managers also see all location names so they can pick a transfer destination.
create policy "locations: read" on public.locations for select to authenticated
  using (public.is_manager_or_admin() or public.can_view_location(id));
create policy "locations: admin insert" on public.locations for insert to authenticated
  with check (public.is_admin());
create policy "locations: admin update" on public.locations for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "locations: admin delete" on public.locations for delete to authenticated
  using (public.is_admin());

-- profiles: own profile; managers see their location's users; admins see and edit all
create policy "profiles: read" on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or public.is_admin()
    or (public.current_app_role() = 'location_manager' and location_id = public.current_location_id())
  );
create policy "profiles: admin update" on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- units: read for active users, admin manages
create policy "units: read" on public.units for select to authenticated
  using (public.current_app_role() is not null);
create policy "units: admin insert" on public.units for insert to authenticated
  with check (public.is_admin());
create policy "units: admin update" on public.units for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "units: admin delete" on public.units for delete to authenticated
  using (public.is_admin());

-- vendors ("received from"): read for active users, managers add, admins edit/delete
create policy "vendors: read" on public.vendors for select to authenticated
  using (public.current_app_role() is not null);
create policy "vendors: manager insert" on public.vendors for insert to authenticated
  with check (public.is_manager_or_admin());
create policy "vendors: admin update" on public.vendors for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "vendors: admin delete" on public.vendors for delete to authenticated
  using (public.is_admin());

-- tags: same as vendors
create policy "tags: read" on public.tags for select to authenticated
  using (public.current_app_role() is not null);
create policy "tags: manager insert" on public.tags for insert to authenticated
  with check (public.is_manager_or_admin());
create policy "tags: admin update" on public.tags for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "tags: admin delete" on public.tags for delete to authenticated
  using (public.is_admin());

-- items: visible at your location; managed by that location's manager or an admin
create policy "items: read" on public.items for select to authenticated
  using (public.can_view_location(location_id));
create policy "items: manager insert" on public.items for insert to authenticated
  with check (public.can_manage_location(location_id));
create policy "items: manager update" on public.items for update to authenticated
  using (public.can_manage_location(location_id)) with check (public.can_manage_location(location_id));
create policy "items: manager delete" on public.items for delete to authenticated
  using (public.can_manage_location(location_id));

-- item_tags follow the item
create policy "item_tags: read" on public.item_tags for select to authenticated
  using (exists (select 1 from public.items i where i.id = item_id and public.can_view_location(i.location_id)));
create policy "item_tags: manager insert" on public.item_tags for insert to authenticated
  with check (exists (select 1 from public.items i where i.id = item_id and public.can_manage_location(i.location_id)));
create policy "item_tags: manager delete" on public.item_tags for delete to authenticated
  using (exists (select 1 from public.items i where i.id = item_id and public.can_manage_location(i.location_id)));

-- movements: read-only history; written only by triggers and RPCs
create policy "movements: read" on public.inventory_movements for select to authenticated
  using (public.can_view_location(from_location_id) or public.can_view_location(to_location_id));

-- ---------------------------------------------------------------------------
-- Storage: private bucket for item photos
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-images', 'item-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create policy "item images: read" on storage.objects for select to authenticated
  using (
    bucket_id = 'item-images'
    and (
      public.is_admin()
      or owner_id = (select auth.uid())::text
      or exists (
        select 1 from public.items i
        where i.image_path = storage.objects.name and public.can_view_location(i.location_id)
      )
    )
  );
create policy "item images: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'item-images' and public.is_manager_or_admin());
create policy "item images: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'item-images' and (public.is_admin() or owner_id = (select auth.uid())::text));
