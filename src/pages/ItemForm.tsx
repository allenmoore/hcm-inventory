import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Alert } from "../components/Alert";
import { BarcodeScanner } from "../components/LazyBarcodeScanner";
import { Modal } from "../components/Modal";
import { PhotoCapture } from "../components/PhotoCapture";
import { useApp } from "../lib/auth";
import { locationTree, treeLabel } from "../lib/locations";
import { formatMoney } from "../lib/format";
import { uploadItemImage } from "../lib/images";
import { isRetailBarcode, lookupProduct, productPhoto, type ProductInfo } from "../lib/productLookup";
import { errorMessage, supabase } from "../lib/supabase";
import { ITEM_SELECT, STORAGE_LABELS, WEIGHT_UNITS, type Item, type StorageCode, type Vendor } from "../lib/types";
import { AddIcon, AddItemIcon, BarcodeIcon, CloseIcon, EditIcon, LookUpIcon, PhotoIcon, SaveIcon, ScanIcon } from "../components/icons";

interface FormState {
  name: string;
  barcode: string;
  quantity: string;
  unit: string;
  unit_value: string;
  weight: string;
  weight_unit: string;
  storage_code: StorageCode;
  vendor_id: string;
  notes: string;
  location_id: string;
}

const empty = (locationId: string, barcode = ""): FormState => ({
  name: "",
  barcode,
  quantity: "",
  unit: "each",
  unit_value: "",
  weight: "",
  weight_unit: "lb",
  storage_code: "dry",
  vendor_id: "",
  notes: "",
  location_id: locationId,
});

