import { naturalCompare } from "./sync-plan";

/** Gallery display order: sections by folder name, then photos by filename. */
export function sortItems<T extends { section: string; fileName: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => naturalCompare(a.section, b.section) || naturalCompare(a.fileName, b.fileName));
}

export function groupBySection<T extends { section: string }>(items: T[]): { section: string; items: T[] }[] {
  const out: { section: string; items: T[] }[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.section === it.section) last.items.push(it);
    else out.push({ section: it.section, items: [it] });
  }
  return out;
}
