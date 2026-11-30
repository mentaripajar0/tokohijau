import { env } from 'cloudflare:workers';
import { defineMiddleware } from 'astro:middleware';
import { resolveSession } from './server/auth';

const STATIC_SECURITY_HEADERS: Record<string, string> = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

const MAX_API_BODY_BYTES = 256 * 1024; // 256 KB cap against memory/JSON DoS

function generateCspNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function buildCspHeader(nonce: string | null): string {
  const scriptSrc = nonce ? `'self' 'nonce-${nonce}'` : "'none'";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://api.cloudinary.com https://upload.imagekit.io",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
  ].join('; ');
}

async function applySecurityHeaders(
  response: Response,
  requestUrl: URL,
  sensitive: boolean,
): Promise<Response> {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(STATIC_SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  if (requestUrl.protocol === 'https:') {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (sensitive) {
    headers.set('Cache-Control', 'no-store, private, max-age=0');
    headers.set('Pragma', 'no-cache');
    headers.append('Vary', 'Cookie');
  }

  const contentType = headers.get('content-type') ?? '';
  const isHtml = contentType.toLowerCase().includes('text/html');

  if (isHtml) {
    const nonce = generateCspNonce();
    headers.set('Content-Security-Policy', buildCspHeader(nonce));
    const html = await response.text();
    const withNonces = html.replace(/<script(?=[\s>])/gi, `<script nonce="${nonce}"`);
    headers.delete('content-length');
    return new Response(withNonces, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  headers.set('Content-Security-Policy', buildCspHeader(null));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

function isAdminApiPath(pathname: string): boolean {
  return pathname === '/api/admin' || pathname.startsWith('/api/admin/');
}

function isStateChangingMethod(method: string): boolean {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
}

function isOriginAllowed(request: Request, configuredAppUrl?: string): boolean {
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const requestOrigin = new URL(request.url).origin;
  const allowed = new Set<string>([requestOrigin]);
  if (configuredAppUrl) {
    try {
      allowed.add(new URL(configuredAppUrl).origin);
    } catch {
      // ignore invalid configured URL
    }
  }

  if (origin) {
    return allowed.has(origin);
  }
  if (referer) {
    try {
      return allowed.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  // Reject state-changing browser API requests with neither Origin nor Referer
  return false;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  // Reject oversized API mutation payloads before parsing
  if (pathname.startsWith('/api/') && isStateChangingMethod(context.request.method)) {
    const contentLength = Number.parseInt(context.request.headers.get('content-length') ?? '0', 10);
    if (Number.isFinite(contentLength) && contentLength > MAX_API_BODY_BYTES) {
      return applySecurityHeaders(
        Response.json(
          { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Ukuran payload melebihi batas maksimal.' } },
          { status: 413 },
        ),
        context.url,
        true,
      );
    }
  }

  // CSRF / Origin guard on state-changing API mutations (excluding Better Auth & signed webhooks)
  const isWebhookPath =
    pathname === '/api/webhooks/payhook' || pathname === '/api/webhooks/telegram';

  if (
    pathname.startsWith('/api/') &&
    !pathname.startsWith('/api/auth/') &&
    !isWebhookPath &&
    isStateChangingMethod(context.request.method)
  ) {
    if (!isOriginAllowed(context.request, env?.APP_URL)) {
      return applySecurityHeaders(
        Response.json(
          { error: { code: 'CSRF_BLOCKED', message: 'Origin permintaan tidak diizinkan.' } },
          { status: 403 },
        ),
        context.url,
        true,
      );
    }
  }

  // Resolve real Better Auth session from signed HttpOnly cookie
  if (!pathname.startsWith('/api/auth/') && !isWebhookPath) {
    const resolved = await resolveSession(context.request, env);
    context.locals.user = resolved.user;
    context.locals.isAdmin = resolved.isAdmin;
  } else {
    context.locals.user = null;
    context.locals.isAdmin = false;
  }

  // Never allow shared proxies/CDNs to cache admin pages, APIs, login, or any authenticated SSR HTML
  const isSensitive =
    isAdminPath(pathname) ||
    pathname.startsWith('/api/') ||
    pathname === '/login' ||
    Boolean(context.locals.user);

  // Lapis 1: Zero-trust Admin API Guard
  if (isAdminApiPath(pathname)) {
    if (!context.locals.user) {
      return applySecurityHeaders(
        Response.json(
          { error: { code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.' } },
          { status: 401 },
        ),
        context.url,
        true,
      );
    }
    if (!context.locals.isAdmin) {
      return applySecurityHeaders(
        Response.json(
          { error: { code: 'FORBIDDEN', message: 'Akses ditolak. Khusus admin.' } },
          { status: 403 },
        ),
        context.url,
        true,
      );
    }
  }

  // Lapis 1: Zero-trust Admin UI Guard (no preview bypass in production!)
  if (isAdminPath(pathname)) {
    if (!context.locals.user) {
      const nextParam = encodeURIComponent(pathname);
      return applySecurityHeaders(
        context.redirect(`/login?next=${nextParam}`, 302),
        context.url,
        true,
      );
    }
    if (!context.locals.isAdmin) {
      return applySecurityHeaders(
        new Response('403 — Akses ditolak. Halaman ini khusus admin terdaftar.', {
          status: 403,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
        context.url,
        true,
      );
    }
  }

  const response = await next();
  return applySecurityHeaders(response, context.url, isSensitive);
});
