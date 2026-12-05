import { STORAGE_LABELS, type StorageCode } from "../lib/types";

export function StorageBadge({ code }: { code: StorageCode }) {
  return <span className={`badge badge-${code}`}>{STORAGE_LABELS[code]}</span>;
}
