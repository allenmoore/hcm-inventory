-- Vendors can belong to a location. No location = shared with everyone (admins manage those).
-- Region and location managers add, edit and delete vendors at their location and every location under it.

alter table public.vendors
  add column location_id uuid references public.locations (id) on delete restrict;
create index vendors_location_idx on public.vendors (location_id);

-- Names are unique per location (two centers can each have their own "Walmart")
drop index public.vendors_name_key;
create unique index vendors_name_per_location_key
  on public.vendors (coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

-- Can the current user add, edit or delete vendors at this location?
create function public.can_manage_vendor_location(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case public.current_app_role()
    when 'admin' then true
    when 'region_manager' then public.location_is_within(loc, public.current_location_id())
    when 'location_manager' then public.location_is_within(loc, public.current_location_id())
    else false
  end;
$$;
revoke execute on function public.can_manage_vendor_location(uuid) from public, anon;
grant execute on function public.can_manage_vendor_location(uuid) to authenticated;

-- Can the current user see (and pick) this vendor?
--   shared vendors; vendors at a location they can see; vendors at a location above theirs
--   (a region's vendors serve its centers); vendors they manage
create function public.can_view_vendor_location(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.current_app_role() is not null
     and (loc is null
          or public.can_view_location(loc)
          or public.location_is_within(public.current_location_id(), loc)
          or public.can_manage_vendor_location(loc));
$$;
revoke execute on function public.can_view_vendor_location(uuid) from public, anon;
grant execute on function public.can_view_vendor_location(uuid) to authenticated;

drop policy "vendors: read" on public.vendors;
drop policy "vendors: manager insert" on public.vendors;
drop policy "vendors: admin update" on public.vendors;
drop policy "vendors: admin delete" on public.vendors;

create policy "vendors: read" on public.vendors for select to authenticated
  using (public.can_view_vendor_location(location_id));
create policy "vendors: insert" on public.vendors for insert to authenticated
  with check (public.is_admin() or (location_id is not null and public.can_manage_vendor_location(location_id)));
create policy "vendors: update" on public.vendors for update to authenticated
  using (public.is_admin() or (location_id is not null and public.can_manage_vendor_location(location_id)))
  with check (public.is_admin() or (location_id is not null and public.can_manage_vendor_location(location_id)));
create policy "vendors: delete" on public.vendors for delete to authenticated
  using (public.is_admin() or (location_id is not null and public.can_manage_vendor_location(location_id)));
