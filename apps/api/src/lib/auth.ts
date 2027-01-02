import fp from 'fastify-plugin';
import type { FastifyRequest } from 'fastify';
import { sql } from '../db';
import { forbidden, unauthorized } from './errors';
import { neededPerms } from './permRules';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: 'admin' | 'supervisor' | 'viewer' | 'custom';
  /** null = every site; otherwise the sites this user may see. */
  sites: string[] | null;
  /** Custom users: the ticked "module.action" rights. */
  perms: string[];
  /** Custom user whose rights cover this call (lets it through admin-only checks). */
  grant?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthUser;
  }
}
declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; tv: number };
  }
}

export async function loadUser(id: string, tv: number): Promise<AuthUser> {
  const [u] = await sql`select id, name, username, role, all_sites, is_active, token_version, perms from users where id = ${id}`;
  if (!u || !u.is_active || u.token_version !== tv) throw unauthorized();
  const sites = u.role === 'admin' || u.all_sites ? null : (await sql`select site_id from user_sites where user_id = ${id}`).map((r) => r.site_id as string);
  return { id: u.id, name: u.name, username: u.username, role: u.role, sites, perms: u.perms ?? [] };
}

/** Every /api route needs a signed-in user except the ones listed here. /iclock (devices) is outside /api. */
const PUBLIC = new Set(['/api/health', '/api/auth/login']);

export default fp(async (app) => {
  app.decorateRequest('auth', null as unknown as AuthUser);
  app.addHook('onRequest', async (req) => {
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/') || PUBLIC.has(path) || path.startsWith('/api/files/')) return;
    let p: { sub: string; tv: number };
    try {
      p = await req.jwtVerify();
    } catch {
      throw unauthorized();
    }
    req.auth = await loadUser(p.sub, p.tv);
    if (req.auth.role === 'viewer' && req.method !== 'GET' && path !== '/api/auth/change-password') throw forbidden('View-only access');
    if (req.auth.role === 'custom' && path !== '/api/auth/change-password' && path !== '/api/auth/me') {
      const need = neededPerms(req.method, path);
      if (need === null) { if (req.method !== 'GET') throw forbidden('You do not have permission for this'); }
      else if (!need.some((p) => req.auth.perms.includes(p))) throw forbidden('You do not have permission for this');
      else req.auth.grant = true;
    }
  });
});

export function requireAdmin(req: FastifyRequest) {
  if (req.auth?.role !== 'admin' && !req.auth?.grant) throw forbidden('Only admin can do this');
}
export function assertSite(req: FastifyRequest, siteId: string | null | undefined) {
  if (!siteId || req.auth.sites === null) return;
  if (!req.auth.sites.includes(siteId)) throw forbidden('You do not have access to this site');
}
/** Site ids to filter by: the asked site (checked) or the user's own sites. */
export function siteScope(req: FastifyRequest, siteId?: string | null): string[] | null {
  if (siteId) {
    assertSite(req, siteId);
    return [siteId];
  }
  return req.auth.sites;
}
