import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { sharingInstructions } from "@/lib/drive";
import { createGallery } from "../../actions";
import { ActionForm } from "../../AdminForms";
import { GallerySettingsFields } from "../../GallerySettingsFields";

export default async function NewGallery() {
  await requireAdmin();
  return (
    <main>
      <p><Link href="/admin">Admin</Link></p>
      <h1>New gallery</h1>
      <p>{sharingInstructions()}</p>
      <ActionForm action={createGallery} submit="Create gallery">
        <GallerySettingsFields />
      </ActionForm>
    </main>
  );
}
