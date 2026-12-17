import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { ancestorIds, descendantIds, locationPath } from "./locations";
import { setPreviewReadOnly, supabase } from "./supabase";
import { MANAGER_ROLES, ROLE_LABELS, type Location, type Profile, type Tag, type Unit, type Vendor } from "./types";

interface AppState {
  session: Session | null;
  /** The profile the app is acting as: the previewed user while an admin uses "View as", otherwise the signed-in user. */
  profile: Profile | null;
  /** The signed-in user, even while previewing someone else. */
  realProfile: Profile | null;
  /** The user an admin is previewing the app as (read-only), or null. */
  viewingAs: Profile | null;
  startViewAs: (user: Profile) => void;
  stopViewAs: () => void;
  loading: boolean;
  isAdmin: boolean;
  canManage: boolean; // admin, region manager or location manager
  /** Location whose inventory is being viewed. Users can switch within the locations they can see. */
  locationId: string | null;
  setLocationId: (id: string) => void;
  /** Every location the user can see (RLS may also return others, e.g. transfer destinations for managers). */
  locations: Location[];
  /** Admins: all locations. Location managers: their own location. Others: their location and everything below it. */
  viewableLocations: Location[];
  canManageLocation: (id: string | null | undefined) => boolean;
  /** Deleting items: admins anywhere, region managers within their region. */
  canDeleteItemAt: (id: string | null | undefined) => boolean;
  units: Unit[];
  /** Vendors this user can see: shared ones, ones in their part of the hierarchy, and ones above their location. */
  vendors: Vendor[];
  /** Vendors to offer in "Received from" for an item at this location: shared ones plus that location's and its parents'. */
  vendorsFor: (locationId: string | null | undefined) => Vendor[];
  /** Locations where this user can add, edit and delete vendors (admins: all). */
  vendorLocations: Location[];
  canManageVendor: (v: Vendor) => boolean;
  tags: Tag[];
  reloadLookups: () => Promise<void>;
  reloadProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  /**
   * Two-factor sign-in (required for everyone): "setup" until the user has added an authenticator app,
   * "verify" until they've entered this session's code, then null.
   */
  twoFactor: "setup" | "verify" | null;
  /** True after following a password-recovery email link. */
  recovering: boolean;
  setRecovering: (v: boolean) => void;
}

