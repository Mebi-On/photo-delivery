import archiver from "archiver";
import { once } from "node:events";
import type { Readable } from "node:stream";
import type { Entry } from "./download-plan";

export type EntrySource = (entry: Entry) => Promise<Readable | Buffer>;

/**
 * Streams a ZIP. Entries are fetched one at a time (so 2,000 photos never mean
 * 2,000 open Drive connections). Photos are already compressed, so we "store"
 * rather than deflate. ZIP64 kicks in for archives that may pass 4 GB.
 */
export function buildZip(entries: Entry[], getSource: EntrySource, opts: { estimatedBytes?: number; onProgress?: (done: number) => void } = {}): archiver.Archiver {
  const archive = archiver("zip", {
    store: true,
    forceZip64: (opts.estimatedBytes ?? 0) > 3.5 * 1024 ** 3,
  } as archiver.ArchiverOptions);

  (async () => {
    let done = 0;
    const failed: string[] = [];
    for (const entry of entries) {
      let src: Readable | Buffer;
      try {
        src = await getSource(entry);
      } catch (e) {
        // One bad file shouldn't ruin the whole ZIP: skip it and say so inside the ZIP.
        console.error(`[zip] skipped ${entry.name}:`, e);
        failed.push(`${entry.name}: ${e instanceof Error ? e.message : String(e)}`);
        opts.onProgress?.(++done);
        continue;
      }
      const entered = once(archive, "entry");
      archive.append(src, { name: entry.name });
      await entered;
      opts.onProgress?.(++done);
    }
    if (failed.length) {
      archive.append(Buffer.from(`These ${failed.length} file(s) couldn't be downloaded:\r\n\r\n${failed.join("\r\n")}\r\n`), { name: "_could-not-download.txt" });
    }
    await archive.finalize();
  })().catch((err) => archive.destroy(err));

  return archive;
}
