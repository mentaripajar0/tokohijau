import type { APIRoute } from 'astro';
import { createAuth, isGoogleAuthConfigured } from '../../../server/auth';
import { checkRateLimit, getClientIp } from '../../../server/rate-limit';

const handle: APIRoute = async (context) => {
  const env = context.locals.runtime?.env;
  if (!env?.DB || !isGoogleAuthConfigured(env)) {
    return Response.json(
      {
        error: {
          code: 'AUTH_NOT_CONFIGURED',
          message: 'Google SSO belum dikonfigurasi pada server.',
        },
      },
      { status: 503 },
    );
  }
  if (context.request.method.toUpperCase() === 'POST') {
    const ip = getClientIp(context.request);
    const rl = await checkRateLimit(env, `auth:${ip}`, 30, 60);
    if (!rl.allowed) {
      return Response.json(
        {
          error: {
            code: 'RATE_LIMITED',
            message: 'Terlalu banyak percobaan autentikasi. Coba lagi sebentar.',
          },
        },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } },
      );
    }
  }
  const auth = createAuth(env, context.request.url);
  return auth.handler(context.request);
};

export const ALL = handle;
