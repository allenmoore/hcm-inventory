-- Only admins and region managers (within their region) can delete inventory items.
-- Location managers keep add, edit and transfer.

create function public.can_delete_item_at(loc uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case public.current_app_role()
    when 'admin' then true
    when 'region_manager' then public.location_is_within(loc, public.current_location_id())
    else false
  end;
$$;
revoke execute on function public.can_delete_item_at(uuid) from public, anon;
grant execute on function public.can_delete_item_at(uuid) to authenticated;

drop policy "items: manager delete" on public.items;
create policy "items: admin or region manager delete" on public.items for delete to authenticated
  using (public.can_delete_item_at(location_id));

-- Record deletions in the history, with whatever quantity was still on hand
create function public.log_item_delete()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.inventory_movements (item_id, item_name, type, quantity, unit, from_location_id, reason)
  values (old.id, old.name, 'deleted', old.quantity, old.unit, old.location_id, 'Item deleted');
  return old;
end;
$$;
revoke execute on function public.log_item_delete() from public, anon, authenticated;

create trigger items_log_delete
  before delete on public.items
  for each row execute function public.log_item_delete();
