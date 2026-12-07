import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Alert } from "../components/Alert";
import { ItemImage } from "../components/ItemImage";
import { LabelDialog } from "../components/LabelDialog";
import { RemoveQuantityDialog, TransferDialog } from "../components/ItemDialogs";
import { Modal } from "../components/Modal";
import { MovementTable } from "../components/MovementTable";
import { StorageBadge } from "../components/StorageBadge";
import { useApp, useLocationPath } from "../lib/auth";
import { formatMoney, formatQty } from "../lib/format";
import { errorMessage, supabase } from "../lib/supabase";
import { ITEM_SELECT, type Item, type Movement } from "../lib/types";
import { BackIcon, BarcodeIcon, CloseIcon, DeleteIcon, EditIcon, LabelIcon, RemoveQtyIcon, TransferIcon } from "../components/icons";

export function ItemDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { units, canManageLocation, canDeleteItemAt, viewableLocations } = useApp();
  const [item, setItem] = useState<Item | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<"remove" | "transfer" | "delete" | "labels" | null>(null);
  const [creatingCode, setCreatingCode] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const locationName = useLocationPath(item?.location_id);

  const load = useCallback(async () => {
    if (!id) return;
    const [i, m] = await Promise.all([
      supabase.from("items").select(ITEM_SELECT).eq("id", id).maybeSingle(),
      supabase.from("inventory_movements").select("*").eq("item_id", id).order("created_at", { ascending: false }).limit(50),
    ]);
    setLoading(false);
    if (i.error) return setError(errorMessage(i.error));
    setItem(i.data as Item | null);
    setMovements((m.data as Movement[]) ?? []);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <p>Loading…</p>;
  if (!item || !viewableLocations.some((l) => l.id === item.location_id)) return <div className="card"><p>This item wasn't found, or it's at a location you can't see.</p><Link to="/" className="icon-link"><BackIcon />Back to inventory</Link></div>;

  const canManageItem = canManageLocation(item.location_id);
  const unitLabel = units.find((u) => u.code === item.unit)?.label ?? item.unit;

  const canDelete = canDeleteItemAt(item.location_id);

  // Give an item without a barcode an internal HCM- code, then open the label dialog
  const createBarcode = async () => {
    setCreatingCode(true);
    setError(null);
    try {
      const { data: code, error: e1 } = await supabase.rpc("next_internal_barcode");
      if (e1) throw e1;
      const { data, error: e2 } = await supabase.from("items").update({ barcode: code }).eq("id", item.id).is("barcode", null).select("id");
      if (e2) throw e2;
      if (!data?.length) throw new Error("This item already has a barcode, or you can't edit it.");
      await load();
      setDialog("labels");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCreatingCode(false);
    }
  };

  const del = async () => {
    setDeleting(true);
    // select() so a delete the database refused (no matching row for this user) is caught
    const { data, error } = await supabase.from("items").delete().eq("id", item.id).select("id");
    setDeleting(false);
    if (error || !data?.length) {
      setDialog(null);
      return setError(error ? errorMessage(error) : "You don't have permission to delete this item.");
    }
    navigate("/", { replace: true, state: { notice: `${item.name} was deleted.` } });
  };

  return (
    <>
      <div className="page-head">
        <h1>{item.name}</h1>
        <button className="btn-danger" disabled={Number(item.quantity) <= 0} onClick={() => setDialog("remove")}><RemoveQtyIcon />Remove quantity</button>
        {canManageItem && <button className="btn-secondary" disabled={Number(item.quantity) <= 0} onClick={() => setDialog("transfer")}><TransferIcon />Transfer</button>}
        {canManageItem && <Link className="btn btn-secondary" to={`/items/${item.id}/edit`}><EditIcon />Edit</Link>}
        {item.barcode && <button className="btn-secondary" onClick={() => setDialog("labels")}><LabelIcon />Print labels</button>}
        {canDelete && <button className="btn-secondary btn-danger-outline" onClick={() => setDialog("delete")}><DeleteIcon />Delete item</button>}
      </div>
      <Alert>{error}</Alert>

      <div className="grid grid-2">
        <div className="card">
          <ItemImage path={item.image_path} className="photo-preview" alt={item.name} />
        </div>
        <div className="card">
          <div className="stats" style={{ marginBottom: 12 }}>
            <div className="stat"><div className="label">On hand</div><div className="value">{formatQty(item.quantity)}</div><div className="muted">{unitLabel}</div></div>
            <div className="stat"><div className="label">Total value</div><div className="value">{formatMoney(item.total_value)}</div><div className="muted">{formatMoney(item.unit_value)} each</div></div>
          </div>
          <dl className="grid grid-2" style={{ margin: 0 }}>
            <div><label>Location</label>{locationName}</div>
            <div><label>Storage</label><StorageBadge code={item.storage_code} /></div>
            <div>
              <label>Barcode</label>
              {item.barcode ? (
                <span className="mono">{item.barcode}</span>
              ) : canManageItem ? (
                <button type="button" className="btn-sm btn-secondary" disabled={creatingCode} onClick={createBarcode}>
                  <BarcodeIcon />
                  {creatingCode ? "Creating…" : "Create barcode"}
                </button>
              ) : (
                "—"
              )}
            </div>
            <div><label>Weight</label>{item.weight != null ? `${formatQty(item.weight)} ${item.weight_unit ?? ""}` : "—"}</div>
            <div><label>Received from</label>{item.vendor?.name || "—"}</div>
            <div>
              <label>Tags</label>
              {item.item_tags?.length ? (
                <div className="tag-list">{item.item_tags.map((t) => <span key={t.tag.id} className="badge">{t.tag.name}</span>)}</div>
              ) : "—"}
            </div>
          </dl>
          {item.notes && (<div style={{ marginTop: 12 }}><label>Notes</label><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{item.notes}</p></div>)}
        </div>
      </div>

      <div className="card">
        <h2>History</h2>
        <MovementTable movements={movements} showItem={false} />
      </div>


      {dialog === "remove" && <RemoveQuantityDialog item={item} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog === "labels" && item.barcode && (
        <LabelDialog
          title={`Print labels: ${item.name}`}
          labels={[{ name: item.name, code: item.barcode }]}
          fileName={`labels-${item.barcode}`}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "delete" && (
        <Modal title={`Delete ${item.name}?`} onClose={() => setDialog(null)}>
          <div className="stack">
            <p style={{ margin: 0 }}>
              This removes <strong>{item.name}</strong> from inventory at {locationName}
              {Number(item.quantity) > 0 && <>, including the <strong>{formatQty(item.quantity)} {unitLabel}</strong> still on hand</>}.
            </p>
            <p className="muted" style={{ margin: 0 }}>
              The deletion is recorded in History with your name. It can't be undone. To take stock out of inventory
              instead, use Remove quantity.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setDialog(null)}><CloseIcon />Cancel</button>
              <button type="button" className="btn-danger" disabled={deleting} onClick={del}><DeleteIcon />Delete item</button>
            </div>
          </div>
        </Modal>
      )}
      {dialog === "transfer" && <TransferDialog item={item} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
    </>
  );
}
