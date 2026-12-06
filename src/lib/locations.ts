import type { Location } from "./types";

/** `id` plus every location below it (any depth), among the locations given. */
export function descendantIds(id: string, locations: Location[]): string[] {
  const children = new Map<string, string[]>();
  for (const l of locations) {
    if (l.parent_id) children.set(l.parent_id, [...(children.get(l.parent_id) ?? []), l.id]);
  }
  const out: string[] = [];
  const stack = [id];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    out.push(cur);
    stack.push(...(children.get(cur) ?? []));
  }
  return out;
}

/** `id` plus every location above it, nearest first. */
export function ancestorIds(id: string | null | undefined, locations: Location[]): string[] {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const out: string[] = [];
  let cur = id ?? null;
  while (cur && !out.includes(cur)) {
    out.push(cur);
    cur = byId.get(cur)?.parent_id ?? null;
  }
  return out;
}

export function hasChildren(id: string, locations: Location[]): boolean {
  return locations.some((l) => l.parent_id === id);
}

/** "South East Coastal Region › Dunn, NC" (ancestors the user can't see are left out). */
export function locationPath(id: string | null | undefined, locations: Location[]): string {
  if (!id) return "";
  const byId = new Map(locations.map((l) => [l.id, l]));
  const names: string[] = [];
  let cur = byId.get(id);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    names.unshift(cur.name);
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
  }
  return names.join(" › ");
}

export interface TreeRow {
  location: Location;
  depth: number;
}

/** Locations in tree order (primary first, then by name), with their depth for indenting. */
export function locationTree(locations: Location[]): TreeRow[] {
  const ids = new Set(locations.map((l) => l.id));
  const sort = (a: Location, b: Location) =>
    Number(b.is_primary) - Number(a.is_primary) || a.name.localeCompare(b.name);
  const children = new Map<string | null, Location[]>();
  for (const l of locations) {
    const key = l.parent_id && ids.has(l.parent_id) ? l.parent_id : null;
    children.set(key, [...(children.get(key) ?? []), l]);
  }
  const rows: TreeRow[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const l of (children.get(parent) ?? []).sort(sort)) {
      if (seen.has(l.id)) continue;
      seen.add(l.id);
      rows.push({ location: l, depth });
      walk(l.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

/** Option label with indentation for <select> lists. */
export function treeLabel(row: TreeRow): string {
  return `${"   ".repeat(row.depth)}${row.depth ? "└ " : ""}${row.location.name}`;
}
