// Ten Dollar Words in Node, one browser at a time: the app's own account code (app/js/store.js, vault.js,
// account-keyring.js, keyring.js, account.js) in its own context, with its own localStorage, against this app's
// server (worker/, over an in-memory database) and an account service (tests/fake-shared-account.mjs, or the real
// one: see the end-to-end test in Money in Order). Timers never fire by themselves: a test syncs when it says so,
// and nothing is left running after it.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHandler, memoryKV } from '../worker/account-api.mjs';
import { createVaultHandler } from '../worker/vault-api.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['data.js', 'inline.js', 'engine.js', 'marks.js', 'store.js', 'vault.js', 'account-keyring.js', 'keyring.js', 'account.js', 'items-sync.js'];

/** The app's files as they are now, or as a git commit had them (an older version still open somewhere). */
function source(file, rev) {
  if (!rev) return fs.readFileSync(path.join(ROOT, 'app', 'js', file), 'utf8');
  try {
    return execFileSync('git', ['show', `${rev}:app/js/${file}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null; // not in that version
  }
}

/** This app's server: the vault and the old accounts, in memory. `wrapKv(kv)` may stand in front of
 *  the database (to make writes fail); the server answers 500 when a handler throws, as the Worker does. */
export function appServer(wrapKv) {
  const kv = memoryKV();
  const vault = createVaultHandler({ kv: wrapKv ? wrapKv(kv) : kv });
  const old = createHandler({ kv, legacySignup: true, secure: false });
  return {
    kv,
    async fetch(url, init = {}) {
      const m = /^\/api\/(vault|account)\/([^/?]+)/.exec(url);
      if (!m) return new Response('{}', { status: 404 });
      const headers = new Headers(init.headers);
      headers.set('Sec-Fetch-Site', 'same-origin');
      const req = new Request('https://tdw.test' + url, { method: init.method || 'GET', headers, body: init.body });
      try {
        return await (m[1] === 'vault' ? vault : old)(req, m[2]);
      } catch (e) {
        return new Response(JSON.stringify({ error: 'server', message: String(e) }), { status: 500 });
      }
    },
  };
}

/**
 * A browser with Ten Dollar Words open. `shared` answers the account service (its base URL is `sharedApi`), `app`
 * this app's server. `rev` loads an older version of the app's code from git.
 */
export function browser({ shared, sharedApi, app, rev, storage, quota, tabs }) {
  // storage: a Map two tabs of one browser share; quota(key, value): true makes that write fail as
  // when storage is full; tabs: an array the tabs sharing storage join, for storage events.
  const items = storage || new Map();
  const storageListeners = [];
  const me = { pending: [] };
  const tell = (key, oldValue, newValue) => { if (tabs) for (const t of tabs) if (t !== me) t.pending.push({ key, oldValue, newValue }); };
  const localStorage = {
    getItem: (k) => (items.has(k) ? items.get(k) : null),
    setItem: (k, v) => {
      if (quota && quota(k, String(v))) throw Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
      const was = items.has(k) ? items.get(k) : null;
      items.set(k, String(v));
      tell(k, was, String(v));
    },
    removeItem: (k) => {
      const was = items.has(k) ? items.get(k) : null;
      items.delete(k);
      tell(k, was, null);
    },
    key: (i) => [...items.keys()][i] ?? null,
    get length() {
      return items.size;
    },
  };
  if (!items.has('tdw.dev.accountApi')) items.set('tdw.dev.accountApi', sharedApi.replace(/\/?$/, '/'));
  const timers = new Set();
  const later = (fn) => {
    const h = { fn };
    timers.add(h);
    return h;
  };
  const fetchHere = (url, init) => (String(url).startsWith(sharedApi) ? shared(String(url), init) : app.fetch(String(url), init));
  const ctx = {
    console, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob, URL, Blob, Request, Response, Headers,
    CompressionStream, DecompressionStream,
    queueMicrotask, structuredClone, localStorage,
    navigator: { onLine: true },
    location: { hostname: 'localhost', origin: 'http://localhost', protocol: 'http:' },
    document: { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    addEventListener(type, fn) { if (type === 'storage') storageListeners.push(fn); },
    removeEventListener() {},
    setTimeout: later,
    setInterval: later,
    clearTimeout: (h) => void timers.delete(h),
    clearInterval: (h) => void timers.delete(h),
    fetch: (url, init) => fetchHere(url, init),
  };
  ctx.window = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of FILES) {
    const code = source(f, rev);
    if (code != null) vm.runInContext(code, ctx, { filename: `${rev ? rev + ':' : ''}app/js/${f}` });
  }
  const signedOut = [];
  let current = null; // the draft the app has open
  // What items sync told the app: { remoteText: [ids], remoteDelete: [ids], list: n }.
  const told = { remoteText: [], remoteDelete: [], list: 0 };
  if (ctx.TDW.ItemsSync) {
    ctx.TDW.ItemsSync.init({
      onRemoteText: (d) => told.remoteText.push(d.id), onRemoteDelete: (d) => told.remoteDelete.push(d.id), onList: () => { told.list++; },
      current: () => current,
    });
  }
  ctx.TDW.Account.init({ onSignedOut: (m) => signedOut.push(m) });
  if (tabs) tabs.push(me);
  return Object.assign(me, {
    TDW: ctx.TDW,
    Account: ctx.TDW.Account,
    Store: ctx.TDW.Store,
    ItemsSync: ctx.TDW.ItemsSync,
    told,
    /** Sync drafts and ideas now (timers never fire here). */
    sync: () => ctx.TDW.ItemsSync.syncNow(),
    storage: items,
    signedOut,
    /** The account as this browser keeps it. */
    acc: () => JSON.parse(items.get('tdw.account') ?? 'null'),
    /** Stop whatever it had scheduled. */
    close: () => timers.clear(),
    /** The draft the app has open (sync saves it before changing it under the app). */
    setCurrent: (d) => { current = d; },
    /** Deliver the storage events other tabs caused since the last call. */
    flush: () => { for (const e of me.pending.splice(0)) for (const fn of storageListeners) fn(Object.assign({ storageArea: localStorage }, e)); },
  });
}
