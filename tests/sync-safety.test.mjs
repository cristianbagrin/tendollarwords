// Sync and storage under stress: a full browser storage, two windows, a server write that fails
// halfway, projects moved into each other on two devices, drafts too big to sync, a project
// brought back on one device after it was deleted on another, and another account signing in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appServer, browser } from './tdw-device.mjs';
import { sharedAccounts, SHARED_API } from './fake-shared-account.mjs';

const EMAIL = 'ana@example.com';
const PW = 'the password';

function world(wrapKv) {
  const shared = sharedAccounts();
  const app = appServer(wrapKv);
  const open = [];
  const make = (o) => { const b = browser(Object.assign({ shared: shared.fetch, sharedApi: SHARED_API, app }, o)); open.push(b); return b; };
  return { shared, app, browser: make, close: () => open.forEach((b) => b.close()) };
}

async function pair(t, wrapKv, aOpts) {
  const w = world(wrapKv);
  t.after(w.close);
  const a = w.browser(aOpts);
  await a.Account.signUp(EMAIL, PW);
  a.Account.savedRecoveryKey();
  const b = w.browser();
  await b.Account.signIn(EMAIL, PW);
  return { w, a, b };
}

test('a full storage never lets a stale copy overwrite newer text on other devices', async (t) => {
  let full = false, target = null;
  const disk = new Map();
  const quota = (k) => full && k === 'tdw.draft.' + target;
  const { w, a, b } = await pair(t, null, { storage: disk, quota });
  const d = a.Store.create({ text: 'Chapter one, first version.' });
  target = d.id;
  await a.sync(); await b.sync();
  b.Store.update(d.id, { text: 'Chapter one, first version. Two hours of writing on the phone.' });
  await b.sync();
  full = true;
  await a.sync();
  assert.equal(a.ItemsSync.status().state, 'error', 'says storage is full instead of "synced"');
  a.close();
  full = false;
  const a2 = w.browser({ storage: disk }); // the tab reloads
  await a2.sync(); await b.sync();
  assert.equal(b.Store.getDraft(d.id).text, 'Chapter one, first version. Two hours of writing on the phone.');
  assert.equal(a2.Store.getDraft(d.id).text, 'Chapter one, first version. Two hours of writing on the phone.');
});

test('text typed while storage was full reaches the account and is not undone by a reload', async (t) => {
  let full = false, target = null;
  const disk = new Map();
  const { w, a, b } = await pair(t, null, { storage: disk, quota: (k) => full && k === 'tdw.draft.' + target });
  const d = a.Store.create({ text: 'v1' });
  target = d.id;
  await a.sync(); await b.sync();
  full = true;
  const x = a.Store.getDraft(d.id);
  x.text = 'v1 and new writing';
  x.updatedAt = Date.now();
  assert.equal(a.Store.saveDraft(x), false);
  await a.sync(); await b.sync();
  assert.equal(b.Store.getDraft(d.id).text, 'v1 and new writing');
  a.close();
  full = false;
  const a2 = w.browser({ storage: disk });
  await a2.sync(); await b.sync();
  assert.equal(b.Store.getDraft(d.id).text, 'v1 and new writing');
  assert.equal(a2.Store.getDraft(d.id).text, 'v1 and new writing');
});

test('a window typing in a draft keeps text that another window pulled from the phone', async (t) => {
  const w = world();
  t.after(w.close);
  const disk = new Map(), tabs = [];
  const tabA = w.browser({ storage: disk, tabs });
  await tabA.Account.signUp(EMAIL, PW);
  tabA.Account.savedRecoveryKey();
  const tabB = w.browser({ storage: disk, tabs });
  const phone = w.browser();
  await phone.Account.signIn(EMAIL, PW);
  const d = tabA.Store.create({ text: 'Opening line.' });
  tabB.flush();
  await tabA.sync(); await phone.sync();
  phone.Store.update(d.id, { text: 'Opening line. Phone paragraph.', status: 'editing' });
  await phone.sync();
  const bd = tabB.Store.getDraft(d.id);
  let busy = true;
  tabB.Store.setOpen(d.id);
  tabB.Store.setBusyCheck(() => busy);
  await tabA.sync();
  tabB.flush(); // reaches B while it types
  assert.equal(bd.status, 'editing', 'fields other than the text come through');
  bd.text = 'Opening line. Laptop sentence.';
  bd.updatedAt = Date.now();
  tabB.Store.saveDraft(bd);
  busy = false;
  tabA.flush();
  await tabA.sync(); await phone.sync();
  const p = phone.Store.getDraft(d.id);
  assert.equal(p.text, 'Opening line. Laptop sentence.');
  assert.match(p.overflow, /Phone paragraph/, "the phone's paragraph is kept in Overflow");
});

