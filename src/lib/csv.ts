import { STORAGE_LABELS, type Item, type Unit } from "./types";

/** Quote a value for CSV; neutralize text that spreadsheets would run as a formula. */
function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let s = value;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Barcodes are often all digits with leading zeros; keep them as text in Excel and Google Sheets. */
function barcodeCell(code: string | null): string {
  if (!code) return "";
  return /^\d+$/.test(code) ? `"=""${code}"""` : cell(code);
}

export interface CsvOptions {
  items: Item[];
  units: Unit[];
  /** Full location path for an item, e.g. "South East Coastal Region › Dunn, NC" */
  locationLabel: (locationId: string) => string;
}

export function inventoryCsv({ items, units, locationLabel }: CsvOptions): string {
  const unitLabel = (code: string) => units.find((u) => u.code === code)?.label ?? code;
  const header = [
    "Location",
    "Item",
    "Barcode",
    "Quantity",
    "Unit",
    "Storage",
    "Weight per item",
    "Weight unit",
    "Received from",
    "Tags",
    "Unit value (USD)",
    "Total value (USD)",
    "Notes",
    "Last updated",
  ];
  const rows = items.map((i) =>
    [
      cell(locationLabel(i.location_id)),
      cell(i.name),
      barcodeCell(i.barcode),
      cell(Number(i.quantity)),
      cell(unitLabel(i.unit)),
      cell(STORAGE_LABELS[i.storage_code]),
      cell(i.weight != null ? Number(i.weight) : null),
      cell(i.weight != null ? i.weight_unit : null),
      cell(i.vendor?.name),
      cell((i.item_tags ?? []).map((t) => t.tag.name).join("; ")),
      cell(Number(i.unit_value).toFixed(2)),
      cell(Number(i.total_value).toFixed(2)),
      cell(i.notes),
      cell(new Date(i.updated_at).toISOString().slice(0, 10)),
    ].join(","),
  );
  // Byte-order mark so Excel reads the file as UTF-8 (names like "Dunn, NC › Pantry" stay intact)
  return "﻿" + [header.join(","), ...rows].join("\r\n") + "\r\n";
}

export function downloadCsv(csv: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
