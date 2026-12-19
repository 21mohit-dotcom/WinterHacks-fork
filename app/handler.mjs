// AWS Lambda entry point, behind an API Gateway HTTP API ($default route).
// /api/* goes to the JSON API; everything else is the static web app.
import { getStore } from './lib/store.mjs';
import { createApi } from './lib/api.mjs';
import { createIdeas } from './lib/ideas.mjs';
import { serveStatic, SECURITY_HEADERS } from './lib/static.mjs';

let apiPromise;

export const handler = async (event) => {
  const method = event.requestContext?.http?.method || 'GET';
  const path = event.rawPath || '/';

  if (path.startsWith('/api/')) {
    apiPromise ??= getStore().then((store) => createApi(store, { ideas: createIdeas() }));
    const api = await apiPromise;

    let rawBody = event.body || '';
    if (rawBody && event.isBase64Encoded) rawBody = Buffer.from(rawBody, 'base64').toString('utf8');

    const res = await api({
      method,
      path,
      headers: event.headers || {},
      query: event.queryStringParameters || {},
      rawBody,
    });
    return {
      statusCode: res.status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS },
      body: JSON.stringify(res.body),
    };
  }

  if (method !== 'GET' && method !== 'HEAD') {
    return { statusCode: 405, headers: { 'content-type': 'text/plain' }, body: 'Method not allowed' };
  }
  const file = serveStatic(path);
  return {
    statusCode: file.status,
    headers: file.headers,
    body: file.body.toString('base64'),
    isBase64Encoded: true,
  };
};
