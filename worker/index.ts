/**
 * Cloudflare Worker for Spec Search.
 *
 * - Serves the built site (dist/) as static assets.
 * - Keeps the machine spec table private: it lives in Workers KV, never in the repo or the
 *   public files, and /api/specs only answers after a shared password.
 * - Two shared passwords, set as Worker secrets (Cloudflare dashboard > Workers > this Worker >
 *   Settings > Variables and secrets):
 *     SALES_PASSWORD   opens the site (Spec search, Machines)
 *     EDITOR_PASSWORD  also opens the Update data page (publish, roll back)
 *   Changing a password logs out everyone who used the old one.
 * - Every publish is kept as a version, so any update can be rolled back. Every publish and
 *   rollback records who did it ("by", required). GET /api/admin/version?v=N returns a kept version's data.
 */

interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  SPECS: KVNamespace;
  SALES_PASSWORD?: string;
  EDITOR_PASSWORD?: string;
}

type Role = 'sales' | 'editor';

interface VersionInfo {
  v: number;
  at: string; // ISO time
  note: string;
  rows: number;
  machines: number;
  by?: string; // who published or rolled back (versions from before this field have none)
}

const COOKIE = 'nt_spec';
const MAX_AGE: Record<Role, number> = { sales: 60 * 60 * 24 * 30, editor: 60 * 60 * 12 };
const KEEP_VERSIONS = 30;
const MAX_BODY = 20 * 1024 * 1024;
const REQUIRED_COLS = ['m', 'l', 'i', 'v', 'd', 'p'];
const MAX_BY = 100;

/** "Updated by": required on every publish and rollback. */
const byOf = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_BY) : '');

// ---------------------------------------------------------------------------
// helpers

const enc = new TextEncoder();

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

