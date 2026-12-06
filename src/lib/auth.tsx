import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { descendantIds, locationPath } from "./locations";
import { supabase } from "./supabase";
import type { Location, Profile, Tag, Unit, Vendor } from "./types";

interface AppState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  canManage: boolean; // admin or location manager
  /** Location whose inventory is being viewed. Users can switch within the locations they can see. */
  locationId: string | null;
  setLocationId: (id: string) => void;
  /** Every location the user can see (RLS may also return others, e.g. transfer destinations for managers). */
  locations: Location[];
  /** Admins: all locations. Others: their assigned location and everything below it. */
  viewableLocations: Location[];
  canManageLocation: (id: string | null | undefined) => boolean;
  units: Unit[];
  vendors: Vendor[];
  tags: Tag[];
  reloadLookups: () => Promise<void>;
  reloadProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  /** True after following a password-recovery email link. */
  recovering: boolean;
  setRecovering: (v: boolean) => void;
}

const AppContext = createContext<AppState | null>(null);
const LOCATION_KEY = "hcm.location";

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);
  const [locations, setLocations] = useState<Location[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [chosenLocationId, setChosenLocationId] = useState<string | null>(() => localStorage.getItem(LOCATION_KEY));

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") setRecovering(true);
      setSession(s);
      if (!s) {
        setProfile(null);
        setLoading(false);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  const reloadProfile = useCallback(async () => {
    if (!userId) return;
    const { data } = await supabase.from("profiles").select("*").eq("id", userId).single();
    setProfile((data as Profile) ?? null);
  }, [userId]);

  const reloadLookups = useCallback(async () => {
    const [l, u, v, t] = await Promise.all([
      supabase.from("locations").select("*").order("is_primary", { ascending: false }).order("name"),
      supabase.from("units").select("*").order("sort_order"),
      supabase.from("vendors").select("*").order("name"),
      supabase.from("tags").select("*").order("name"),
    ]);
    setLocations((l.data as Location[]) ?? []);
    setUnits((u.data as Unit[]) ?? []);
    setVendors((v.data as Vendor[]) ?? []);
    setTags((t.data as Tag[]) ?? []);
  }, []);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    Promise.all([reloadProfile(), reloadLookups()]).finally(() => setLoading(false));
  }, [userId, reloadProfile, reloadLookups]);

  const isAdmin = profile?.active === true && profile.role === "admin";
  const canManage = profile?.active === true && (profile.role === "admin" || profile.role === "location_manager");

  const viewableLocations = useMemo(() => {
    if (!profile?.active) return [];
    if (isAdmin) return locations;
    if (!profile.location_id) return [];
    const ids = new Set(descendantIds(profile.location_id, locations));
    return locations.filter((l) => ids.has(l.id));
  }, [profile, isAdmin, locations]);

  const locationId: string | null =
    viewableLocations.find((l) => l.id === chosenLocationId)?.id ??
    (isAdmin
      ? (locations.find((l) => l.is_primary)?.id ?? locations[0]?.id)
      : viewableLocations.find((l) => l.id === profile?.location_id)?.id) ??
    viewableLocations[0]?.id ??
    null;

  const setLocationId = useCallback((id: string) => {
    localStorage.setItem(LOCATION_KEY, id);
    setChosenLocationId(id);
  }, []);

  const canManageLocation = useCallback(
    (id: string | null | undefined) =>
      Boolean(id) && (isAdmin || (canManage && viewableLocations.some((l) => l.id === id))),
    [isAdmin, canManage, viewableLocations],
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const value = useMemo<AppState>(
    () => ({
      session,
      profile,
      loading,
      isAdmin,
      canManage,
      locationId,
      setLocationId,
      locations,
      viewableLocations,
      canManageLocation,
      units,
      vendors,
      tags,
      reloadLookups,
      reloadProfile,
      signOut,
      recovering,
      setRecovering,
    }),
    [session, profile, loading, isAdmin, canManage, locationId, setLocationId, locations, viewableLocations,
      canManageLocation, units, vendors, tags,
      reloadLookups, reloadProfile, signOut, recovering],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

export function useLocationName(id: string | null | undefined): string {
  const { locations } = useApp();
  return locations.find((l) => l.id === id)?.name ?? "—";
}

/** Full path, e.g. "South East Coastal Region › Dunn, NC". */
export function useLocationPath(id: string | null | undefined): string {
  const { locations } = useApp();
  return locationPath(id, locations) || "—";
}
