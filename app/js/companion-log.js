/* The writing companion's ledger: pure, no DOM, tested in tests/companion.test.js.

   Penny keeps you company while you write (companion.js draws her). This file keeps her books:
   how many words you have written, the dollars they earned (every word $10), the stints you
   finished, the days you wrote on, what you bought for her desk, the letters that came.

   It never sees your text. The app hands it a word count after each change; only a rise of a
   few words (typing) counts, so a paste, an import or a synced change from another device
   doesn't. Words are counted the way Google Docs counts them: runs of characters between spaces.

   The log syncs with the account as one setting (companionLog). Several devices write it, and
   the account keeps whichever copy was written last, so the log is built to merge without
   losing anything: each device counts only into its own slot (a grow-only counter per device),
   and every device keeps every slot it has seen. Merging takes the larger number in each slot,
   the union of days, things bought and letters. Totals are the sums. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.TDW = root.TDW || {}; root.TDW.CompanionLog = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PER_WORD = 10;
  const MAX_TYPED = 6;          // a rise of more words than this at once is a paste, not typing
  const STINTS = [100, 250, 500, 1000];
  const RESTS = { off: null, '25': { work: 25, rest: 5 }, '50': { work: 50, rest: 10 } };

  /* ---------- The desk: what can sit on it ----------
     price: dollars from Penny's jar. gift: arrives only in a letter. needs: bought after another.
     slot: where it goes (two things never share a slot; the newer one wins). */
  const ITEMS = [
    { id: 'mug', name: 'A mug', price: 1500, slot: 'desk-l', about: 'For the coffee. Or the tea on a break.' },
    { id: 'plant', name: 'A small plant', price: 2500, slot: 'desk-far-l', about: 'Needs water once a week and no praise at all.' },
    { id: 'glasses', name: 'Reading glasses', price: 3000, slot: 'eyes', about: 'Round ones.' },
    { id: 'books', name: 'A stack of books', price: 4000, slot: 'desk-r', about: 'Three borrowed, one hers.' },
    { id: 'scarf', name: 'A scarf', price: 5000, slot: 'neck', about: 'Red, like the pencil.' },
    { id: 'beret', name: 'A beret', price: 6000, slot: 'head', about: 'Every writer gets one eventually.' },
    { id: 'clock', name: 'A wall clock', price: 8000, slot: 'wall-c', about: 'It ticks only when you look at it.' },
    { id: 'lamp', name: 'A desk lamp', price: 10000, slot: 'desk-far-r', about: 'For the late ones.' },
    { id: 'window', name: 'A window', price: 15000, slot: 'wall-l', about: 'Somewhere to look while you think.' },
    { id: 'rain', name: 'Rain on the window', price: 20000, slot: 'weather', needs: 'window', about: 'The best writing weather there is.' },
    { id: 'night', name: 'Night in the window', price: 20000, slot: 'weather', needs: 'window', about: 'Two stars and a quiet street.' },
    { id: 'lights', name: 'String lights', price: 25000, slot: 'ceiling', about: 'Not just for December.' },
    { id: 'cat', name: 'A cat', price: 40000, slot: 'floor', about: 'Sleeps under the desk. Was not consulted.' },
    { id: 'bill', name: 'The first ten dollars', gift: true, slot: 'wall-r', about: 'Framed, the day you finished your first stint.' },
    { id: 'drawing', name: 'Maya’s drawing', gift: true, slot: 'wall-c2', about: 'You, with a very big pen.' },
    { id: 'pencil', name: 'A red pencil', gift: true, slot: 'ear', about: 'From a retired copy editor. Sharpened.' },
    { id: 'globe', name: 'A snow globe', gift: true, slot: 'desk-r2', about: 'Montreal, in December, forever.' },
    { id: 'postcard', name: 'A postcard', gift: true, slot: 'wall-r2', about: 'From somewhere with bad Wi‑Fi.' }
  ];
  const ITEM = new Map(ITEMS.map((x) => [x.id, x]));

  /* ---------- Goals: long ones, that never reset ---------- */
  const GOALS = [
    { id: 'w100', kind: 'words', n: 100, label: 'Write 100 words' },
    { id: 's1', kind: 'stints', n: 1, label: 'Finish a stint' },
    { id: 'w1k', kind: 'words', n: 1000, label: 'Write 1,000 words' },
    { id: 'd3', kind: 'days', n: 3, label: 'Write on 3 different days' },
    { id: 'w5k', kind: 'words', n: 5000, label: 'Write 5,000 words' },
    { id: 's10', kind: 'stints', n: 10, label: 'Finish 10 stints' },
    { id: 'd7', kind: 'days', n: 7, label: 'Write on 7 different days' },
    { id: 'w10k', kind: 'words', n: 10000, label: 'Write 10,000 words' },
    { id: 'w25k', kind: 'words', n: 25000, label: 'Write 25,000 words' },
    { id: 'd30', kind: 'days', n: 30, label: 'Write on 30 different days' },
    { id: 's50', kind: 'stints', n: 50, label: 'Finish 50 stints' },
    { id: 'w50k', kind: 'words', n: 50000, label: 'Write 50,000 words', note: 'About The Great Gatsby' },
    { id: 'w100k', kind: 'words', n: 100000, label: 'Write 100,000 words', note: 'A long novel' },
    { id: 'd100', kind: 'days', n: 100, label: 'Write on 100 different days' },
    { id: 'w250k', kind: 'words', n: 250000, label: 'Write 250,000 words' },
    { id: 'w1m', kind: 'words', n: 1000000, label: 'Write 1,000,000 words', note: 'Ten million dollars' }
  ];

  /* ---------- Letters ----------
     They come only between stints, never while you write. A milestone letter (goal) comes once
     its goal is reached; the rest come in this order, about every other stint. after: not before
     this many stints. gift: an item that comes with it. */
  const LETTERS = [
    { id: 'm-s1', goal: 's1', from: 'Penny', body: 'We finished one. I framed the first ten dollars and hung it by the window we don’t have yet. Same time tomorrow? Or whenever. I’m not going anywhere.', gift: 'bill' },
    { id: 'm-w1k', goal: 'w1k', from: 'Penny', body: 'A thousand words. That’s ten thousand dollars, if anyone is counting. I am counting.' },
    { id: 'm-d7', goal: 'd7', from: 'Penny', body: 'Seven different days at this desk. Not in a row and not on a schedule. Just seven. That’s how it adds up.' },
    { id: 'm-w10k', goal: 'w10k', from: 'Penny', body: 'Ten thousand words. The jar is heavier than I am now. I checked.' },
    { id: 'm-w50k', goal: 'w50k', from: 'Penny', body: 'Fifty thousand words. That’s The Great Gatsby, give or take a party.' },
    { id: 'm-w100k', goal: 'w100k', from: 'Penny', body: 'A hundred thousand words. People have written whole novels with fewer. Some of them won prizes. I’m just saying.' },
    { id: 'm-d100', goal: 'd100', from: 'Penny', body: 'A hundred days we wrote on. Some were long and some were four sentences. All of them count.' },
    { id: 'm-w1m', goal: 'w1m', from: 'Penny', body: 'One million words. Ten million dollars. I don’t know what to say, which is a first for this desk.' },
    { id: 'm-b1', goal: 'b1', from: 'Penny', body: 'Thanks for the break. My hands needed it. So did yours, I think.' },

    { id: 'marguerite', from: 'Marguerite, Duluth', body: 'I read your last piece on the bus and missed my stop. Two stops, actually. I walked back and didn’t mind one bit.' },
    { id: 'theo', from: 'Theo, age 9 (his mom is typing)', body: 'Theo wants to know if you get to keep the ten dollars. He thinks you should buy a dog. I told him writers can’t afford dogs. He says that’s not his problem.' },
    { id: 'ana', from: 'Ana, Lisbon', body: 'Short sentences. I noticed. English is my third language, and you never make me feel slow. Thank you.' },
    { id: 'okafor', from: 'Mr. Okafor, retired copy editor', after: 2, body: 'Forty years with a red pencil, and I found nothing to cut in your second paragraph. Don’t let it go to your head. I will find something next time. Enclosed: my last red pencil. Use it on me.', gift: 'pencil' },
    { id: 'jun', from: 'Jun, night shift', body: 'I read you at four in the morning on my break. It’s the quietest part of the shift, and now it’s the best part too.' },
    { id: 'priya', from: 'Priya, for the book club', body: 'We read your piece aloud. Six people, one bottle of wine, no arguments. That has never happened before.' },
    { id: 'walt', from: 'Walt, Walt’s Hardware', body: 'Taped your piece next to the register. People read it while I count their change. Sold more sandpaper this week than all of November. Can’t say it’s related. Can’t say it isn’t.' },
    { id: 'postcard', from: 'A postcard, no name', after: 3, body: 'Greetings from somewhere with bad Wi‑Fi. I printed your piece before I left. It’s soft as cloth now from all the folding.', gift: 'postcard' },
    { id: 'inez', from: 'Ms. Inez Ruiz, 11th grade English', body: 'I gave your opening to my juniors as an example. One of them asked who you were. I said: somebody who kept writing.' },
    { id: 'sam', from: 'Sam', body: 'You made me want to write again. I wrote two hundred words last night. They were bad. I’m writing more tonight.' },
    { id: 'maya', from: 'Maya, 7', after: 4, body: 'Dear writer, I drew you. You have a very big pen. The end.', gift: 'drawing' },
    { id: 'hiroshi', from: 'Hiroshi, Osaka', body: 'I translate English for a living. Your sentences are the kind I can carry across without dropping anything.' },
    { id: 'bea', from: 'Bea, 84', body: 'My grandson sends me your writing on the phone. I make the letters very big. Worth it.' },
    { id: 'clara', from: 'Clara, a small press in Vermont', after: 5, body: 'No offer, no pressure. Only this: we noticed. Keep our address.' },
    { id: 'odette', from: 'Odette, Montreal', after: 6, body: 'I pinned your piece above my desk, and now I write under it. Here’s a little Montreal for yours. It snows when you shake it, like here.', gift: 'globe' },
    { id: 'rosa', from: 'Rosa, your mail carrier', body: 'Not a reader, technically. But there’s a lot of mail for this desk lately. Figured you’d want to know.' },
    { id: 'abdi', from: 'Abdi, cab 412', body: 'A passenger left your piece on my back seat. I read it at a red light. The light was long and the piece was short. Good match.' },
    { id: 'lena', from: 'Lena', body: 'I tried your trick: pretend every word costs ten dollars. My cover letter went from four hundred words to one hundred and ninety. I got the interview.' },
    { id: 'grace', from: 'Grace, Tuesdays at the hospice', body: 'I read your writing to Mr. Halvorsen on Tuesdays. He likes the parts where nothing much happens. So do I.' },
    { id: 'felix', from: 'Felix, awake at 2 a.m.', body: 'Your writing slows my head down. I mean that as the highest compliment a person like me can give.' },
    { id: 'nadia', from: 'Nadia, a librarian', body: 'Someone asked the desk for “that piece about the thing, by the person.” I knew exactly which one. You’re a person now, at this library.' },
    { id: 'gus', from: 'Gus, your neighbor', body: 'I can hear the typing through the wall. Don’t stop. It’s better than the radio.' },
    { id: 'june', from: 'June, a first-time reader', body: 'I don’t usually read things that aren’t recipes. This one I read twice.' },
    { id: 'pell', from: 'Mr. Pell, typewriter repair', body: 'Heard you’ve been keeping Penny’s machine busy. Bring it by when the E starts to stick. It always starts with the E.' },
    { id: 'ruth', from: 'Ruth, who disagrees', body: 'I disagreed with every word, and I read all of them. Take that however you like. I meant it kindly.' }
  ];
  const LETTER = new Map(LETTERS.map((x) => [x.id, x]));

  /* ---------- The log ---------- */
  const empty = () => ({ v: 1, t: {}, sp: {}, days: [], own: [], mail: {}, off: [], offAt: 0 });
  const num = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const strs = (x) => (Array.isArray(x) ? x.filter((s) => typeof s === 'string') : []);

  // Any value (from storage, from the account, from an older version) as a clean log.
  function clean(x) {
    const o = obj(x), out = empty();
    for (const [dev, c] of Object.entries(obj(o.t))) {
      const cc = obj(c);
      out.t[dev] = { w: num(cc.w), s: num(cc.s), b: num(cc.b) };
    }
    for (const [dev, n] of Object.entries(obj(o.sp))) out.sp[dev] = num(n);
    out.days = [...new Set(strs(o.days).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)))].sort();
    out.own = [...new Set(strs(o.own).filter((id) => ITEM.has(id)))];
    for (const [id, m] of Object.entries(obj(o.mail))) {
      if (!LETTER.has(id)) continue;
      const mm = obj(m);
      out.mail[id] = { at: num(mm.at), read: !!mm.read };
    }
    out.off = [...new Set(strs(o.off).filter((id) => ITEM.has(id)))];
    out.offAt = num(o.offAt);
    return out;
  }

  // Two copies of the log as one. Nothing either side counted is lost.
  function merge(a, b) {
    const x = clean(a), y = clean(b), out = empty();
    for (const dev of new Set([...Object.keys(x.t), ...Object.keys(y.t)])) {
      const p = x.t[dev] || {}, q = y.t[dev] || {};
      out.t[dev] = { w: Math.max(p.w || 0, q.w || 0), s: Math.max(p.s || 0, q.s || 0), b: Math.max(p.b || 0, q.b || 0) };
    }
    for (const dev of new Set([...Object.keys(x.sp), ...Object.keys(y.sp)])) out.sp[dev] = Math.max(x.sp[dev] || 0, y.sp[dev] || 0);
    out.days = [...new Set([...x.days, ...y.days])].sort();
    out.own = [...new Set([...x.own, ...y.own])];
    for (const id of new Set([...Object.keys(x.mail), ...Object.keys(y.mail)])) {
      const p = x.mail[id], q = y.mail[id];
      out.mail[id] = p && q ? { at: Math.min(p.at || q.at, q.at || p.at), read: p.read || q.read } : Object.assign({}, p || q);
    }
    // What's shown on the desk is a choice, not a count: the newer choice wins.
    const newer = y.offAt > x.offAt ? y : x;
    out.off = newer.off.slice();
    out.offAt = newer.offAt;
    return out;
  }

  const same = (a, b) => JSON.stringify(clean(a)) === JSON.stringify(clean(b));

  function totals(log) {
    const l = clean(log);
    let words = 0, stints = 0, breaks = 0, spent = 0;
    for (const c of Object.values(l.t)) { words += c.w; stints += c.s; breaks += c.b; }
    for (const n of Object.values(l.sp)) spent += n;
    const earned = words * PER_WORD;
    return { words, earned, stints, breaks, days: l.days.length, spent, jar: Math.max(0, earned - spent) };
  }

  // Count into this device's slot. Returns a new log.
  function add(log, dev, field, n, day) {
    const l = clean(log);
    const c = l.t[dev] || (l.t[dev] = { w: 0, s: 0, b: 0 });
    c[field] = c[field] + num(n);
    if (day && field === 'w' && n > 0 && !l.days.includes(day)) { l.days.push(day); l.days.sort(); }
    return l;
  }

  // How many words this change wrote: a small rise is typing; anything else writes nothing.
  function typed(before, after) {
    const d = after - before;
    return d > 0 && d <= MAX_TYPED ? d : 0;
  }

  function progressOf(goal, t) {
    const have = goal.kind === 'words' ? t.words : goal.kind === 'stints' ? t.stints : goal.kind === 'days' ? t.days : t.breaks;
    return { have: Math.min(have, goal.n), n: goal.n, done: have >= goal.n };
  }
  const goalDone = (id, t) => {
    if (id === 'b1') return t.breaks >= 1;
    const g = GOALS.find((x) => x.id === id);
    return !!g && progressOf(g, t).done;
  };

  /* ---------- Buying ---------- */
  function canBuy(log, id) {
    const it = ITEM.get(id), l = clean(log);
    if (!it || it.gift) return { ok: false, why: 'gift' };
    if (l.own.includes(id)) return { ok: false, why: 'owned' };
    if (it.needs && !l.own.includes(it.needs)) return { ok: false, why: 'needs' };
    if (totals(l).jar < it.price) return { ok: false, why: 'jar' };
    return { ok: true };
  }

  function buy(log, dev, id) {
    if (!canBuy(log, id).ok) return null;
    const l = clean(log);
    l.sp[dev] = (l.sp[dev] || 0) + ITEM.get(id).price;
    l.own.push(id);
    return l;
  }

  // Put a thing away, or back on the desk. Two things in one slot: the one shown last wins.
  function show(log, id, on, at) {
    const l = clean(log);
    if (!l.own.includes(id)) return l;
    l.off = l.off.filter((x) => x !== id);
    if (!on) l.off.push(id);
    else {
      const slot = ITEM.get(id).slot;
      for (const other of l.own) if (other !== id && ITEM.get(other).slot === slot && !l.off.includes(other)) l.off.push(other);
    }
    l.offAt = num(at) || Date.now();
    return l;
  }

  // What's on the desk: one thing per slot, weather only with its window.
  function shown(log) {
    const l = clean(log);
    const out = new Set(), slots = new Set();
    for (const id of l.own.slice().reverse()) {
      const it = ITEM.get(id);
      if (l.off.includes(id) || slots.has(it.slot)) continue;
      if (it.needs && (!l.own.includes(it.needs) || l.off.includes(it.needs))) continue;
      out.add(id);
      slots.add(it.slot);
    }
    return out;
  }

  /* ---------- Mail ----------
     After a stint, the next letter, if one is due: a milestone you reached first, otherwise
     the next ordinary letter, one for every two stints (the first stint always brings one). */
  function nextLetter(log) {
    const l = clean(log), t = totals(l);
    for (const m of LETTERS) if (m.goal && !l.mail[m.id] && goalDone(m.goal, t)) return m;
    // One ordinary letter for every two stints, the first stint included (1, 3, 5…).
    const had = LETTERS.filter((m) => !m.goal && l.mail[m.id]).length;
    if (had >= Math.ceil(t.stints / 2)) return null;
    const plain = LETTERS.filter((m) => !m.goal && !l.mail[m.id] && (m.after || 0) <= t.stints);
    return plain[0] || null;
  }

  function deliver(log, id, at) {
    const l = clean(log);
    const m = LETTER.get(id);
    if (!m || l.mail[id]) return l;
    l.mail[id] = { at: num(at) || Date.now(), read: false };
    if (m.gift && !l.own.includes(m.gift)) l.own.push(m.gift); // newest in its slot, so it shows
    return l;
  }

  function read(log, id) {
    const l = clean(log);
    if (l.mail[id]) l.mail[id].read = true;
    return l;
  }

  const unread = (log) => Object.entries(clean(log).mail).filter(([, m]) => !m.read).map(([id]) => id);
  const inbox = (log) => Object.entries(clean(log).mail).sort((a, b) => b[1].at - a[1].at).map(([id, m]) => Object.assign({ id, at: m.at, read: m.read }, LETTER.get(id)));

  /* ---------- Breaks ---------- */
  const restOf = (v) => RESTS[String(v)] || null;

  const dayOf = (d) => {
    const x = d instanceof Date ? d : new Date(d == null ? Date.now() : d);
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  };

  return {
    PER_WORD, MAX_TYPED, STINTS, RESTS, ITEMS, ITEM, GOALS, LETTERS, LETTER,
    empty, clean, merge, same, totals, add, typed, progressOf, goalDone,
    canBuy, buy, show, shown, nextLetter, deliver, read, unread, inbox, restOf, dayOf
  };
});