async function hmac(keyText: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(keyText), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Constant-time string comparison (on SHA-256 digests, so lengths match). */
async function same(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const passwordOf = (env: Env, role: Role) => (role === 'editor' ? env.EDITOR_PASSWORD : env.SALES_PASSWORD) ?? '';

/** The signing key includes the role's password, so changing a password ends its sessions. */
const sessionKey = (env: Env, role: Role) => `nt-spec-session:${role}:${passwordOf(env, role)}`;

async function makeCookie(env: Env, role: Role): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE[role];
  const body = `${role}.${exp}`;
  const sig = await hmac(sessionKey(env, role), body);
  return `${COOKIE}=${body}.${sig}; Path=/api; Max-Age=${MAX_AGE[role]}; HttpOnly; Secure; SameSite=Strict`;
}

async function sessionRole(req: Request, env: Env): Promise<Role | null> {
  const raw = req.headers.get('cookie') ?? '';
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(raw);
  if (!m) return null;
  const [role, exp, sig] = m[1].split('.');
  if (role !== 'sales' && role !== 'editor') return null;
  if (!passwordOf(env, role)) return null;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return null;
  const want = await hmac(sessionKey(env, role), `${role}.${exp}`);
  return (await same(want, sig ?? '')) ? role : null;
}

/** POSTs must be same-site JSON calls from the page itself. */
function badPost(req: Request): boolean {
  return (
    req.headers.get('x-requested-with') !== 'nt-learning-center' ||
    !(req.headers.get('content-type') ?? '').startsWith('application/json')
  );
}

async function readIndex(env: Env): Promise<VersionInfo[]> {
  return ((await env.SPECS.get('specs:index', 'json')) as VersionInfo[] | null) ?? [];
}

function validateData(data: unknown): string | null {
  if (!data || typeof data !== 'object') return 'No data.';
  const d = data as { cols?: unknown; rows?: unknown };
  if (!Array.isArray(d.cols) || !d.cols.every((c) => typeof c === 'string')) return 'cols missing.';
  for (const c of REQUIRED_COLS) if (!d.cols.includes(c)) return `Column "${c}" missing.`;
  if (!Array.isArray(d.rows) || d.rows.length === 0) return 'No rows.';
  const n = d.cols.length;
  for (let i = 0; i < d.rows.length; i++) {
    const r = d.rows[i];
    if (!Array.isArray(r) || r.length !== n || !r.every((x) => typeof x === 'string')) return `Row ${i + 1} is malformed.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// API

async function api(req: Request, env: Env, path: string): Promise<Response> {
  const method = req.method;

  if (path === '/api/session' && method === 'GET') {
    return json({ role: await sessionRole(req, env), configured: Boolean(env.SALES_PASSWORD) });
  }

  if (path === '/api/login' && method === 'POST') {
    if (badPost(req)) return json({ error: 'bad request' }, 400);
    if (!env.SALES_PASSWORD) return json({ error: 'not-configured' }, 503);
    let password = '';
    try {
      password = String(((await req.json()) as { password?: unknown }).password ?? '');
    } catch {
      return json({ error: 'bad request' }, 400);
    }
    let role: Role | null = null;
    if (env.EDITOR_PASSWORD && (await same(password, env.EDITOR_PASSWORD))) role = 'editor';
    else if (await same(password, env.SALES_PASSWORD)) role = 'sales';
    if (!role) {
      await new Promise((r) => setTimeout(r, 800)); // slow down guessing
      return json({ error: 'wrong-password' }, 401);
    }
    return json({ role }, 200, { 'set-cookie': await makeCookie(env, role) });
  }

  if (path === '/api/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/api; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
  }

  const role = await sessionRole(req, env);
  if (!role) return json({ error: 'login' }, 401);

  if (path === '/api/specs' && method === 'GET') {
    const body = await env.SPECS.get('specs:current', { type: 'text', cacheTtl: 60 });
    if (!body) return json({ error: 'empty' }, 404);
    return new Response(body, {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-cache' },
    });
  }

  if (role !== 'editor') return json({ error: 'editor-only' }, 403);

  if (path === '/api/admin/versions' && method === 'GET') {
    return json({ versions: await readIndex(env) });
  }

  // One stored version's data (the last KEEP_VERSIONS are kept), so the Update data page can see what
  // the versions after an uploaded file's version changed.
  if (path === '/api/admin/version' && method === 'GET') {
    const raw = new URL(req.url).searchParams.get('v') ?? '';
    const v = /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
    if (!v) return json({ error: 'bad request' }, 400);
    const index = await readIndex(env);
    const body = index.some((x) => x.v === v) ? await env.SPECS.get(`specs:v:${v}`, 'text') : null;
    if (!body) return json({ error: 'not-found' }, 404);
    return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' } });
  }

  if (path === '/api/admin/publish' && method === 'POST') {
    if (badPost(req)) return json({ error: 'bad request' }, 400);
    const len = Number(req.headers.get('content-length') ?? '0');
    if (len > MAX_BODY) return json({ error: 'too-large' }, 413);
    let body: { base?: number | null; note?: string; by?: string; data?: { cols: string[]; rows: string[][] } };
    try {
      body = await req.json();
    } catch {
      return json({ error: 'bad request' }, 400);
    }
    const by = byOf(body.by);
    if (!by) return json({ error: 'invalid', detail: 'Updated by is required.' }, 422);
    const problem = validateData(body.data);
    if (problem) return json({ error: 'invalid', detail: problem }, 422);
    const index = await readIndex(env);
    const current = index[0]?.v ?? 0;
    if ((body.base ?? 0) !== current) return json({ error: 'stale', current }, 409);
    const data = body.data!;
    const v = current + 1;
    const mi = data.cols.indexOf('m');
    const info: VersionInfo = {
      v,
      at: new Date().toISOString(),
      note: String(body.note ?? '').slice(0, 500),
      rows: data.rows.length,
      machines: new Set(data.rows.map((r) => r[mi])).size,
      by,
    };
    const text = JSON.stringify({ ...data, version: v, updated: info.at });
    await env.SPECS.put(`specs:v:${v}`, text);
    await env.SPECS.put('specs:current', text);
    const next = [info, ...index];
    for (const old of next.slice(KEEP_VERSIONS)) await env.SPECS.delete(`specs:v:${old.v}`);
    await env.SPECS.put('specs:index', JSON.stringify(next.slice(0, KEEP_VERSIONS)));
    return json({ ok: true, version: info });
  }

  if (path === '/api/admin/rollback' && method === 'POST') {
    if (badPost(req)) return json({ error: 'bad request' }, 400);
    let target = 0;
    let by = '';
    try {
      const b = (await req.json()) as { v?: unknown; by?: unknown };
      target = Number(b.v);
      by = byOf(b.by);
    } catch {
      return json({ error: 'bad request' }, 400);
    }
    if (!by) return json({ error: 'invalid', detail: 'Updated by is required.' }, 422);
    const index = await readIndex(env);
    const from = index.find((x) => x.v === target);
    const old = from && (await env.SPECS.get(`specs:v:${target}`, 'text'));
    if (!from || !old) return json({ error: 'not-found' }, 404);
    const v = (index[0]?.v ?? 0) + 1;
    const parsed = JSON.parse(old) as Record<string, unknown>;
    const info: VersionInfo = { ...from, v, at: new Date().toISOString(), note: `Rollback to version ${target}`, by };
    const text = JSON.stringify({ ...parsed, version: v, updated: info.at });
    await env.SPECS.put(`specs:v:${v}`, text);
    await env.SPECS.put('specs:current', text);
    const next = [info, ...index];
    for (const o of next.slice(KEEP_VERSIONS)) await env.SPECS.delete(`specs:v:${o.v}`);
    await env.SPECS.put('specs:index', JSON.stringify(next.slice(0, KEEP_VERSIONS)));
    return json({ ok: true, version: info });
  }

  return json({ error: 'not-found' }, 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await api(req, env, url.pathname);
      } catch (e) {
        return json({ error: 'server', detail: String(e).slice(0, 200) }, 500);
      }
    }
    return env.ASSETS.fetch(req);
  },
};
