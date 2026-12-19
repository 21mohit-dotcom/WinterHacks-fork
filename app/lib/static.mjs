// Serves the single-page app from the same Lambda, so one `sam deploy`
// gives you one URL for both the app and the API. Files are read once per
// cold start; only files that exist in public/ can ever be served.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

export const SECURITY_HEADERS = {
  'content-security-policy': [
    "default-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

const files = new Map();
for (const name of readdirSync(PUBLIC_DIR)) {
  files.set(`/${name}`, readFileSync(join(PUBLIC_DIR, name)));
}

export function serveStatic(path) {
  const key = path === '/' ? '/index.html' : path;
  const body = files.get(key);
  if (!body) {
    return {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS },
      body: Buffer.from('Not found'),
    };
  }
  return {
    status: 200,
    headers: {
      'content-type': TYPES[extname(key)] || 'application/octet-stream',
      'cache-control': key === '/index.html' ? 'no-cache' : 'public, max-age=300',
      ...SECURITY_HEADERS,
    },
    body,
  };
}
