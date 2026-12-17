import type { IncomingMessage, ServerResponse } from 'node:http';
import { createBackendApp } from '../server.ts';

const app = createBackendApp();

export default function handler(
  req: IncomingMessage & { url?: string; headers: Record<string, string | string[] | undefined> },
  res: ServerResponse
) {
  try {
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

    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Server error handling API request.',
        code: 'SERVERLESS_HANDLER_ERROR',
      })
    );
    return undefined;
  }
}
