import { useEffect, useState } from "react";
import { Alert } from "../components/Alert";
import { useApp } from "../lib/auth";
import { formatMoney } from "../lib/format";
import { errorMessage, supabase } from "../lib/supabase";
import { ITEM_SELECT, type Item } from "../lib/types";

export function Reports() {
  const { locations, locationId, isAdmin, profile, units } = useApp();
  const available = isAdmin ? locations : locations.filter((l) => l.id === profile?.location_id);
  const [selected, setSelected] = useState(locationId ?? available[0]?.id ?? "");
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!selected) return;
    supabase
      .from("items")
      .select(ITEM_SELECT)
      .eq("location_id", selected)
      .order("storage_code")
      .order("name")
      .then(({ data, error }) => {
        if (error) setError(errorMessage(error));
        else setItems((data as Item[]) ?? []);
      });
  }, [selected]);

  const reportItems = includeEmpty ? items : items.filter((i) => Number(i.quantity) > 0);
  const location = locations.find((l) => l.id === selected);

  const make = async (mode: "download" | "print") => {
    if (!location) return;
    setBusy(true);
    setError(null);
    try {
      const { buildInventoryReport } = await import("../lib/report");
      const doc = await buildInventoryReport({
        location,
        items: reportItems,
        units,
        preparedBy: profile?.full_name || profile?.email || "",
      });
      const fileName = `HCM-inventory-${location.name.replace(/[^a-z0-9]+/gi, "-")}-${new Date().toISOString().slice(0, 10)}.pdf`;
      if (mode === "download") {
        doc.save(fileName);
      } else {
        doc.autoPrint();
        window.open(doc.output("bloburl"), "_blank");
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head"><h1>Reports</h1></div>
      <Alert>{error}</Alert>
      <div className="card stack">
        <h2>Location inventory report</h2>
        <p>A PDF of every item at one location, with quantities, values and the Hope Center Ministries logo.</p>
        <div className="field" style={{ maxWidth: 360 }}>
          <label htmlFor="r-loc">Location</label>
          <select id="r-loc" value={selected} onChange={(e) => setSelected(e.target.value)} disabled={!isAdmin}>
            {available.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
        <label className="row" style={{ fontWeight: "normal", color: "var(--gray)" }}>
          <input type="checkbox" checked={includeEmpty} onChange={(e) => setIncludeEmpty(e.target.checked)} /> Include items with zero on hand
        </label>
        <p>
          <strong>{reportItems.length}</strong> items · total value{" "}
          <strong>{formatMoney(reportItems.reduce((s, i) => s + Number(i.total_value), 0))}</strong>
        </p>
        <div className="row">
          <button onClick={() => make("download")} disabled={busy || !location}>Download PDF</button>
          <button className="btn-secondary" onClick={() => make("print")} disabled={busy || !location}>Print report</button>
        </div>
      </div>
    </>
  );
}
