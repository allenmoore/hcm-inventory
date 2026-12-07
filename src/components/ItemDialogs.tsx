import { useState } from "react";
import { Alert } from "./Alert";
import { Modal } from "./Modal";
import { useApp } from "../lib/auth";
import { locationTree, treeLabel } from "../lib/locations";
import { formatQty } from "../lib/format";
import { errorMessage, supabase } from "../lib/supabase";
import { REMOVAL_REASONS, type Item } from "../lib/types";
import { CloseIcon, RemoveQtyIcon, TransferIcon } from "./icons";

function unitLabel(units: { code: string; label: string }[], code: string) {
  return units.find((u) => u.code === code)?.label ?? code;
}

export function RemoveQuantityDialog({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const { units } = useApp();
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(qty);
    if (!(n > 0)) return setError("Enter a quantity greater than zero.");
    if (n > Number(item.quantity)) return setError(`Only ${formatQty(item.quantity)} on hand.`);
    if (!reason) return setError("Choose a reason.");
    setBusy(true);
    const { error } = await supabase.rpc("remove_quantity", { p_item_id: item.id, p_quantity: n, p_reason: reason });
    setBusy(false);
    if (error) return setError(errorMessage(error));
    onDone();
  };

  return (
    <Modal title={`Remove ${item.name}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p>On hand: <strong>{formatQty(item.quantity)} {unitLabel(units, item.unit)}</strong></p>
        <Alert>{error}</Alert>
        <div className="field">
          <label htmlFor="rm-qty">Quantity to remove</label>
          <input id="rm-qty" type="number" inputMode="decimal" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus required />
        </div>
        <div className="field">
          <label htmlFor="rm-reason">Reason</label>
          <select id="rm-reason" value={reason} onChange={(e) => setReason(e.target.value)} required>
            <option value="" disabled>Choose a reason</option>
            {REMOVAL_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
          <button type="submit" className="btn-danger" disabled={busy}><RemoveQtyIcon />Remove from inventory</button>
        </div>
      </form>
    </Modal>
  );
}

export function TransferDialog({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const { units, locations } = useApp();
  const destinations = locationTree(locations).filter((r) => r.location.id !== item.location_id);
  const [to, setTo] = useState(destinations[0]?.location.id ?? "");
  const [qty, setQty] = useState(String(item.quantity));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(qty);
    if (!to) return setError("Choose a destination location.");
    if (!(n > 0)) return setError("Enter a quantity greater than zero.");
    if (n > Number(item.quantity)) return setError(`Only ${formatQty(item.quantity)} on hand.`);
    setBusy(true);
    const { error } = await supabase.rpc("transfer_item", {
      p_item_id: item.id,
      p_to_location_id: to,
      p_quantity: n,
      p_reason: reason || null,
    });
    setBusy(false);
    if (error) return setError(errorMessage(error));
    onDone();
  };

  return (
    <Modal title={`Transfer ${item.name}`} onClose={onClose}>
      {destinations.length === 0 ? (
        <>
          <p>There are no other locations yet. An admin can add one under Locations.</p>
          <div className="modal-actions"><button className="btn-secondary" onClick={onClose}><CloseIcon />Close</button></div>
        </>
      ) : (
        <form className="stack" onSubmit={submit}>
          <p>On hand: <strong>{formatQty(item.quantity)} {unitLabel(units, item.unit)}</strong></p>
          <Alert>{error}</Alert>
          <div className="field">
            <label htmlFor="tr-to">Move to</label>
            <select id="tr-to" value={to} onChange={(e) => setTo(e.target.value)}>
              {destinations.map((r) => (
                <option key={r.location.id} value={r.location.id}>{treeLabel(r)}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="tr-qty">Quantity to move</label>
            <input id="tr-qty" type="number" inputMode="decimal" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="tr-reason">Note <span className="hint">(optional)</span></label>
            <input id="tr-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <p className="muted">If the destination already has this item (same barcode, or same name and unit), the quantity is added to it.</p>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
            <button type="submit" disabled={busy}><TransferIcon />Transfer</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
