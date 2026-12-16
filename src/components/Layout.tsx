import { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { BRAND } from "../brand";
import { useApp, useRoleSummary } from "../lib/auth";
import { locationTree, treeLabel } from "../lib/locations";
import {
  AddItemIcon, BackIcon, FeedIcon, HistoryIcon, ImportIcon, InventoryIcon, LocationsIcon, MenuIcon, ReportsIcon, ScanIcon, UsersIcon, VendorsIcon,
} from "./icons";
import { ManageMenu, type ManageLink } from "./ManageMenu";
import { ProfileMenu } from "./ProfileMenu";

export function Layout() {
  const { isAdmin, canManage, viewableLocations, locationId, setLocationId, viewingAs, stopViewAs } = useApp();
  const navigate = useNavigate();
  const previewSummary = useRoleSummary(viewingAs);
  const [open, setOpen] = useState(false);
  const routerLocation = useLocation();
  const [lastPath, setLastPath] = useState(routerLocation.pathname);
  if (lastPath !== routerLocation.pathname) {
    setLastPath(routerLocation.pathname);
    setOpen(false);
  }

  const myLocation = viewableLocations.find((l) => l.id === locationId);

  // Setup pages, grouped under "Manage"
  const manageLinks: ManageLink[] = [
    ...(canManage ? [{ to: "/vendors", label: "Vendors & tags", icon: VendorsIcon }] : []),
    ...(isAdmin
      ? [
          { to: "/locations", label: "Locations", icon: LocationsIcon },
          { to: "/users", label: "Users", icon: UsersIcon },
          { to: "/import", label: "Import", icon: ImportIcon },
          { to: "/feeds", label: "Feeds", icon: FeedIcon },
        ]
      : []),
  ];

  return (
    <>
      <header className="app-header">
        {viewingAs && (
          <div className="preview-bar" role="status">
            <span>
              Viewing as <strong>{viewingAs.full_name || viewingAs.email}</strong>
              <span className="hide-mobile"> ({previewSummary})</span>. Changes are turned off.
            </span>
            <button
              className="btn-sm"
              onClick={() => {
                stopViewAs();
                navigate("/users");
              }}
            >
              <BackIcon />
              Exit preview
            </button>
          </div>
        )}
        <div className="bar">
          <NavLink to="/" aria-label="Inventory home">
            <img src={BRAND.logo.reversed} alt={BRAND.name} className="logo" />
          </NavLink>
          <div className="spacer" />
          {viewableLocations.length > 1 ? (
            <select
              value={locationId ?? ""}
              onChange={(e) => setLocationId(e.target.value)}
              aria-label="Location"
            >
              {locationTree(viewableLocations).map((row) => (
                <option key={row.location.id} value={row.location.id}>
                  {treeLabel(row)}
                  {row.location.is_primary ? " (primary)" : ""}
                </option>
              ))}
            </select>
          ) : (
            <span className="hide-mobile">{myLocation?.name}</span>
          )}
          <ProfileMenu />
          <button className="menu-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="main-nav" aria-label="Menu">
            <MenuIcon className="menu-icon" />
          </button>
        </div>
        <nav className={`nav ${open ? "open" : ""}`} id="main-nav">
          <ul>
            <li><NavLink to="/" end><InventoryIcon />Inventory</NavLink></li>
            <li><NavLink to="/scan"><ScanIcon />Scan</NavLink></li>
            {canManage && <li><NavLink to="/items/new"><AddItemIcon />Add item</NavLink></li>}
            <li><NavLink to="/history"><HistoryIcon />History</NavLink></li>
            <li><NavLink to="/reports"><ReportsIcon />Reports</NavLink></li>
            <ManageMenu links={manageLinks} />
          </ul>
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}
