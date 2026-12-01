import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// iOS 17+ WKWebView supports WOFF2 natively. Strip KaTeX's legacy WOFF and TTF
// fallbacks so vite-plugin-singlefile does not base64-inline ~1 MiB of unused fonts.
const stripLegacyKatexFonts: Plugin = {
  name: "edgeever-strip-legacy-katex-fonts",
  enforce: "pre",
  transform(code, id) {
    if (!/[\\/]katex[\\/]dist[\\/]katex(?:\.min)?\.css(?:$|\?)/.test(id)) return null;
    const stripped = code.replace(/,url\(fonts\/[^)]+\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)/g, "");
    return stripped === code ? null : { code: stripped, map: null };
  },
};

export default defineConfig({
  plugins: [stripLegacyKatexFonts, viteSingleFile({ useRecommendedBuildConfig: false })],
  base: "./",
  // The shared workspace package is linked from outside EditorSource. Preserve
  // that symlink so Vite resolves its TipTap imports from this package's clean
  // install as well as from a fully installed monorepo checkout.
  resolve: {
    preserveSymlinks: true,
  },
  build: {
    outDir: "../EditorBundle",
    emptyOutDir: true,
    // Keep large, on-demand card fonts out of the editor's initial HTML parse.
    assetsInlineLimit: (path) => !/[\/](?:note-image-assets|font-assets)[\/]/.test(path),
    cssCodeSplit: false,
    rollupOptions: {
      input: "index.html",
      // The script is inlined into root index.html, so asset URLs must also
      // be calculated relative to the root rather than assets/editor.js.
      output: { inlineDynamicImports: true, entryFileNames: "editor.js" },
    },
  },
});
