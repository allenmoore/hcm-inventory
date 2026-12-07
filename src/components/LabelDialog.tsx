import { useState } from "react";
import type { Label, LabelFormat } from "../lib/labels";
import { errorMessage } from "../lib/supabase";
import { Modal } from "./Modal";
import { CloseIcon, DownloadIcon, PrintIcon } from "./icons";

const FORMATS: { value: LabelFormat; label: string; hint: string }[] = [
  { value: "avery5160", label: "Letter sheet, 30 labels", hint: "Avery 5160 / 8160 and compatible, 2⅝ × 1 in" },
  { value: "single", label: "Label printer", hint: "One 2¼ × 1¼ in label per page (DYMO, Zebra, Rollo and similar)" },
];
const FORMAT_KEY = "hcm.labelFormat";

/** Print barcode labels for one item or many. The labels scan with the app's Scan page. */
export function LabelDialog({
  labels,
  title,
  fileName,
  defaultCopies = 1,
  onClose,
}: {
  labels: Label[];
  title: string;
  fileName: string;
  defaultCopies?: number;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<LabelFormat>(() => (localStorage.getItem(FORMAT_KEY) as LabelFormat) || "avery5160");
  const [copies, setCopies] = useState(String(defaultCopies));
  const [startAt, setStartAt] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copiesN = Math.floor(Number(copies));
  const startN = Math.floor(Number(startAt));
  const valid = copiesN >= 1 && copiesN <= 300 && (format === "single" || (startN >= 1 && startN <= 30));
  const total = valid ? labels.length * copiesN : 0;
  const sheets = format === "avery5160" && valid ? Math.ceil((total + startN - 1) / 30) : 0;

  const make = async (mode: "download" | "print") => {
    if (!valid || total === 0) return;
    if (total > 3000) return setError("That's more than 3,000 labels. Print fewer at a time.");
    setBusy(true);
    setError(null);
    try {
      localStorage.setItem(FORMAT_KEY, format);
      const { buildLabelsPdf } = await import("../lib/labels");
      const all = labels.flatMap((l) => Array.from({ length: copiesN }, () => l));
      const doc = buildLabelsPdf(all, format, startN);
      if (mode === "download") doc.save(`${fileName}.pdf`);
      else {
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
    <Modal title={title} onClose={onClose}>
      <div className="stack">
        {error && <div className="alert alert-error">{error}</div>}
        <fieldset className="field label-formats">
          <legend>Label type</legend>
          {FORMATS.map((f) => (
            <label key={f.value} className="radio-row">
              <input type="radio" name="label-format" value={f.value} checked={format === f.value} onChange={() => setFormat(f.value)} />
              <span>
                <strong>{f.label}</strong>
                <span className="muted"> · {f.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="grid grid-2">
          <div className="field">
            <label htmlFor="label-copies">{labels.length > 1 ? "Labels per item" : "Number of labels"}</label>
            <input id="label-copies" type="number" inputMode="numeric" min="1" max="300" value={copies} onChange={(e) => setCopies(e.target.value)} />
          </div>
          {format === "avery5160" && (
            <div className="field">
              <label htmlFor="label-start">Start at label</label>
              <input id="label-start" type="number" inputMode="numeric" min="1" max="30" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
            </div>
          )}
        </div>
        <p className="muted" style={{ margin: 0 }}>
          {!valid
            ? format === "avery5160"
              ? "Enter 1–300 labels and a starting label from 1 to 30 (1 is top left, counting across)."
              : "Enter 1–300 labels."
            : format === "avery5160"
              ? `${total} label${total === 1 ? "" : "s"} on ${sheets} sheet${sheets === 1 ? "" : "s"}. Start at a later label to reuse a partly used sheet (1 is top left, counting across). Print at 100% / “Actual size”.`
              : `${total} label${total === 1 ? "" : "s"}. Choose the 2¼ × 1¼ in label size in your printer settings and print at 100%.`}
        </p>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Close</button>
        <button type="button" className="btn-secondary" disabled={!valid || busy} onClick={() => make("download")}><DownloadIcon />Download PDF</button>
        <button type="button" disabled={!valid || busy} onClick={() => make("print")}><PrintIcon />{busy ? "Preparing…" : "Print"}</button>
      </div>
    </Modal>
  );
}
