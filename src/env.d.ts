/// <reference types="astro/client" />

type D1Database = import('@cloudflare/workers-types').D1Database;

// Set at build time by astro.config.mjs
declare const __BUILD_ID__: string;

declare namespace App {
  interface Locals {
    // Set by @astrojs/cloudflare
    cfContext: { waitUntil(promise: Promise<unknown>): void };
  }
}

// Bindings from wrangler.toml, read with `import { env } from 'cloudflare:workers'`.
// Declared here rather than by loading @cloudflare/workers-types globally, whose
// globals clash with the DOM types the React components use.
declare module 'cloudflare:workers' {
  export const env: {
    DB: D1Database;
    // Worker secret, not in wrangler.toml: `wrangler secret put ADMIN_TOKEN`.
    ADMIN_TOKEN?: string;
  };
}
