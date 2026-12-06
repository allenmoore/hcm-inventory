-- New history entry type for deleted items. Added on its own: Postgres can't use a new enum
-- value in the same transaction that adds it.
alter type public.movement_type add value if not exists 'deleted';
