import Link from "next/link";
import { logout } from "./login/actions";

export function AdminBar() {
  return (
    <div className="admin-bar row">
      <strong>Admin</strong>
      <Link href="/admin">Galleries</Link>
      <Link href="/admin/galleries/new">+ New gallery</Link>
      <Link href="/admin/portfolio">Portfolio</Link>
      <span className="spacer" />
      <a href="/" target="_blank">View site ↗</a>
      <form action={logout}><button>Log out</button></form>
    </div>
  );
}
