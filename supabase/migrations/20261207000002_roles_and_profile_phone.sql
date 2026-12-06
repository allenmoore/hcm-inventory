-- Roles:
--   admin            everything; never assigned to a location
--   region_manager   full inventory control (add, edit, delete, transfer) at their location and everything under it
--   location_manager full inventory control at their own location only (not the locations under it)
--   staff            view their location and everything under it; remove quantities

-- Admins are never tied to a location
update public.profiles set location_id = null where role = 'admin' and location_id is not null;
alter table public.profiles
  add constraint profiles_admin_no_location check (role <> 'admin' or location_id is null);

-- Phone number on the profile
alter table public.profiles
  add column phone text check (phone is null or length(phone) <= 40);

create or replace function public.is_manager_or_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.current_app_role() in ('admin', 'region_manager', 'location_manager'), false);
$$;

create or replace function public.can_view_location(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case public.current_app_role()
    when 'admin' then true
    when 'location_manager' then loc is not null and loc = public.current_location_id()
    when 'region_manager' then public.location_is_within(loc, public.current_location_id())
    when 'staff' then public.location_is_within(loc, public.current_location_id())
    else false
  end;
$$;

create or replace function public.can_manage_location(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case public.current_app_role()
    when 'admin' then true
    when 'location_manager' then loc is not null and loc = public.current_location_id()
    when 'region_manager' then public.location_is_within(loc, public.current_location_id())
    else false
  end;
$$;

-- Managers can see who works in the part of the hierarchy they manage
drop policy "profiles: read" on public.profiles;
create policy "profiles: read" on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or public.is_admin()
    or (public.current_app_role() = 'location_manager' and location_id = public.current_location_id())
    or (public.current_app_role() = 'region_manager'
        and public.location_is_within(location_id, public.current_location_id()))
  );

-- Everyone can update their own name and phone number (and nothing else on their profile)
create function public.update_my_profile(p_full_name text, p_phone text)
returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  if public.current_app_role() is null then
    raise exception 'Not allowed';
  end if;
  if length(trim(coalesce(p_full_name, ''))) > 120 then
    raise exception 'Name is too long';
  end if;
  if length(trim(coalesce(p_phone, ''))) > 40 then
    raise exception 'Phone number is too long';
  end if;

  update public.profiles
  set full_name = nullif(trim(p_full_name), ''),
      phone = nullif(trim(p_phone), '')
  where id = auth.uid()
  returning * into v_profile;

  return v_profile;
end;
$$;

revoke execute on function public.update_my_profile(text, text) from public, anon;
grant execute on function public.update_my_profile(text, text) to authenticated;
