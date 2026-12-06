import { useApp } from "../lib/auth";
import { locationPath } from "../lib/locations";
import { formatDate, formatQty } from "../lib/format";
import { MOVEMENT_LABELS, type Movement } from "../lib/types";

export function MovementTable({ movements, showItem = true, people = {} }: { movements: Movement[]; showItem?: boolean; people?: Record<string, string> }) {
  const { locations } = useApp();
  const loc = (id: string | null) => (id ? locationPath(id, locations) || "Another location" : "");

  if (movements.length === 0) return <p className="muted">No activity yet.</p>;

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>When</th>
            {showItem && <th>Item</th>}
            <th>Activity</th>
            <th className="num">Quantity</th>
            <th className="hide-mobile">Details</th>
            {Object.keys(people).length > 0 && <th className="hide-mobile">By</th>}
          </tr>
        </thead>
        <tbody>
          {movements.map((m) => (
            <tr key={m.id}>
              <td style={{ whiteSpace: "nowrap" }}>{formatDate(m.created_at)}</td>
              {showItem && <td>{m.item_name}</td>}
              <td>
                <span className={`badge ${m.type === "removed" || m.type === "deleted" ? "badge-red" : ""}`}>{MOVEMENT_LABELS[m.type]}</span>
              </td>
              <td className="num">{formatQty(m.quantity)} {m.unit}</td>
              <td className="hide-mobile">
                {m.type.startsWith("transfer") && `${loc(m.from_location_id)} → ${loc(m.to_location_id)}`}
                {m.reason && <div className="muted">{m.reason}</div>}
              </td>
              {Object.keys(people).length > 0 && <td className="hide-mobile">{m.performed_by ? people[m.performed_by] ?? "" : ""}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
