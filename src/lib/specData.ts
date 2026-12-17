/**
 * Where the spec table comes from.
 *
 * On the site (Cloudflare) it is private: the Worker in worker/index.ts serves /api/specs only
 * after a shared password. It is never part of the repo or the public build.
 * The offline single-file build (VITE_SPECS_EMBED=1) and `npm run dev` read a local, git-ignored
 * copy at src/data/private/specTable.json instead, when one exists.
 */
import { SPEC_SITE } from '../data/specSite';
import type { SpecData } from './specSheet';

export type Role = 'sales' | 'editor';
export type Load =
  | { state: 'ok'; data: SpecData; local?: boolean }
  | { state: 'login' }
  | { state: 'empty' }
  | { state: 'no-api' }
  | { state: 'error'; detail: string };

/** Bumped after a publish or rollback, so pages that cached the table load it again. */
let generation = 0;
export const specsGeneration = () => generation;
export const specsChanged = () => {
  generation++;
};

/** Login and logout tell the page header (its Log out button) and the Update page. */
const sessionListeners = new Set<() => void>();
export function onSessionChange(f: () => void): () => void {
  sessionListeners.add(f);
  return () => sessionListeners.delete(f);
}
const sessionChanged = () => sessionListeners.forEach((f) => f());

const HEADERS = { 'content-type': 'application/json', 'x-requested-with': 'nt-learning-center' };
const EMBED = import.meta.env.VITE_SPECS_EMBED === '1';

async function localCopy(): Promise<SpecData | null> {
  // Only the offline and dev builds ever include the local file; the site build has neither flag.
  if (!(EMBED || import.meta.env.DEV)) return null;
  const files = import.meta.glob<{ default: SpecData }>('../data/private/specTable.json');
  const load = files['../data/private/specTable.json'];
  return load ? (await load()).default : null;
}

const withSite = (d: SpecData): SpecData => ({ ...d, site: { ...SPEC_SITE, ...(d.site ?? {}) } });

async function isJson(res: Response) {
  return (res.headers.get('content-type') ?? '').includes('application/json');
}

export async function fetchSpecs(): Promise<Load> {
  if (EMBED) {
    const d = await localCopy();
    return d ? { state: 'ok', data: withSite(d), local: true } : { state: 'error', detail: 'no local spec table' };
  }
  try {
    const res = await fetch('/api/specs', { credentials: 'same-origin' });
    if (!(await isJson(res))) {
      const d = await localCopy();
      return d ? { state: 'ok', data: withSite(d), local: true } : { state: 'no-api' };
    }
    if (res.status === 401) return { state: 'login' };
    if (res.status === 404) return { state: 'empty' };
    if (!res.ok) return { state: 'error', detail: `HTTP ${res.status}` };
    return { state: 'ok', data: withSite((await res.json()) as SpecData) };
  } catch (e) {
    return { state: 'error', detail: String(e) };
  }
}

export async function session(): Promise<{ role: Role | null; configured: boolean } | null> {
  try {
    const res = await fetch('/api/session', { credentials: 'same-origin' });
    return (await isJson(res)) ? await res.json() : null;
  } catch {
    return null;
  }
}

export async function login(password: string): Promise<Role | 'wrong' | 'not-configured' | 'error'> {
  try {
    const res = await fetch('/api/login', { method: 'POST', headers: HEADERS, body: JSON.stringify({ password }), credentials: 'same-origin' });
    if (res.status === 401) return 'wrong';
    if (res.status === 503) return 'not-configured';
    if (!res.ok || !(await isJson(res))) return 'error';
    const role = ((await res.json()) as { role: Role }).role;
    sessionChanged();
    return role;
  } catch {
    return 'error';
  }
}

/** Log out, forget the loaded table, and tell the page header and the Update page. */
export async function logout(): Promise<void> {
  await fetch('/api/logout', { method: 'POST', headers: HEADERS, body: '{}', credentials: 'same-origin' }).catch(() => {});
  specsChanged();
  sessionChanged();
}

export interface VersionInfo {
  v: number;
  at: string;
  note: string;
  rows: number;
  machines: number;
  by?: string; // who published (older versions have none)
}

export async function versions(): Promise<VersionInfo[]> {
  const res = await fetch('/api/admin/versions', { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { versions: VersionInfo[] }).versions;
}

export async function publish(base: number, note: string, data: SpecData, by: string): Promise<{ ok: true; version: VersionInfo } | { ok: false; error: string }> {
  const res = await fetch('/api/admin/publish', {
    method: 'POST',
    headers: HEADERS,
    credentials: 'same-origin',
    body: JSON.stringify({ base, note, by, data }),
  });
  const body = (await res.json().catch(() => ({}))) as { version?: VersionInfo; error?: string; detail?: string };
  return res.ok && body.version ? { ok: true, version: body.version } : { ok: false, error: [body.error, body.detail].filter(Boolean).join(': ') || `HTTP ${res.status}` };
}

export async function rollback(v: number, by: string): Promise<VersionInfo | null> {
  const res = await fetch('/api/admin/rollback', { method: 'POST', headers: HEADERS, credentials: 'same-origin', body: JSON.stringify({ v, by }) });
  if (!res.ok) return null;
  return ((await res.json().catch(() => ({}))) as { version?: VersionInfo }).version ?? null;
}

/** A stored version's data (the Worker keeps the last 30); null when it is not kept. */
export async function fetchVersion(v: number): Promise<SpecData | null> {
  const res = await fetch(`/api/admin/version?v=${v}`, { credentials: 'same-origin' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as SpecData;
}

/** The editor's name for "Updated by", remembered in this browser. */
const BY_KEY = 'ntss.updatedBy';
export function rememberedName(): string {
  try {
    return window.localStorage.getItem(BY_KEY) ?? '';
  } catch {
    return '';
  }
}
export function rememberName(name: string) {
  try {
    window.localStorage.setItem(BY_KEY, name.trim());
  } catch {
    /* storage blocked */
  }
}