test('a put whose index write failed is listed for other devices on the next pass', async (t) => {
  let fail = 0;
  const wrap = (kv) => Object.assign(Object.create(kv), {
    get: kv.get.bind(kv),
    put: async (k, v, c) => { if (fail > 0 && k.startsWith('vitems/')) { fail--; return false; } return kv.put(k, v, c); }
  });
  const { a, b } = await pair(t, wrap);
  const d = a.Store.create({ text: 'v1' });
  await a.sync(); await b.sync();
  a.Store.update(d.id, { text: 'v2 from the laptop' });
  fail = 12; // the index loses its race every time: "busy"
  await a.sync();
  assert.equal(a.ItemsSync.status().state, 'error');
  await a.sync();
  assert.equal(a.ItemsSync.status().state, 'synced');
  await b.sync();
  assert.equal(b.Store.getDraft(d.id).text, 'v2 from the laptop');
});

test('projects moved into each other on two devices come apart the same way on both', async (t) => {
  const { a, b } = await pair(t);
  const x = a.Store.create({ text: 'Book X' });
  const y = a.Store.create({ text: 'Book Y' });
  a.Store.create({ text: 'Chapter of Y', parentId: y.id });
  await a.sync(); await b.sync();
  a.Store.move(x.id, { parentId: y.id });
  b.Store.move(y.id, { parentId: x.id });
  await a.sync(); await b.sync(); await a.sync(); await b.sync();
  for (const s of [a.Store, b.Store]) {
    const top = s.children(null).map((d) => d.text);
    assert.equal(top.length, 1, 'one of them is at the top again: ' + top);
    assert.ok(s.descendants(top[0] === 'Book X' ? x.id : y.id).length <= 2, 'no repeated parts');
  }
  assert.equal(a.Store.children(null).map((d) => d.id).join(), b.Store.children(null).map((d) => d.id).join());
});

test('a draft too big to sync keeps saying so', async (t) => {
  const { a } = await pair(t);
  let big = '';
  while (big.length < 2600 * 1024) big += Math.random().toString(36).slice(2);
  const d = a.Store.create({ text: big });
  await a.sync();
  assert.equal(a.ItemsSync.status().state, 'error');
  a.Store.update(d.id, { status: 'editing' });
  await a.sync();
  assert.equal(a.ItemsSync.status().state, 'error');
  await a.sync();
  assert.match(a.ItemsSync.status().message, /too large/);
});

test('a project deleted on one device and written in on another comes back with its parts', async (t) => {
  const { a, b } = await pair(t);
  const book = a.Store.create({ text: 'Book' });
  const ch = a.Store.create({ text: 'Chapter 1', parentId: book.id });
  await a.sync(); await b.sync();
  a.Store.deleteDraft(book.id);
  b.Store.update(book.id, { text: 'Book, intro rewritten' });
  await a.sync(); await b.sync(); await a.sync(); await b.sync();
  for (const s of [a.Store, b.Store]) {
    assert.ok(s.getDraft(book.id), 'the project is alive');
    assert.ok(s.getDraft(ch.id), 'and so is its chapter');
  }
});

test("another account signing in here doesn't get the last one's drafts uploaded into it", async (t) => {
  const w = world();
  t.after(w.close);
  const a = w.browser();
  await a.Account.signUp(EMAIL, PW);
  a.Account.savedRecoveryKey();
  const mine = a.Store.create({ text: "Ana's private draft" });
  await a.sync();
  await a.Account.signOut();
  await a.Account.signUp('bo@example.com', 'another password');
  a.Account.savedRecoveryKey();
  const bos = a.Store.create({ text: "Bo's draft" });
  await a.sync();
  const bo = w.browser();
  await bo.Account.signIn('bo@example.com', 'another password');
  await bo.sync();
  assert.ok(bo.Store.getDraft(bos.id), "Bo's own draft syncs");
  assert.equal(bo.Store.getDraft(mine.id), null, "Ana's draft stayed out of Bo's account");
});

test('a tombstone from a device with a clock far behind waits 30 days here before going for good', async (t) => {
  const { a, b } = await pair(t);
  const d = a.Store.create({ text: 'Keep me a while' });
  await a.sync(); await b.sync();
  // The laptop's clock runs 40 days behind (its own Date, in its own realm).
  const ADate = Object.getPrototypeOf(a.TDW).constructor.constructor('return Date')();
  const realNow = ADate.now;
  ADate.now = () => realNow() - 40 * 24 * 3600e3;
  t.after(() => { ADate.now = realNow; });
  a.Store.deleteDraft(d.id);
  await a.sync(); await a.sync(); // by its own clock the tombstone is new: it keeps it
  await b.sync(); await b.sync();
  assert.ok(b.Store.getAny(d.id), 'still in Deleted on the phone, so Undo works');
});
