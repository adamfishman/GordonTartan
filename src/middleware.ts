import { defineMiddleware } from 'astro:middleware';
import { withPageCache } from './lib/page-cache';

export const onRequest = defineMiddleware((context, next) => {
  if (import.meta.env.DEV) return next();
  // The DOM's CacheStorage type hides the Workers-only `default` cache
  const cache = (caches as unknown as { default: Cache }).default;
  return withPageCache(context.request, __BUILD_ID__, cache, (p) => context.locals.cfContext.waitUntil(p), next);
});
