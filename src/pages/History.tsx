import { useEffect, useState } from "react";
import { Alert } from "../components/Alert";
import { MovementTable } from "../components/MovementTable";
import { useApp, useLocationPath } from "../lib/auth";
import { descendantIds } from "../lib/locations";
import { errorMessage, supabase } from "../lib/supabase";
import type { Movement } from "../lib/types";

export function History() {
  const { locationId, viewableLocations } = useApp();
  const locationName = useLocationPath(locationId);
  const scope = locationId ? descendantIds(locationId, viewableLocations).join(",") : "";
  const [movements, setMovements] = useState<Movement[]>([]);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!scope) return;
    Promise.all([
      supabase
        .from("inventory_movements")
        .select("*")
        .or(`from_location_id.in.(${scope}),to_location_id.in.(${scope})`)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase.from("profiles").select("id, full_name, email"),
    ]).then(([m, p]) => {
      if (m.error) return setError(errorMessage(m.error));
      setMovements((m.data as Movement[]) ?? []);
      const map: Record<string, string> = {};
      for (const x of (p.data ?? []) as { id: string; full_name: string | null; email: string }[]) map[x.id] = x.full_name || x.email;
      setPeople(map);
    });
  }, [scope]);

  return (
    <>
      <div className="page-head"><h1>{locationName} history</h1></div>
      <Alert>{error}</Alert>
      <p className="muted">The most recent 200 changes here and at any locations under it: items received, removed, transferred, adjusted or deleted.</p>
      <MovementTable movements={movements} people={people} />
    </>
  );
}
