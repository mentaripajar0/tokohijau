import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createDb } from '../db';
import * as schema from '../db/schema';
import type { CloudflareEnv, SessionUser } from '../types';

/**
 * Parse comma-separated ADMIN_EMAILS (plus legacy ADMIN_EMAIL) into a normalized lowercase Set.
 */
export function getAdminEmailSet(env?: Partial<CloudflareEnv>): Set<string> {
  const combined = [env?.ADMIN_EMAILS ?? '', env?.ADMIN_EMAIL ?? ''].join(',');
  const emails = combined
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
  return new Set(emails);
}

export function isAdminEmail(email: string | null | undefined, env?: Partial<CloudflareEnv>): boolean {
  if (!email) return false;
  return getAdminEmailSet(env).has(email.trim().toLowerCase());
}

export function isGoogleAuthConfigured(env?: Partial<CloudflareEnv>): boolean {
  return Boolean(
    env?.GOOGLE_CLIENT_ID?.trim() &&
      env?.GOOGLE_CLIENT_SECRET?.trim() &&
      env?.BETTER_AUTH_SECRET?.trim(),
  );
}

export function createAuth(env: CloudflareEnv, requestUrl?: string) {
  const db = createDb(env.DB);
  const baseURL = (env.APP_URL || (requestUrl ? new URL(requestUrl).origin : 'http://localhost:4321')).replace(
    /\/+$/,
    '',
  );
  const isHttps = baseURL.startsWith('https://');

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL,
    basePath: '/api/auth',
    trustedOrigins: [baseURL],
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
            },
          }
        : undefined,
    user: {
      additionalFields: {
        role: {
          type: 'string',
          defaultValue: 'customer',
          input: false,
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh daily
    },
    advanced: {
      useSecureCookies: isHttps,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isHttps,
      },
    },
  });
}

export async function resolveSession(
  request: Request,
  env?: CloudflareEnv,
): Promise<{ user: SessionUser | null; isAdmin: boolean }> {
  if (!env?.DB || !env?.BETTER_AUTH_SECRET) {
    return { user: null, isAdmin: false };
  }
  try {
    const auth = createAuth(env, request.url);
    const result = await auth.api.getSession({ headers: request.headers });
    if (!result?.user) {
      return { user: null, isAdmin: false };
    }

    const email = result.user.email.trim().toLowerCase();
    const emailVerified = Boolean(result.user.emailVerified);
    const adminAllowed = emailVerified && isAdminEmail(email, env);
    const effectiveRole: 'admin' | 'customer' = adminAllowed ? 'admin' : 'customer';

    const sessionUser: SessionUser = {
      id: result.user.id,
      email,
      name: result.user.name || email.split('@')[0],
      image: result.user.image ?? null,
      emailVerified,
      role: effectiveRole,
    };

    return {
      user: sessionUser,
      isAdmin: adminAllowed,
    };
  } catch (err) {
    console.error('[Auth] Session resolution failed:', err);
    return { user: null, isAdmin: false };
  }
}
