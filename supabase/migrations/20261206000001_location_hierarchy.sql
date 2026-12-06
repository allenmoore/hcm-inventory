-- Location hierarchy: a location can sit under a parent location (any depth).
-- Users assigned to a location can see (and managers manage) that location and everything below it.

alter table public.locations
  add column parent_id uuid references public.locations (id) on delete restrict;

alter table public.locations
  add constraint locations_not_own_parent check (parent_id is null or parent_id <> id);

create index locations_parent_idx on public.locations (parent_id);

-- True when `loc` is `ancestor_id` itself or anywhere below it
create function public.location_is_within(loc uuid, ancestor_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  with recursive up (id, parent_id, depth) as (
    select l.id, l.parent_id, 0 from public.locations l where l.id = loc
    union all
    select l.id, l.parent_id, up.depth + 1
    from public.locations l
    join up on l.id = up.parent_id
    where up.depth < 50
  )
  select loc is not null
     and ancestor_id is not null
     and exists (select 1 from up where up.id = ancestor_id);
$$;

revoke execute on function public.location_is_within(uuid, uuid) from public, anon;
grant execute on function public.location_is_within(uuid, uuid) to authenticated;

-- No cycles: a location can't be placed under itself or one of its own sub-locations
create function public.prevent_location_cycle()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.parent_id is not null and public.location_is_within(new.parent_id, new.id) then
    raise exception 'A location can''t be placed under itself or one of its own sub-locations';
  end if;
  return new;
end;
$$;

revoke execute on function public.prevent_location_cycle() from public, anon, authenticated;

create trigger locations_prevent_cycle
  before insert or update of parent_id on public.locations
  for each row execute function public.prevent_location_cycle();

-- Access now covers the assigned location and everything below it
create or replace function public.can_view_location(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin()
      or public.location_is_within(loc, public.current_location_id());
$$;

create or replace function public.can_manage_location(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin()
      or (public.current_app_role() = 'location_manager'
          and public.location_is_within(loc, public.current_location_id()));
$$;

-- Managers see the users assigned anywhere in their part of the hierarchy
drop policy "profiles: read" on public.profiles;
create policy "profiles: read" on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or public.is_admin()
    or (public.current_app_role() = 'location_manager'
        and public.location_is_within(location_id, public.current_location_id()))
  );
