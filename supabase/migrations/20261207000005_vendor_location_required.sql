-- Every vendor belongs to a location (no more shared vendors)
alter table public.vendors alter column location_id set not null;
