-- Admin CSV import: add many items in one transaction.
-- The browser checks the file and sends rows that already use location ids, unit codes and storage codes.
-- Vendors are matched by name at the item's location or the nearest location above it, else created at the
-- item's location. Tags are matched by name, else created. Rows whose item name already exists at that
-- location are skipped (their slot in the result is null). Returns the new item ids in row order.
create function public.import_items(p_rows jsonb)
returns uuid[]
language plpgsql security definer set search_path = ''
as $$
declare
  r jsonb;
  v_ids uuid[] := '{}';
  v_item_id uuid;
  v_loc uuid;
  v_name text;
  v_vendor_name text;
  v_vendor_id uuid;
  v_tag text;
  v_tag_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Only admins can import inventory';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Rows must be a list';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'Import at most 1,000 rows at a time';
  end if;

  -- Log one "received" movement per item ourselves, with an import reason
  perform set_config('app.in_rpc', 'on', true);

  for r in select value from jsonb_array_elements(p_rows) loop
    v_loc := (r->>'location_id')::uuid;
    v_name := btrim(r->>'name');
    if not exists (select 1 from public.locations where id = v_loc) then
      raise exception 'Location not found for "%"', v_name;
    end if;

    if exists (select 1 from public.items where location_id = v_loc and lower(name) = lower(v_name)) then
      v_ids := v_ids || null::uuid;
      continue;
    end if;

    -- Vendor: this location first, then each location above it
    v_vendor_id := null;
    v_vendor_name := nullif(btrim(coalesce(r->>'vendor_name', '')), '');
    if v_vendor_name is not null then
      with recursive up (id, parent_id, depth) as (
        select l.id, l.parent_id, 0 from public.locations l where l.id = v_loc
        union all
        select l.id, l.parent_id, up.depth + 1 from public.locations l join up on l.id = up.parent_id
        where up.depth < 50
      )
      select v.id into v_vendor_id
      from public.vendors v join up on up.id = v.location_id
      where lower(v.name) = lower(v_vendor_name)
      order by up.depth
      limit 1;

      if v_vendor_id is null then
        insert into public.vendors (name, location_id) values (v_vendor_name, v_loc)
        returning id into v_vendor_id;
      end if;
    end if;

    insert into public.items (location_id, name, barcode, quantity, unit, unit_value, weight, weight_unit,
                              storage_code, vendor_id, notes)
    values (
      v_loc,
      v_name,
      nullif(btrim(coalesce(r->>'barcode', '')), ''),
      (r->>'quantity')::numeric,
      r->>'unit',
      coalesce((r->>'unit_value')::numeric, 0),
      (r->>'weight')::numeric,
      nullif(r->>'weight_unit', ''),
      (r->>'storage_code')::public.storage_code,
      v_vendor_id,
      nullif(btrim(coalesce(r->>'notes', '')), '')
    )
    returning id into v_item_id;

    for v_tag in
      select distinct btrim(t) from jsonb_array_elements_text(coalesce(r->'tags', '[]'::jsonb)) t
      where btrim(t) <> ''
    loop
      select id into v_tag_id from public.tags where lower(name) = lower(v_tag);
      if v_tag_id is null then
        insert into public.tags (name) values (v_tag) returning id into v_tag_id;
      end if;
      insert into public.item_tags (item_id, tag_id) values (v_item_id, v_tag_id) on conflict do nothing;
    end loop;

    if (r->>'quantity')::numeric > 0 then
      insert into public.inventory_movements (item_id, item_name, type, quantity, unit, to_location_id, reason)
      values (v_item_id, v_name, 'received', (r->>'quantity')::numeric, r->>'unit', v_loc, 'Imported from CSV');
    end if;

    v_ids := v_ids || v_item_id;
  end loop;

  return v_ids;
end;
$$;

revoke execute on function public.import_items(jsonb) from public, anon;
grant execute on function public.import_items(jsonb) to authenticated;