export function ItemForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { locationId, viewableLocations, canManageLocation, units, vendors, vendorsFor, tags, reloadLookups } = useApp();

  const [form, setForm] = useState<FormState>(() => empty(locationId ?? "", params.get("barcode") ?? ""));
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(editing);
  const [scanning, setScanning] = useState(false);
  const [addingVendor, setAddingVendor] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [duplicate, setDuplicate] = useState<Item | null>(null);
  const [lookup, setLookup] = useState<LookupState>({ status: "idle" });
  const [generating, setGenerating] = useState(false);
  const formRef = useRef(form);
  formRef.current = form;
  const photoRef = useRef<{ photo: File | null; imagePath: string | null }>({ photo, imagePath });
  photoRef.current = { photo, imagePath };

  const applyProduct = useCallback((p: ProductInfo) => {
    setForm((f) => ({
      ...f,
      name: p.name,
      ...(p.weight != null && p.weight_unit ? { weight: String(p.weight), weight_unit: p.weight_unit } : {}),
    }));
  }, []);

  const fetchPhoto = useCallback(async (p: ProductInfo) => {
    setLookup((l) => ({ ...l, photoBusy: true, photoError: undefined }));
    try {
      setPhoto(await productPhoto(p));
      setLookup((l) => ({ ...l, photoBusy: false, photoUsed: true }));
    } catch (e) {
      setLookup((l) => ({ ...l, photoBusy: false, photoError: errorMessage(e) }));
    }
  }, []);

  /** Look the barcode up in Open Food Facts. On a fresh form, fill in the details and photo right away. */
  const runLookup = useCallback(
    async (code: string, auto: boolean) => {
      code = code.trim();
      if (!isRetailBarcode(code)) {
        if (!auto) setLookup({ status: "error", code, message: "Product lookup works with store barcodes (8 to 14 digits)." });
        return;
      }
      setLookup({ status: "loading", code });
      try {
        const product = await lookupProduct(code);
        if (formRef.current.barcode.trim() !== code) return; // barcode changed while we waited
        if (!product) return setLookup({ status: "none", code });
        const fresh = !formRef.current.name.trim();
        if (fresh) applyProduct(product);
        setLookup({ status: "found", code, product, applied: fresh });
        const { photo, imagePath } = photoRef.current;
        if (fresh && product.has_image && !photo && !imagePath) fetchPhoto(product);
      } catch (e) {
        setLookup({ status: "error", code, message: errorMessage(e) });
      }
    },
    [applyProduct, fetchPhoto],
  );

  // A new item opened from Scan (?barcode=…) is looked up straight away
  const initialBarcode = params.get("barcode");
  useEffect(() => {
    if (!editing && initialBarcode) runLookup(initialBarcode, true);
  }, [editing, initialBarcode, runLookup]);

  const generateBarcode = async () => {
    setGenerating(true);
    setError(null);
    const { data, error } = await supabase.rpc("next_internal_barcode");
    setGenerating(false);
    if (error) return setError(errorMessage(error));
    set("barcode", data as string);
    setLookup({ status: "idle" });
  };

  useEffect(() => {
    if (!id) return;
    supabase.from("items").select(ITEM_SELECT).eq("id", id).single().then(({ data, error }) => {
      setLoading(false);
      if (error || !data) return setError("This item wasn't found.");
      const i = data as Item;
      setForm({
        name: i.name,
        barcode: i.barcode ?? "",
        quantity: String(i.quantity),
        unit: i.unit,
        unit_value: String(i.unit_value),
        weight: i.weight != null ? String(i.weight) : "",
        weight_unit: i.weight_unit ?? "lb",
        storage_code: i.storage_code,
        vendor_id: i.vendor_id ?? "",
        notes: i.notes ?? "",
        location_id: i.location_id,
      });
      setTagIds((i.item_tags ?? []).map((t) => t.tag.id));
      setImagePath(i.image_path);
    });
  }, [id]);

  // Default the location once lookups arrive
  useEffect(() => {
    if (!editing && !form.location_id && locationId) setForm((f) => ({ ...f, location_id: locationId }));
  }, [editing, form.location_id, locationId]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const total = (Number(form.quantity) || 0) * (Number(form.unit_value) || 0);

  const addTag = async () => {
    const name = newTag.trim();
    if (!name) return;
    const existing = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      setTagIds((ids) => (ids.includes(existing.id) ? ids : [...ids, existing.id]));
      setNewTag("");
      return;
    }
    const { data, error } = await supabase.from("tags").insert({ name }).select().single();
    if (error) return setError(errorMessage(error));
    await reloadLookups();
    setTagIds((ids) => [...ids, data.id]);
    setNewTag("");
  };

  const submit = async (e: React.FormEvent, ignoreDuplicate = false) => {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) return setError("Enter an item name.");
    if (!form.location_id) return setError("Choose a location.");
    const quantity = Number(form.quantity || 0);
    const unitValue = Number(form.unit_value || 0);
    if (quantity < 0 || Number.isNaN(quantity)) return setError("Quantity can't be negative.");
    if (unitValue < 0 || Number.isNaN(unitValue)) return setError("Value can't be negative.");

    setBusy(true);
    try {
      const barcode = form.barcode.trim() || null;
      if (!editing && barcode && !ignoreDuplicate) {
        const { data: dup } = await supabase
          .from("items")
          .select(ITEM_SELECT)
          .eq("location_id", form.location_id)
          .eq("barcode", barcode)
          .limit(1)
          .maybeSingle();
        if (dup) {
          setDuplicate(dup as Item);
          return;
        }
      }

      let newImagePath = imagePath;
      if (photo) newImagePath = await uploadItemImage(photo);

      const record = {
        name: form.name.trim(),
        barcode,
        quantity,
        unit: form.unit,
        unit_value: unitValue,
        weight: form.weight === "" ? null : Number(form.weight),
        weight_unit: form.weight === "" ? null : form.weight_unit,
        storage_code: form.storage_code,
        vendor_id: form.vendor_id || null,
        notes: form.notes.trim() || null,
        image_path: newImagePath,
      };

      let itemId = id;
      if (editing) {
        const { error } = await supabase.from("items").update(record).eq("id", id!);
        if (error) throw error;
        const { error: delErr } = await supabase.from("item_tags").delete().eq("item_id", id!);
        if (delErr) throw delErr;
      } else {
        const { data, error } = await supabase
          .from("items")
          .insert({ ...record, location_id: form.location_id })
          .select("id")
          .single();
        if (error) throw error;
        itemId = data.id;
      }

      if (tagIds.length) {
        const { error } = await supabase.from("item_tags").insert(tagIds.map((tag_id) => ({ item_id: itemId!, tag_id })));
        if (error) throw error;
      }

      navigate(`/items/${itemId}`, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <p>Loading…</p>;

  const allowedLocations = locationTree(viewableLocations.filter((l) => canManageLocation(l.id)));
  // Shared vendors plus those at this item's location or above it; keep the current choice even if it's elsewhere
  const vendorChoices = vendorsFor(form.location_id);
  const current = vendors.find((v) => v.id === form.vendor_id);
  if (current && !vendorChoices.includes(current)) vendorChoices.push(current);

  return (
    <>
      <div className="page-head">
        <h1>{editing ? `Edit ${form.name || "item"}` : "Add item"}</h1>
      </div>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="grid grid-2">
          <div className="card stack">
            <h2>Details</h2>
            <div className="field">
              <label htmlFor="name">Item name</label>
              <input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="barcode">Barcode</label>
              <div className="input-group barcode-group">
                <input
                  id="barcode"
                  value={form.barcode}
                  onChange={(e) => {
                    set("barcode", e.target.value);
                    if (lookup.status !== "idle") setLookup({ status: "idle" });
                  }}
                />
                <button type="button" className="btn-secondary" onClick={() => setScanning(true)}><ScanIcon />Scan</button>
                {form.barcode.trim() ? (
                  isRetailBarcode(form.barcode) && (
                    <button type="button" className="btn-secondary" disabled={lookup.status === "loading"} onClick={() => runLookup(form.barcode, false)}>
                      <LookUpIcon />
                      Look up
                    </button>
                  )
                ) : (
                  <button type="button" className="btn-secondary" disabled={generating} onClick={generateBarcode} title="Create an HCM- barcode for an item that doesn't have one">
                    <BarcodeIcon />
                    {generating ? "…" : "Generate"}
                  </button>
                )}
              </div>
              {!form.barcode.trim() && (
                <span className="muted">No barcode? Generate one and print labels from the item page.</span>
              )}
              <LookupResult
                state={lookup}
                onApply={(p) => {
                  applyProduct(p);
                  setLookup((l) => ({ ...l, applied: true }));
                }}
                onPhoto={fetchPhoto}
              />
            </div>
            {!editing && (
              <div className="field">
                <label htmlFor="location">Location</label>
                <select id="location" value={form.location_id} onChange={(e) => set("location_id", e.target.value)} disabled={allowedLocations.length < 2}>
                  {allowedLocations.map((r) => <option key={r.location.id} value={r.location.id}>{treeLabel(r)}</option>)}
                </select>
              </div>
            )}
            <div className="grid grid-2">
              <div className="field">
                <label htmlFor="quantity">Quantity</label>
                <input id="quantity" type="number" inputMode="decimal" min="0" step="any" value={form.quantity} onChange={(e) => set("quantity", e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="unit">Unit type</label>
                <select id="unit" value={form.unit} onChange={(e) => set("unit", e.target.value)}>
                  {units.map((u) => <option key={u.code} value={u.code}>{u.label}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-2">
              <div className="field">
                <label htmlFor="unit_value">Value per item ($)</label>
                <input id="unit_value" type="number" inputMode="decimal" min="0" step="0.01" value={form.unit_value} onChange={(e) => set("unit_value", e.target.value)} />
              </div>
              <div className="field">
                <label>Total value</label>
                <div style={{ padding: "10px 0", fontWeight: 700, color: "#000" }}>{formatMoney(total)}</div>
              </div>
            </div>
            <div className="grid grid-2">
              <div className="field">
                <label htmlFor="weight">Weight per item</label>
                <input id="weight" type="number" inputMode="decimal" min="0" step="any" value={form.weight} onChange={(e) => set("weight", e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="weight_unit">Weight unit</label>
                <select id="weight_unit" value={form.weight_unit} onChange={(e) => set("weight_unit", e.target.value)}>
                  {WEIGHT_UNITS.map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="storage">Storage code</label>
              <select id="storage" value={form.storage_code} onChange={(e) => set("storage_code", e.target.value as StorageCode)}>
                {Object.entries(STORAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="vendor">Received from</label>
              <div className="input-group">
                <select id="vendor" value={form.vendor_id} onChange={(e) => set("vendor_id", e.target.value)}>
                  <option value="">—</option>
                  {vendorChoices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
                <button type="button" className="btn-secondary" onClick={() => setAddingVendor(true)}><AddIcon />Add vendor</button>
              </div>
            </div>
          </div>

          <div>
            <div className="card stack">
              <h2>Photo</h2>
              <PhotoCapture
                existingPath={imagePath}
                file={photo}
                onFile={setPhoto}
                onRemove={() => {
                  setPhoto(null);
                  setImagePath(null);
                }}
              />
            </div>
            <div className="card stack">
              <h2>Tags</h2>
              <div className="tag-list">
                {tags.map((t) => {
                  const on = tagIds.includes(t.id);
                  return (
                    <button
                      type="button"
                      key={t.id}
                      className={`btn-sm ${on ? "" : "btn-secondary"}`}
                      aria-pressed={on}
                      onClick={() => setTagIds((ids) => (on ? ids.filter((x) => x !== t.id) : [...ids, t.id]))}
                    >
                      {t.name}
                    </button>
                  );
                })}
                {tags.length === 0 && <span className="muted">No tags yet.</span>}
              </div>
              <div className="input-group">
                <input
                  placeholder="New tag"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                  aria-label="New tag name"
                />
                <button type="button" className="btn-secondary" onClick={addTag}><AddIcon />Add tag</button>
              </div>
            </div>
            <div className="card">
              <div className="field">
                <label htmlFor="notes">Notes</label>
                <textarea id="notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} />
              </div>
            </div>
          </div>
        </div>

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <Link to={editing ? `/items/${id}` : "/"} className="btn btn-secondary"><CloseIcon />Cancel</Link>
          <button type="submit" disabled={busy}>{editing ? <SaveIcon /> : <AddItemIcon />}{busy ? "Saving…" : editing ? "Save changes" : "Add item"}</button>
        </div>
      </form>

      {scanning && (
        <BarcodeScanner
          onClose={() => setScanning(false)}
          onDetected={(code) => {
            set("barcode", code);
            formRef.current = { ...formRef.current, barcode: code };
            setScanning(false);
            runLookup(code, true);
          }}
        />
      )}

      {addingVendor && (
        <VendorDialog
          defaultLocationId={form.location_id}
          onClose={() => setAddingVendor(false)}
          onCreated={async (v) => {
            await reloadLookups();
            set("vendor_id", v.id);
            setAddingVendor(false);
          }}
        />
      )}

      {duplicate && (
        <Modal title="This barcode is already here" onClose={() => setDuplicate(null)}>
          <p>
            <strong>{duplicate.name}</strong> already uses barcode {duplicate.barcode} at this location. To receive more
            of it, edit that item's quantity instead.
          </p>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={(e) => { setDuplicate(null); submit(e, true); }}><AddIcon />Add anyway</button>
            <Link to={`/items/${duplicate.id}/edit`} className="btn"><EditIcon />Open existing item</Link>
          </div>
        </Modal>
      )}
    </>
  );
}

export function VendorDialog({
  onClose,
  onCreated,
  vendor,
  defaultLocationId,
}: {
  onClose: () => void;
  onCreated: (v: Vendor) => void;
  vendor?: Vendor;
  defaultLocationId?: string | null;
}) {
  const { vendorLocations } = useApp();
  const allowed = locationTree(vendorLocations);
  const fallback = allowed.find((r) => r.location.id === defaultLocationId)?.location.id ?? "";
  const [locationId, setLocationId] = useState(vendor ? (vendor.location_id ?? "") : fallback);
  const [name, setName] = useState(vendor?.name ?? "");
  const [contact, setContact] = useState(vendor?.contact_name ?? "");
  const [phone, setPhone] = useState(vendor?.phone ?? "");
  const [email, setEmail] = useState(vendor?.email ?? "");
  const [notes, setNotes] = useState(vendor?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!name.trim()) return setError("Enter a vendor name.");
    if (!locationId) return setError("Choose the location this vendor is for.");
    setBusy(true);
    const record = {
      name: name.trim(),
      location_id: locationId,
      contact_name: contact.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
      notes: notes.trim() || null,
    };
    const q = vendor
      ? supabase.from("vendors").update(record).eq("id", vendor.id).select().single()
      : supabase.from("vendors").insert(record).select().single();
    const { data, error } = await q;
    setBusy(false);
    if (error) return setError(errorMessage(error));
    onCreated(data as Vendor);
  };

  return (
    <Modal title={vendor ? "Edit vendor" : "Add vendor"} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="field"><label htmlFor="v-name">Vendor name</label><input id="v-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required /></div>
        <div className="field">
          <label htmlFor="v-location">Location</label>
          <select id="v-location" value={locationId} onChange={(e) => setLocationId(e.target.value)} required>
            <option value="" disabled>Choose a location</option>
            {allowed.map((r) => <option key={r.location.id} value={r.location.id}>{treeLabel(r)}</option>)}
          </select>
          <div className="hint">
            Offered for items at this location and every location under it.
          </div>
        </div>
        <div className="field"><label htmlFor="v-contact">Contact name <span className="hint">(optional)</span></label><input id="v-contact" value={contact} onChange={(e) => setContact(e.target.value)} /></div>
        <div className="grid grid-2">
          <div className="field"><label htmlFor="v-phone">Phone</label><input id="v-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <div className="field"><label htmlFor="v-email">Email</label><input id="v-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="v-notes">Notes</label><textarea id="v-notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
          <button type="submit" disabled={busy}>{vendor ? <SaveIcon /> : <AddIcon />}{vendor ? "Save vendor" : "Add vendor"}</button>
        </div>
      </form>
    </Modal>
  );
}

type LookupState =
  | { status: "idle" }
  | { status: "loading"; code: string }
  | { status: "none"; code: string }
  | { status: "error"; code: string; message: string }
  | {
      status: "found";
      code: string;
      product: ProductInfo;
      applied?: boolean;
      photoBusy?: boolean;
      photoUsed?: boolean;
      photoError?: string;
    };

/** What Open Food Facts knows about the barcode, with buttons to use it. */
function LookupResult({
  state,
  onApply,
  onPhoto,
}: {
  state: LookupState;
  onApply: (p: ProductInfo) => void;
  onPhoto: (p: ProductInfo) => void;
}) {
  if (state.status === "idle") return null;
  if (state.status === "loading") return <div className="lookup-card muted" role="status">Looking up {state.code}…</div>;
  if (state.status === "none")
    return <div className="lookup-card muted" role="status">No product found for {state.code}. Enter the details yourself.</div>;
  if (state.status === "error") return <div className="lookup-card lookup-error" role="status">{state.message}</div>;

  const p = state.product;
  return (
    <div className="lookup-card" role="status">
      <div className="lookup-title">
        <strong>{p.name}</strong>
        {p.quantity_text && <span className="muted"> · {p.quantity_text.replace(/\s+[e℮]$/, "")}</span>}
      </div>
      {p.categories.length > 0 && <div className="muted">{p.categories.slice(0, 3).join(", ")}</div>}
      <div className="row lookup-actions">
        {state.applied ? (
          <span className="lookup-done">✓ Details filled in</span>
        ) : (
          <button type="button" className="btn-sm" onClick={() => onApply(p)}><SaveIcon />Use details</button>
        )}
        {p.has_image &&
          (state.photoUsed ? (
            <span className="lookup-done">✓ Photo added</span>
          ) : (
            <button type="button" className="btn-sm btn-secondary" disabled={state.photoBusy} onClick={() => onPhoto(p)}>
              <PhotoIcon />
              {state.photoBusy ? "Getting photo…" : "Use photo"}
            </button>
          ))}
      </div>
      {state.photoError && <div className="lookup-error">{state.photoError}</div>}
      <div className="lookup-credit">
        Product info from{" "}
        <a href={p.url} target="_blank" rel="noreferrer">{p.source_name}</a> (ODbL). Check it before saving; value and vendor are
        up to you.
      </div>
    </div>
  );
}
