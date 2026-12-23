import type { SyncReport } from "@/lib/sync-plan";

const where = (section: string) => (section ? `${section}/` : "");
const MAX = 200;

function List({ one, many, note, rows }: { one: string; many: string; note: string; rows: string[] }) {
  if (!rows.length) return null;
  return (
    <details>
      <summary><strong>{rows.length}</strong> {rows.length === 1 ? one : many}</summary>
      <p className="muted">{note}</p>
      <ul className="report-list">
        {rows.slice(0, MAX).map((r, i) => <li key={i}>{r}</li>)}
        {rows.length > MAX && <li className="muted">…and {rows.length - MAX} more</li>}
      </ul>
    </details>
  );
}

/** "Drive: 487 files → 387 photos", with where the difference went. */
export function SyncReportView({ report }: { report: SyncReport | null }) {
  if (!report) return <p className="muted">Resync once to see how Drive files map to photos here.</p>;
  const diff = report.driveFiles - report.items;
  return (
    <div className="sync-report">
      <p className="muted">
        Drive: {report.driveFiles} {report.driveFiles === 1 ? "file" : "files"} → {report.items} {report.items === 1 ? "photo/video" : "photos & videos"} here
        {diff === 0 && " · every file is shown"}
      </p>
      {diff !== 0 && (
        <div className="report-reasons">
          <List one="RAW file attached to its JPEG" many="RAW files attached to their JPEGs" note="A RAW and a JPEG/HEIC with the same name are one photo: the JPEG is shown and the RAW is offered as “Original RAW” when downloading."
            rows={report.rawAttached.map((r) => `${where(r.section)}${r.name} → ${r.to}`)} />
          <List one="duplicate upload" many="duplicate uploads" note="Same name and same size in the same folder: the same file uploaded twice. Shown once."
            rows={report.duplicates.map((r) => `${where(r.section)}${r.name}`)} />
          <List one="file that isn't a photo or video" many="files that aren't photos or videos" note="PDFs, .xmp sidecars and other file types are left out."
            rows={report.unsupported.map((r) => `${where(r.section)}${r.name}`)} />
          <List one="file that couldn't be read" many="files that couldn't be read" note="These can't be shown until they're fixed in Drive."
            rows={report.skipped.map((r) => `${where(r.section)}${r.name}: ${r.reason}`)} />
        </div>
      )}
    </div>
  );
}
