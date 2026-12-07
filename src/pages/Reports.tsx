import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "../components/Alert";
import { LabelDialog } from "../components/LabelDialog";
import { addressLines, hasAddress } from "../lib/address";
import { useApp } from "../lib/auth";
import { downloadCsv, inventoryCsv } from "../lib/csv";
import { formatMoney } from "../lib/format";
import { descendantIds, hasChildren, locationPath, locationTree, treeLabel } from "../lib/locations";
import { errorMessage, supabase } from "../lib/supabase";
import { ITEM_SELECT, type Item } from "../lib/types";
import { CsvIcon, DownloadIcon, LabelIcon, PrintIcon } from "../components/icons";

export function Reports() {
  const { viewableLocations, locationId, profile, units, isAdmin } = useApp();
  const options = locationTree(viewableLocations);
  const [selected, setSelected] = useState(locationId ?? options[0]?.location.id ?? "");
  const [includeSubs, setIncludeSubs] = useState(true);
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);

  const hasSubs = selected ? hasChildren(selected, viewableLocations) : false;
  const rollUp = hasSubs && includeSubs;
  const scope = selected ? (rollUp ? descendantIds(selected, viewableLocations) : [selected]).join(",") : "";

  useEffect(() => {
    if (!scope) return;
    supabase
      .from("items")
      .select(ITEM_SELECT)
      .in("location_id", scope.split(","))
      .order("storage_code")
      .order("name")
      .then(({ data, error }) => {
        if (error) setError(errorMessage(error));
        else setItems((data as Item[]) ?? []);
      });
  }, [scope]);

  const reportItems = includeEmpty ? items : items.filter((i) => Number(i.quantity) > 0);
  const location = viewableLocations.find((l) => l.id === selected);
  const labelItems = reportItems.filter((i) => i.barcode);
  // Locations that will appear in the PDF without an address: the report's own, plus sections when rolled up
  const printedIds = rollUp ? [selected, ...new Set(reportItems.map((i) => i.location_id))] : [selected];
  const missingAddress = viewableLocations.filter((l) => printedIds.includes(l.id) && !hasAddress(l));

  const fileBase = location
    ? `HCM-inventory-${location.name.replace(/[^a-z0-9]+/gi, "-")}-${new Date().toISOString().slice(0, 10)}`
    : "";

  const exportCsv = () => {
    if (!location) return;
    setError(null);
    // Same order as the PDF: locations in tree order, then the PDF's item order within each
    const order = new Map(options.map((r, i) => [r.location.id, i]));
    const rows = [...reportItems].sort((a, b) => (order.get(a.location_id) ?? 0) - (order.get(b.location_id) ?? 0));
    downloadCsv(
      inventoryCsv({ items: rows, units, locationLabel: (id) => locationPath(id, viewableLocations) }),
      `${fileBase}.csv`,
    );
  };

  const make = async (mode: "download" | "print") => {
    if (!location) return;
    setBusy(true);
    setError(null);
    try {
      const { buildInventoryReport } = await import("../lib/report");
      // Group by location in tree order when sub-locations are included
      const order = new Map(options.map((r, i) => [r.location.id, i]));
      const groups = rollUp
        ? scope
            .split(",")
            .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
            .map((id) => ({
              title: locationPath(id, viewableLocations),
              address: addressLines(viewableLocations.find((l) => l.id === id) ?? {}),
              items: reportItems.filter((i) => i.location_id === id),
            }))
            .filter((g) => g.items.length > 0)
        : undefined;
      const doc = await buildInventoryReport({
        location,
        locationTitle: locationPath(location.id, viewableLocations),
        includesSubLocations: rollUp,
        items: reportItems,
        groups,
        units,
        preparedBy: profile?.full_name || profile?.email || "",
      });
      const fileName = `${fileBase}.pdf`;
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
        <p>Every item at a location, with quantities and values: as a PDF with the Hope Center Ministries logo, or as a CSV file for Excel or Google Sheets.</p>
        <div className="field" style={{ maxWidth: 420 }}>
          <label htmlFor="r-loc">Location</label>
          <select id="r-loc" value={selected} onChange={(e) => setSelected(e.target.value)} disabled={options.length < 2}>
            {options.map((r) => <option key={r.location.id} value={r.location.id}>{treeLabel(r)}</option>)}
          </select>
          {location && hasAddress(location) && <div className="hint" style={{ whiteSpace: "pre-line" }}>{addressLines(location).join("\n")}</div>}
        </div>
        {missingAddress.length > 0 && (
          <div className="alert alert-info">
            No address on file for{" "}
            <strong>{missingAddress.map((l) => locationPath(l.id, viewableLocations)).join("; ")}</strong>. The PDF will say
            &ldquo;No address on file&rdquo;.{" "}
            {isAdmin ? <Link to="/locations">Add addresses under Locations.</Link> : "Ask an admin to add it under Locations."}
          </div>
        )}
        {hasSubs && (
          <label className="row" style={{ fontWeight: "normal", color: "var(--gray)" }}>
            <input type="checkbox" checked={includeSubs} onChange={(e) => setIncludeSubs(e.target.checked)} /> Include the locations under {location?.name} (grouped, with subtotals)
          </label>
        )}
        <label className="row" style={{ fontWeight: "normal", color: "var(--gray)" }}>
          <input type="checkbox" checked={includeEmpty} onChange={(e) => setIncludeEmpty(e.target.checked)} /> Include items with zero on hand
        </label>
        <p>
          <strong>{reportItems.length}</strong> items · total value{" "}
          <strong>{formatMoney(reportItems.reduce((s, i) => s + Number(i.total_value), 0))}</strong>
        </p>
        <div className="row">
          <button onClick={() => make("download")} disabled={busy || !location}><DownloadIcon />Download PDF</button>
          <button className="btn-secondary" onClick={() => make("print")} disabled={busy || !location}><PrintIcon />Print report</button>
          <button className="btn-secondary" onClick={exportCsv} disabled={busy || !location || reportItems.length === 0}><CsvIcon />Export CSV</button>
        </div>
      </div>
      <div className="card stack">
        <h2>Barcode labels</h2>
        <p>
          One label for each item in this report that has a barcode
          {labelItems.length < reportItems.length && (
            <> ({reportItems.length - labelItems.length} without a barcode; open an item and choose <em>Create barcode</em> to give it one)</>
          )}
          .
        </p>
        <div className="row">
          <button className="btn-secondary" onClick={() => setLabelsOpen(true)} disabled={!location || labelItems.length === 0}>
            <LabelIcon />
            Print labels ({labelItems.length})
          </button>
        </div>
      </div>
      {labelsOpen && location && (
        <LabelDialog
          title={`Labels for ${location.name}`}
          labels={labelItems.map((i) => ({ name: i.name, code: i.barcode! }))}
          fileName={`${fileBase}-labels`}
          onClose={() => setLabelsOpen(false)}
        />
      )}
    </>
  );
}
