import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { BRAND } from "../brand";
import { formatMoney, formatQty } from "./format";
import { STORAGE_LABELS, type Item, type Location, type Unit } from "./types";

async function loadImage(src: string): Promise<{ data: string; width: number; height: number } | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    const data = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    const img = new Image();
    img.src = data;
    await img.decode();
    return { data, width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    return null;
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export interface ReportGroup {
  title: string;
  items: Item[];
}

export interface ReportOptions {
  location: Location;
  /** Full path, e.g. "South East Coastal Region › Dunn, NC" */
  locationTitle?: string;
  includesSubLocations?: boolean;
  items: Item[];
  /** When set, items are listed in these sections, each with a subtotal. */
  groups?: ReportGroup[];
  units: Unit[];
  preparedBy: string;
}

/** Inventory report for one location. Layout is a first draft; content to be finalized with HCM. */
export async function buildInventoryReport({
  location,
  locationTitle,
  includesSubLocations,
  items,
  groups,
  units,
  preparedBy,
}: ReportOptions): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 36;
  const navy = hexToRgb(BRAND.colors.navy);
  const gray = hexToRgb(BRAND.colors.gray);
  const unitLabel = (code: string) => units.find((u) => u.code === code)?.label ?? code;

  // Header: standard horizontal logo with clear space, then title block
  const logo = await loadImage(BRAND.logo.standard);
  let headerBottom = margin;
  if (logo) {
    const h = 40;
    const w = (logo.width / logo.height) * h;
    doc.addImage(logo.data, "PNG", margin, margin, w, h);
    headerBottom = margin + h;
  } else {
    doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(...navy);
    doc.text(BRAND.name, margin, margin + 20);
    headerBottom = margin + 24;
  }

  doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(0, 0, 0);
  doc.text("Inventory report", pageW - margin, margin + 16, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(...gray);
  // jsPDF's built-in fonts don't include "›", so use ">" in the PDF
  const title = (locationTitle || location.name).replace(/ › /g, " > ");
  doc.text(title, pageW - margin, margin + 32, { align: "right" });
  if (includesSubLocations) {
    doc.text("Including all locations under it", pageW - margin, margin + 46, { align: "right" });
  }
  doc.text(
    new Date().toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" }),
    pageW - margin,
    margin + (includesSubLocations ? 60 : 46),
    { align: "right" },
  );

  // Summary
  const totalValue = items.reduce((s, i) => s + Number(i.total_value), 0);
  const y = Math.max(headerBottom, margin + (includesSubLocations ? 60 : 46)) + 30;
  doc.setDrawColor(...navy).setLineWidth(1).line(margin, y - 12, pageW - margin, y - 12);
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...navy);
  doc.text(`Items: ${items.length}`, margin, y + 4);
  doc.text(`Total value: ${formatMoney(totalValue)}`, margin + 140, y + 4);
  if (location.address) {
    doc.setFont("helvetica", "normal").setTextColor(...gray);
    doc.text(location.address, pageW - margin, y + 4, { align: "right" });
  }

  const row = (i: Item) => [
    i.name,
    i.barcode ?? "",
    formatQty(i.quantity),
    unitLabel(i.unit),
    STORAGE_LABELS[i.storage_code],
    i.weight != null ? `${formatQty(i.weight)} ${i.weight_unit ?? ""}`.trim() : "",
    i.vendor?.name ?? "",
    (i.item_tags ?? []).map((t) => t.tag.name).join(", "),
    formatMoney(i.unit_value),
    formatMoney(i.total_value),
  ];

  autoTable(doc, {
    startY: y + 18,
    margin: { left: margin, right: margin, bottom: 40 },
    head: [["Item", "Barcode", "Qty", "Unit", "Storage", "Weight", "Received from", "Tags", "Unit value", "Total value"]],
    body: groups
      ? groups.flatMap((g) => [
          [{ content: g.title.replace(/ › /g, " > "), colSpan: 10, styles: { fillColor: [228, 233, 236], textColor: navy, fontStyle: "bold" as const } }],
          ...g.items.map(row),
          [
            { content: `Subtotal (${g.items.length} items)`, colSpan: 9, styles: { halign: "right" as const, fontStyle: "bold" as const } },
            { content: formatMoney(g.items.reduce((s, i) => s + Number(i.total_value), 0)), styles: { halign: "right" as const, fontStyle: "bold" as const } },
          ],
        ])
      : items.map(row),
    foot: [["Total", "", "", "", "", "", "", "", "", formatMoney(totalValue)]],
    styles: { font: "helvetica", fontSize: 8.5, textColor: gray, cellPadding: 4 },
    headStyles: { fillColor: navy, textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: [240, 242, 244], textColor: navy, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [247, 248, 249] },
    columnStyles: {
      0: { textColor: [0, 0, 0], fontStyle: "bold" },
      2: { halign: "right" },
      8: { halign: "right" },
      9: { halign: "right" },
    },
  });

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...gray);
    doc.text(`${BRAND.name} · Prepared by ${preparedBy}`, margin, pageH - 20);
    doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 20, { align: "right" });
  }

  return doc;
}
