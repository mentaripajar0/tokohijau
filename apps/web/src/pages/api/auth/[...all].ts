import type { APIRoute } from 'astro';
import { createAuth, isGoogleAuthConfigured } from '../../../server/auth';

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
  const auth = createAuth(env, context.request.url);
  return auth.handler(context.request);
};

export const ALL = handle;
