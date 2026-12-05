import { useEffect, useState } from "react";
import { Alert } from "../components/Alert";
import { MovementTable } from "../components/MovementTable";
import { useApp, useLocationName } from "../lib/auth";
import { errorMessage, supabase } from "../lib/supabase";
import type { Movement } from "../lib/types";

export function History() {
  const { locationId } = useApp();
  const locationName = useLocationName(locationId);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!locationId) return;
    Promise.all([
      supabase
        .from("inventory_movements")
        .select("*")
        .or(`from_location_id.eq.${locationId},to_location_id.eq.${locationId}`)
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
  }, [locationId]);

  return (
    <>
      <div className="page-head"><h1>{locationName} history</h1></div>
      <Alert>{error}</Alert>
      <p className="muted">The most recent 200 changes: items received, removed, transferred or adjusted.</p>
      <MovementTable movements={movements} people={people} />
    </>
  );
}
