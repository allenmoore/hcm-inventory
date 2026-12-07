import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Alert } from "../components/Alert";
import { ItemImage } from "../components/ItemImage";
import { RemoveQuantityDialog } from "../components/ItemDialogs";
import { StorageBadge } from "../components/StorageBadge";
import { useApp, useLocationPath } from "../lib/auth";
import { descendantIds, hasChildren, locationPath } from "../lib/locations";
import { formatMoney, formatQty } from "../lib/format";
import { errorMessage, supabase } from "../lib/supabase";
import { ITEM_SELECT, STORAGE_LABELS, type Item, type StorageCode } from "../lib/types";
import { AddItemIcon, RemoveQtyIcon, ScanIcon } from "../components/icons";

export function Inventory() {
  const { locationId, canManage, units, tags, viewableLocations } = useApp();
  const locationName = useLocationPath(locationId);
  const hasSubs = locationId ? hasChildren(locationId, viewableLocations) : false;
  const [includeSubs, setIncludeSubs] = useState(true);
  const showSubs = hasSubs && includeSubs;
  const scopeKey = locationId ? (showSubs ? descendantIds(locationId, viewableLocations) : [locationId]).join(",") : "";
  const navigate = useNavigate();
  const notice = (useLocation().state as { notice?: string } | null)?.notice ?? null;
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [storage, setStorage] = useState<StorageCode | "">("");
  const [tagId, setTagId] = useState("");
  const [hideEmpty, setHideEmpty] = useState(true);
  const [removing, setRemoving] = useState<Item | null>(null);

  const load = useCallback(async () => {
    if (!scopeKey) return;
    setLoading(true);
    const { data, error } = await supabase.from("items").select(ITEM_SELECT).in("location_id", scopeKey.split(",")).order("name");
    setLoading(false);
    if (error) return setError(errorMessage(error));
    setItems((data as Item[]) ?? []);
  }, [scopeKey]);

  useEffect(() => {
    load();
  }, [load]);

  const unitLabel = (code: string) => units.find((u) => u.code === code)?.label ?? code;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        (!hideEmpty || Number(i.quantity) > 0) &&
        (!storage || i.storage_code === storage) &&
        (!tagId || i.item_tags?.some((t) => t.tag.id === tagId)) &&
        (!q ||
          i.name.toLowerCase().includes(q) ||
          i.barcode?.toLowerCase().includes(q) ||
          i.notes?.toLowerCase().includes(q) ||
          i.vendor?.name.toLowerCase().includes(q)),
    );
  }, [items, search, storage, tagId, hideEmpty]);

  const totalValue = filtered.reduce((s, i) => s + Number(i.total_value), 0);

  if (!locationId) {
    return (
      <div className="card">
        <h1>Welcome</h1>
        <p>Your account isn't assigned to a location yet. Ask an administrator to assign you to one.</p>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <h1>{locationName} inventory</h1>
        <Link to="/scan" className="btn btn-secondary"><ScanIcon />Scan barcode</Link>
        {canManage && <Link to="/items/new" className="btn"><AddItemIcon />Add item</Link>}
      </div>
      <Alert>{error}</Alert>
      <Alert kind="success">{notice}</Alert>

      <div className="stats">
        <div className="stat"><div className="label">Items shown</div><div className="value">{filtered.length}</div></div>
        <div className="stat"><div className="label">Total value</div><div className="value">{formatMoney(totalValue)}</div></div>
      </div>

      <div className="card filters">
        <div className="grid grid-3">
          <div className="field">
            <label htmlFor="search">Search</label>
            <input id="search" type="search" placeholder="Name, barcode, vendor or notes" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="storage">Storage</label>
            <select id="storage" value={storage} onChange={(e) => setStorage(e.target.value as StorageCode | "")}>
              <option value="">All</option>
              {Object.entries(STORAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="tag">Tag</label>
            <select id="tag" value={tagId} onChange={(e) => setTagId(e.target.value)}>
              <option value="">All</option>
              {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        </div>
        <label className="row" style={{ marginTop: 12, fontWeight: "normal", color: "var(--gray)" }}>
          <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} /> Hide items with zero on hand
        </label>
        {hasSubs && (
          <label className="row" style={{ marginTop: 8, fontWeight: "normal", color: "var(--gray)" }}>
            <input type="checkbox" checked={includeSubs} onChange={(e) => setIncludeSubs(e.target.checked)} /> Include locations under {viewableLocations.find((l) => l.id === locationId)?.name}
          </label>
        )}
      </div>

      {loading ? (
        <p>Loading…</p>
      ) : filtered.length === 0 ? (
        <div className="card">
          <p>{items.length === 0 ? "No items at this location yet." : "No items match these filters."}</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th aria-label="Photo"></th>
                <th>Item</th>
                <th className="num">Quantity</th>
                <th className="hide-mobile">Storage</th>
                <th className="hide-mobile">Received from</th>
                <th className="num hide-mobile">Unit value</th>
                <th className="num hide-mobile">Total value</th>
                <th aria-label="Actions"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={i.id} className="clickable" onClick={() => navigate(`/items/${i.id}`)}>
                  <td><ItemImage path={i.image_path} /></td>
                  <td>
                    <strong style={{ color: "#000" }}>{i.name}</strong>
                    {showSubs && <div className="muted">At {locationPath(i.location_id, viewableLocations)}</div>}
                    {i.barcode && <div className="muted">{i.barcode}</div>}
                    {!!i.item_tags?.length && (
                      <div className="tag-list">{i.item_tags.map((t) => <span key={t.tag.id} className="badge">{t.tag.name}</span>)}</div>
                    )}
                  </td>
                  <td className="num">{formatQty(i.quantity)} <span className="muted">{unitLabel(i.unit)}</span></td>
                  <td className="hide-mobile"><StorageBadge code={i.storage_code} /></td>
                  <td className="hide-mobile">{i.vendor?.name ?? ""}</td>
                  <td className="num hide-mobile">{formatMoney(i.unit_value)}</td>
                  <td className="num hide-mobile">{formatMoney(i.total_value)}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <button className="btn-secondary btn-sm icon-mobile" title="Remove quantity" disabled={Number(i.quantity) <= 0} onClick={() => setRemoving(i)}><RemoveQtyIcon /><span className="label">Remove</span></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {removing && (
        <RemoveQuantityDialog
          item={removing}
          onClose={() => setRemoving(null)}
          onDone={() => {
            setRemoving(null);
            load();
          }}
        />
      )}
    </>
  );
}
