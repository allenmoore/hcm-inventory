import JsBarcode from "jsbarcode";
import { jsPDF } from "jspdf";

export interface Label {
  name: string;
  code: string;
}

export type LabelFormat = "avery5160" | "single";

// Avery 5160: 3 columns x 10 rows on US Letter, measured in inches
const SHEET = { cols: 3, rows: 10, w: 2.625, h: 1, left: 0.1875, top: 0.5, pitchX: 2.75, pitchY: 1 };
const SINGLE = { w: 2.25, h: 1.25 };
export const SHEET_SIZE = SHEET.cols * SHEET.rows;

/** Code 128 reads any text, so retail numbers and HCM- codes print the same way. */
function barcodeImage(code: string): { data: string; modules: number } {
  const canvas = document.createElement("canvas");
  // 2 px per bar width, with a 10-bar quiet zone on each side
  JsBarcode(canvas, code, { format: "CODE128", width: 2, height: 100, margin: 20, displayValue: false });
  return { data: canvas.toDataURL("image/png"), modules: canvas.width / 2 };
}

function fitText(doc: jsPDF, text: string, maxWidth: number): string {
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && doc.getTextWidth(`${t}…`) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function drawLabel(doc: jsPDF, label: Label, x: number, y: number, w: number, h: number) {
  const pad = 0.08;
  const inner = w - pad * 2;
  const nameSize = h >= 1.2 ? 10 : 9;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(nameSize);
  doc.setTextColor(0);
  doc.text(fitText(doc, label.name, inner), x + w / 2, y + pad + nameSize / 72, { align: "center" });

  const img = barcodeImage(label.code);
  // Keep bars at most 0.02 in wide so short codes don't print as huge blocks
  const barW = Math.min(inner, img.modules * 0.02);
  const top = y + pad + nameSize / 72 + 0.05;
  const codeSize = 8;
  const barH = h - (top - y) - pad - codeSize / 72 - 0.04;
  doc.addImage(img.data, "PNG", x + (w - barW) / 2, top, barW, barH);

  doc.setFont("courier", "normal");
  doc.setFontSize(codeSize);
  doc.text(label.code, x + w / 2, y + h - pad, { align: "center" });
}

/**
 * A PDF of barcode labels. On a sheet, `startAt` skips used labels (1 = top-left, 30 = bottom-right)
 * so a partly used sheet can go back through the printer.
 */
export function buildLabelsPdf(labels: Label[], format: LabelFormat, startAt = 1): jsPDF {
  if (format === "single") {
    const doc = new jsPDF({ unit: "in", format: [SINGLE.w, SINGLE.h], orientation: "landscape" });
    labels.forEach((l, i) => {
      if (i > 0) doc.addPage([SINGLE.w, SINGLE.h], "landscape");
      drawLabel(doc, l, 0, 0, SINGLE.w, SINGLE.h);
    });
    return doc;
  }

  const doc = new jsPDF({ unit: "in", format: "letter", orientation: "portrait" });
  let slot = Math.min(Math.max(1, Math.floor(startAt)), SHEET_SIZE) - 1;
  labels.forEach((l, i) => {
    if (i > 0 && slot === 0) doc.addPage("letter", "portrait");
    const col = slot % SHEET.cols;
    const row = Math.floor(slot / SHEET.cols);
    drawLabel(doc, l, SHEET.left + col * SHEET.pitchX, SHEET.top + row * SHEET.pitchY, SHEET.w, SHEET.h);
    slot = (slot + 1) % SHEET_SIZE;
  });
  return doc;
}
