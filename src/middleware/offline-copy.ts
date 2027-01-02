import type { MiddlewareHandler } from 'astro';
import { OFFLINE_COPY_HEADER, readOfflineCopyHeader } from '@/lib/offline-copy/request';

export const offlineCopy: MiddlewareHandler = (context, next) => {
  if (context.locals.user && context.request.method === 'GET') {
    context.locals.offlineCopy = readOfflineCopyHeader(
      context.request.headers.get(OFFLINE_COPY_HEADER)
    );
  }
  return next();
};
