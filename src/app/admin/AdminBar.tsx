"use client";

import Link from "next/link";
import { useState } from "react";
import { logout } from "./login/actions";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SubmitButton } from "@/components/SubmitButton";

export function AdminBar() {
  const [open, setOpen] = useState(false);
  return (
    <div className="admin-bar row">
      <strong>Admin</strong>
      <button type="button" className="menu-toggle" aria-expanded={open} aria-label="Menu" onClick={() => setOpen((o) => !o)}>{open ? "✕" : "☰"}</button>
      <nav className={`nav-links row${open ? " open" : ""}`} onClick={() => setOpen(false)}>
        <Link href="/admin">Galleries</Link>
        <Link href="/admin/galleries/new">+ New gallery</Link>
        <Link href="/admin/portfolio">Portfolio</Link>
        <span className="spacer" />
        <a href="/portfolio" target="_blank">View portfolio ↗</a>
        <ThemeToggle className="on-dark" />
        <form action={logout}><SubmitButton>Log out</SubmitButton></form>
      </nav>
    </div>
  );
}
