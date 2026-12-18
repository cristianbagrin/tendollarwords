// The writing companion's ledger: counting, merging across devices, goals, the desk, the mail.
//   node --test tests/companion.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../app/js/companion-log.js');

test('only typing counts: a small rise of words, never a paste or a cut', () => {
  assert.equal(L.typed(10, 11), 1);
  assert.equal(L.typed(10, 16), 6);
  assert.equal(L.typed(10, 17), 0, 'a paste');
  assert.equal(L.typed(10, 9), 0, 'a cut');
  assert.equal(L.typed(10, 10), 0);
});

test('each device counts into its own slot; totals are the sums, every word $10', () => {
  let log = L.empty();
  log = L.add(log, 'mac', 'w', 120, '2026-12-17');
  log = L.add(log, 'phone', 'w', 30, '2026-12-18');
  log = L.add(log, 'mac', 's', 1);
  const t = L.totals(log);
  assert.equal(t.words, 150);
  assert.equal(t.earned, 1500);
  assert.equal(t.stints, 1);
  assert.equal(t.days, 2);
  assert.equal(t.jar, 1500);
});

test('merging two copies loses nothing, and merging again changes nothing', () => {
  const base = L.add(L.empty(), 'mac', 'w', 100, '2026-12-01');
  // Both devices go on from the same copy; the account keeps only one of them.
  const mac = L.add(base, 'mac', 'w', 50, '2026-12-02');
  const phone = L.deliver(L.add(base, 'phone', 'w', 20, '2026-12-03'), 'ana', 5);
  const m = L.merge(mac, phone);
  assert.equal(L.totals(m).words, 170);
  assert.deepEqual(m.days, ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.ok(m.mail.ana);
  assert.ok(L.same(L.merge(m, mac), m));
  assert.ok(L.same(L.merge(phone, m), m));
  assert.ok(L.same(L.merge(mac, phone), L.merge(phone, mac)));
});

test('a letter read anywhere stays read; spending on two devices adds up', () => {
  let a = L.deliver(L.add(L.empty(), 'a', 'w', 1000), 'ana', 1);
  let b = L.clean(a);
  a = L.read(a, 'ana');
  a = L.buy(a, 'a', 'mug');
  b = L.buy(b, 'b', 'plant');
  const m = L.merge(a, b);
  assert.equal(m.mail.ana.read, true);
  assert.equal(L.totals(m).spent, 1500 + 2500);
  assert.equal(L.totals(m).jar, 10000 - 4000);
  assert.deepEqual(m.own.sort(), ['mug', 'plant']);
});

test('clean() takes junk and old shapes without throwing', () => {
  for (const x of [null, undefined, 5, 'x', [], { t: 3 }, { t: { a: { w: -4, s: 'x' } }, days: ['nope', '2026-01-01'], own: ['mug', 'dragon'], mail: { nope: {}, ana: { at: 'x' } } }]) {
    const l = L.clean(x);
    assert.equal(typeof L.totals(l).words, 'number');
  }
  const l = L.clean({ t: { a: { w: -4 } }, days: ['nope', '2026-01-01'], own: ['mug', 'dragon'], mail: { nope: {}, ana: {} } });
  assert.equal(l.t.a.w, 0);
  assert.deepEqual(l.days, ['2026-01-01']);
  assert.deepEqual(l.own, ['mug']);
  assert.deepEqual(Object.keys(l.mail), ['ana']);
});

test('the desk: buy with what the jar holds, weather needs its window, gifts are not for sale', () => {
  let log = L.add(L.empty(), 'a', 'w', 2000); // $20,000
  assert.equal(L.canBuy(log, 'rain').why, 'needs');
  assert.equal(L.canBuy(log, 'bill').why, 'gift');
  assert.equal(L.canBuy(log, 'cat').why, 'jar');
  log = L.buy(log, 'a', 'window');
  assert.equal(L.totals(log).jar, 5000);
  assert.equal(L.canBuy(log, 'window').why, 'owned');
  assert.equal(L.buy(log, 'a', 'rain'), null);
  assert.ok(L.shown(log).has('window'));
});

test('one thing per slot: showing one puts the other away', () => {
  let log = L.add(L.empty(), 'a', 'w', 10000);
  log = L.buy(log, 'a', 'window');
  log = L.buy(log, 'a', 'rain');
  log = L.buy(log, 'a', 'night');
  assert.deepEqual([...L.shown(log)].sort(), ['night', 'window']);
  log = L.show(log, 'rain', true, 10);
  assert.deepEqual([...L.shown(log)].sort(), ['rain', 'window']);
  log = L.show(log, 'window', false, 11);
  assert.deepEqual([...L.shown(log)], [], 'weather goes with its window');
});

test('mail: the first stint brings its letter and the framed ten dollars; ordinary letters every other stint', () => {
  let log = L.add(L.empty(), 'a', 'w', 250);
  assert.equal(L.nextLetter(log), null, 'nothing before a stint is done');
  log = L.add(log, 'a', 's', 1);
  const first = L.nextLetter(log);
  assert.equal(first.id, 'm-s1');
  log = L.deliver(log, first.id, 1);
  assert.ok(log.own.includes('bill'));
  assert.ok(L.shown(log).has('bill'));
  const next = L.nextLetter(log);
  assert.ok(next && !next.goal, 'one ordinary letter on the first stint too');
  log = L.deliver(log, next.id, 2);
  log = L.add(log, 'a', 's', 1);
  assert.equal(L.nextLetter(log), null, 'not on the second');
  log = L.add(log, 'a', 's', 1);
  assert.ok(L.nextLetter(log), 'on the third');
  // A break brings its own letter, and no extra ordinary one.
  let b = L.add(L.deliver(L.add(L.add(L.empty(), 'a', 's', 1), 'a', 'b', 1), 'm-s1', 1), 'a', 'w', 0);
  b = L.deliver(b, L.nextLetter(b).id, 2); // the break's
  b = L.deliver(b, L.nextLetter(b).id, 3); // the stint's ordinary one
  assert.equal(L.nextLetter(b), null);
  assert.deepEqual(L.unread(log).sort(), [first.id, next.id].sort());
});

test('every letter has a sender and words; every gift is a real gift item; every goal letter a real goal', () => {
  const goals = new Set(L.GOALS.map((g) => g.id).concat('b1'));
  for (const m of L.LETTERS) {
    assert.ok(m.from && m.body, m.id);
    if (m.gift) assert.ok(L.ITEM.get(m.gift) && L.ITEM.get(m.gift).gift, m.id);
    if (m.goal) assert.ok(goals.has(m.goal), m.id);
    assert.doesNotMatch(m.body, /colour|favour|honour|realise/, 'American English');
  }
  for (const it of L.ITEMS) if (it.gift) assert.ok(L.LETTERS.some((m) => m.gift === it.id), it.id + ' arrives in some letter');
});

test('goals count words, stints, days and breaks', () => {
  let log = L.add(L.empty(), 'a', 'w', 1000, '2026-12-01');
  const t = L.totals(log);
  assert.equal(L.goalDone('w1k', t), true);
  assert.equal(L.goalDone('w5k', t), false);
  assert.equal(L.goalDone('b1', t), false);
  log = L.add(log, 'a', 'b', 1);
  assert.equal(L.goalDone('b1', L.totals(log)), true);
  assert.deepEqual(L.progressOf(L.GOALS.find((g) => g.id === 'd3'), L.totals(log)), { have: 1, n: 3, done: false });
});

test('day keys use the local calendar', () => {
  assert.equal(L.dayOf(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
