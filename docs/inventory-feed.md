# Inventory feed (JSON)

A read-only, live feed of one location's current inventory, for another app or website.
Admins create feeds and their keys in the app under **Manage → Feeds**.

## Request

```
GET https://jjebfxncbefilmpcpjsh.supabase.co/functions/v1/inventory-feed
Authorization: Bearer hcm_feed_…
```

`X-Feed-Key: hcm_feed_…` also works in place of the `Authorization` header.

- **Keep the key on a server.** Anyone who has it can read the feed. Don't put it in a web page's JavaScript or in a URL.
- Each key covers one location, and optionally every location under it. This is set when the feed is created and can't be changed.
- Data is live on every request (`Cache-Control: no-store`).
- Limit: 60 requests a minute per key. Over the limit you get `429` with a `Retry-After` header (seconds).

## Response `200`

`address` is `null` when the location has no address on file. `state` is a two-letter code for US addresses (free text elsewhere), `country` is an ISO 3166-1 alpha-2 code, and `lines` is the address formatted for display (the country is included only outside the United States).

```json
{
  "feed": {
    "version": 1,
    "name": "Dunn website",
    "generated_at": "2026-12-07T15:04:05.000Z",
    "location": { "id": "…", "name": "Dunn, NC", "path": "South East Coastal Region > Dunn, NC", "parent_id": "…", "address": { "line1": "11142 NC 55 E", "line2": null, "city": "Dunn", "state": "NC", "postal_code": "28334", "country": "US", "country_name": "United States", "lines": ["11142 NC 55 E", "Dunn, NC 28334"] }, "is_primary": false },
    "includes_sub_locations": false,
    "locations": [ { "id": "…", "name": "Dunn, NC", "path": "…", "parent_id": "…", "address": { "line1": "11142 NC 55 E", "line2": null, "city": "Dunn", "state": "NC", "postal_code": "28334", "country": "US", "country_name": "United States", "lines": ["11142 NC 55 E", "Dunn, NC 28334"] }, "is_primary": false } ]
  },
  "summary": { "item_count": 1, "items_in_stock": 1, "total_value": 12.5, "currency": "USD" },
  "items": [
    {
      "id": "…",
      "name": "Rice",
      "barcode": "0041234567890",
      "location": { "id": "…", "name": "Dunn, NC", "path": "South East Coastal Region > Dunn, NC", "parent_id": "…", "address": { "line1": "11142 NC 55 E", "line2": null, "city": "Dunn", "state": "NC", "postal_code": "28334", "country": "US", "country_name": "United States", "lines": ["11142 NC 55 E", "Dunn, NC 28334"] }, "is_primary": false },
      "quantity": 10,
      "unit": { "code": "lb", "label": "Pounds (lb)" },
      "unit_value": 1.25,
      "total_value": 12.5,
      "currency": "USD",
      "weight": 1,
      "weight_unit": "lb",
      "storage": { "code": "dry", "label": "Dry" },
      "received_from": { "id": "…", "name": "Food Bank", "contact_name": "Pat Lee", "phone": "910-555-0101", "email": null, "notes": null },
      "tags": [ { "id": "…", "name": "canned" } ],
      "notes": "Top shelf",
      "photo": { "url": "https://…/object/sign/item-images/…", "expires_at": "2026-12-07T16:04:05.000Z" },
      "created_at": "2026-12-06T23:33:29.897774+00:00",
      "updated_at": "2026-12-06T23:33:29.897774+00:00"
    }
  ]
}
```

- Items are sorted by name and include items with zero on hand (`items_in_stock` counts those above zero).
- `received_from`, `photo`, `barcode`, `weight`, `weight_unit` and `notes` can be `null`.
- `photo.url` is a temporary link that works for one hour. Fetch the feed again for a fresh one rather than storing the link.
- `storage.code` is one of `dry`, `cooler`, `freezer`.
- Fields may be added in later versions; existing fields won't be renamed or removed without a change to `feed.version`.

## Errors

Errors return JSON: `{ "error": { "code": "…", "message": "…" } }`

| Status | `code` | Meaning |
|---|---|---|
| 401 | `missing_key` | No key sent |
| 401 | `invalid_key` | Key not recognised |
| 401 | `revoked_key` | Key was revoked by an admin |
| 404 | `location_not_found` | The feed's location was deleted |
| 405 | `method_not_allowed` | Use `GET` |
| 429 | `rate_limited` | Over 60 requests a minute; see `Retry-After` |
| 500 | `server_error` | Try again shortly |

## Example

```js
const res = await fetch("https://jjebfxncbefilmpcpjsh.supabase.co/functions/v1/inventory-feed", {
  headers: { Authorization: `Bearer ${process.env.HCM_FEED_KEY}` },
});
if (!res.ok) throw new Error((await res.json()).error.message);
const { feed, summary, items } = await res.json();
```
