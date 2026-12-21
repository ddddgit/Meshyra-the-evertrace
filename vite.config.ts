import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

/**
 * Lists the Meshy .glb files currently sitting in an assets folder, so the
 * game only requests models that exist. Missing models never hit the network
 * (no 404s in the console) and simply use the procedural fallback.
 * macOS "._" AppleDouble files are ignored.
 */
function listGlbs(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.glb') && !f.startsWith('._'))
      .sort();
  } catch {
    return [];
  }
}

const LIST_URL = '/asset-list.json';

function serveList(dir: () => string) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url || req.url.split('?')[0] !== LIST_URL) return next();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(listGlbs(dir())));
  };
}

/** Dev + preview: read the folder on every request, so dropping a GLB in and refreshing is enough. Build: emit a static copy. */
function assetListPlugin(): Plugin {
  let root = process.cwd();
  let outDir = 'dist';
  return {
    name: 'wildbond-asset-list',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(serveList(() => resolve(root, 'public/assets')));
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveList(() => resolve(outDir, 'assets')));
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: LIST_URL.slice(1),
        source: JSON.stringify(listGlbs(resolve(root, 'public/assets'))),
      });
    },
  };
}

/**
 * The game's KFANG effects (the user's own, made with kfang-fx) are in public/kfx/ since v1.0 (2026-12-20), copied
 * from the kfang-fx library by tools/kfx/copy_kfx.py: only the files the game plays. They are served and built like
 * any other public file, so the game no longer needs the library. (Until then the dev server read them in place
 * from the library under /kfx/ and a build had none; that plugin is in
 * backups/unused-assets-v1.0-2026-12-20/vite.config.ts.before-kfx.)
 */

export default defineConfig({
  // 'mpa' turns off the SPA fallback, so a missing /assets/x.glb is a real 404
  // instead of index.html served with status 200.
  appType: 'mpa',
  plugins: [assetListPlugin()],
  build: {
    // Keep Vite's hashed bundles out of /assets, which is the Meshy model folder.
    assetsDir: 'bundle',
    chunkSizeWarningLimit: 1200,
  },
});
