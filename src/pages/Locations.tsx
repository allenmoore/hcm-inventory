import { useState } from "react";
import { Alert } from "../components/Alert";
import { Modal } from "../components/Modal";
import { COUNTRIES, DEFAULT_COUNTRY, US_STATES, addressLines, isUsZip } from "../lib/address";
import { checkUsAddress, type AddressSuggestion } from "../lib/addressCheck";
import { useApp } from "../lib/auth";
import { descendantIds, hasChildren, locationPath, locationTree, treeLabel } from "../lib/locations";
import { errorMessage, supabase } from "../lib/supabase";
import type { Location } from "../lib/types";
import { AddIcon, AddUnderIcon, AddressCheckIcon, CloseIcon, DeleteIcon, EditIcon, SaveIcon } from "../components/icons";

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
        <button onClick={() => setEditing({ parentId: null })}><AddIcon />Add location</button>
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
                <td className="hide-mobile" style={{ whiteSpace: "pre-line" }}>{addressLines(l).join("\n")}</td>
                <td className="hide-mobile">
                  {hasChildren(l.id, locations) ? `${locations.filter((c) => c.parent_id === l.id).length} under it` : ""}
                </td>
                <td className="right">
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button className="btn-secondary btn-sm icon-mobile" title={`Add a location under ${l.name}`} onClick={() => setEditing({ parentId: l.id })}><AddUnderIcon /><span className="label">Add under</span></button>
                    <button className="btn-secondary btn-sm icon-mobile" title={`Edit ${l.name}`} onClick={() => setEditing(l)}><EditIcon /><span className="label">Edit</span></button>
                    <button className="btn-secondary btn-sm btn-danger-outline icon-mobile" title={`Delete ${l.name}`} onClick={() => remove(l)}><DeleteIcon /><span className="label">Delete</span></button>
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
  const [addr, setAddr] = useState({
    address_line1: location?.address_line1 ?? "",
    address_line2: location?.address_line2 ?? "",
    city: location?.city ?? "",
    state: location?.state ?? "",
    postal_code: location?.postal_code ?? "",
    country: location?.country ?? DEFAULT_COUNTRY,
  });
  const setA = (k: keyof typeof addr, v: string) => {
    setAddr((a) => ({ ...a, [k]: v }));
    setCheck(null);
  };
  // Result of checking the address with the Census Bureau, shown before saving
  const [check, setCheck] = useState<
    { kind: "suggest"; suggestion: AddressSuggestion } | { kind: "no_match" } | { kind: "error"; message: string } | null
  >(null);
  const addrKey = (a: typeof addr) => JSON.stringify([a.address_line1, a.city, a.state, a.postal_code, a.country].map((v) => v.trim()));
  const [originalKey] = useState(() => addrKey(addr));
  const isUS = addr.country === DEFAULT_COUNTRY;
  const [parentId, setParentId] = useState(defaultParentId ?? "");
  const [primary, setPrimary] = useState(location?.is_primary ?? isFirst);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  // A location can't go under itself or anything below it
  const excluded = new Set(location ? descendantIds(location.id, locations) : []);
  const parentOptions = locationTree(locations).filter((r) => !excluded.has(r.location.id));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const anyAddress = [addr.address_line2, addr.city, addr.state, addr.postal_code].some((v) => v.trim());
    if (anyAddress && !addr.address_line1.trim()) return setError("Enter address line 1, or clear the other address fields.");
    if (isUS && addr.postal_code.trim() && !isUsZip(addr.postal_code)) return setError("Enter a 5-digit ZIP code (or ZIP+4, like 28334-1234).");

    // Check a new or changed US address before saving it
    if (isUS && addr.address_line1.trim() && addrKey(addr) !== originalKey) {
      if (!addr.postal_code.trim() && !(addr.city.trim() && addr.state)) {
        return setError("Enter a ZIP code, or a city and state, so the address can be checked.");
      }
      setChecking(true);
      try {
        const r = await checkUsAddress({
          line1: addr.address_line1,
          city: addr.city,
          state: addr.state,
          postal_code: addr.postal_code,
        });
        if (r.status === "match" && r.same) return save(addr);
        setCheck(r.status === "match" ? { kind: "suggest", suggestion: r.suggestion } : { kind: "no_match" });
      } catch (err) {
        setCheck({ kind: "error", message: errorMessage(err) });
      } finally {
        setChecking(false);
      }
      return;
    }
    return save(addr);
  };

  const save = async (a: typeof addr) => {
    const t = (s: string) => s.trim() || null;
    setError(null);
    setBusy(true);
    try {
      // Only one primary location: clear the old one first
      if (primary && !location?.is_primary) {
        const { error } = await supabase.from("locations").update({ is_primary: false }).eq("is_primary", true);
        if (error) throw error;
      }
      const record = {
        name: name.trim(),
        address_line1: t(a.address_line1),
        address_line2: t(a.address_line2),
        city: t(a.city),
        state: t(a.state),
        postal_code: t(a.postal_code),
        country: a.country,
        is_primary: primary,
        parent_id: parentId || null,
      };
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
        <fieldset className="address-fields">
          <legend>Address <span className="hint">(printed on inventory reports)</span></legend>
          <div className="field">
            <label htmlFor="l-addr1">Address 1</label>
            <input id="l-addr1" autoComplete="address-line1" placeholder="Street address" value={addr.address_line1} onChange={(e) => setA("address_line1", e.target.value)} maxLength={200} />
          </div>
          <div className="field">
            <label htmlFor="l-addr2">Address 2 <span className="hint">(optional)</span></label>
            <input id="l-addr2" autoComplete="address-line2" placeholder="Suite, unit, building, PO box" value={addr.address_line2} onChange={(e) => setA("address_line2", e.target.value)} maxLength={200} />
          </div>
          <div className="field">
            <label htmlFor="l-city">City</label>
            <input id="l-city" autoComplete="address-level2" value={addr.city} onChange={(e) => setA("city", e.target.value)} maxLength={100} />
          </div>
          <div className="grid grid-2">
            <div className="field">
              <label htmlFor="l-state">{isUS ? "State" : "State / province / region"}</label>
              {isUS ? (
                <select id="l-state" autoComplete="address-level1" value={addr.state} onChange={(e) => setA("state", e.target.value)}>
                  <option value="">—</option>
                  {US_STATES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
              ) : (
                <input id="l-state" autoComplete="address-level1" value={addr.state} onChange={(e) => setA("state", e.target.value)} maxLength={100} />
              )}
            </div>
            <div className="field">
              <label htmlFor="l-zip">{isUS ? "ZIP code" : "Postal code"}</label>
              <input id="l-zip" autoComplete="postal-code" inputMode={isUS ? "numeric" : undefined} value={addr.postal_code} onChange={(e) => setA("postal_code", e.target.value)} maxLength={20} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="l-country">Country</label>
            <select
              id="l-country"
              autoComplete="country"
              value={addr.country}
              onChange={(e) => {
                const country = e.target.value;
                // A US state code means nothing elsewhere, and vice versa
                setAddr((a) => ({ ...a, country, state: country === DEFAULT_COUNTRY || a.country === DEFAULT_COUNTRY ? "" : a.state }));
                setCheck(null);
              }}
            >
              {COUNTRIES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </div>
        </fieldset>
        <label className="row" style={{ fontWeight: "normal", color: "var(--gray)" }}>
          <input type="checkbox" checked={primary} onChange={(e) => setPrimary(e.target.checked)} /> This is the primary storage location
        </label>
        {check ? (
          <div className="address-check" role="status">
            {check.kind === "suggest" ? (
              <>
                <strong>We found this address:</strong>
                <div className="address-check-lines">
                  {addressLines({ ...addr, ...check.suggestion }).map((l) => <div key={l}>{l}</div>)}
                </div>
                <p className="muted">
                  You entered: {addressLines(addr).join(", ")}
                </p>
                <div className="row">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const next = { ...addr, ...check.suggestion };
                      setAddr(next);
                      save(next);
                    }}
                  >
                    <AddressCheckIcon />
                    Use this address
                  </button>
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => save(addr)}><SaveIcon />Keep what I entered</button>
                </div>
              </>
            ) : check.kind === "no_match" ? (
              <>
                <strong>We couldn&rsquo;t find this address.</strong>
                <p className="muted">
                  It isn&rsquo;t in the US Census Bureau&rsquo;s address list. That happens with new buildings, PO boxes and some
                  rural addresses. Check it, or save it as entered.
                </p>
                <div className="row">
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => save(addr)}><SaveIcon />Save as entered</button>
                </div>
              </>
            ) : (
              <>
                <strong>The address couldn&rsquo;t be checked.</strong>
                <p className="muted">{check.message}</p>
                <div className="row">
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => save(addr)}><SaveIcon />Save without checking</button>
                </div>
              </>
            )}
            <div className="address-check-credit">Address check: US Census Bureau. Address 2 (suite, unit) isn&rsquo;t checked.</div>
          </div>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
          {!check && <button type="submit" disabled={busy || checking}>{checking ? <AddressCheckIcon /> : <SaveIcon />}{checking ? "Checking address…" : busy ? "Saving…" : "Save location"}</button>}
        </div>
      </form>
    </Modal>
  );
}
