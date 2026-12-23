/* The spine: a slim line that never hides. Left, the sidebar button, the projects a part sits in
   (Book › Chapter 3) and the draft's title (its properties); right, what the words have cost in
   red pencil (click: the tally and budget), a dot when sync needs you, and ⋯ for the command
   palette. It recedes while you type. */
(function () {
  'use strict';
  const TDW = window.TDW = window.TDW || {};
  const { UI, Store, Engine, Editor, Inline } = TDW;
  const { el, icon, money, plural } = UI;
  const app = () => TDW.App;
  const $ = (id) => document.getElementById(id);

  const PRESETS = [500, 1000, 2000, 3000, 8000, 15000];
  const PRESET_NOTE = { 500: 'an X post', 1000: 'a short LinkedIn post', 2000: 'a LinkedIn post', 3000: 'a long post or thread', 8000: 'a newsletter', 15000: 'an essay' };

  let shown = null, tween = null, nbBtn = null, saveErr = false, refundEl = null, refundSum = 0, refundAt = 0;

  /* ---------- Counts ---------- */
  // Each line's plain text is kept, so a keystroke reads one line again, not the whole draft.
  const plainMemo = new Map();
  const plainOf = (l) => {
    let p = plainMemo.get(l);
    if (p === undefined) { if (plainMemo.size > 20000) plainMemo.clear(); p = Inline.plain(l); plainMemo.set(l, p); }
    return p;
  };
  const charsOf = (md) => md.split('\n').map(plainOf).join('\n').replace(/\n+/g, '\n').trim().length;

  function tally() {
    const d = app().state.draft;
    const words = app().state.words;
    const text = app().publishText();
    const a = app().state.analysis || null;
    const chars = charsOf(text);
    const sec = Math.round(words / 238 * 60);
    return { words, chars, spent: words * 10, budget: d ? d.budget : 0, read: sec < 60 ? (words ? 'under a minute' : '0 min') : Math.round(sec / 60) + ' min', grade: words && a ? a.grade : null };
  }

  function countLine(t) {
    return t.words.toLocaleString() + ' ' + plural(t.words, 'word', 'words') + ', ' + t.chars.toLocaleString() + ' ' + plural(t.chars, 'character', 'characters') + ', ' + t.read + ' to read';
  }

  /* ---------- Drawing ---------- */
  function drawAmount(n) {
    $('spine-spend').querySelector('.spend-amt').textContent = money(n);
  }

  function render() {
    const d = app().state.draft;
    if (!d) return;
    const title = TDW.Project ? TDW.Project.nameOf(d) : Store.displayTitle(d);
    const empty = !d.text.trim() && !d.title.trim();
    const t = $('spine-title').querySelector('.spine-title-text');
    t.textContent = empty ? 'Untitled' : title;
    $('spine-title').classList.toggle('is-untitled', empty);
    $('spine-title').setAttribute('aria-label', 'Properties of “' + (empty ? 'Untitled' : title) + '”');
    document.title = empty ? 'Ten Dollar Words' : title + ' · Ten Dollar Words'; // an empty draft has no name to show
    // A part of a project: the projects holding it, each a way back (Book › Chapter 3).
    const crumbs = $('spine-crumbs');
    if (crumbs) {
      const up = Store.ancestors(d.id).reverse();
      crumbs.hidden = !up.length;
      crumbs.replaceChildren(...up.map((a) => el('button', { type: 'button', class: 'crumb', 'aria-label': 'Open “' + (TDW.Project ? TDW.Project.nameOf(a) : Store.displayTitle(a)) + '”', onclick: () => app().openDraft(a.id) },
        el('span', { class: 'crumb-text', text: TDW.Project ? TDW.Project.nameOf(a) : Store.displayTitle(a) }))));
    }
    nbBtn.hidden = !app().backspaceOff(d);

    const tl = tally();
    const spend = $('spine-spend');
    const none = !tl.budget; // no budget: just what the words cost
    const over = !none && tl.spent > tl.budget;
    const warn = !over && !none && tl.spent >= tl.budget * 0.9;
    spend.classList.toggle('is-over', over);
    spend.classList.toggle('is-warn', warn);
    spend.querySelector('.spend-of').textContent = none ? '' : ' of ' + money(tl.budget);
    let ov = spend.querySelector('.spend-over');
    if (!ov) { ov = el('span', { class: 'spend-over' }); spend.querySelector('.spend-of').after(ov); }
    ov.hidden = !over;
    ov.textContent = over ? money(tl.spent - tl.budget) + ' over' : '';
    spend.setAttribute('aria-label', 'Spent ' + money(tl.spent) + (none ? ', no budget. ' : (over ? ', over the ' : ' of a ') + money(tl.budget) + ' budget. ') + countLine(tl) + '.');
    if (shown === null || UI.reducedMotion()) { shown = tl.spent; drawAmount(shown); }
    else if (shown !== tl.spent) {
      if (tween) tween.stop();
      const from = shown;
      tween = UI.spring({ from, to: tl.spent, response: 0.28, onUpdate: (v) => drawAmount(Math.round(v / 10) * 10) });
      shown = tl.spent;
    }
    if ($('tally').open) drawTally();
  }

  // Sync through the account shows here only when it needs you: stopped, or offline.
  const SYNC_TEXT = { error: 'Sync stopped', offline: 'Offline. Changes wait here' };
  const syncStatus = () => (TDW.ItemsSync ? TDW.ItemsSync.status() : { state: 'off' });
  function renderSync() {
    const b = $('spine-sync');
    const s = syncStatus();
    const show = s.state === 'error' || s.state === 'offline';
    b.hidden = !show;
    if (!show) return;
    b.dataset.state = s.state;
    b.setAttribute('aria-label', SYNC_TEXT[s.state] + (s.at ? ', last synced ' + UI.relTime(s.at) : ''));
  }

  // Words just cut: the saving rises off the amount and fades.
  function refund(words) {
    if (app().state.mode !== 'edit' || UI.reducedMotion()) return;
    const now = Date.now();
    refundSum = (refundEl && now - refundAt < 700 ? refundSum : 0) + words * 10;
    refundAt = now;
    if (refundEl) refundEl.remove();
    const chip = el('span', { class: 'refund', 'aria-hidden': 'true', text: '−' + money(refundSum) });
    $('spine-spend').append(chip);
    refundEl = chip;
    setTimeout(() => { chip.remove(); if (refundEl === chip) refundEl = null; }, 900);
  }

  function setSaveError(on) {
    saveErr = !!on;
    $('spine').classList.toggle('has-save-error', saveErr);
  }

  function nudgeBackspace() {
    if (!nbBtn || nbBtn.hidden) return;
    nbBtn.classList.remove('is-nudged');
    void nbBtn.offsetWidth;
    nbBtn.classList.add('is-nudged');
  }

  /* ---------- The tally: spend, counts, grade and budget ---------- */
  function drawTally() {
    const dlg = $('tally');
    const tl = tally();
    // Outside review the tally has no grade yet; work it out so the numbers match review.
    if (tl.grade == null && tl.words && app().analyze && app().publishText) {
      try { tl.grade = app().analyze(app().publishText()).grade; } catch (e) { /* leave it blank */ }
    }
    // Remember which control had focus, so rebuilding the popover keeps it there.
    const had = dlg.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.k : null;
    const none = !tl.budget;
    const over = !none && tl.spent > tl.budget;
    const pct = tl.budget ? Math.min(1, tl.spent / tl.budget) : 0;
    const lens = app().state.mode === 'edit';
    const custom = el('input', { type: 'number', min: '10', step: '10', inputmode: 'numeric', 'aria-label': 'Budget in dollars', 'data-k': 'custom', value: none ? '' : String(tl.budget), placeholder: none ? 'Amount' : null });
    const form = el('form', { class: 'tally-custom' }, el('span', { class: 'money-input' }, el('span', { text: '$' }), custom),
      el('button', { type: 'submit', class: 'btn-outline btn-sm', text: 'Set', 'data-k': 'set' }));
    form.noValidate = true;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = Math.round(Number(custom.value) / 10) * 10;
      if (!(v >= 10)) { custom.focus(); return; }
      app().setBudget(v, true);
    });
    const stat = (k, v) => el('div', { class: 'tally-stat' }, el('dt', { text: k }), el('dd', { text: v }));
    const grade = tl.grade == null ? '—' : tl.grade + ' ' + ({ Good: 'easy', OK: 'fair', Hard: 'hard' }[Engine.gradeLabel(tl.grade)] || '');
    dlg.replaceChildren(
      el('div', { class: 'tally-head' },
        el('div', { class: 'tally-amt' + (over ? ' is-over' : !none && tl.spent >= tl.budget * 0.9 ? ' is-warn' : '') }, el('span', { class: 'tally-spent', text: money(tl.spent) }),
          el('span', { class: 'tally-of', text: none ? 'spent, no budget' : over ? money(tl.spent - tl.budget) + ' over the ' + money(tl.budget) + ' budget' : 'of ' + money(tl.budget) + ', ' + money(tl.budget - tl.spent) + ' left' })),
        none ? null : el('div', { class: 'tally-meter', 'aria-hidden': 'true' }, el('span', { style: 'width:' + (pct * 100).toFixed(1) + '%' }))),
      el('dl', { class: 'tally-stats' }, stat('Words', tl.words.toLocaleString()), stat('Characters', tl.chars.toLocaleString()), stat('Reading', tl.read), stat('Grade', grade)),
      el('div', { class: 'tally-budget' },
        el('div', { class: 'tally-label', text: 'Budget for this draft' }),
        el('div', { class: 'presets', role: 'group', 'aria-label': 'Budgets' }, [el('button', {
          type: 'button', class: 'preset' + (none ? ' is-on' : ''), 'aria-pressed': String(none), text: 'None', 'data-k': 'none',
          'aria-label': 'No budget: just count what the words cost', onclick: () => app().setBudget(0, true)
        })].concat(PRESETS.map((v) => el('button', {
          type: 'button', class: 'preset' + (v === tl.budget ? ' is-on' : ''), 'aria-pressed': String(v === tl.budget), text: money(v), 'data-k': String(v),
          'aria-label': money(v) + ', ' + (v / 10) + ' words, ' + PRESET_NOTE[v], onclick: () => app().setBudget(v, true)
        })))),
        form),
      el('button', { type: 'button', class: 'tally-review', 'data-k': 'review', onclick: () => { UI.dismiss(dlg); app().toggleLens(); } },
        icon('pencil'), el('span', { text: lens ? 'Stop reviewing' : 'Review this draft' }), TDW.Keys.combo('review') ? UI.kbd(TDW.Keys.combo('review')) : null));
    if (had) {
      const back = dlg.querySelector('[data-k="' + had + '"]') || dlg.querySelector('.preset.is-on');
      if (back) back.focus({ preventScroll: true });
    }
  }

  function openTally() {
    const dlg = $('tally');
    if (dlg.open) { UI.dismiss(dlg); return; }
    drawTally();
    UI.present(dlg, { anchor: $('spine-spend'), align: 'end', onDismiss: () => Editor.focus() });
    const on = dlg.querySelector('.preset.is-on') || dlg.querySelector('.tally-review');
    if (on && !UI.isNarrow()) on.focus({ preventScroll: true });
  }


  function syncMenu() {
    const s = syncStatus();
    const items = [
      { type: 'head', label: SYNC_TEXT[s.state] || 'Synced' },
      s.message ? { type: 'head', label: s.message } : null,
      { label: 'Try again', value: 'now', icon: 'sync' },
      { label: 'Account', value: 'settings', icon: 'user' }
    ];
    UI.menu($('spine-sync'), items, (it) => { if (it.value === 'settings') TDW.Dialogs.openSettings('account'); else if (TDW.ItemsSync) TDW.ItemsSync.syncNow(); }, null, null, { align: 'end' });
  }

  function init() {
    $('spine-more').append(icon('more'));
    nbBtn = el('button', { type: 'button', class: 'spine-nb', hidden: true, 'aria-label': 'No backspace is on. Turn it off' }, icon('backspace'));
    nbBtn.addEventListener('click', () => app().setBackspaceOff(false));
    $('spine-title').after(nbBtn);
    for (const b of [$('spine-title'), $('spine-spend'), $('spine-more'), $('spine-sync'), nbBtn]) b.addEventListener('mousedown', (e) => e.preventDefault());
    $('spine-title').addEventListener('click', () => TDW.Drafts.openProps(app().state.draft, { anchor: $('spine-title') }));
    $('spine-spend').addEventListener('click', openTally);
    $('spine-more').addEventListener('click', () => TDW.Palette && TDW.Palette.toggle());
    $('spine-sync').addEventListener('click', syncMenu);
    // A thin line under the spine only once the page has scrolled under it.
    const onScroll = () => $('spine').classList.toggle('is-scrolled', window.scrollY > 4);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  TDW.Spine = { PRESETS, PRESET_NOTE, init, render, renderSync, refund, setSaveError, nudgeBackspace, openTally, tally, countLine, charsOf };
})();
