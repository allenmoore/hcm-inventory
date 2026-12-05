import { useState } from "react";
import { Alert } from "../components/Alert";
import { useApp } from "../lib/auth";
import { errorMessage, supabase } from "../lib/supabase";
import type { Vendor } from "../lib/types";
import { VendorDialog } from "./ItemForm";

export function Vendors() {
  const { vendors, tags, isAdmin, reloadLookups } = useApp();
  const [editing, setEditing] = useState<Vendor | "new" | null>(null);
  const [newTag, setNewTag] = useState("");
  const [error, setError] = useState<string | null>(null);

  const removeVendor = async (v: Vendor) => {
    if (!confirm(`Delete ${v.name}? Items received from them will show no vendor.`)) return;
    const { error } = await supabase.from("vendors").delete().eq("id", v.id);
    if (error) return setError(errorMessage(error));
    reloadLookups();
  };

  const addTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTag.trim()) return;
    const { error } = await supabase.from("tags").insert({ name: newTag.trim() });
    if (error) return setError(errorMessage(error));
    setNewTag("");
    reloadLookups();
  };

  const removeTag = async (id: string, name: string) => {
    if (!confirm(`Delete the tag "${name}"? It's removed from every item.`)) return;
    const { error } = await supabase.from("tags").delete().eq("id", id);
    if (error) return setError(errorMessage(error));
    reloadLookups();
  };

  return (
    <>
      <div className="page-head">
        <h1>Vendors & tags</h1>
        <button onClick={() => setEditing("new")}>Add vendor</button>
      </div>
      <Alert>{error}</Alert>

      <h2>Received from (vendors)</h2>
      <div className="table-wrap" style={{ marginBottom: 24 }}>
        <table>
          <thead><tr><th>Name</th><th className="hide-mobile">Contact</th><th className="hide-mobile">Phone</th><th className="hide-mobile">Email</th>{isAdmin && <th aria-label="Actions"></th>}</tr></thead>
          <tbody>
            {vendors.length === 0 && <tr><td colSpan={5} className="muted">No vendors yet.</td></tr>}
            {vendors.map((v) => (
              <tr key={v.id}>
                <td><strong style={{ color: "#000" }}>{v.name}</strong>{v.notes && <div className="muted">{v.notes}</div>}</td>
                <td className="hide-mobile">{v.contact_name}</td>
                <td className="hide-mobile">{v.phone}</td>
                <td className="hide-mobile">{v.email}</td>
                {isAdmin && (
                  <td className="right">
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                      <button className="btn-secondary btn-sm" onClick={() => setEditing(v)}>Edit</button>
                      <button className="btn-secondary btn-sm" onClick={() => removeVendor(v)}>Delete</button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card stack">
        <h2>Tags</h2>
        <div className="tag-list">
          {tags.length === 0 && <span className="muted">No tags yet.</span>}
          {tags.map((t) => (
            <span key={t.id} className="badge">
              {t.name}
              {isAdmin && (
                <button className="btn-link" style={{ marginLeft: 6, color: "var(--red)" }} onClick={() => removeTag(t.id, t.name)} aria-label={`Delete tag ${t.name}`}>×</button>
              )}
            </span>
          ))}
        </div>
        <form className="input-group" onSubmit={addTag}>
          <input placeholder="New tag" value={newTag} onChange={(e) => setNewTag(e.target.value)} aria-label="New tag name" />
          <button type="submit">Add tag</button>
        </form>
      </div>

      {editing && (
        <VendorDialog
          vendor={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onCreated={() => {
            setEditing(null);
            reloadLookups();
          }}
        />
      )}
    </>
  );
}
