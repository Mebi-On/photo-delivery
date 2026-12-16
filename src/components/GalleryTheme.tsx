import { themeScript } from "@/lib/theme";

/** Applies a gallery's default theme (unless the visitor picked one) before the page paints. */
export function GalleryTheme({ theme }: { theme: string }) {
  const t = theme === "light" || theme === "dark" ? theme : "auto";
  return <script dangerouslySetInnerHTML={{ __html: themeScript(t) }} />;
}
