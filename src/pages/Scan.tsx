import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BarcodeScanner } from "../components/LazyBarcodeScanner";
import { useApp, useLocationName } from "../lib/auth";
import { supabase } from "../lib/supabase";

/** Scan a barcode to jump to the item at your location, or start adding it. */
export function Scan() {
  const { locationId, canManage } = useApp();
  const locationName = useLocationName(locationId);
  const navigate = useNavigate();
  const [scanning, setScanning] = useState(true);
  const [notFound, setNotFound] = useState<string | null>(null);

  const onDetected = useCallback(
    async (code: string) => {
      setScanning(false);
      const { data } = await supabase
        .from("items")
        .select("id")
        .eq("location_id", locationId!)
        .eq("barcode", code)
        .order("quantity", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) navigate(`/items/${data.id}`);
      else setNotFound(code);
    },
    [locationId, navigate],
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
                <Link className="btn" to={`/items/new?barcode=${encodeURIComponent(notFound)}`}>Add this item</Link>
              </div>
            ) : (
              " Ask a location manager to add it."
            )}
          </div>
        )}
        <button onClick={() => { setNotFound(null); setScanning(true); }}>Scan again</button>
      </div>
      {scanning && <BarcodeScanner onDetected={onDetected} onClose={() => setScanning(false)} />}
    </>
  );
}
