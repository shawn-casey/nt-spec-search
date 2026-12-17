// The Worker's version endpoint, with an in-memory KV. Made-up data only.
import { describe, expect, it } from 'vitest';
import worker from './index';

function memoryKv() {
  const m = new Map<string, string>();
  return {
    m,
    async get(key: string, type?: string | { type?: string }) {
      const v = m.get(key);
      if (v === undefined) return null;
      return (typeof type === 'string' ? type : type?.type) === 'json' ? JSON.parse(v) : v;
    },
    async put(key: string, value: string) {
      m.set(key, value);
    },
    async delete(key: string) {
      m.delete(key);
    },
  };
}

const env = () => ({ ASSETS: { fetch: async () => new Response('asset') }, SPECS: memoryKv(), SALES_PASSWORD: 'sales-pw', EDITOR_PASSWORD: 'editor-pw' });
type Env = ReturnType<typeof env>;
const call = (e: Env, path: string, init: RequestInit = {}) => worker.fetch(new Request(`https://spec.example${path}`, init), e as never);
const POST = { 'content-type': 'application/json', 'x-requested-with': 'nt-learning-center' };

async function login(e: Env, password: string): Promise<string> {
  const res = await call(e, '/api/login', { method: 'POST', headers: POST, body: JSON.stringify({ password }) });
  expect(res.status).toBe(200);
  return /nt_spec=[^;]+/.exec(res.headers.get('set-cookie') ?? '')![0];
}

const table = (value: string) => ({ cols: ['id', 'm', 'l', 'i', 'v', 'd', 'p'], rows: [['R00001', 'XX-100', 'en', 'Machine weight', value, '4800000EAA', '1-8']] });

async function publishAs(e: Env, cookie: string, base: number, value: string) {
  const res = await call(e, '/api/admin/publish', { method: 'POST', headers: { ...POST, cookie }, body: JSON.stringify({ base, note: `weight ${value}`, by: 'Tester', data: table(value) }) });
  expect(res.status).toBe(200);
}

describe('GET /api/admin/version', () => {
  it('returns a kept version to editors', async () => {
    const e = env();
    const editor = await login(e, 'editor-pw');
    await publishAs(e, editor, 0, '1000');
    await publishAs(e, editor, 1, '1100');
    const res = await call(e, '/api/admin/version?v=1', { headers: { cookie: editor } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { version: number; rows: string[][] };
    expect(body.version).toBe(1);
    expect(body.rows[0][4]).toBe('1000');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('is for editors only', async () => {
    const e = env();
    const editor = await login(e, 'editor-pw');
    await publishAs(e, editor, 0, '1000');
    const sales = await login(e, 'sales-pw');
    expect((await call(e, '/api/admin/version?v=1', { headers: { cookie: sales } })).status).toBe(403);
    expect((await call(e, '/api/admin/version?v=1')).status).toBe(401);
  });

  it('answers 404 for a version that does not exist or is no longer kept, 400 for a bad one', async () => {
    const e = env();
    const editor = await login(e, 'editor-pw');
    expect((await call(e, '/api/admin/version?v=1', { headers: { cookie: editor } })).status).toBe(404);
    for (let v = 0; v < 31; v++) await publishAs(e, editor, v, String(1000 + v));
    expect((await call(e, '/api/admin/version?v=1', { headers: { cookie: editor } })).status).toBe(404); // only the last 30 are kept
    expect((await call(e, '/api/admin/version?v=2', { headers: { cookie: editor } })).status).toBe(200);
    expect((await call(e, '/api/admin/version?v=99', { headers: { cookie: editor } })).status).toBe(404);
    expect((await call(e, '/api/admin/version?v=abc', { headers: { cookie: editor } })).status).toBe(400);
    expect((await call(e, '/api/admin/version', { headers: { cookie: editor } })).status).toBe(400);
  });

  it('rollback returns the new version', async () => {
    const e = env();
    const editor = await login(e, 'editor-pw');
    await publishAs(e, editor, 0, '1000');
    await publishAs(e, editor, 1, '1100');
    const res = await call(e, '/api/admin/rollback', { method: 'POST', headers: { ...POST, cookie: editor }, body: JSON.stringify({ v: 1, by: 'Tester' }) });
    expect(((await res.json()) as { version: { v: number; note: string } }).version).toMatchObject({ v: 3, note: 'Rollback to version 1' });
    const v3 = (await (await call(e, '/api/admin/version?v=3', { headers: { cookie: editor } })).json()) as { rows: string[][] };
    expect(v3.rows[0][4]).toBe('1000');
  });
});
