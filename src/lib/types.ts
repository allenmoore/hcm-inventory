import type { AddressFields } from "./address";
export type Role = "admin" | "region_manager" | "location_manager" | "staff";
export type StorageCode = "dry" | "cooler" | "freezer";
export type MovementType = "received" | "removed" | "transfer_out" | "transfer_in" | "adjusted" | "deleted";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  role: Role;
  location_id: string | null;
  active: boolean;
  created_at: string;
}

export interface Location extends AddressFields {
  id: string;
  name: string;
  is_primary: boolean;
  parent_id: string | null;
}

export interface Unit {
  code: string;
  label: string;
  sort_order: number;
}

export interface Vendor {
  id: string;
  name: string;
  location_id: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
}

export interface Tag {
  id: string;
  name: string;
}

export interface Item {
  id: string;
  location_id: string;
  name: string;
  barcode: string | null;
  quantity: number;
  unit: string;
  unit_value: number;
  total_value: number;
  weight: number | null;
  weight_unit: string | null;
  storage_code: StorageCode;
  vendor_id: string | null;
  notes: string | null;
  image_path: string | null;
  created_at: string;
  updated_at: string;
  vendor?: { name: string } | null;
  item_tags?: { tag: Tag }[];
}

export interface Movement {
  id: number;
  item_id: string | null;
  item_name: string;
  type: MovementType;
  quantity: number;
  unit: string | null;
  from_location_id: string | null;
  to_location_id: string | null;
  reason: string | null;
  performed_by: string | null;
  created_at: string;
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  region_manager: "Region manager",
  location_manager: "Location manager",
  staff: "Staff",
};

/** What each role can do, in plain words (shown on the Users page). */
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: "Everything, at every location: inventory, locations, vendors, tags and users. Not tied to a location.",
  region_manager: "Add, edit, transfer and delete inventory, and manage vendors, at their location and every location under it. Can't change users.",
  location_manager: "Add, edit and transfer inventory at their own location only (not delete items). Manage vendors at their location and every location under it. Can't change users.",
  staff: "View inventory at their location and every location under it, and remove quantities.",
};

/** Roles that can add, edit, transfer and delete inventory. */
export const MANAGER_ROLES: Role[] = ["admin", "region_manager", "location_manager"];

export const STORAGE_LABELS: Record<StorageCode, string> = {
  dry: "Dry",
  cooler: "Cooler",
  freezer: "Freezer",
};

export const MOVEMENT_LABELS: Record<MovementType, string> = {
  received: "Received",
  removed: "Removed",
  transfer_out: "Transferred out",
  transfer_in: "Transferred in",
  adjusted: "Adjusted",
  deleted: "Deleted",
};

/** Why a quantity was removed. Keep in sync with public.remove_quantity in the database. */
export const REMOVAL_REASONS = ["Consumed", "Damaged", "Expired", "Inventory Count Adjustment"] as const;

export const WEIGHT_UNITS = ["oz", "lb", "g", "kg"] as const;

export const ITEM_SELECT = "*, vendor:vendors(name), item_tags(tag:tags(id, name))";
