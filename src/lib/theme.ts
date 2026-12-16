const KEY = "theme";

/**
 * Runs before the page paints, so there's no flash of the wrong theme.
 * Order: the visitor's own choice → the gallery's default → the device setting.
 */
export function themeScript(galleryDefault: "auto" | "light" | "dark" = "auto"): string {
  return `try{var t=localStorage.getItem("${KEY}")||${JSON.stringify(galleryDefault)};if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t);else document.documentElement.removeAttribute("data-theme")}catch(e){}`;
}
