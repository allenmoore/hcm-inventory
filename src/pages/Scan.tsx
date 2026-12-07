import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BarcodeScanner } from "../components/LazyBarcodeScanner";
import { useApp, useLocationPath } from "../lib/auth";
import { descendantIds } from "../lib/locations";
import { supabase } from "../lib/supabase";
import { AddItemIcon, ScanIcon } from "../components/icons";

/** Scan a barcode to jump to the item at your location, or start adding it. */
export function Scan() {
  const { locationId, canManage, viewableLocations } = useApp();
  const locationName = useLocationPath(locationId);
  const navigate = useNavigate();
  const [scanning, setScanning] = useState(true);
  const [notFound, setNotFound] = useState<string | null>(null);

  const onDetected = useCallback(
    async (code: string) => {
      setScanning(false);
      // Look at this location first, then the locations under it
      const scope = descendantIds(locationId!, viewableLocations);
      const { data } = await supabase
        .from("items")
        .select("id, location_id, quantity")
        .in("location_id", scope)
        .eq("barcode", code);
      const rows = data ?? [];
      const best =
        rows.filter((r) => r.location_id === locationId).sort((a, b) => b.quantity - a.quantity)[0] ??
        rows.sort((a, b) => b.quantity - a.quantity)[0];
      if (best) navigate(`/items/${best.id}`);
      else setNotFound(code);
    },
    [locationId, navigate, viewableLocations],
  );

  if (!locationId) return <div className="card"><p>Your account isn't assigned to a location yet.</p></div>;

  return (
    <>
      <div className="page-head"><h1>Scan barcode</h1></div>
      <div className="card stack">
        <p>Scanning at <strong>{locationName}</strong>. If the item is here, it opens. If not, you can add it.</p>
        {notFound && (
          <div className="alert alert-info">
            No item with barcode <strong>{notFound}</strong> at {locationName}.
            {canManage ? (
              <div className="row" style={{ marginTop: 8 }}>
                <Link className="btn" to={`/items/new?barcode=${encodeURIComponent(notFound)}`}><AddItemIcon />Add this item</Link>
              </div>
            ) : (
              " Ask a location manager to add it."
            )}
          </div>
        )}
        <button onClick={() => { setNotFound(null); setScanning(true); }}><ScanIcon />Scan again</button>
      </div>
      {scanning && <BarcodeScanner onDetected={onDetected} onClose={() => setScanning(false)} />}
    </>
  );
}
