/* The writing companion: Penny, a tiny typist in the corner who writes while you write.

   Why it works (the idea comes from the "Little Writer" desktop game; this is our own take):
   - Body doubling. Someone working beside you makes it easier to keep going. Penny types while
     you type, looks up when you pause and dozes when you stop. She never wilts, sulks or nags.
   - A short goal and a long one. The paper in her typewriter fills as you write a stint (100 to
     1,000 words); goals that never reset (words, stints, days you wrote on) sit behind it.
   - A reward between pieces, never during one. Letters from readers arrive only after a stint,
     once you pause. Every word puts $10 in Penny's jar; the jar buys things for her desk, and you
     can see what's still locked.
   - Breaks, if you want them. After 25 or 50 minutes of writing she offers a break and takes it
     with you, then says once, quietly, that it's over.
   - Private. She never reads your words; companion-log.js only ever gets a count.

   Off by default: palette → Writing companion (or Settings). Hidden while reviewing: it's for
   writing. Costs nothing while you aren't typing: no timers run but two timeouts after the last
   key, and the drawing animates with CSS on a few small shapes. Reduced motion: no animation. */
(function () {
  'use strict';
  const TDW = window.TDW = window.TDW || {};
  const { UI } = TDW;
  const L = TDW.CompanionLog;
  const { el } = UI;
  const app = () => TDW.App;

  const KEY = 'tdw.companion';
  const PAUSE_MS = 1500;      // stopped typing: she looks up
  const SETTLE_MS = 4000;     // a real pause: mail comes, a break is offered
  const DOZE_MS = 60000;      // a long one: she dozes off
  const PUSH_MS = 60000;      // the log goes to the account at most this often while you type
  const GAP_MS = 60000;       // typing after a gap longer than this doesn't count toward a break
  const SNOOZE_MS = 10 * 60000;
  const LINES = 5;

  TDW.icons = TDW.icons || {};
  TDW.icons.companion = '<svg class="icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="5" r="2.5"/><path d="M2 13.5c0-3 1.8-4.8 4-4.8s4 1.8 4 4.8"/><path d="M10.5 13.5h4M11 13.5l.5-3h2.5l.5 3"/></svg>';

  /* ---------- What this browser keeps ---------- */
  let local = null;   // { dev, log, stint: { w }, work, snoozeAt }
  let on = false;
  let lastWords = 0;
  let lastInputAt = 0;
  let mood = 'idle';
  let pendingMail = false;
  let restOffered = false;
  let breakEnd = 0, breakStart = 0, breakTimer = 0;
  let pauseTimer = 0, settleTimer = 0, dozeTimer = 0, pushTimer = 0, saveTimer = 0, rafId = 0;
  let wrap = null, btn = null, scene = null, bubble = null, sheet = null, tab = 'today';

  const today = () => L.dayOf(new Date());
  const settings = () => app().state.settings;
  const stintSize = () => (L.STINTS.includes(settings().companionStint) ? settings().companionStint : 250);

  function readLocal() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { o = null; }
    o = o && typeof o === 'object' ? o : {};
    const dev = typeof o.dev === 'string' && o.dev ? o.dev : Math.random().toString(36).slice(2, 10);
    return {
      dev, log: L.clean(o.log),
      stint: { w: Number.isFinite(o.stint && o.stint.w) ? Math.max(0, o.stint.w) : 0 },
      work: Number.isFinite(o.work) ? o.work : 0,
      snoozeAt: Number.isFinite(o.snoozeAt) ? o.snoozeAt : 0
    };
  }
  function saveLocal() {
    clearTimeout(saveTimer);
    try { localStorage.setItem(KEY, JSON.stringify(local)); } catch (e) { /* full: the account copy still has it */ }
  }
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveLocal, 1000); };

  // The log into the settings (and so the account). Never more than once a minute while typing.
  function pushNow() {
    clearTimeout(pushTimer);
    pushTimer = 0;
    saveLocal();
    const s = settings();
    if (L.same(s.companionLog, local.log)) return;
    app().updateSettings({ companionLog: L.clean(local.log) });
  }
  const pushSoon = () => { if (!pushTimer) pushTimer = setTimeout(pushNow, PUSH_MS); };

  function setLog(log) { local.log = log; saveSoon(); }

  /* ---------- Drawing ---------- */
  // Bulbs along the string lights' curve.
  function bulbs() {
    let out = '';
    const cols = ['var(--cp-gold)', 'var(--red-mark)', 'var(--blue-mark)'];
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.5) / 9, u = 1 - t;
      const x = u * u * 2 + 2 * u * t * 48 + t * t * 94, y = u * u * 3 + 2 * u * t * 12 + t * t * 3;
      out += '<circle cx="' + x.toFixed(1) + '" cy="' + (y + 1.6).toFixed(1) + '" r="1.25" fill="' + cols[i % 3] + '"/>';
    }
    return out;
  }

  const SVG = () => `
<svg class="cp-scene" viewBox="0 0 96 60" width="96" height="60" aria-hidden="true" focusable="false">
  <g class="cp-i" data-i="lights"><path d="M2 3Q48 12 94 3" class="cp-wire"/>${bulbs()}</g>
  <g class="cp-i" data-i="window">
    <rect x="6" y="8" width="20" height="17" rx="1" class="cp-glass"/>
    <g class="cp-i" data-i="night"><rect x="6.6" y="8.6" width="18.8" height="15.8" fill="#27324a"/><circle cx="11" cy="12" r=".7" fill="var(--cp-gold)"/><circle cx="21.5" cy="19.5" r=".55" fill="var(--cp-gold)"/><circle cx="19" cy="12.5" r="1.6" fill="#f3efd8"/></g>
    <g class="cp-i cp-rain" data-i="rain"><path d="M9 10l-1.6 3.4M14 9.5l-1.6 3.4M21 10l-1.6 3.4M10.5 17l-1.6 3.4M17 16l-1.6 3.4M23 18l-1.4 3"/></g>
    <rect x="6" y="8" width="20" height="17" rx="1" class="cp-frame"/><path d="M16 8v17M6 16.5h20" class="cp-frame"/>
  </g>
  <g class="cp-i" data-i="drawing" transform="rotate(-5 49 9)"><rect x="44.5" y="4.5" width="9" height="7.6" class="cp-card"/><circle cx="47.6" cy="7.1" r="1" class="cp-crayon"/><path d="M47.6 8.1v2.2M46.5 9.1h2.2M49.2 6.3l2.4 4" class="cp-crayon"/></g>
  <g class="cp-i" data-i="clock"><circle cx="61" cy="11" r="4.4" class="cp-paper"/><path d="M61 11V8.4M61 11h2" class="cp-line"/></g>
  <g class="cp-i" data-i="bill"><rect x="69" y="6" width="17" height="10" rx=".6" class="cp-paper"/><rect x="71" y="8" width="13" height="6" rx=".4" class="cp-bill"/><text x="77.5" y="12.6" class="cp-ten">10</text></g>
  <g class="cp-i" data-i="postcard" transform="rotate(7 80 22)"><rect x="74" y="18.5" width="11" height="7.2" class="cp-postcard"/><rect x="81.4" y="19.6" width="2.4" height="2.6" class="cp-stamp"/><path d="M75.6 21h4.2M75.6 22.8h3.4" class="cp-faint"/></g>

  <rect x="8" y="44" width="80" height="2.6" rx="1.3" class="cp-desk"/>
  <path d="M13 46.5V59M83 46.5V59" class="cp-legs"/>
  <path d="M20 50.2H76" class="cp-track" pathLength="100"/>
  <path d="M20 50.2H76" class="cp-fill" pathLength="100" stroke-dasharray="0 100"/>

  <g class="cp-i" data-i="cat"><path d="M51 59c0-4 3-6.4 8.2-6.4 4.6 0 7.4 2.2 7.4 6.4z" class="cp-cat"/><path d="M52.4 55.8l.4-3.4 2.4 1.9M56.2 53.2l1.4-3 1.2 3.1" class="cp-cat"/><path d="M66.6 58.4c2.6.2 3.6-1.2 3-3" class="cp-tail"/></g>

  <g class="cp-penny">
    <path d="M26 44C26 37 29 33.5 36 33.5S46 37 46 44Z" class="cp-coat"/>
    <g class="cp-i" data-i="scarf"><path d="M31.4 34.3Q36 37.6 40.6 34.3" class="cp-scarf"/><path d="M38.8 35.6l1.3 4.8" class="cp-scarf cp-thin"/></g>
    <g class="cp-head">
      <circle cx="36" cy="14.6" r="3" class="cp-hair cp-bun"/>
      <g class="cp-i" data-i="pencil"><path d="M40.6 18.6l5.4 7" class="cp-pencil"/><path d="M45.6 25.1l.8 1" class="cp-line"/></g>
      <circle cx="36" cy="23" r="7.2" class="cp-face"/>
      <path d="M28.8 23.5C28.6 17.5 32 15.4 36 15.4S43.4 17.5 43.2 23C41.5 20 38.8 19.4 36 19.6S30.6 20.8 28.8 23.5Z" class="cp-hair"/>
      <g class="cp-i" data-i="beret"><path d="M28.4 19.6C28.6 14.6 32.6 12.4 37 12.6C42 12.9 44.8 15.6 44 19.2C40 17.3 33 17.4 28.4 19.6Z" class="cp-beret"/><path d="M36.6 12.6l.3-1.6" class="cp-line"/></g>
      <g class="cp-eyes"><circle cx="33.4" cy="24.2" r=".95"/><circle cx="38.8" cy="24.2" r=".95"/></g>
      <path d="M32.3 24.3q1.1.9 2.2 0M37.7 24.3q1.1.9 2.2 0" class="cp-shut"/>
      <circle cx="31.7" cy="26.5" r="1.3" class="cp-cheek"/><circle cx="40.4" cy="26.5" r="1.3" class="cp-cheek"/>
      <path d="M35 27.7q1 .7 2 0" class="cp-mouth"/>
      <g class="cp-i" data-i="glasses"><circle cx="33.4" cy="24.2" r="2.1" class="cp-glasses"/><circle cx="38.8" cy="24.2" r="2.1" class="cp-glasses"/><path d="M35.5 24h1.2" class="cp-glasses"/></g>
    </g>
    <g class="cp-arm cp-arm-l"><path d="M30.6 38.6C33 42 40 43 47.4 42.6" class="cp-sleeve"/><circle cx="48.2" cy="42.5" r="1.4" class="cp-hand"/></g>
    <g class="cp-arm cp-arm-r"><path d="M42 37.6C45.6 38.8 48.4 40.6 51.4 41.8" class="cp-sleeve"/><circle cx="52.4" cy="42.1" r="1.4" class="cp-hand"/></g>
  </g>

  <g class="cp-machine">
    <g class="cp-sheet"><rect x="51.5" y="24" width="13" height="14" class="cp-paper"/>
      <path d="M53.4 27.2h9" class="cp-ln" data-n="1"/><path d="M53.4 29.6h9" class="cp-ln" data-n="2"/><path d="M53.4 32h9" class="cp-ln" data-n="3"/><path d="M53.4 34.4h7" class="cp-ln" data-n="4"/><path d="M53.4 36.6h4.6" class="cp-ln" data-n="5"/></g>
    <rect x="49" y="36.6" width="19" height="2.6" rx="1.3" class="cp-roller"/><circle cx="48.4" cy="37.9" r="1.3" class="cp-roller"/><circle cx="68.6" cy="37.9" r="1.3" class="cp-roller"/>
    <path d="M48 44l1.5-5.2h18L69 44Z" class="cp-body"/>
    <path d="M52 41.6h1.2M55 41.6h1.2M58 41.6h1.2M61 41.6h1.2M64 41.6h1.2" class="cp-keys"/>
  </g>

  <g class="cp-i" data-i="plant"><path d="M13.6 39.4C11 36 11 33.4 12 31.8c1.5 2 2 4.6 1.6 7.6M13.6 39.4c1.4-4 3.4-5 5-5-.6 2.6-2.6 4.6-5 5M13.6 39.4c-.4-4.2.2-7.6 1.5-9" class="cp-leaf"/><path d="M10.6 39.4h6l-.8 4.6h-4.4Z" class="cp-pot"/></g>
  <g class="cp-i cp-mug" data-i="mug"><path d="M20.6 39.3c.5-1 .5-1.8 0-2.8M23 39.3c.5-1 .5-1.8 0-2.8" class="cp-steam"/><rect x="19.4" y="39.6" width="4.8" height="4.4" rx=".8" class="cp-paper"/><path d="M24.2 40.6q2 .4 0 2.4" class="cp-line"/></g>
  <g class="cp-i" data-i="books"><rect x="70.5" y="40.8" width="9" height="3.2" class="cp-b1"/><rect x="71.4" y="37.8" width="8" height="3" class="cp-b2"/><rect x="70.8" y="35" width="8.4" height="2.8" class="cp-b3"/></g>
  <g class="cp-i cp-globe" data-i="globe"><circle cx="74.6" cy="39.6" r="3.2" class="cp-glass"/><path d="M73.2 38.4h.01M75.8 37.6h.01M74.8 40.4h.01" class="cp-snow"/><rect x="71.9" y="42" width="5.4" height="2" rx=".5" class="cp-base"/></g>
  <g class="cp-i" data-i="lamp"><path d="M81 43.6h7" class="cp-legs"/><path d="M84.5 43.4L82.4 35.4 86.2 30.8" class="cp-line"/><path d="M86.8 29.4l-5.8 2.8 3 3.2Z" class="cp-lampshade"/><path d="M81.6 34.6L74 43.6h9Z" class="cp-glow"/></g>

  <g class="cp-mail"><g transform="rotate(-12 67 28)"><rect x="62.6" y="25.4" width="8.8" height="5" rx=".5" class="cp-paper"/><path d="M62.8 25.7l4.2 2.8 4.2-2.8" class="cp-line"/><circle cx="67" cy="28.4" r=".95" class="cp-seal"/></g></g>
  <g class="cp-coin"><circle cx="58" cy="17" r="3.6" class="cp-gold"/><text x="58" y="18.7" class="cp-dollar">$</text></g>
  <g class="cp-z"><text x="44.5" y="15" class="cp-z1">z</text><text x="48.5" y="10" class="cp-z2">z</text></g>
</svg>`;

  /* ---------- The corner ---------- */
  function mount() {
    if (wrap) return;
    wrap = el('div', { class: 'companion', id: 'companion' });
    btn = el('button', { type: 'button', class: 'cp-btn', 'aria-haspopup': 'dialog' });
    btn.innerHTML = SVG();
    scene = btn.firstElementChild;
    btn.addEventListener('mousedown', (e) => e.preventDefault()); // the caret stays in the text
    btn.addEventListener('click', () => toggleSheet());
    bubble = el('div', { class: 'cp-bubble', role: 'status', 'aria-live': 'polite', hidden: true });
    wrap.append(bubble, btn);
    document.body.append(wrap);
    lastWords = app().state.words;
    drawDesk();
    drawProgress();
    drawMail();
    setMood('idle');
    armTimers(Date.now());
    onModeChange(app().state.mode);
    document.addEventListener('visibilitychange', onVisibility);
  }

  function unmount() {
    if (!wrap) return;
    pushNow();
    for (const t of [pauseTimer, settleTimer, dozeTimer, breakTimer]) clearTimeout(t);
    breakEnd = 0;
    document.removeEventListener('visibilitychange', onVisibility);
    if (sheet && sheet.open) UI.dismiss(sheet);
    wrap.remove();
    wrap = btn = scene = bubble = null;
  }

  function onVisibility() {
    if (document.visibilityState === 'hidden') { pushNow(); if (!breakEnd) setMood('dozing'); }
  }

  function setMood(m) {
    mood = m;
    if (scene) scene.dataset.mood = m;
    label();
  }

  function label() {
    if (!btn) return;
    const n = stintSize(), w = Math.min(local.stint.w, n);
    const mail = L.unread(local.log).length;
    const doing = { writing: 'writing with you', idle: 'waiting for you', dozing: 'dozing', break: 'on a break with you' }[mood] || 'here';
    btn.setAttribute('aria-label', 'Penny, ' + doing + '. ' + w + ' of ' + n + ' words this stint' + (mail ? ', ' + mail + ' new ' + UI.plural(mail, 'letter', 'letters') : '') + '. Open her desk');
  }

  function drawProgress() {
    rafId = 0;
    if (!scene) return;
    const n = stintSize();
    const k = Math.min(1, local.stint.w / n);
    scene.querySelector('.cp-fill').setAttribute('stroke-dasharray', (k * 100).toFixed(1) + ' 100');
    scene.dataset.lines = String(Math.min(LINES, Math.floor(k * (LINES + 1))));
    if (sheet && sheet.open && tab === 'today') drawStint(sheet.querySelector('.cp-stint'));
  }
  const progressSoon = () => { if (!rafId) rafId = requestAnimationFrame(drawProgress); };

  function drawDesk(target) {
    const svg = target || scene;
    if (!svg) return;
    const show = L.shown(local.log);
    for (const g of svg.querySelectorAll('.cp-i')) g.classList.toggle('is-on', show.has(g.dataset.i));
    svg.classList.toggle('has-beret', show.has('beret'));
  }

  function drawMail() {
    if (!scene) return;
    scene.classList.toggle('has-mail', L.unread(local.log).length > 0);
    label();
  }

  /* ---------- Writing ---------- */
  function onText() {
    if (!on || !local) return;
    const words = app().state.words;
    const n = L.typed(lastWords, words);
    lastWords = words;
    const now = Date.now();
    if (breakEnd) endBreak(false);
    // Time at the desk: from one change to the next, unless you'd stepped away.
    if (lastInputAt && now - lastInputAt < GAP_MS) local.work += now - lastInputAt;
    if (n) count(n);
    hideBubble(true);
    if (mood !== 'writing') setMood('writing');
    armTimers(now);
    lastInputAt = now;
  }

  function count(n) {
    local.log = L.add(local.log, local.dev, 'w', n, today());
    local.stint.w += n;
    if (local.stint.w >= stintSize()) finishStint();
    else { progressSoon(); saveSoon(); pushSoon(); }
  }

  function finishStint() {
    local.stint.w = Math.max(0, local.stint.w - stintSize());
    local.log = L.add(local.log, local.dev, 's', 1);
    pendingMail = true;
    if (scene) {
      scene.classList.remove('is-paid');
      void scene.getBoundingClientRect();
      scene.classList.add('is-paid');
      setTimeout(() => scene && scene.classList.remove('is-paid'), 1600);
    }
    progressSoon();
    pushNow();
  }

  function armTimers(now) {
    clearTimeout(pauseTimer); clearTimeout(settleTimer); clearTimeout(dozeTimer);
    pauseTimer = setTimeout(() => { if (mood === 'writing') setMood('idle'); }, PAUSE_MS);
    settleTimer = setTimeout(settled, SETTLE_MS);
    dozeTimer = setTimeout(() => { if (!breakEnd && mood !== 'break') setMood('dozing'); }, DOZE_MS);
    void now;
  }

  // A real pause: what waits for one happens now, one thing at a time.
  function settled() {
    if (!on || !wrap || breakEnd) return;
    if (pendingMail) { pendingMail = false; if (deliverMail()) return; }
    offerBreak();
  }

  /* ---------- Mail ---------- */
  function deliverMail() {
    let got = 0, plain = false, m;
    while ((m = L.nextLetter(local.log)) && (m.goal || !plain)) {
      local.log = L.deliver(local.log, m.id, Date.now());
      got++;
      if (!m.goal) plain = true;
    }
    if (!got) return false;
    drawMail();
    drawDesk();
    pushNow();
    say(got === 1 ? 'A letter came.' : got + ' letters came.', [{ label: 'Read', run: () => openSheet('mail') }]);
    return true;
  }

  /* ---------- Breaks ---------- */
  const rest = () => L.restOf(settings().companionRest);

  function offerBreak() {
    const r = rest();
    if (!r || restOffered || local.work < r.work * 60000 || local.work < local.snoozeAt) return;
    restOffered = true;
    const mins = Math.round(local.work / 60000);
    say('You’ve written for ' + mins + ' minutes. Break?', [
      { label: 'Take ' + r.rest, run: () => startBreak(r.rest) },
      { label: 'Not now', run: () => { snooze(); hideBubble(); } }
    ], { sticky: true });
  }

  function snooze() {
    local.snoozeAt = local.work + SNOOZE_MS;
    restOffered = false;
    saveSoon();
  }

  function startBreak(mins) {
    breakStart = Date.now();
    breakEnd = breakStart + mins * 60000;
    setMood('break');
    tickBreak();
  }

  function tickBreak() {
    clearTimeout(breakTimer);
    if (!breakEnd || !wrap) return;
    const left = breakEnd - Date.now();
    if (left <= 0) { endBreak(true); return; }
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
    say('On a break. ' + m + ':' + String(s).padStart(2, '0') + ' left.', [{ label: 'Back to it', run: () => endBreak(false) }], { sticky: true, quiet: true });
    breakTimer = setTimeout(tickBreak, 1000 - (Date.now() % 1000) + 5);
  }

  function endBreak(timeUp) {
    clearTimeout(breakTimer);
    const took = Date.now() - breakStart;
    breakEnd = 0;
    local.work = 0;
    local.snoozeAt = 0;
    restOffered = false;
    if (took >= 60000) { local.log = L.add(local.log, local.dev, 'b', 1); pendingMail = true; pushNow(); }
    setMood('idle');
    if (timeUp) {
      if (TDW.Sound) TDW.Sound.play('bell');
      say('Break’s over. Whenever you’re ready.', null, { sticky: true });
    } else hideBubble();
    saveSoon();
  }

  /* ---------- The bubble: a line from Penny, above her ---------- */
  let bubbleSticky = false;
  function say(text, actions, opts) {
    if (!bubble) return;
    const o = opts || {};
    // A break's countdown redraws only its words, so a press on its button isn't lost.
    if (o.quiet && !bubble.hidden && bubble.dataset.kind === 'break') { bubble.querySelector('.cp-say').textContent = text; return; }
    bubble.textContent = '';
    bubble.dataset.kind = o.quiet ? 'break' : '';
    bubble.append(el('p', { class: 'cp-say', text }));
    if (actions && actions.length) {
      const row = el('div', { class: 'cp-acts' });
      for (const a of actions) {
        const b = el('button', { type: 'button', class: 'cp-act', text: a.label });
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', (e) => { e.stopPropagation(); a.run(); });
        row.append(b);
      }
      bubble.append(row);
    }
    bubbleSticky = !!o.sticky;
    bubble.hidden = false;
    wrap.classList.add('is-saying');
  }
  // Typing puts a passing line away; an open question (a break) stays until it's answered.
  function hideBubble(fromTyping) {
    if (!bubble || bubble.hidden) return;
    if (fromTyping && restOffered && bubbleSticky && !breakEnd) snooze();
    bubble.hidden = true;
    bubble.dataset.kind = '';
    wrap.classList.remove('is-saying');
  }

  /* ---------- Her desk: the sheet ---------- */
  function toggleSheet() {
    if (sheet && sheet.open) { UI.dismiss(sheet); return; }
    openSheet();
  }

  function openSheet(which) {
    if (!on) setOn(true);
    if (!sheet) {
      sheet = el('dialog', { class: 'cp-dlg', id: 'companion-sheet', 'aria-label': 'Penny’s desk' });
      document.body.append(sheet);
    }
    if (which) tab = which;
    else if (L.unread(local.log).length) tab = 'mail';
    drawSheet();
    UI.present(sheet, { anchor: btn || undefined, align: 'end', onDismiss: () => { if (TDW.Editor) TDW.Editor.focus(); } });
    // On a phone no ring on the first tab: nobody pressed Tab.
    if (UI.isNarrow() && document.activeElement && sheet.contains(document.activeElement)) document.activeElement.blur();
  }

  function drawSheet() {
    if (!sheet) return;
    const t = L.totals(local.log);
    const unread = L.unread(local.log).length;
    sheet.textContent = '';
    if (UI.isNarrow()) sheet.append(el('div', { class: 'grabber', 'aria-hidden': 'true' }));
    const pic = el('div', { class: 'cp-pic', 'aria-hidden': 'true' });
    pic.innerHTML = SVG();
    const big = pic.firstElementChild;
    big.dataset.mood = mood === 'writing' ? 'idle' : mood;
    big.classList.toggle('has-mail', unread > 0);
    big.dataset.lines = scene ? scene.dataset.lines : '0';
    big.querySelector('.cp-fill').setAttribute('stroke-dasharray', scene ? scene.querySelector('.cp-fill').getAttribute('stroke-dasharray') : '0 100');
    drawDesk(big);
    const help = TDW.Help ? TDW.Help.button([
      'Penny keeps you company while you write. She types when you type, looks up when you pause and dozes when you stop. She never minds.',
      'Every word you write puts $10 in her jar and fills the page in her typewriter. Fill it (a stint) and letters may come, once you pause. Only typing counts: a paste doesn’t. Words are counted the way Google Docs counts them.',
      'She never reads your words, only counts them, in this browser. Signed in, the counts travel with your account, encrypted like your settings.'
    ], { label: 'About Penny' }) : null;
    const head = el('div', { class: 'cp-head-row' }, el('h2', { class: 'cp-title', text: 'Penny’s desk' }), help);
    const tabs = UI.segmented({
      label: 'Penny’s desk', value: tab, class: 'cp-tabs',
      options: [{ value: 'today', label: 'Today' }, { value: 'mail', label: unread ? 'Mail (' + unread + ')' : 'Mail' }, { value: 'desk', label: 'Desk' }, { value: 'goals', label: 'Goals' }],
      onChange: (v) => { tab = v; drawTab(body); }
    });
    const body = el('div', { class: 'cp-pane' });
    sheet.append(pic, head, tabs, body);
    drawTab(body);
    const chosen = tabs.querySelector('[aria-checked="true"]');
    if (chosen) chosen.autofocus = true;
    void t;
  }

  function drawTab(body) {
    body.textContent = '';
    body.dataset.tab = tab;
    if (tab === 'today') drawToday(body);
    else if (tab === 'mail') drawInbox(body);
    else if (tab === 'desk') drawShop(body);
    else drawGoals(body);
  }

  const fmt = (n) => Math.round(n).toLocaleString('en-US');

  function drawStint(box) {
    if (!box) return;
    const n = stintSize(), w = Math.min(local.stint.w, n);
    box.textContent = '';
    box.append(
      el('div', { class: 'cp-stint-top' }, el('span', { class: 'cp-label', text: 'This stint' }), el('span', { class: 'cp-num', text: fmt(w) + ' of ' + fmt(n) + ' words' })),
      el('div', { class: 'cp-meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(n), 'aria-valuenow': String(w), 'aria-label': 'This stint' }, el('span', { style: 'width:' + (100 * w / n).toFixed(1) + '%' }))
    );
  }

  function drawToday(body) {
    const t = L.totals(local.log);
    const mine = local.log.t[local.dev] || { w: 0 };
    void mine;
    const stint = el('div', { class: 'cp-stint' });
    drawStint(stint);
    const size = UI.segmented({
      label: 'Words in a stint', value: String(stintSize()), class: 'cp-seg',
      options: L.STINTS.map((n) => ({ value: String(n), label: fmt(n) })),
      onChange: (v) => { app().updateSettings({ companionStint: Number(v) }); if (local.stint.w >= stintSize()) finishStint(); drawProgress(); label(); }
    });
    const stat = (k, v) => el('div', { class: 'cp-stat' }, el('dt', { text: k }), el('dd', { text: v }));
    const restSeg = UI.segmented({
      label: 'Breaks', value: String(settings().companionRest || 'off'), class: 'cp-seg',
      options: [{ value: 'off', label: 'Off' }, { value: '25', label: '25 + 5 min' }, { value: '50', label: '50 + 10 min' }],
      onChange: (v) => { app().updateSettings({ companionRest: v }); restOffered = false; local.snoozeAt = 0; }
    });
    const away = el('button', { type: 'button', class: 'cp-away', text: 'Put Penny away' });
    away.addEventListener('click', () => { UI.dismiss(sheet); setOn(false); UI.toast('Penny’s away. Palette → Writing companion brings her back.'); });
    body.append(
      stint,
      el('div', { class: 'cp-row' }, el('span', { class: 'cp-label', text: 'Words in a stint' }), size),
      el('dl', { class: 'cp-stats' },
        stat('Words written', fmt(t.words)),
        stat('Earned', UI.money(t.earned)),
        stat('Stints', fmt(t.stints)),
        stat('Days you wrote', fmt(t.days))),
      el('div', { class: 'cp-row' }, el('span', { class: 'cp-label', text: 'Breaks' }), restSeg),
      away
    );
  }

  function drawInbox(body) {
    const list = L.inbox(local.log);
    if (!list.length) {
      body.append(el('p', { class: 'cp-empty', text: 'Letters come between stints, once you pause. Finish one and see.' }));
      return;
    }
    const ul = el('ul', { class: 'cp-letters' });
    for (const m of list) {
      const li = el('li', { class: 'cp-letter' + (m.read ? '' : ' is-new') });
      const row = el('button', { type: 'button', class: 'cp-letter-row', 'aria-expanded': 'false' },
        el('span', { class: 'cp-dot', 'aria-hidden': 'true' }),
        el('span', { class: 'cp-from', text: m.from }),
        el('span', { class: 'cp-when', text: UI.relTime(m.at) }));
      const paper = el('div', { class: 'cp-paper-card', hidden: true },
        el('p', { class: 'cp-words', text: m.body }),
        m.gift ? el('p', { class: 'cp-gift', text: 'Enclosed: ' + L.ITEM.get(m.gift).name.replace(/^A /, 'a ') + '. It’s on the desk.' }) : null);
      row.addEventListener('click', () => {
        const open = paper.hidden;
        paper.hidden = !open;
        row.setAttribute('aria-expanded', String(open));
        if (open && !m.read) {
          m.read = true;
          local.log = L.read(local.log, m.id);
          li.classList.remove('is-new');
          saveSoon(); pushSoon(); drawMail(); retab();
        }
      });
      li.append(row, paper);
      ul.append(li);
    }
    body.append(ul);
    // One new letter: open it.
    const fresh = ul.querySelectorAll('.cp-letter.is-new .cp-letter-row');
    if (fresh.length === 1) fresh[0].click();
  }

  // The tab's label counts unread letters.
  function retab() {
    if (!sheet) return;
    const b = sheet.querySelector('.cp-tabs [data-value="mail"]');
    const n = L.unread(local.log).length;
    if (b) b.textContent = n ? 'Mail (' + n + ')' : 'Mail';
  }

  function drawShop(body) {
    const t = L.totals(local.log);
    const jar = el('p', { class: 'cp-jar' }, el('span', { class: 'cp-label', text: 'In Penny’s jar' }), el('span', { class: 'cp-jar-amt', text: UI.money(t.jar) }));
    const ul = el('ul', { class: 'cp-shop' });
    const shownNow = L.shown(local.log);
    for (const it of L.ITEMS) {
      const owned = local.log.own.includes(it.id);
      if (it.gift && !owned) continue;
      let ctl;
      if (owned) {
        ctl = UI.toggle({ checked: shownNow.has(it.id), label: (shownNow.has(it.id) ? 'Put away ' : 'Put out ') + it.name.toLowerCase(), onChange: (v) => { local.log = L.show(local.log, it.id, v); after(); } });
      } else {
        const why = L.canBuy(local.log, it.id);
        ctl = el('button', { type: 'button', class: 'cp-buy', disabled: !why.ok, text: why.why === 'needs' ? 'Needs a window' : UI.money(it.price) });
        ctl.addEventListener('click', () => { const l = L.buy(local.log, local.dev, it.id); if (l) { local.log = l; after(); UI.toast(it.name + ': on the desk.'); } });
      }
      ul.append(el('li', { class: 'cp-item' + (owned ? ' is-owned' : '') },
        el('div', { class: 'cp-item-text' }, el('span', { class: 'cp-item-name', text: it.name }), el('span', { class: 'cp-item-about', text: it.about })), ctl));
    }
    const gifts = L.ITEMS.filter((it) => it.gift && !local.log.own.includes(it.id)).length;
    body.append(jar, ul, gifts ? el('p', { class: 'cp-note', text: gifts + ' more ' + UI.plural(gifts, 'thing comes', 'things come') + ' only in the mail.' }) : null);
    function after() {
      pushNow();
      drawDesk();
      const big = sheet.querySelector('.cp-pic svg');
      if (big) drawDesk(big);
      const y = body.scrollTop;
      drawTab(body);
      body.scrollTop = y;
    }
  }

  function drawGoals(body) {
    const t = L.totals(local.log);
    const ul = el('ul', { class: 'cp-goals' });
    for (const g of L.GOALS) {
      const p = L.progressOf(g, t);
      ul.append(el('li', { class: 'cp-goal' + (p.done ? ' is-done' : '') },
        el('span', { class: 'cp-tick', 'aria-hidden': 'true' }),
        el('span', { class: 'cp-goal-text' }, el('span', { class: 'cp-goal-name', text: g.label }), g.note ? el('span', { class: 'cp-goal-note', text: g.note }) : null),
        el('span', { class: 'cp-goal-num', text: p.done ? 'Done' : fmt(p.have) + ' of ' + fmt(p.n) })));
    }
    body.append(ul);
  }

  /* ---------- On and off ---------- */
  function setOn(v) {
    if (!!settings().companion !== !!v) app().updateSettings({ companion: !!v });
    apply();
  }

  function apply() {
    const want = !!settings().companion;
    if (want === on && (!want || wrap)) return;
    on = want;
    if (on) mount(); else unmount();
  }

  function onModeChange(m) {
    if (wrap) wrap.classList.toggle('is-away', m === 'edit');
  }

  /* ---------- The app's hooks ---------- */
  function init() {
    local = readLocal();
    local.log = L.merge(local.log, settings().companionLog);
    saveLocal();
    apply();
  }

  // Settings changed (here or from another device): take in the log, follow the switch.
  function onSettings() {
    if (!local) return;
    const merged = L.merge(local.log, settings().companionLog);
    const changed = !L.same(merged, local.log);
    local.log = merged;
    if (!L.same(merged, settings().companionLog)) pushSoon();
    saveSoon();
    apply();
    if (changed && wrap) { drawDesk(); drawMail(); drawProgress(); }
    if (sheet && sheet.open && changed) drawSheet();
  }

  TDW.Companion = {
    init, onSettings, onText,
    load() { lastWords = app().state.words; },
    reload() { lastWords = app().state.words; },
    onMode: onModeChange,
    open: openSheet, setOn, isOn: () => on,
    totals: () => L.totals(local.log)
  };
})();
