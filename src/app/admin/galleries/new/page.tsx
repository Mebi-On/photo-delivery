import { AdminBar } from "../../AdminBar";
import { requireAdmin } from "@/lib/auth";
import { sharingInstructions } from "@/lib/drive";
import { createGallery } from "../../actions";
import { ActionForm } from "../../AdminForms";
import { GallerySettingsFields } from "../../GallerySettingsFields";

export default async function NewGallery() {
  await requireAdmin();
  return (
    <>
    <AdminBar />
    <main>
      <h1>New gallery</h1>
      <p className="muted">{sharingInstructions()}</p>
      <ActionForm action={createGallery} submit="Create gallery">
        <GallerySettingsFields />
      </ActionForm>
    </main>
    </>
  );
}
