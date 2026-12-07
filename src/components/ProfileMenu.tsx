import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useApp, useRoleSummary } from "../lib/auth";
import { AccountIcon, ProfileIcon, SignOutIcon } from "./icons";

/** Round person icon in the header; opens a menu with the user's details, My account and Sign out. */
export function ProfileMenu() {
  const { profile, signOut } = useApp();
  const summary = useRoleSummary(profile);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const routerLocation = useLocation();
  const [lastPath, setLastPath] = useState(routerLocation.pathname);
  if (lastPath !== routerLocation.pathname) {
    setLastPath(routerLocation.pathname);
    setOpen(false);
  }

  // Close on a click outside or Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!profile) return null;
  const name = profile.full_name || profile.email;

  return (
    <div className="profile-menu" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="profile-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="profile-menu"
        aria-label={`Profile menu for ${name}`}
        title={name}
        onClick={() => setOpen((o) => !o)}
      >
        <ProfileIcon className="profile-icon" />
      </button>
      {open && (
        <div className="profile-dropdown" id="profile-menu" role="menu" aria-label="Profile">
          <div className="profile-who">
            <strong>{name}</strong>
            {profile.full_name && <div className="muted">{profile.email}</div>}
            <div className="muted">{summary}</div>
          </div>
          <Link to="/account" role="menuitem" className="profile-item"><AccountIcon />My account</Link>
          <button type="button" role="menuitem" className="profile-item" onClick={() => signOut()}><SignOutIcon />Sign out</button>
        </div>
      )}
    </div>
  );
}
