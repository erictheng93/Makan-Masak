export const THEME_STORAGE_KEY = "makanmasak-theme";

/** Puts the theme class on <html> before the first paint. */
export const themeBootSource = `(function () {
  var saved = null;
  try {
    saved = localStorage.getItem("${THEME_STORAGE_KEY}");
  } catch (_) {
    // Storage can be blocked; the system preference still applies.
  }
  document.documentElement.classList.toggle(
    "dark",
    saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches
  );
})();
`;

interface EmitContext {
  emitFile(file: { type: "asset"; name: string; source: string }): string;
  getFileName(reference: string): string;
}

/**
 * Vite plugin that loads the script above ahead of the app bundle. The Pages
 * CSP allows no inline scripts, so a build ships it as a hashed asset.
 */
export function themeBoot() {
  let src = "";
  return {
    name: "theme-boot",
    generateBundle(this: EmitContext) {
      const reference = this.emitFile({
        type: "asset",
        name: "theme-boot.js",
        source: themeBootSource,
      });
      src = `/${this.getFileName(reference)}`;
    },
    transformIndexHtml(_html: string, context: { server?: unknown }) {
      const script = context.server
        ? { children: themeBootSource }
        : { attrs: { src } };
      return [{ tag: "script", injectTo: "head-prepend" as const, ...script }];
    },
  };
}
