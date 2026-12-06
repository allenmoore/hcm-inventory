-- With a hierarchy, names only need to be unique among siblings
-- (e.g. two centers can each have a "Pantry").
drop index public.locations_name_key;
create unique index locations_name_per_parent_key
  on public.locations (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
