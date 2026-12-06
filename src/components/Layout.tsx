import { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { BRAND } from "../brand";
import { useApp, useRoleSummary } from "../lib/auth";
import { locationTree, treeLabel } from "../lib/locations";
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
    ...(canManage ? [{ to: "/vendors", label: "Vendors & tags" }] : []),
    ...(isAdmin ? [{ to: "/locations", label: "Locations" }, { to: "/users", label: "Users" }, { to: "/feeds", label: "Feeds" }] : []),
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
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
              <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <nav className={`nav ${open ? "open" : ""}`} id="main-nav">
          <ul>
            <li><NavLink to="/" end>Inventory</NavLink></li>
            <li><NavLink to="/scan">Scan</NavLink></li>
            {canManage && <li><NavLink to="/items/new">Add item</NavLink></li>}
            <li><NavLink to="/history">History</NavLink></li>
            <li><NavLink to="/reports">Reports</NavLink></li>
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
