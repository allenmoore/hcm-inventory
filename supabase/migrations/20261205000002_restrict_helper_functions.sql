-- Permission helpers are only needed by signed-in users (RLS policies target `authenticated`)
revoke execute on function public.current_app_role() from public, anon;
revoke execute on function public.current_location_id() from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_manager_or_admin() from public, anon;
revoke execute on function public.can_view_location(uuid) from public, anon;
revoke execute on function public.can_manage_location(uuid) from public, anon;

grant execute on function public.current_app_role() to authenticated;
grant execute on function public.current_location_id() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_manager_or_admin() to authenticated;
grant execute on function public.can_view_location(uuid) to authenticated;
grant execute on function public.can_manage_location(uuid) to authenticated;
