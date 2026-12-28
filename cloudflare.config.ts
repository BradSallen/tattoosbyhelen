import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  accountId: '27da17f1ea76c894b5f9abf96be9916c',
  worker: {
    name: 'tattoos-by-helen',
    entrypoint,
    compatibilityDate: '2026-12-20',
    domains: ['tattoosbyhelen.co.uk', 'www.tattoosbyhelen.co.uk'],
    workersDev: true,
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    env: {
      DB: bindings.d1({
        name: 'tattoos-by-helen-db',
        id: '0c12fb42-982a-4f09-91d0-b8b56af01605',
      }),
      MEDIA: bindings.r2({
        name: 'tattoos-by-helen-media',
      }),
      EMAIL: bindings.sendEmail(),
      SESSION_SECRET: bindings.secret(),
      STUDIO_ADMIN_PIN: bindings.secret(),
    },
  },
});
