import { FORMAT_LABELS, FORMATS } from "@/lib/download-plan";
import type { Collection } from "@/db/schema";

/** Shared fields for the create and edit gallery forms. */
export function GallerySettingsFields({ g }: { g?: Collection }) {
  const allowed = g?.allowedFormats ?? [...FORMATS];
  return (
    <>
      <p><label>Name <input name="name" defaultValue={g?.name} required /></label></p>
      <p><label>Link name (slug) <input name="slug" defaultValue={g?.slug} placeholder="auto from name" /></label></p>
      <p>
        <label>Drive folder link <input name="folder" size={70} placeholder={g ? "leave blank to keep the current folder" : "https://drive.google.com/drive/folders/…"} required={!g} /></label>
      </p>
      <p>
        <label>Password <input name="password" type="text" autoComplete="off" placeholder={g?.passwordHash ? "leave blank to keep current" : "optional"} /></label>
        {g?.passwordHash && <> <label><input type="checkbox" name="removePassword" /> Remove password</label></>}
      </p>
      <p><label>Expires on <input type="date" name="expiresAt" defaultValue={g?.expiresAt ? g.expiresAt.toISOString().slice(0, 10) : ""} /></label> (optional)</p>
      <fieldset>
        <legend>Features</legend>
        <label><input type="checkbox" name="downloadsEnabled" defaultChecked={g?.downloadsEnabled ?? true} /> Downloads</label>{" "}
        <label><input type="checkbox" name="starsEnabled" defaultChecked={g?.starsEnabled ?? true} /> Stars</label>{" "}
        <label><input type="checkbox" name="commentsEnabled" defaultChecked={g?.commentsEnabled ?? true} /> Comments</label>
      </fieldset>
      <fieldset>
        <legend>Download formats offered</legend>
        {FORMATS.map((f) => (
          <label key={f}><input type="checkbox" name="allowedFormats" value={f} defaultChecked={allowed.includes(f)} /> {FORMAT_LABELS[f]} </label>
        ))}
      </fieldset>
    </>
  );
}
