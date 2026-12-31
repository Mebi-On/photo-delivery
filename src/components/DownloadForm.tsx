"use client";

import { useState } from "react";
import { FORMAT_LABELS, FORMATS } from "@/lib/download-plan";
import { Lbl } from "./Lbl";

/** Format/size pickers + download button for a fixed set of items (ZIP when 2+). */
export function DownloadForm({ slug, itemIds, label, formats = [...FORMATS] }: { slug: string; itemIds: string[]; label?: string; formats?: string[] }) {
  const [format, setFormat] = useState(formats[0] ?? "original");
  const converted = !["original", "original_raw"].includes(format);
  return (
    <form method="post" action={`/api/g/${slug}/download`} className="row dl-form" data-download>
      {itemIds.map((id) => <input key={id} type="hidden" name="itemIds" value={id} />)}
      <select name="format" value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Format">
        {formats.map((f) => <option key={f} value={f}>{FORMAT_LABELS[f as keyof typeof FORMAT_LABELS] ?? f}</option>)}
      </select>
      {converted
        ? <select name="size" defaultValue="full" aria-label="Size"><option value="full">Full resolution</option><option value="web">Web size (2048px)</option></select>
        : <input type="hidden" name="size" value="full" />}
      <button className="primary" disabled={itemIds.length === 0}>
        {label ?? <Lbl long={itemIds.length === 1 ? "Download" : `Download ${itemIds.length} (ZIP)`} short={`⬇ ${itemIds.length}`} />}
      </button>
    </form>
  );
}
