import { useState } from "react";
import { Alert } from "../components/Alert";
import { Modal } from "../components/Modal";
import { useApp } from "../lib/auth";
import { descendantIds, hasChildren, locationPath, locationTree, treeLabel } from "../lib/locations";
import { errorMessage, supabase } from "../lib/supabase";
import type { Location } from "../lib/types";

export function Locations() {
  const { locations, reloadLookups } = useApp();
  const [editing, setEditing] = useState<Location | { parentId: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = async (l: Location) => {
    if (hasChildren(l.id, locations)) {
      return setError(`${l.name} has locations under it. Move or delete those first.`);
    }
    if (!confirm(`Delete ${l.name}? This only works if it has no items.`)) return;
    setError(null);
    const { error } = await supabase.from("locations").delete().eq("id", l.id);
    if (error) {
      return setError(
        error.code === "23503" ? `${l.name} still has items. Transfer or delete them first.` : errorMessage(error),
      );
    }
    reloadLookups();
  };

  return (
    <>
      <div className="page-head">
        <h1>Locations</h1>
        <button onClick={() => setEditing({ parentId: null })}>Add location</button>
      </div>
      <Alert>{error}</Alert>
      {locations.length === 0 && (
        <Alert kind="info">Start by adding your primary storage location. Inventory is moved from it to other locations.</Alert>
      )}
      <p className="muted">
        Locations can sit under other locations. Region managers and staff assigned to a location also see every location under it; location managers see only their own location.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Name</th><th className="hide-mobile">Address</th><th className="hide-mobile">Sub-locations</th><th aria-label="Actions"></th></tr>
          </thead>
          <tbody>
            {locationTree(locations).map(({ location: l, depth }) => (
              <tr key={l.id}>
                <td style={{ paddingLeft: 12 + depth * 24 }}>
                  {depth > 0 && <span className="muted" aria-hidden="true">└ </span>}
                  <strong style={{ color: "#000" }}>{l.name}</strong>
                  {l.is_primary && <span className="badge" style={{ marginLeft: 8 }}>Primary storage</span>}
                </td>
                <td className="hide-mobile" style={{ whiteSpace: "pre-line" }}>{l.address}</td>
                <td className="hide-mobile">
                  {hasChildren(l.id, locations) ? `${locations.filter((c) => c.parent_id === l.id).length} under it` : ""}
                </td>
                <td className="right">
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button className="btn-secondary btn-sm" onClick={() => setEditing({ parentId: l.id })}>Add under</button>
                    <button className="btn-secondary btn-sm" onClick={() => setEditing(l)}>Edit</button>
                    <button className="btn-secondary btn-sm" onClick={() => remove(l)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <LocationDialog
          location={"id" in editing ? editing : undefined}
          defaultParentId={"id" in editing ? editing.parent_id : editing.parentId}
          isFirst={locations.length === 0}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setError(null);
            reloadLookups();
          }}
        />
      )}
    </>
  );
}

function LocationDialog({
  location,
  defaultParentId,
  isFirst,
  onClose,
  onSaved,
}: {
  location?: Location;
  defaultParentId: string | null;
  isFirst: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { locations } = useApp();
  const [name, setName] = useState(location?.name ?? "");
  const [address, setAddress] = useState(location?.address ?? "");
  const [parentId, setParentId] = useState(defaultParentId ?? "");
  const [primary, setPrimary] = useState(location?.is_primary ?? isFirst);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A location can't go under itself or anything below it
  const excluded = new Set(location ? descendantIds(location.id, locations) : []);
  const parentOptions = locationTree(locations).filter((r) => !excluded.has(r.location.id));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Only one primary location: clear the old one first
      if (primary && !location?.is_primary) {
        const { error } = await supabase.from("locations").update({ is_primary: false }).eq("is_primary", true);
        if (error) throw error;
      }
      const record = { name: name.trim(), address: address.trim() || null, is_primary: primary, parent_id: parentId || null };
      const { error } = location
        ? await supabase.from("locations").update(record).eq("id", location.id)
        : await supabase.from("locations").insert(record);
      if (error) throw error;
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={location ? "Edit location" : "Add location"} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="field"><label htmlFor="l-name">Location name</label><input id="l-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required /></div>
        <div className="field">
          <label htmlFor="l-parent">Located under</label>
          <select id="l-parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">— Top level —</option>
            {parentOptions.map((r) => <option key={r.location.id} value={r.location.id}>{treeLabel(r)}</option>)}
          </select>
          {parentId && <div className="hint">{locationPath(parentId, locations)} › {name || "this location"}</div>}
        </div>
        <div className="field">
          <label htmlFor="l-addr">Address <span className="hint">(printed on inventory reports)</span></label>
          <textarea id="l-addr" rows={3} placeholder={"Street\nCity, State ZIP"} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <label className="row" style={{ fontWeight: "normal", color: "var(--gray)" }}>
          <input type="checkbox" checked={primary} onChange={(e) => setPrimary(e.target.checked)} /> This is the primary storage location
        </label>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy}>Save location</button>
        </div>
      </form>
    </Modal>
  );
}
