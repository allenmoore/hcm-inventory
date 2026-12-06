-- Removing a quantity now requires one of a fixed set of reasons
create or replace function public.remove_quantity(p_item_id uuid, p_quantity numeric, p_reason text default null)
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
  if p_reason is null or p_reason not in ('Consumed', 'Damaged', 'Expired', 'Inventory Count Adjustment') then
    raise exception 'Choose a reason: Consumed, Damaged, Expired or Inventory Count Adjustment';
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
  values (v_item.id, v_item.name, 'removed', p_quantity, v_item.unit, v_item.location_id, p_reason);

  return v_item;
end;
$$;
