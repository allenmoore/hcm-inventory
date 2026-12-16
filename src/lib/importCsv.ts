import { locationPath } from "./locations";
import { STORAGE_LABELS, WEIGHT_UNITS, type Location, type StorageCode, type Unit } from "./types";

/** Split CSV text into rows of cells (RFC 4180: quoted cells, "" inside quotes, commas and line breaks in quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  if (text.charCodeAt(0) === 0xfeff) i = 1; // byte-order mark from Excel
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // Drop blank lines
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export type Field =
  | "location" | "name" | "barcode" | "quantity" | "unit" | "storage" | "weight" | "weight_unit"
  | "vendor" | "tags" | "unit_value" | "notes" | "image_url";

/** Column headings we understand (compared without case, spaces or punctuation). */
const HEADINGS: Record<Field, string[]> = {
  location: ["location", "location name"],
  name: ["item", "item name", "name", "entry name"],
  barcode: ["barcode", "upc"],
  quantity: ["quantity", "qty"],
  unit: ["unit", "units"],
  storage: ["storage", "storage type"],
  weight: ["weight per item", "weight"],
  weight_unit: ["weight unit"],
  vendor: ["received from", "vendor"],
  tags: ["tags", "tag"],
  unit_value: ["unit value (usd)", "unit value", "price", "value per item"],
  notes: ["notes", "note"],
  image_url: ["image url", "photo url", "image", "photo", "picture url"],
};
/** Columns from our own export that are worked out by the app, so they're ignored without a warning. */
const COMPUTED = ["total value (usd)", "total value", "last updated"];
export const REQUIRED: Field[] = ["location", "name", "quantity", "unit", "storage"];
export const FIELD_LABELS: Record<Field, string> = {
  location: "Location", name: "Item", barcode: "Barcode", quantity: "Quantity", unit: "Unit", storage: "Storage",
  weight: "Weight per item", weight_unit: "Weight unit", vendor: "Received from", tags: "Tags",
  unit_value: "Unit value (USD)", notes: "Notes", image_url: "Image URL",
};

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export interface ColumnMap {
  columns: Partial<Record<Field, number>>;
  missing: Field[];
  ignored: string[];
}

export function mapColumns(header: string[]): ColumnMap {
  const columns: Partial<Record<Field, number>> = {};
  const ignored: string[] = [];
  const computed = new Set(COMPUTED.map(key));
  header.forEach((h, i) => {
    const k = key(h);
    const field = (Object.keys(HEADINGS) as Field[]).find((f) => HEADINGS[f].some((name) => key(name) === k));
    if (field && columns[field] === undefined) columns[field] = i;
    else if (h.trim() && !computed.has(k)) ignored.push(h.trim());
  });
  return { columns, missing: REQUIRED.filter((f) => columns[f] === undefined), ignored };
}

/** What the database function takes for one item. */
export interface ImportPayload {
  location_id: string;
  name: string;
  barcode: string | null;
  quantity: number;
  unit: string;
  storage_code: StorageCode;
  weight: number | null;
  weight_unit: string | null;
  vendor_name: string | null;
  tags: string[];
  unit_value: number;
  notes: string | null;
}

export interface ImportRow {
  /** Line number in the file (the header is line 1) */
  line: number;
  name: string;
  locationLabel: string;
  quantity: string;
  unitLabel: string;
  storageLabel: string;
  imageUrl: string | null;
  /** Problems that stop this row from importing */
  errors: string[];
  /** Already in inventory at this location: left alone */
  existing: boolean;
  payload: ImportPayload | null;
}

export interface CheckContext {
  locations: Location[];
  units: Unit[];
  /** "locationId|lower(name)" for items already in inventory */
  existingItems: Set<string>;
}

/** Excel exports: ="00123" keeps leading zeros; a leading ' stops formulas. Undo both. */
function cleanText(s: string | undefined): string {
  let v = (s ?? "").trim();
  const formula = /^="(.*)"$/.exec(v);
  if (formula) v = formula[1];
  if (/^'[=+\-@]/.test(v)) v = v.slice(1);
  return v.trim();
}

function parseNumber(s: string): number | null {
  const v = s.replace(/[$,\s]/g, "");
  if (v === "") return null;
  if (!/^\d*\.?\d+$|^\d+\.$/.test(v)) return NaN;
  return Number(v);
}

const STORAGE_WORDS: Record<string, StorageCode> = {
  dry: "dry", shelf: "dry", pantry: "dry", "non perishable": "dry", ambient: "dry",
  cooler: "cooler", fridge: "cooler", refrigerator: "cooler", refrigerated: "cooler", cold: "cooler",
  freezer: "freezer", frozen: "freezer",
};

function findUnit(text: string, units: Unit[]): Unit | undefined {
  const k = key(text);
  const long = (u: Unit) => u.label.replace(/\s*\(.*\)\s*/, "");
  const exact = units.find((u) => {
    const short = /\(([^)]+)\)/.exec(u.label)?.[1];
    return [u.code, u.label, long(u), short ?? ""].some((n) => n && key(n) === k);
  });
  if (exact) return exact;
  // Singular forms: "Box" for "Boxes", "Can" for "Cans", "Pound" for "Pounds"
  const forms = (s: string) => {
    const b = key(s);
    return [b, b.replace(/s$/, ""), b.replace(/es$/, "")];
  };
  const mine = forms(text);
  return units.find((u) => forms(long(u)).some((f) => f && mine.includes(f)));
}

