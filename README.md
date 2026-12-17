# Hope Center Inventory

Inventory control for Hope Center Ministries: a phone-friendly web app on Netlify with a Supabase backend.

## Features

- **Sign in** with a unique email address and a strong password (12+ characters with upper and lower case, a number and a symbol). Admins create accounts; there is no public sign-up.
- **Two-factor sign-in (required for everyone)**: after the password, a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, ...). At their first sign-in each person adds the app by scanning a QR code (or, on a phone, with **Add to authenticator app**). The database, photo storage and edge functions refuse any session that hasn't completed the second step, so a stolen password alone gets nothing. The Users page shows who has set it up; **Reset two-factor** removes a lost phone's authenticator so the person sets it up again at their next sign-in.
- **Roles**
  - **Admin**: every location, plus users, locations, vendors and tags. Admins are never assigned to a location.
  - **Region manager**: add, edit, transfer and delete items at their location (for example, a region) and every location under it; manage vendors in their area and add tags. Can't change users.
  - **Location manager**: add, edit and transfer items at their own location only, not the locations under it (deleting items is for admins and region managers); manage vendors at their location and every location under it, and add tags. Can't change users.
  - **Staff**: view inventory at their location and every location under it, and remove quantities.
- **Location-scoped access.** Users only see the inventory their role allows. This is enforced in the database (row-level security), not just in the app.
- **Vendors** ("received from") each belong to a location (required). A location's vendors are offered for items there and at every location under it. Region and location managers add, edit and delete vendors at their location and every location under it.
- **Feeds** (admins): read-only JSON feeds of a location's current inventory for other apps and websites, one revocable key per feed. See [docs/inventory-feed.md](docs/inventory-feed.md).
- **Profiles**: everyone can update their own name and phone number under My account.
- **View as** (admins): preview the app exactly as another user sees it. Nothing can be changed during a preview; the app refuses every write before it's sent.
- **Location hierarchy**: a location can sit under another (for example, a region with centers under it), to any depth. Region managers and staff assigned to a location can see that location and everything under it (and region managers can manage it all); location managers work only at their own location. Inventory and history can include sub-locations, and reports can roll them up with a subtotal per location.
- **Locations**: one primary storage location, plus others. Each has an optional address (address 1 and 2, city, state from a list of US states, ZIP code, and country from a list of every country, United States by default) that's printed on inventory reports. New or changed US addresses are checked against the US Census Bureau's address list (free, no key) when saved: a standardized version is offered to accept or ignore, and an address that isn't found can still be saved. Inventory transfers from one location to another; at the destination it's added to a matching item (same barcode, or same name and unit) or creates a new one.
- **Items** have a quantity, a unit type, a value per item and a total value, weight, storage code (dry, cooler, freezer), a "received from" vendor, tags, notes, a photo taken with the phone camera, and a barcode scanned with the phone camera.
- **Product lookup**: on Add item, a scanned store barcode (UPC/EAN) is looked up in [Open Food Facts](https://world.openfoodfacts.org), then Open Products Facts, Open Beauty Facts and Open Pet Food Facts. When the product is found, the name (with brand), weight and photo are filled in for review; value and vendor are always entered by hand. Answers are cached for 30 days (1 day for "not found"). Data © Open Food Facts contributors, ODbL; photos CC BY-SA.
- **Internal barcodes and labels**: managers can give an item without a barcode an internal code (`HCM-000001`, `HCM-000002`, …) with **Generate** on the item form or **Create barcode** on the item page. **Print labels** on an item (or for a whole location under Reports) makes a PDF of Code 128 labels for an Avery 5160 sheet (30 per page, with "start at label" for partly used sheets) or a 2¼ × 1¼ in label printer. The Scan page reads these labels like any other barcode.
- **Remove quantity** from any item, with a required reason: Consumed, Damaged, Expired or Inventory Count Adjustment.
- **History**: every receipt, removal, transfer and edit is logged.
- **Import** (admins, under Manage): add many items at once from a CSV file, such as an export from Sortly or from Reports → Export CSV. Every row is checked first (location, unit, storage, numbers, photo link) and shown with its problems; rows with problems are left out. Items already at a location (same name) are left alone, so importing a file twice doesn't double up. New vendors and tags are created. Photos are copied from an Image URL column: each link is downloaded once, resized, and every item gets its own copy. See [docs/import.csv](docs/import.csv) for an example file.
- **Reports**: a PDF inventory report for a location, with the Hope Center Ministries logo, and a CSV export of the same inventory for Excel or Google Sheets.

## Stack

- React + TypeScript + Vite (`src/`)
- Supabase: Postgres, Auth, Storage, Edge Functions (`supabase/`)
- Netlify hosting (`netlify.toml`)
- Icons: `lucide-react` (ISC), mapped to actions in `src/components/icons.ts` so each action always uses the same icon.
- Barcode scanning: `@zxing/browser`. Barcode labels: `jsbarcode`. PDF: `jspdf` + `jspdf-autotable`.

## Local development

```bash
cp .env.example .env
npm install
npm run dev
```

The camera needs HTTPS (or `localhost`). To test scanning on a phone, use the Netlify deploy preview.

## Supabase

- Project: `hcm-inventory` (ref `jjebfxncbefilmpcpjsh`, us-east-1)
- `supabase/migrations/`: schema, row-level security policies, the `remove_quantity` and `transfer_item` functions, and the private `item-images` storage bucket
- `supabase/functions/inventory-feed/`: the JSON feed (checks its own feed keys, so it's deployed without Supabase's sign-in check)
- `supabase/functions/product-lookup/`: barcode lookup in Open Food Facts and its sister databases, with a cache table (`product_lookups`) only the function can read; also passes the product photo through so the app can attach it
- `supabase/functions/import-photo/`: admin-only download of a photo from a link in an import file (public https links only, JPEG, PNG, WebP or GIF up to 15 MB), so the browser can resize and save it
- `supabase/functions/address-check/`: admin-only check of a US address against the US Census Bureau geocoder, returning its standardized form
- `supabase/functions/admin-users/`: admin-only user creation, password resets and deactivation (uses the service role key, which never leaves Supabase)

### One-time dashboard settings

These can't be set from code. In the Supabase dashboard:

1. **Authentication → Sign In / Providers → Email**: turn off **Allow new users to sign up**. Set the minimum password length to 12, and require lowercase, uppercase, digits and symbols.
2. **Authentication → URL Configuration**: set the **Site URL** to the Netlify URL, and add `https://<your-site>/reset-password` to the redirect URLs.
3. **Authentication → SMTP**: for password reset emails beyond Supabase's small built-in limit, add your own SMTP server.

### First admin

1. In the dashboard, open **Authentication → Users → Add user**, enter your email and a strong password, and tick "Auto confirm".
2. Promote that account in the SQL editor:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.org';
   ```
3. Sign in, add the primary storage location under **Locations**, then add other users under **Users**.

### If the only admin loses their phone

Another admin can use **Reset two-factor** on the Users page. If there is no other admin, in the Supabase dashboard open **Authentication → Users**, select the account and remove its MFA factor (or run `delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'you@example.org');` in the SQL editor). The next sign-in asks to set it up again. Having two admins avoids this.

## Brand

Colors, typefaces and logos follow the HCM Brand Guidelines (March 2023): `src/brand.ts`, `src/styles.css` and `public/brand/`. Gotham is used where it's installed; otherwise the approved secondary faces, Helvetica Neue and Arial.
