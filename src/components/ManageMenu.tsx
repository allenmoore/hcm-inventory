import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";

export interface ManageLink {
  to: string;
  label: string;
}

/**
 * "Manage ▾" in the menu bar: setup pages (vendors, locations, users) grouped in a dropdown.
 * On phones the group is always open, under a small "Manage" heading.
 */
export function ManageMenu({ links }: { links: ManageLink[] }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLLIElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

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

  if (links.length === 0) return null;
  const active = links.some((l) => pathname === l.to || pathname.startsWith(l.to + "/"));

  return (
    <li className={`manage-menu ${open ? "open" : ""}`} ref={wrap}>
      <button
        ref={button}
        type="button"
        className={`manage-btn ${active ? "active" : ""}`}
        aria-expanded={open}
        aria-controls="manage-links"
        onClick={() => setOpen((o) => !o)}
      >
        Manage
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" focusable="false">
          <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="manage-heading" aria-hidden="true">Manage</div>
      <ul className="manage-links" id="manage-links">
        {links.map((l) => (
          <li key={l.to}><NavLink to={l.to}>{l.label}</NavLink></li>
        ))}
      </ul>
    </li>
  );
}
