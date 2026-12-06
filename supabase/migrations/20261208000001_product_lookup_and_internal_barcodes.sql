-- 1. Cache of product lookups from Open Food Facts and its sister databases.
--    Only the product-lookup edge function (service role) reads or writes it.
create table public.product_lookups (
  barcode text primary key check (barcode ~ '^[0-9]{8,14}$'),
  found boolean not null,
  source text,
  data jsonb,
  fetched_at timestamptz not null default now()
);
alter table public.product_lookups enable row level security;
-- No policies: signed-in users can't read or write the cache directly.
revoke all on public.product_lookups from anon, authenticated;

-- 2. Internal barcodes (SKUs) for items that don't have one, such as donated or repacked goods.
--    Format HCM-000001. Stored in items.barcode, so scanning, transfers and reports work unchanged.
create sequence public.internal_barcode_seq start 1;
revoke all on sequence public.internal_barcode_seq from public, anon, authenticated;

create function public.next_internal_barcode()
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text;
begin
  if not public.is_manager_or_admin() then
    raise exception 'Only managers can create barcodes.' using errcode = '42501';
  end if;
  -- Skip any number someone already typed in by hand
  loop
    v_code := 'HCM-' || lpad(nextval('public.internal_barcode_seq')::text, 6, '0');
    exit when not exists (select 1 from public.items where barcode = v_code);
  end loop;
  return v_code;
end;
$$;
revoke execute on function public.next_internal_barcode() from public, anon;
grant execute on function public.next_internal_barcode() to authenticated;
