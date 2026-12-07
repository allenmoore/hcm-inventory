-- Split the free-text location address into standard fields.
-- country is an ISO 3166-1 alpha-2 code (US by default). For US addresses, state is a
-- two-letter state code (50 states plus DC); elsewhere it's free text (province, region…).

alter table public.locations
  add column address_line1 text check (length(address_line1) <= 200),
  add column address_line2 text check (length(address_line2) <= 200),
  add column city text check (length(city) <= 100),
  add column state text check (length(state) <= 100),
  add column postal_code text check (length(postal_code) <= 20),
  add column country text not null default 'US' check (country ~ '^[A-Z]{2}$');

alter table public.locations add constraint locations_us_state_check check (
  country <> 'US' or state is null or state in (
    'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME',
    'MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI',
    'SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'));

-- Move existing addresses across. "street, city, ST 12345" splits cleanly; anything else
-- goes into address line 1 to be tidied by hand.
update public.locations set
  address_line1 = trim(m[1]), city = trim(m[2]), state = upper(m[3]), postal_code = m[4]
from (select id, regexp_match(address, '^\s*(.+),\s*([^,]+),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)\s*$') as m
      from public.locations where address is not null) p
where p.id = locations.id and p.m is not null and upper(p.m[3]) in (
    'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME',
    'MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI',
    'SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY');
update public.locations set address_line1 = left(regexp_replace(trim(address), '\s*\n\s*', ', ', 'g'), 200)
where address is not null and trim(address) <> '' and address_line1 is null;

alter table public.locations drop column address;
