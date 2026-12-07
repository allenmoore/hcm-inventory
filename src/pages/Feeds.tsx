import { useCallback, useEffect, useState } from "react";
import { Alert } from "../components/Alert";
import { Modal } from "../components/Modal";
import { useApp } from "../lib/auth";
import { FEED_URL, generateFeedKey, type FeedKey } from "../lib/feeds";
import { formatDate } from "../lib/format";
import { hasChildren, locationPath, locationTree, treeLabel } from "../lib/locations";
import { errorMessage, supabase } from "../lib/supabase";
import { CloseIcon, CopyIcon, DeleteIcon, FeedIcon, RevokeIcon, SaveIcon } from "../components/icons";

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-secondary"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <SaveIcon /> : <CopyIcon />}
      {copied ? "Copied" : label}
    </button>
  );
}

export function Feeds() {
  const { locations } = useApp();
  const [feeds, setFeeds] = useState<FeedKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<{ name: string; key: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("feed_keys")
      .select("id, name, location_id, include_sub_locations, key_hint, created_at, last_used_at, revoked_at")
      .order("revoked_at", { ascending: false, nullsFirst: true })
      .order("created_at", { ascending: false });
    if (error) return setError(errorMessage(error));
    setFeeds((data as FeedKey[]) ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const revoke = async (f: FeedKey) => {
    if (!confirm(`Revoke "${f.name}"? Anything using this key stops getting data straight away. This can't be undone.`)) return;
    setError(null);
    const { error } = await supabase.from("feed_keys").update({ revoked_at: new Date().toISOString() }).eq("id", f.id);
    if (error) return setError(errorMessage(error));
    load();
  };

  const remove = async (f: FeedKey) => {
    if (!confirm(`Remove the revoked feed "${f.name}" from this list?`)) return;
    const { error } = await supabase.from("feed_keys").delete().eq("id", f.id);
    if (error) return setError(errorMessage(error));
    load();
  };

  const where = (f: FeedKey) => {
    const path = locationPath(f.location_id, locations) || "—";
    return f.include_sub_locations && hasChildren(f.location_id, locations) ? `${path} and every location under it` : path;
  };

  return (
    <>
      <div className="page-head">
        <h1>Feeds</h1>
        <button onClick={() => setCreating(true)}><FeedIcon />Create feed</button>
      </div>
      <Alert>{error}</Alert>
      <p className="muted">
        A feed gives another app or website a read-only, live copy of a location's current inventory in JSON. Each feed
        has its own key. Revoke a key to cut off access straight away.
      </p>

      <div className="card stack">
        <div className="field">
          <label htmlFor="feed-url">Feed address</label>
          <div className="input-group">
            <input id="feed-url" value={FEED_URL} readOnly onFocus={(e) => e.target.select()} />
            <CopyButton text={FEED_URL} />
          </div>
          <div className="hint">
            Send a GET request with the key in the header <code>Authorization: Bearer hcm_feed_…</code>. Keep the key on
            a server: anyone who has it can read the feed.
          </div>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th><th>Location</th><th className="hide-mobile">Key</th><th className="hide-mobile">Created</th>
              <th>Last used</th><th>Status</th><th aria-label="Actions"></th>
            </tr>
          </thead>
          <tbody>
            {feeds.length === 0 && <tr><td colSpan={7} className="muted">No feeds yet.</td></tr>}
            {feeds.map((f) => (
              <tr key={f.id} style={f.revoked_at ? { opacity: 0.6 } : undefined}>
                <td><strong style={{ color: "#000" }}>{f.name}</strong></td>
                <td>{where(f)}</td>
                <td className="hide-mobile"><code>hcm_feed_…{f.key_hint}</code></td>
                <td className="hide-mobile">{formatDate(f.created_at)}</td>
                <td>{f.last_used_at ? formatDate(f.last_used_at) : <span className="muted">Never</span>}</td>
                <td>{f.revoked_at ? <span className="badge badge-red">Revoked</span> : <span className="badge">Active</span>}</td>
                <td className="right">
                  {f.revoked_at ? (
                    <button className="btn-secondary btn-sm btn-danger-outline icon-mobile" title="Remove this revoked feed" onClick={() => remove(f)}><DeleteIcon /><span className="label">Remove</span></button>
                  ) : (
                    <button className="btn-secondary btn-sm icon-mobile" title="Revoke this feed's key" onClick={() => revoke(f)}><RevokeIcon /><span className="label">Revoke</span></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && (
        <CreateFeedDialog
          onClose={() => setCreating(false)}
          onCreated={(name, key) => {
            setCreating(false);
            setNewKey({ name, key });
            load();
          }}
        />
      )}
      {newKey && <NewKeyDialog name={newKey.name} feedKey={newKey.key} onClose={() => setNewKey(null)} />}
    </>
  );
}

function CreateFeedDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (name: string, key: string) => void }) {
  const { locations } = useApp();
  const [name, setName] = useState("");
  const [locationId, setLocationId] = useState("");
  const [includeSubs, setIncludeSubs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Give the feed a name.");
    if (!locationId) return setError("Choose a location.");
    setBusy(true);
    setError(null);
    try {
      const { key, hash, hint } = await generateFeedKey();
      const { error } = await supabase.from("feed_keys").insert({
        name: name.trim(),
        location_id: locationId,
        include_sub_locations: includeSubs && hasChildren(locationId, locations),
        key_hash: hash,
        key_hint: hint,
      });
      if (error) throw error;
      onCreated(name.trim(), key);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const loc = locations.find((l) => l.id === locationId);

  return (
    <Modal title="Create feed" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="field">
          <label htmlFor="f-name">Name</label>
          <input id="f-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dunn website" maxLength={120} autoFocus required />
          <div className="hint">Who or what will use it, so you can tell feeds apart.</div>
        </div>
        <div className="field">
          <label htmlFor="f-loc">Location</label>
          <select id="f-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)} required>
            <option value="" disabled>Choose a location</option>
            {locationTree(locations).map((r) => <option key={r.location.id} value={r.location.id}>{treeLabel(r)}</option>)}
          </select>
        </div>
        {loc && hasChildren(loc.id, locations) && (
          <label className="row" style={{ fontWeight: "normal", color: "var(--gray)" }}>
            <input type="checkbox" checked={includeSubs} onChange={(e) => setIncludeSubs(e.target.checked)} /> Include the locations under {loc.name}
          </label>
        )}
        <p className="hint muted">The location can't be changed later. To change it, create a new feed and revoke the old one.</p>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
          <button type="submit" disabled={busy}><FeedIcon />Create feed</button>
        </div>
      </form>
    </Modal>
  );
}

function NewKeyDialog({ name, feedKey, onClose }: { name: string; feedKey: string; onClose: () => void }) {
  const example = `const res = await fetch("${FEED_URL}", {
  headers: { Authorization: "Bearer " + process.env.HCM_FEED_KEY },
});
const { feed, summary, items } = await res.json();`;
  const curl = `curl -H "Authorization: Bearer $HCM_FEED_KEY" ${FEED_URL}`;

  return (
    <Modal title={`Key for ${name}`} onClose={onClose}>
      <div className="stack">
        <Alert kind="info">
          Copy this key now. For security it's only shown once. If it's lost, create a new feed and revoke this one.
        </Alert>
        <div className="field">
          <label htmlFor="f-key">Feed key</label>
          <div className="input-group">
            <input id="f-key" value={feedKey} readOnly onFocus={(e) => e.target.select()} style={{ fontFamily: "monospace", fontSize: "0.85rem" }} />
            <CopyButton text={feedKey} />
          </div>
        </div>
        <div className="field">
          <label>Example (JavaScript, on a server)</label>
          <pre className="code-block">{example}</pre>
        </div>
        <div className="field">
          <label>Example (command line)</label>
          <pre className="code-block">{curl}</pre>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}><SaveIcon />I've saved the key</button>
        </div>
      </div>
    </Modal>
  );
}