const AppContext = createContext<AppState | null>(null);
const LOCATION_KEY = "hcm.location";
const VIEW_AS_KEY = "hcm.viewAs";

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [realProfile, setProfile] = useState<Profile | null>(null);
  const [viewingAs, setViewingAs] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  // Which user's profile and lookups have finished loading
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);
  // Assurance level of the current session's token: "aal2" once two-factor is done
  const [aal, setAal] = useState<{ token: string; current: string | null; next: string | null } | null>(null);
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
        setViewingAs(null);
        setPreviewReadOnly(null);
        setLoading(false);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Work out where this session stands with two-factor whenever its token changes
  const accessToken = session?.access_token;
  useEffect(() => {
    if (!accessToken) return;
    let stale = false;
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => {
      if (!stale) setAal({ token: accessToken, current: data?.currentLevel ?? null, next: data?.nextLevel ?? null });
    });
    return () => {
      stale = true;
    };
  }, [accessToken]);
  const aalKnown = Boolean(accessToken) && aal?.token === accessToken;
  const twoFactorDone = aalKnown && aal?.current === "aal2";
  const twoFactor: AppState["twoFactor"] =
    !aalKnown || twoFactorDone ? null : aal?.next === "aal2" ? "verify" : "setup";

  // Nothing is loaded until two-factor is done (the database would refuse anyway)
  const userId = twoFactorDone ? session?.user.id : undefined;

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
    Promise.all([reloadProfile(), reloadLookups()]).finally(() => {
      setLoading(false);
      setLoadedFor(userId);
    });
  }, [userId, reloadProfile, reloadLookups]);

  // Restore a preview after a page refresh (admins only; the guard below makes it read-only)
  useEffect(() => {
    const id = sessionStorage.getItem(VIEW_AS_KEY);
    if (!id || realProfile?.role !== "admin" || !realProfile.active) return;
    supabase.from("profiles").select("*").eq("id", id).maybeSingle().then(({ data }) => {
      const p = data as Profile | null;
      if (p && p.role !== "admin" && p.active) {
        setPreviewReadOnly(p.full_name || p.email);
        setViewingAs(p);
      } else sessionStorage.removeItem(VIEW_AS_KEY);
    });
  }, [realProfile]);

  const startViewAs = useCallback(
    (user: Profile) => {
      if (realProfile?.role !== "admin" || user.role === "admin") return;
      sessionStorage.setItem(VIEW_AS_KEY, user.id);
      setPreviewReadOnly(user.full_name || user.email);
      setViewingAs(user);
    },
    [realProfile],
  );

  const stopViewAs = useCallback(() => {
    sessionStorage.removeItem(VIEW_AS_KEY);
    setPreviewReadOnly(null);
    setViewingAs(null);
  }, []);

  // Everything below is worked out for the effective user, so a preview shows exactly what they'd see
  const profile = viewingAs ?? realProfile;
  const isAdmin = profile?.active === true && profile.role === "admin";
  const canManage = profile?.active === true && MANAGER_ROLES.includes(profile.role);

  const viewableLocations = useMemo(() => {
    if (!profile?.active) return [];
    if (isAdmin) return locations;
    if (!profile.location_id) return [];
    if (profile.role === "location_manager") return locations.filter((l) => l.id === profile.location_id);
    const ids = new Set(descendantIds(profile.location_id, locations));
    return locations.filter((l) => ids.has(l.id));
  }, [profile, isAdmin, locations]);

  // Managers can see every location's name (to pick a transfer destination); staff only see their own part
  const visibleLocations = canManage ? locations : viewableLocations;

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

  // Vendors: managers look after vendors at their location and every location under it
  const vendorLocations = useMemo(() => {
    if (isAdmin) return locations;
    if (!canManage || !profile?.location_id) return [];
    const ids = new Set(descendantIds(profile.location_id, locations));
    return locations.filter((l) => ids.has(l.id));
  }, [isAdmin, canManage, profile, locations]);

  const canManageVendor = useCallback(
    (v: Vendor) => isAdmin || (v.location_id !== null && vendorLocations.some((l) => l.id === v.location_id)),
    [isAdmin, vendorLocations],
  );

  // The database already limits what each user gets back; this repeats the rule so an admin's
  // "View as" preview shows the same list. Vendors at locations we don't know about came from the
  // database, so they're allowed.
  const visibleVendors = useMemo(() => {
    if (isAdmin) return vendors;
    const known = new Set(locations.map((l) => l.id));
    const mine = new Set(viewableLocations.map((l) => l.id));
    const above = new Set(ancestorIds(profile?.location_id, locations));
    return vendors.filter(
      (v) =>
        !v.location_id ||
        !known.has(v.location_id) ||
        mine.has(v.location_id) ||
        above.has(v.location_id) ||
        canManageVendor(v),
    );
  }, [isAdmin, vendors, locations, viewableLocations, profile, canManageVendor]);

  const vendorsFor = useCallback(
    (locId: string | null | undefined) => {
      const chain = new Set(ancestorIds(locId, locations));
      return visibleVendors.filter((v) => !v.location_id || chain.has(v.location_id));
    },
    [visibleVendors, locations],
  );

  const canDeleteItemAt = useCallback(
    (id: string | null | undefined) =>
      Boolean(id) && (isAdmin || (profile?.role === "region_manager" && viewableLocations.some((l) => l.id === id))),
    [isAdmin, profile, viewableLocations],
  );

  const signOut = useCallback(async () => {
    stopViewAs();
    await supabase.auth.signOut();
  }, [stopViewAs]);

  const value = useMemo<AppState>(
    () => ({
      session,
      profile,
      realProfile,
      viewingAs,
      startViewAs,
      stopViewAs,
      // Signed out: until the session check is done. Signed in: until two-factor state, then the profile, is known.
      loading: !session ? loading : !aalKnown || (twoFactorDone && (loading || loadedFor !== session.user.id)),
      isAdmin,
      canManage,
      locationId,
      setLocationId,
      locations: visibleLocations,
      viewableLocations,
      canManageLocation,
      canDeleteItemAt,
      units,
      vendors: visibleVendors,
      vendorsFor,
      vendorLocations,
      canManageVendor,
      tags,
      reloadLookups,
      reloadProfile,
      signOut,
      twoFactor,
      recovering,
      setRecovering,
    }),
    [session, profile, realProfile, viewingAs, startViewAs, stopViewAs, loading, isAdmin, canManage, locationId,
      setLocationId, visibleLocations, viewableLocations,
      canManageLocation, canDeleteItemAt, units, visibleVendors, vendorsFor, vendorLocations, canManageVendor, tags,
      reloadLookups, reloadProfile, signOut, twoFactor, aalKnown, twoFactorDone, loadedFor, recovering],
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

/** "Staff · Dunn, NC" style summary of where a user works. */
export function useRoleSummary(p: Profile | null): string {
  const { locations } = useApp();
  if (!p) return "";
  if (p.role === "admin") return "Admin · all locations";
  const where = locationPath(p.location_id, locations) || "no location yet";
  return `${ROLE_LABELS[p.role]} · ${where}`;
}

/** Full path, e.g. "South East Coastal Region › Dunn, NC". */
export function useLocationPath(id: string | null | undefined): string {
  const { locations } = useApp();
  return locationPath(id, locations) || "—";
}
