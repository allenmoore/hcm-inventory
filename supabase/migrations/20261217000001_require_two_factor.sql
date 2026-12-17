-- Two-factor sign-in (authenticator app) is required for everyone.
-- A session only counts once its second step is done: Supabase marks the token aal2.
-- With only a password (aal1), every table, photo and RPC refuses access.

create function public.two_factor_done()
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2';
$$;
revoke execute on function public.two_factor_done() from public, anon;
grant execute on function public.two_factor_done() to authenticated;

-- The role and location helpers behind every policy and RPC answer "no one" until two-factor is done
create or replace function public.current_app_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.active and public.two_factor_done();
$$;

create or replace function public.current_location_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select p.location_id from public.profiles p where p.id = auth.uid() and p.active and public.two_factor_done();
$$;

-- And a blanket rule on every table, on top of the existing policies (restrictive: both must pass)
do $$
declare t text;
begin
  foreach t in array array['feed_keys', 'inventory_movements', 'item_tags', 'items', 'locations', 'product_lookups',
                           'profiles', 'tags', 'units', 'vendors'] loop
    execute format(
      'create policy "require two-factor" on public.%I as restrictive for all to authenticated
         using (public.two_factor_done()) with check (public.two_factor_done())', t);
  end loop;
end;
$$;

create policy "item images: require two-factor" on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'item-images' or public.two_factor_done())
  with check (bucket_id <> 'item-images' or public.two_factor_done());

-- Admins: who has set up two-factor (for the Users page)
create function public.two_factor_status()
returns table (user_id uuid, enabled boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified')
  from public.profiles p
  where public.is_admin();
$$;
revoke execute on function public.two_factor_status() from public, anon;
grant execute on function public.two_factor_status() to authenticated;
