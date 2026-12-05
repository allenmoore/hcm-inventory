import { useState } from "react";
import { Alert } from "../components/Alert";
import { Modal } from "../components/Modal";
import { useApp } from "../lib/auth";
import { errorMessage, supabase } from "../lib/supabase";
import type { Location } from "../lib/types";

export function Locations() {
  const { locations, reloadLookups } = useApp();
  const [editing, setEditing] = useState<Location | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = async (l: Location) => {
    if (!confirm(`Delete ${l.name}? This only works if it has no items.`)) return;
    const { error } = await supabase.from("locations").delete().eq("id", l.id);
    if (error) return setError(error.code === "23503" ? "This location still has items. Transfer or delete them first." : errorMessage(error));
    reloadLookups();
  };

  return (
    <>
      <div className="page-head">
        <h1>Locations</h1>
        <button onClick={() => setEditing("new")}>Add location</button>
      </div>
      <Alert>{error}</Alert>
      {locations.length === 0 && (
        <Alert kind="info">Start by adding your primary storage location. Inventory is moved from it to other locations.</Alert>
      )}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th className="hide-mobile">Address</th><th>Type</th><th aria-label="Actions"></th></tr></thead>
          <tbody>
            {locations.map((l) => (
              <tr key={l.id}>
                <td><strong style={{ color: "#000" }}>{l.name}</strong></td>
                <td className="hide-mobile">{l.address}</td>
                <td>{l.is_primary ? <span className="badge">Primary storage</span> : "Location"}</td>
                <td className="right">
                  <div className="row" style={{ justifyContent: "flex-end" }}>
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
          location={editing === "new" ? undefined : editing}
          isFirst={locations.length === 0}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reloadLookups();
          }}
        />
      )}
    </>
  );
}

function LocationDialog({ location, isFirst, onClose, onSaved }: { location?: Location; isFirst: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(location?.name ?? "");
  const [address, setAddress] = useState(location?.address ?? "");
  const [primary, setPrimary] = useState(location?.is_primary ?? isFirst);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      const record = { name: name.trim(), address: address.trim() || null, is_primary: primary };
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
        <div className="field"><label htmlFor="l-addr">Address <span className="hint">(optional)</span></label><input id="l-addr" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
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
