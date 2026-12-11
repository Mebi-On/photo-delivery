import { redirect } from "next/navigation";

/** The home page goes to the admin area (which shows the login page when signed out). Clients use /g/<slug> links; the public portfolio is at /portfolio. */
export default function Home() {
  redirect("/admin");
}
