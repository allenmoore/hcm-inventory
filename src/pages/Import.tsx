import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "../components/Alert";
import { useApp } from "../lib/auth";
import { functionError, getFunction } from "../lib/functions";
import { compressImage, uploadCompressedImage } from "../lib/images";
import {
  FIELD_LABELS, REQUIRED, checkRows, mapColumns, parseCsv, type ColumnMap, type ImportRow,
} from "../lib/importCsv";
import { errorMessage, supabase } from "../lib/supabase";
import { ImportIcon, InventoryIcon, UploadIcon } from "../components/icons";

const MAX_ROWS = 5000;
const BATCH = 500;

interface Checked {
  fileName: string;
  map: ColumnMap;
  rows: ImportRow[];
}

interface Result {
  added: number;
  skipped: number;
  photosAdded: number;
  photoProblems: { line: number; name: string; reason: string }[];
}

/** Run tasks a few at a time. */
async function pool<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await run(items[next++]);
    }),
  );
}

export function Import() {
  const { locations, units, tags, vendorsFor, reloadLookups } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);

  const reset = () => {
    setChecked(null);
    setResult(null);
    setError(null);
    setOnlyProblems(false);
    if (fileInput.current) fileInput.current.value = "";
  };

  const readFile = async (file: File) => {
    reset();
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      return setError("Choose a .csv file. In Excel or Google Sheets, use File → Save as / Download → CSV.");
    }
    if (file.size > 10 * 1024 * 1024) return setError("That file is larger than 10 MB.");
    setBusy(true);
    try {
      const all = parseCsv(await file.text());
      if (all.length < 2) throw new Error("The file has no rows under the heading row.");
      if (all.length - 1 > MAX_ROWS) throw new Error(`The file has ${all.length - 1} rows. Import at most ${MAX_ROWS} at a time.`);
      const map = mapColumns(all[0]);

      // Items already in inventory, to leave alone (admins see every location)
      const existingItems = new Set<string>();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("items").select("location_id, name").range(from, from + 999);
        if (error) throw error;
        data.forEach((i) => existingItems.add(`${i.location_id}|${i.name.toLowerCase()}`));
        if (data.length < 1000) break;
      }

      const rows = map.missing.length ? [] : checkRows(all.slice(1), map, { locations, units, existingItems });
      setChecked({ fileName: file.name, map, rows });
      setOnlyProblems(rows.some((r) => r.errors.length > 0));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = useMemo(() => checked?.rows.filter((r) => r.payload && !r.existing) ?? [], [checked]);
  const problems = checked?.rows.filter((r) => r.errors.length > 0) ?? [];
  const existing = checked?.rows.filter((r) => r.existing && r.errors.length === 0) ?? [];
  const photoLinks = new Set(ready.map((r) => r.imageUrl).filter(Boolean));

  // What the import will create
  const newTags = useMemo(() => {
    const known = new Set(tags.map((t) => t.name.toLowerCase()));
    const out = new Map<string, string>();
    ready.forEach((r) => r.payload!.tags.forEach((t) => !known.has(t.toLowerCase()) && out.set(t.toLowerCase(), t)));
    return [...out.values()];
  }, [ready, tags]);
  const newVendors = useMemo(() => {
    const out = new Map<string, string>();
    ready.forEach((r) => {
      const p = r.payload!;
      if (!p.vendor_name) return;
      const found = vendorsFor(p.location_id).some((v) => v.name.toLowerCase() === p.vendor_name!.toLowerCase());
      if (!found) out.set(`${p.location_id}|${p.vendor_name.toLowerCase()}`, `${p.vendor_name} (${r.locationLabel})`);
    });
    return [...out.values()];
  }, [ready, vendorsFor]);

  const runImport = async () => {
    if (!checked || ready.length === 0) return;
    const skippedNote = problems.length ? ` ${problems.length} row${problems.length === 1 ? "" : "s"} with problems will be left out.` : "";
    if (!confirm(`Add ${ready.length} item${ready.length === 1 ? "" : "s"} to inventory?${skippedNote}`)) return;
    setBusy(true);
    setError(null);
    const res: Result = { added: 0, skipped: 0, photosAdded: 0, photoProblems: [] };
    try {
      // 1. Items, in batches (each batch is all-or-nothing)
      const ids: (string | null)[] = [];
      for (let i = 0; i < ready.length; i += BATCH) {
        setProgress(`Adding items… ${Math.min(i + BATCH, ready.length)} of ${ready.length}`);
        const { data, error } = await supabase.rpc("import_items", { p_rows: ready.slice(i, i + BATCH).map((r) => r.payload) });
        if (error) {
          throw new Error(
            `${errorMessage(error)}${i > 0 ? ` (the first ${i} items were already added)` : ""}`,
          );
        }
        ids.push(...(data as (string | null)[]));
      }
      res.added = ids.filter(Boolean).length;
      res.skipped = ids.length - res.added;

      // 2. Photos: download each link once, then give every item its own copy
      const byUrl = new Map<string, { id: string; row: ImportRow }[]>();
      ready.forEach((row, i) => {
        if (!row.imageUrl || !ids[i]) return;
        byUrl.set(row.imageUrl, [...(byUrl.get(row.imageUrl) ?? []), { id: ids[i]!, row }]);
      });
      const total = [...byUrl.values()].reduce((n, l) => n + l.length, 0);
      let done = 0;
      setProgress(total ? `Adding photos… 0 of ${total}` : "");
      await pool([...byUrl.entries()], 3, async ([url, targets]) => {
        let photo: Blob;
        try {
          const r = await getFunction("import-photo", { url });
          if (!r.ok) throw await functionError(r, "Couldn't download the photo.");
          photo = await compressImage(await r.blob());
        } catch (e) {
          targets.forEach((t) => res.photoProblems.push({ line: t.row.line, name: t.row.name, reason: errorMessage(e) }));
          done += targets.length;
          setProgress(`Adding photos… ${done} of ${total}`);
          return;
        }
        for (const t of targets) {
          try {
            const path = await uploadCompressedImage(photo);
            const { error } = await supabase.from("items").update({ image_path: path }).eq("id", t.id);
            if (error) {
              await supabase.storage.from("item-images").remove([path]);
              throw error;
            }
            res.photosAdded++;
          } catch (e) {
            res.photoProblems.push({ line: t.row.line, name: t.row.name, reason: errorMessage(e) });
          }
          done++;
          setProgress(`Adding photos… ${done} of ${total}`);
        }
      });
      res.photoProblems.sort((a, b) => a.line - b.line);
      setResult(res);
      setChecked(null);
      if (fileInput.current) fileInput.current.value = "";
      await reloadLookups();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  const shown = checked ? (onlyProblems ? problems : checked.rows) : [];

  return (
    <>
      <div className="page-head"><h1>Import</h1></div>
      <Alert>{error}</Alert>

      {result && (
        <div className="card stack">
          <h2>Import finished</h2>
          <Alert kind="success">
            Added {result.added} item{result.added === 1 ? "" : "s"}
            {result.photosAdded > 0 && <> and {result.photosAdded} photo{result.photosAdded === 1 ? "" : "s"}</>}.
            {result.skipped > 0 && <> {result.skipped === 1 ? "1 was" : `${result.skipped} were`} already in inventory and were left alone.</>}
          </Alert>
          {result.photoProblems.length > 0 && (
            <div className="alert alert-info">
              <div>
                {result.photoProblems.length === 1 ? "1 item was" : `${result.photoProblems.length} items were`} added
                without a photo. You can add one from the item&rsquo;s page.
              </div>
              <ul className="import-problems">
                {result.photoProblems.map((p) => (
                  <li key={p.line}>Line {p.line}, {p.name}: {p.reason}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="row">
            <Link className="btn" to="/"><InventoryIcon />Go to inventory</Link>
            <button className="btn-secondary" onClick={reset}><UploadIcon />Import another file</button>
          </div>
        </div>
      )}

      {!result && (
        <div className="card stack">
          <h2>Import items from a CSV file</h2>
          <p>
            Add many items at once from a spreadsheet saved as CSV. Each row becomes one item. You&rsquo;ll see every row
            checked before anything is added.
          </p>
          <details className="import-help">
            <summary>Columns the file needs</summary>
            <ul>
              <li><strong>Required:</strong> {REQUIRED.map((f) => FIELD_LABELS[f]).join(", ")}.</li>
              <li>
                <strong>Optional:</strong> Barcode, Weight per item, Weight unit (oz, lb, g or kg), Received from, Tags
                (separated by semicolons), Unit value (USD), Notes, Image URL.
              </li>
              <li><strong>Location</strong> is a location name exactly as under Manage → Locations.</li>
              <li><strong>Unit</strong> is one of: {units.map((u) => u.label).join(", ")}.</li>
              <li><strong>Storage</strong> is Dry, Cooler or Freezer.</li>
              <li>New vendors and tags are created. A vendor is matched at the item&rsquo;s location or a location above it.</li>
              <li>An item already at that location (same name) is left alone, so importing the same file twice doesn&rsquo;t double up.</li>
              <li>Photos are copied from the Image URL links, which must work without signing in.</li>
              <li>A file from <strong>Reports → Export CSV</strong> can be imported as is.</li>
            </ul>
          </details>
          <div className="row">
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])}
            />
            <button className={checked ? "btn-secondary" : ""} onClick={() => fileInput.current?.click()} disabled={busy}>
              <UploadIcon />
              {checked ? "Choose a different file" : "Choose CSV file"}
            </button>
            {checked && <span className="muted">{checked.fileName}</span>}
          </div>
        </div>
      )}

      {checked && checked.map.missing.length > 0 && (
        <Alert>
          The file is missing {checked.map.missing.length === 1 ? "a column" : "columns"}:{" "}
          <strong>{checked.map.missing.map((f) => FIELD_LABELS[f]).join(", ")}</strong>. Check the heading row (the first line).
        </Alert>
      )}

      {checked && checked.rows.length > 0 && (
        <div className="card stack">
          <h2>Check before importing</h2>
          <ul className="import-summary">
            <li><strong>{ready.length}</strong> item{ready.length === 1 ? "" : "s"} ready to add</li>
            {problems.length > 0 && (
              <li className="text-error"><strong>{problems.length}</strong> row{problems.length === 1 ? "" : "s"} with problems (left out; fix them in the file and choose it again)</li>
            )}
            {existing.length > 0 && <li><strong>{existing.length}</strong> already in inventory (left alone)</li>}
            {photoLinks.size > 0 && (
              <li>
                <strong>{ready.filter((r) => r.imageUrl).length}</strong> photos from {photoLinks.size} link
                {photoLinks.size === 1 ? "" : "s"}
              </li>
            )}
            {newVendors.length > 0 && <li>New vendors: {newVendors.join("; ")}</li>}
            {newTags.length > 0 && <li>New tags: {newTags.join(", ")}</li>}
            {checked.map.ignored.length > 0 && <li className="muted">Columns not used: {checked.map.ignored.join(", ")}</li>}
          </ul>

          {problems.length > 0 && (
            <label className="row" style={{ fontWeight: "normal", color: "var(--gray)" }}>
              <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Show only rows with problems
            </label>
          )}

          <div className="table-wrap stack-mobile">
            <table>
              <thead>
                <tr>
                  <th>Line</th>
                  <th>Item</th>
                  <th>Location</th>
                  <th>Quantity</th>
                  <th>Storage</th>
                  <th>Photo</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.line} className={r.errors.length ? "row-error" : ""}>
                    <td data-label="Line">{r.line}</td>
                    <td className="stack-title"><strong>{r.name || <span className="muted">(no name)</span>}</strong></td>
                    <td data-label="Location">{r.locationLabel}</td>
                    <td data-label="Quantity">{r.quantity} {r.unitLabel}</td>
                    <td data-label="Storage">{r.storageLabel}</td>
                    <td data-label="Photo">{r.imageUrl ? "Yes" : <span className="muted">None</span>}</td>
                    <td data-label="Status">
                      {r.errors.length > 0 ? (
                        <ul className="import-errors">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>
                      ) : r.existing ? (
                        <span className="muted">Already in inventory</span>
                      ) : (
                        <span className="badge badge-ok">Ready</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="row">
            <button onClick={runImport} disabled={busy || ready.length === 0}>
              <ImportIcon />
              Import {ready.length} item{ready.length === 1 ? "" : "s"}
            </button>
            <button className="btn-secondary" onClick={reset} disabled={busy}>Cancel</button>
            {progress && <span className="muted" role="status">{progress}</span>}
          </div>
          {busy && progress && <p className="muted">Keep this page open until the import finishes.</p>}
        </div>
      )}
    </>
  );
}
