/// <reference path="../.astro/types.d.ts" />
import type { Runtime } from '@astrojs/cloudflare';
import type { CloudflareEnv, SessionUser } from './types';

declare global {
  namespace Cloudflare {
    interface Env extends CloudflareEnv {}
  }
  interface Env extends CloudflareEnv {}
  namespace App {
    interface Locals extends Runtime {
      user: SessionUser | null;
      isAdmin: boolean;
    }
  }
}
