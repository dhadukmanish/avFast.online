import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { mainSite, sql, getSetting } from '../db';
import { parse } from '../lib/validate';
import { badRequest, HttpError, unauthorized } from '../lib/errors';
import { logActivity } from '../lib/util';

const fails = new Map<string, { n: number; until: number }>();

export async function session(userId: string) {
  const [u] = await sql`select id, username, name, role, all_sites, perms from users where id = ${userId}`;
  const sites = u.role === 'admin' || u.all_sites
    ? await sql`select id, name from sites where is_active order by name`
    : await sql`select s.id, s.name from sites s join user_sites us on us.site_id = s.id where us.user_id = ${userId} and s.is_active order by s.name`;
  return { user: { id: u.id, username: u.username, name: u.name, role: u.role, perms: u.perms ?? [] }, sites, org: await getSetting('org'), main_site: await mainSite() };
}

export default async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req) => {
    const b = parse(z.object({ username: z.string().min(1), password: z.string().min(1) }), req.body);
    const key = `${req.ip}|${b.username.toLowerCase()}`;
    const f = fails.get(key);
    if (f && f.n >= 5 && f.until > Date.now()) throw new HttpError(429, 'Too many wrong attempts. Try again in 10 minutes.');
    const [u] = await sql`select id, password_hash, is_active, token_version from users where lower(username) = lower(${b.username})`;
    if (!u || !u.is_active || !(await bcrypt.compare(b.password, u.password_hash))) {
      fails.set(key, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 10 * 60 * 1000 });
      throw unauthorized('Wrong username or password');
    }
    fails.delete(key);
    await logActivity(u.id, 'login');
    return { token: app.jwt.sign({ sub: u.id, tv: u.token_version }, { expiresIn: '30d' }), ...(await session(u.id)) };
  });

  app.get('/api/auth/me', async (req) => session(req.auth.id));

  app.post('/api/auth/change-password', async (req) => {
    const b = parse(z.object({ current: z.string(), next: z.string().min(6, 'New password: at least 6 characters') }), req.body);
    const [u] = await sql`select password_hash, token_version from users where id = ${req.auth.id}`;
    if (!(await bcrypt.compare(b.current, u.password_hash))) throw badRequest('Current password is wrong');
    const [r] = await sql`update users set password_hash = ${await bcrypt.hash(b.next, 10)}, token_version = token_version + 1 where id = ${req.auth.id} returning token_version`;
    return { token: app.jwt.sign({ sub: req.auth.id, tv: r.token_version }, { expiresIn: '30d' }) };
  });
}
