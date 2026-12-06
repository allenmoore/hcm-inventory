-- New role between admin and location manager. Added on its own: Postgres can't use a new enum
-- value in the same transaction that adds it.
alter type public.app_role add value if not exists 'region_manager' before 'location_manager';
