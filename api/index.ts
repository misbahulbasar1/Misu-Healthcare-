import type { IncomingMessage, ServerResponse } from 'node:http';

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => unknown;

let appPromise: Promise<ExpressHandler> | null = null;

async function getApp(): Promise<ExpressHandler> {
  if (!appPromise) {
    appPromise = import('../server.js')
      .then((mod) => mod.createBackendApp() as unknown as ExpressHandler)
      .catch((err) => {
        appPromise = null;
        throw err;
      });
  }
  return appPromise;
}

export default async function handler(
  req: IncomingMessage & { url?: string; headers: Record<string, string | string[] | undefined> },
  res: ServerResponse
) {
  try {
    const app = await getApp();
    const rawUrl = req.url || '/api';
    const parsed = new URL(rawUrl, 'http://localhost');
    const subPath = parsed.searchParams.get('__misu_path');

    if (subPath !== null) {
      parsed.searchParams.delete('__misu_path');
      const cleanedSub = subPath.replace(/^\/+/, '');
      const qs = parsed.searchParams.toString();
      req.url = `/api/${cleanedSub}${qs ? `?${qs}` : ''}`;
    } else if (!parsed.pathname.startsWith('/api')) {
      const qs = parsed.searchParams.toString();
      req.url = `/api${parsed.pathname.startsWith('/') ? '' : '/'}${parsed.pathname}${qs ? `?${qs}` : ''}`;
    }

    return app(req, res);
  } catch (err) {
    console.error('[Misu Vercel API Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Server error handling API request.',
          code: 'SERVERLESS_HANDLER_ERROR',
        })
      );
    }
    return undefined;
  }
}
