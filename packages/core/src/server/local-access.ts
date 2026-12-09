import { isIP } from 'node:net';
import type { Context, MiddlewareHandler } from 'hono';

/**
 * Dashboard Vite dev servers (`pnpm dev:cli` on 5194, Tauri dev on 5195).
 * Their proxies keep the browser Host, so proxied calls are already
 * same-origin; these only cover direct cross-origin calls during development.
 * The built CLI panel is same-origin and Tauri webviews reach the sidecar via
 * IPC (no Origin header), so neither needs an entry here.
 */
export const LOCAL_DEV_ORIGINS: readonly string[] = [
  'http://localhost:5194',
  'http://127.0.0.1:5194',
  'http://localhost:5195',
  'http://127.0.0.1:5195',
];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface LocalAccessOptions {
  /** Extra hostnames accepted in `Host`, e.g. the CLI `--host` value. */
  allowedHosts?: readonly string[];
}

function parseHost(raw: string): URL | null {
  try {
    const url = new URL(`http://${raw}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

function bareHostname(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

/**
 * DNS rebinding needs an attacker-controlled name, so only loopback names, IP
 * literals and explicitly configured hosts are accepted.
 */
export function isAllowedLocalHost(
  hostname: string,
  allowedHosts: readonly string[] = [],
): boolean {
  const name = hostname.toLowerCase();
  if (name === 'localhost' || isIP(bareHostname(name)) !== 0) return true;
  return allowedHosts.some((host) => bareHostname(host.trim().toLowerCase()) === bareHostname(name));
}

export function isAllowedLocalOrigin(rawOrigin: string, host: URL): boolean {
  let origin: URL;
  try {
    origin = new URL(rawOrigin);
  } catch {
    return false;
  }
  if (origin.origin !== rawOrigin) return false;
  if ((origin.protocol === 'http:' || origin.protocol === 'https:') && origin.host === host.host) {
    return true;
  }
  return LOCAL_DEV_ORIGINS.includes(rawOrigin);
}

function deny(c: Context) {
  return c.json({ success: false, message: 'LOCAL_API_ACCESS_DENIED', data: null }, 403);
}

/**
 * Rejects rebinding hosts and foreign browser origins. Requests without a
 * `Host` header never come off the network (in-process `app.request`).
 */
export function localAccessGuard(options: LocalAccessOptions = {}): MiddlewareHandler {
  return async (c, next) => {
    const rawHost = c.req.header('host');
    const host = rawHost === undefined ? new URL(c.req.url) : parseHost(rawHost);
    if (!host || (rawHost !== undefined && !isAllowedLocalHost(host.hostname, options.allowedHosts))) {
      return deny(c);
    }

    const origin = c.req.header('origin');
    if (origin !== undefined) {
      if (!isAllowedLocalOrigin(origin, host)) return deny(c);
    } else if (!SAFE_METHODS.has(c.req.method)) {
      const site = c.req.header('sec-fetch-site');
      if (site !== undefined && site !== 'same-origin' && site !== 'none') return deny(c);
    }

    await next();
  };
}
