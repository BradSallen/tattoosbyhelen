import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { createServer, type Plugin } from 'vite';

/**
 * After the browser build, writes finished HTML for every public page so search
 * engines and AI assistants can read the site without running JavaScript.
 */
export function prerender(): Plugin {
  return {
    name: 'prerender-pages',
    apply: 'build',
    applyToEnvironment: (env) => env.name === 'client',
    writeBundle: {
      order: 'post',
      sequential: true,
      async handler(options) {
        const outDir = options.dir!;
        const template = await readFile(join(outDir, 'index.html'), 'utf8');
        const server = await createServer({
          configFile: false,
          plugins: [react()],
          appType: 'custom',
          logLevel: 'error',
          server: { middlewareMode: true, hmr: false, ws: false },
          optimizeDeps: { noDiscovery: true, include: [] },
        });
        try {
          const { renderSite } = await server.ssrLoadModule('/src/entry-server.tsx');
          const files: Record<string, string> = renderSite(template);
          for (const [name, content] of Object.entries(files)) {
            if (name.endsWith('.html') && !content.includes('<title>')) {
              throw new Error(`Prerendered ${name} has no title`);
            }
            await writeFile(join(outDir, name), content);
          }
          this.info(`prerendered ${Object.keys(files).length} files`);
        } finally {
          await server.close();
        }
      },
    },
  };
}