function findLocation(text: string, locations: Location[]): { location?: Location; error?: string } {
  const k = key(text);
  const byName = locations.filter((l) => key(l.name) === k);
  if (byName.length === 1) return { location: byName[0] };
  const byPath = locations.filter((l) => key(locationPath(l.id, locations)) === k);
  if (byPath.length === 1) return { location: byPath[0] };
  if (byName.length > 1) {
    return { error: `More than one location is called "${text}". Use the full path, e.g. "${locationPath(byName[0].id, locations)}".` };
  }
  return { error: `No location called "${text}". Check Manage → Locations.` };
}

export function checkRows(rows: string[][], map: ColumnMap, ctx: CheckContext): ImportRow[] {
  const seen = new Map<string, number>();
  return rows.map((cells, i) => {
    const line = i + 2;
    const get = (f: Field) => (map.columns[f] === undefined ? "" : cleanText(cells[map.columns[f]!]));
    const errors: string[] = [];

    const name = get("name");
    if (!name) errors.push("Item name is blank.");
    else if (name.length > 200) errors.push("Item name is longer than 200 characters.");

    const locText = get("location");
    let location: Location | undefined;
    if (!locText) errors.push("Location is blank.");
    else {
      const found = findLocation(locText, ctx.locations);
      location = found.location;
      if (found.error) errors.push(found.error);
    }

    const qtyText = get("quantity");
    const quantity = parseNumber(qtyText);
    if (quantity === null) errors.push("Quantity is blank.");
    else if (Number.isNaN(quantity)) errors.push(`Quantity "${qtyText}" isn't a number.`);
    else if (quantity > 999_999_999) errors.push("Quantity is too large.");

    const unitText = get("unit");
    const unit = unitText ? findUnit(unitText, ctx.units) : ctx.units.find((u) => u.code === "each");
    if (!unit) errors.push(`Unknown unit "${unitText}". Use one of: ${ctx.units.map((u) => u.label).join(", ")}.`);

    const storageText = get("storage");
    const storage = STORAGE_WORDS[key(storageText)];
    if (!storageText) errors.push("Storage is blank. Use Dry, Cooler or Freezer.");
    else if (!storage) errors.push(`Unknown storage "${storageText}". Use Dry, Cooler or Freezer.`);

    const weightText = get("weight");
    const weightUnitText = get("weight_unit").toLowerCase().replace(/s$/, "").replace(/^ounce$/, "oz")
      .replace(/^pound$/, "lb").replace(/^gram$/, "g").replace(/^kilogram$/, "kg");
    const weight = parseNumber(weightText);
    let weightUnit: string | null = null;
    if (weight !== null) {
      if (Number.isNaN(weight)) errors.push(`Weight "${weightText}" isn't a number.`);
      else if (!weightUnitText) errors.push("Weight has no weight unit (oz, lb, g or kg).");
      else if (!(WEIGHT_UNITS as readonly string[]).includes(weightUnitText)) {
        errors.push(`Unknown weight unit "${get("weight_unit")}". Use oz, lb, g or kg.`);
      } else weightUnit = weightUnitText;
    } else if (weightUnitText) {
      errors.push("Weight unit is filled in but the weight is blank.");
    }

    const valueText = get("unit_value");
    const unitValue = parseNumber(valueText);
    if (unitValue !== null && Number.isNaN(unitValue)) errors.push(`Unit value "${valueText}" isn't a number.`);

    const barcode = get("barcode");
    if (barcode.length > 100) errors.push("Barcode is longer than 100 characters.");

    const imageUrl = get("image_url") || null;
    if (imageUrl) {
      let ok = false;
      try {
        ok = new URL(imageUrl).protocol === "https:";
      } catch {
        ok = false;
      }
      if (!ok) errors.push("Image URL must be a link starting with https://.");
    }

    const vendor = get("vendor");
    const tags = get("tags").split(/[;|]/).map((t) => t.trim()).filter(Boolean);
    const notes = get("notes");

    let existing = false;
    if (location && name) {
      const k = `${location.id}|${name.toLowerCase()}`;
      if (seen.has(k)) errors.push(`Same item and location as line ${seen.get(k)}.`);
      else seen.set(k, line);
      existing = ctx.existingItems.has(k);
    }

    const payload: ImportPayload | null =
      errors.length === 0 && location && unit && storage && quantity !== null
        ? {
            location_id: location.id,
            name,
            barcode: barcode || null,
            quantity,
            unit: unit.code,
            storage_code: storage,
            weight: weightUnit ? weight : null,
            weight_unit: weightUnit,
            vendor_name: vendor || null,
            tags,
            unit_value: unitValue ?? 0,
            notes: notes || null,
          }
        : null;

    return {
      line,
      name,
      locationLabel: location ? location.name : locText,
      quantity: qtyText,
      unitLabel: unit?.label ?? unitText,
      storageLabel: storage ? STORAGE_LABELS[storage] : storageText,
      imageUrl,
      errors,
      existing,
      payload,
    };
  });
}
