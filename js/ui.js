/* Hoops Lab Live — screens. Vanilla JS: render() rebuilds the view from state; clicks go through data-a actions. */
(function () {
  'use strict';
  const E = window.HLE, DB = window.HLDB;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const localDate = () => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); };
  const uid = p => (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const APP_VERSION = '2.5.0';
  const seasonOf = date => { const y = +String(date).slice(0, 4), m = +String(date).slice(5, 7); return m >= 7 ? y + '-' + String((y + 1) % 100).padStart(2, '0') : (y - 1) + '-' + String(y % 100).padStart(2, '0'); };
  const LEVEL_SEC = { varsity: 18 * 60, jv: 16 * 60 };
  const OPP_COLORS = ['#4C9AFF', '#3DD6A0', '#B18CFF', '#FFC857', '#E8E8E8', '#FF9F43'];
  const OUR_DEFAULT = { id: 'whs', name: 'WHS', short: 'WHS', color: '#FF8A8A', ours: true, level: 'varsity', roster: [] };
  const JV_DEFAULT = { id: 'whs-jv', name: 'WHS JV', short: 'WHS', color: '#FF8A8A', ours: true, level: 'jv', roster: [] };
  const LEVEL_NAME = { varsity: 'Varsity', jv: 'JV' };
  const lvl = x => (x && x.level) || 'varsity';

  const S = { level: 'varsity', kp: null, card: null, view: 'home', teams: [], games: [], game: null, events: [], d: null, mode: 'idle', pend: {}, overlay: null, actions: {}, persist: '', setup: null, teamEdit: null, busy: false };
  function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms || 1800); }
  function act(fn) { const k = 'a' + Object.keys(S.actions).length; S.actions[k] = fn; return k; }
  const A = fn => 'data-a="' + act(fn) + '"';

  /* ---------------- data ---------------- */
  async function loadAll() {
    S.teams = await DB.all('teams');
    if (!S.teams.find(t => t.ours)) { await DB.put('teams', OUR_DEFAULT); S.teams = await DB.all('teams'); }
    for (const t of S.teams) if (!t.level) { t.level = 'varsity'; await DB.put('teams', t); } // everything saved before JV existed is varsity
    if (!S.teams.find(t => t.ours && t.level === 'jv')) { await DB.put('teams', JV_DEFAULT); S.teams = await DB.all('teams'); }
    const games = await DB.all('games');
    for (const g of games) { // add team / season / mode fields to games saved by v1.0
      if (!g.level || !g.season || !g.mode || !g.periodSec) { g.level = g.level || 'varsity'; g.season = g.season || seasonOf(g.date); g.mode = g.mode || 'live'; g.periodSec = g.periodSec || LEVEL_SEC[g.level]; await DB.put('games', g); }
    }
    S.games = games.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
    syncDefs();
  }
  /* custom defenses (e.g. 1-3-1): the current team's list is what the live screen offers; any defense saved with a game
     stays known (hidden) so old games still report it even after it is hidden or the other team's list differs */
  function syncDefs() {
    const map = {};
    const known = x => { if (x && x.v && !map[x.v]) map[x.v] = Object.assign({}, x, { hidden: true }); };
    (S.games || []).forEach(g => ((g.ours && g.ours.defs) || []).forEach(known));
    (S.teams || []).filter(t => t.ours).forEach(t => (t.defs || []).forEach(known));
    if (S.game && S.game.ours) (S.game.ours.defs || []).forEach(known);
    const our = S.teams && ourTeam();
    ((our && our.defs) || []).forEach(x => { map[x.v] = Object.assign({}, x, { hidden: !!x.hidden }); });
    E.setOurDefs(Object.values(map));
  }
  /* Varsity and JV are kept completely apart: their own roster (separate player records, so a player on both
     teams has separate varsity and JV stats), their own opponents, games and half length. */
  const ourTeam = () => S.teams.find(t => t.ours && lvl(t) === S.level);
  const levelOpps = () => S.teams.filter(t => !t.ours && lvl(t) === S.level);
  const levelGames = () => S.games.filter(g => lvl(g) === S.level);
  async function setLevel(l) { S.level = l; await DB.put('meta', { key: 'level', value: l }); }
  async function openGame(id) {
    const g = await DB.get('games', id); if (!g) return;
    S.game = g; S.events = await DB.eventsFor(id); await setLevel(lvl(g)); syncDefs();
    S.d = E.replay(g, S.events);
    S.mode = S.d.tipped || S.events.length ? 'idle' : 'tip'; S.pend = {}; S.overlay = null; S.view = 'live';
    await DB.put('meta', { key: 'lastGame', value: id });
    render();
  }
  /* write the event to the iPad FIRST, then update the screen */
  async function add(evs, next, card) {
    if (!Array.isArray(evs)) evs = [evs];
    if (S.d.final && !evs.every(e => e.k === 'final')) { toast('Game is final'); return; }
    let seq = S.events.reduce((m, e) => (typeof e.seq === 'number' && isFinite(e.seq) && e.seq > m ? e.seq : m), 0);
    const ins = S.insert;
    let list;
    if (ins) { // adding a missed play in the middle: give it an order number between its neighbours
      const lo = ins.pos ? S.events[ins.pos - 1].seq : 0, hi = ins.pos < S.events.length ? S.events[ins.pos].seq : lo + 1;
      list = evs.map((e, i) => Object.assign({ id: uid('e'), gameId: S.game.id, seq: lo + (hi - lo) * (i + 1) / (evs.length + 1), at: Date.now(), inserted: true }, S.review ? { film: true } : {}, e));
    } else list = evs.map(e => Object.assign({ id: uid('e'), gameId: S.game.id, seq: ++seq, at: Date.now() }, e));
    try { for (const ev of list) await DB.put('events', ev); }
    catch (err) { toast('Could not save. Try again.', 3000); return; }
    if (ins) { S.events.splice(ins.pos, 0, ...list); ins.pos += list.length; ins.count += list.length; list.forEach(ev => E.apply(S.d, ev, S.game)); }
    else list.forEach(ev => { S.events.push(ev); E.apply(S.d, ev, S.game); });
    S.card = null;
    if (card) {
      const c = card(S.d); c.evId = list[list.length - 1].id; c.at = Date.now(); S.card = c;
      setTimeout(() => { if (S.card && S.card.at === c.at) { S.card = null; if (S.view === 'live') render(); } }, c.level === 'ok' ? 5000 : 7000);
    }
    S.mode = next ? next.mode : 'idle'; S.pend = next ? next.pend || {} : {};
    if (list.some(e => e.k === 'half')) DB.snapshot('halftime').catch(() => {});
    if (list.some(e => e.k === 'final')) { S.game.status = 'final'; S.game.final = { w: S.d.score.w, o: S.d.score.o }; await DB.put('games', S.game); DB.snapshot('final').catch(() => {}); }
    render();
  }
  async function undo() {
    if (S.insert) {
      if (!S.insert.count) { toast('Nothing added here yet'); return; }
      const iev = S.events[S.insert.pos - 1]; await DB.del('events', iev.id); S.events.splice(S.insert.pos - 1, 1); S.insert.pos--; S.insert.count--;
      S.d = E.replay(S.game, S.events.slice(0, S.insert.pos)); S.mode = 'idle'; S.pend = {}; S.card = null; toast('Removed the added play'); render(); return;
    }
    const ev = S.events[S.events.length - 1]; if (!ev) return;
    await DB.del('events', ev.id); S.events.pop();
    if (ev.k === 'final') { S.game.status = 'live'; delete S.game.final; await DB.put('games', S.game); }
    const txt = lastText(ev);
    S.d = E.replay(S.game, S.events); S.card = null;
    const nx = reopenPrompt(ev); S.mode = nx ? nx.mode : 'idle'; S.pend = nx ? nx.pend : {};
    toast('Undid: ' + (txt || ev.k) + (nx ? ' · pick again' : '')); render();
  }
  /* after undoing a pick (rebound, assist, block, foul drawn, FT assist) go back to that same prompt so a new one can be chosen */
  function reopenPrompt(ev) {
    const prev = S.events[S.events.length - 1]; if (!prev || S.d.final) return null;
    const shotBefore = () => { for (let i = S.events.length - 1; i >= 0; i--) { const e = S.events[i]; if (e.k === 'shot') return e; if (e.k !== 'ast' && e.k !== 'ptype' && !E.RETIRED[e.k]) return null; } return null; };
    if (ev.k === 'reb') { if (['shot', 'ft', 'blk', 'boxout'].includes(prev.k)) { const r = REB(); return { mode: r.mode, pend: {} }; } return null; }
    if (ev.k === 'ast') { const sh = shotBefore(); if (sh && sh.made) return { mode: 'assist', pend: { shooter: sh.pid } }; return null; }
    if (ev.k === 'blk') { if (prev.k === 'shot' && !prev.made) return { mode: 'blkWho', pend: { shooter: prev.pid } }; return null; }
    if (ev.k === 'fdrawn') { const q = S.d.players[ev.pid]; if (q && prev.k === 'foul') return { mode: 'fdWho', pend: { victims: q.t } }; return null; }
    return null;
  }
  async function deleteEvent(id) {
    const i = S.events.findIndex(e => e.id === id); if (i < 0) return;
    const ev = S.events[i];
    await DB.del('events', id); S.events.splice(i, 1);
    if (ev.k === 'final') { S.game.status = 'live'; delete S.game.final; await DB.put('games', S.game); }
    S.d = E.replay(S.game, S.events); toast('Play removed · stats recalculated'); render();
  }
  function lastText(ev) { const l = S.d && S.d.log.find(x => x.id === ev.id); return l ? l.text : ''; }

  /* ---------------- helpers for the live screen ---------------- */
  const col = t => (t === 'w' ? S.game.ours.color : S.game.opp.color);
  const tint = t => (t === 'w' ? '#3D2226' : '#1D3350');
  const tn = t => (t === 'w' ? S.game.ours.short : S.game.opp.short);
  const P = id => S.d.players[id];
  const tag = p => '#' + p.num + ' ' + p.name;
  const go = (mode, pend) => { S.mode = mode; S.pend = pend || {}; render(); };
  const sb = (label, fn, color, extra) => '<button class="sbtn" ' + A(fn) + ' style="border-color:' + (color || '#46566A') + (extra || '') + '">' + esc(label) + '</button>';
  const timeVal = key => (S.pend[key] != null ? S.pend[key] : E.fmtClock(S.d.lastClock));
  function nudge(key, delta) { const v = E.parseClock(timeVal(key)); const sec = v == null ? S.d.lastClock : v; S.pend[key] = E.fmtClock(Math.min(S.d.rules.periodSec, Math.max(0, sec + delta))); render(); }
  function timeField(key) {
    const pre = (lab, dl) => '<button class="btn sm pre" ' + A(() => nudge(key, dl)) + '>' + lab + '</button>';
    return '<span class="row" style="gap:4px;flex:none"><span class="lbl">Time</span>' + pre('−1:00', -60) + pre('−0:30', -30) + pre('−0:10', -10) +
      '<button class="timebtn" aria-label="Game time, tap to type" ' + A(() => { S.kp = { key, digits: '' }; render(); }) + '>' + esc(timeVal(key)) + '</button>' + pre('+0:10', 10) + '</span>';
  }
  /* numeric keypad: digits fill from the right (1 2 3 0 -> 12:30); the iPad keyboard never opens */
  function kpValue(dg) { if (!dg) return null; const p = dg.padStart(3, '0'); const m = +p.slice(0, -2), sec = +p.slice(-2); return sec > 59 ? NaN : m * 60 + sec; }
  function vKeypad() {
    const k = S.kp; if (!k || !S.d) return '';
    const max = S.d.rules.periodSec, val = kpValue(k.digits);
    const bad = val != null && (isNaN(val) || val > max);
    const shown = k.digits ? (() => { const p = k.digits.padStart(3, '0'); return (+p.slice(0, -2)) + ':' + p.slice(-2); })() : timeVal(k.key);
    const press = dgt => () => { if (k.digits.length < 4) k.digits = (k.digits + dgt).replace(/^0+(?=\d)/, ''); render(); };
    const done = () => { if (bad) return; if (val != null) S.pend[k.key] = E.fmtClock(val); S.kp = null; render(); };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(n => '<button class="kpk" ' + A(press(n)) + '>' + n + '</button>').join('') +
      '<button class="kpk sm" ' + A(() => { k.digits = ''; render(); }) + '>Clear</button><button class="kpk" ' + A(press('0')) + '>0</button><button class="kpk sm" aria-label="Delete" ' + A(() => { k.digits = k.digits.slice(0, -1); render(); }) + '>⌫</button>';
    return '<div class="kpwrap"><div class="kp"><div class="row" style="justify-content:space-between"><span class="lbl">Game time · ' + (S.d.half === 1 ? '1st' : '2nd') + ' half</span><span class="small muted">last ' + E.fmtClock(S.d.lastClock) + '</span></div>' +
      '<div class="kpdisp" style="color:' + (bad ? 'var(--amber)' : k.digits ? 'var(--ink)' : 'var(--ink2)') + '">' + esc(shown) + '</div>' +
      '<div class="small muted" style="text-align:center;min-height:16px">' + (bad ? 'Not a valid time (max ' + E.fmtClock(max) + ')' : k.digits ? '' : 'Type digits: 1 2 3 0 = 12:30') + '</div>' +
      '<div class="kpg">' + keys + '</div><div class="row" style="flex-wrap:nowrap"><button class="btn ghost" style="flex:1;height:56px" ' + A(() => { S.kp = null; render(); }) + '>Cancel</button><button class="btn pri" style="flex:2;height:56px;font-size:18px" ' + (bad ? 'disabled ' : '') + A(done) + '>Done</button></div></div></div>';
  }
  const gtOf = key => { const v = S.pend[key]; return v != null && E.parseClock(v) != null ? E.fmtClock(E.parseClock(v)) : E.fmtClock(S.d.lastClock); };
  /* Live (simple) vs film detail: live games default to the simple bench screen; film games, or a live game
     with "Player defense taps" turned on in Menu, also get on-ball, deflection and loose-ball taps. Detail already recorded is always kept. */
  const DET = () => !!(S.game && ((S.game.detail != null ? S.game.detail : S.game.mode === 'film')));
  const REB = () => ({ mode: 'rebWho', pend: {} });
  const ord = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

  /* ---------------- views ---------------- */
  function render() {
    S.actions = {};
    const app = $('#app');
    if (S.view === 'home') app.innerHTML = vHome();
    else if (S.view === 'team') app.innerHTML = vTeam();
    else if (S.view === 'defs') app.innerHTML = vDefs();
    else if (S.view === 'setup') app.innerHTML = vSetup();
    else if (S.view === 'backup') app.innerHTML = vBackup();
    else if (S.view === 'season') app.innerHTML = vSeason();
    else if (S.view === 'live') { app.innerHTML = vLive() + vKeypad(); const cb = $('#courtbtn'); if (cb) cb.addEventListener('click', tapCourt); }
    document.querySelectorAll('[data-time]').forEach(inp => inp.addEventListener('input', () => { S.pend[inp.dataset.time] = inp.value; }));
    document.querySelectorAll('[data-bind]').forEach(inp => inp.addEventListener('input', () => { const [obj, key] = inp.dataset.bind.split('.'); S[obj][key] = inp.value; }));
  }
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-a]'); if (!el) return;
    const fn = S.actions[el.dataset.a]; if (fn) { e.preventDefault(); fn(e); }
  });

  /* ---------- home ---------- */
  function vHome() {
    const our = ourTeam();
    const games = levelGames().map(g => {
      const opp = g.opp ? g.opp.name : '';
      const res = g.final ? (g.final.w + '–' + g.final.o) : 'in progress';
      return '<div class="listrow"><div style="flex:1"><div style="font-weight:700">' + esc(g.ours.short) + ' vs ' + esc(opp) + '</div><div class="small muted">' + esc(g.date) + ' · ' + (g.home ? 'Home' : 'Away') + ' · ' + esc(res) + '</div></div>' +
        '<button class="btn" ' + A(() => openGame(g.id)) + '>' + (g.status === 'final' ? 'Open' : 'Resume') + '</button>' + (g.status === 'final' ? '<button class="btn" ' + A(async () => { await openGame(g.id); openFilm(); }) + '>Film review' + (g.reviewed && Object.keys(g.reviewed).length ? ' · ' + Object.keys(g.reviewed).length + ' ✓' : '') + '</button><button class="btn" ' + A(async () => { await openGame(g.id); openReview(); }) + '>Defense check</button>' : '') +
        '<button class="btn ghost" ' + A(async () => { const evs = await DB.eventsFor(g.id); window.HLPDF.share(g, E.replay(g, evs), g.status === 'final' ? 'final' : 'halftime', { events: evs }); }) + '>PDF</button>' +
        '<button class="btn ghost" ' + A(async () => { const evs = await DB.eventsFor(g.id); window.HLPDF.share(g, E.replay(g, evs), 'advanced', { events: evs }); }) + '>Advanced</button>' +
        '<button class="btn warn" ' + A(() => confirmBox('Delete ' + g.ours.short + ' vs ' + opp + ' (' + g.date + ')? This cannot be undone.', async () => { await DB.deleteGame(g.id); await loadAll(); render(); })) + '>Delete</button></div>';
    }).join('') || '<p class="muted">No ' + LEVEL_NAME[S.level] + ' games yet.</p>';
    const lvBtn = l => '<button class="btn sm" style="min-width:110px;font-size:16px;' + (S.level === l ? 'border:3px solid var(--ours);background:#3D2226;font-weight:900' : '') + '" ' + A(async () => { await setLevel(l); render(); }) + '>' + LEVEL_NAME[l] + '</button>';
    return '<header class="panel bar hdr"><h1>Hoops Lab Live</h1><span style="margin-left:auto" class="row">' +
      '<button class="btn" ' + A(() => { S.teamEdit = { id: our.id, text: rosterText(our), name: our.name, short: our.short, color: our.color, ours: true }; S.view = 'team'; render(); }) + '>' + LEVEL_NAME[S.level] + ' roster (' + our.roster.length + ')</button>' +
      '<button class="btn" ' + A(() => { S.defsBack = 'home'; S.view = 'defs'; render(); }) + '>Our defenses</button>' +
      '<button class="btn" ' + A(() => { S.view = 'backup'; render(); }) + '>Backup &amp; restore</button>' +
      '<button class="btn pri" ' + A(startSetup) + '>New ' + LEVEL_NAME[S.level] + ' game</button></span></header>' +
      '<div class="panel bar ctx" style="gap:8px"><span class="lbl">Team</span>' + lvBtn('varsity') + lvBtn('jv') + '<button class="btn sm pri" style="margin-left:10px;min-width:150px" ' + A(() => openSeason()) + '>' + LEVEL_NAME[S.level] + ' season stats</button><span class="small muted" style="margin-left:12px">Rosters, games, opponents and stats are kept separate for each team</span><span class="small muted" style="margin-left:auto;text-align:right">v' + APP_VERSION + ' · ' + storageText() + '</span><button class="btn sm" style="margin-left:8px" ' + A(checkUpdate) + '>Check for updates</button></div>' +
      '<div class="scroll" style="flex:1;display:flex;flex-direction:column;gap:8px">' +
      (our.roster.length < 5 ? '<div class="listrow" style="border-color:var(--amber)"><div style="flex:1">Add the ' + LEVEL_NAME[S.level] + ' roster first (at least 5 players), or try the app with sample teams.</div><button class="btn" ' + A(demoGame) + '>Try a sample game</button></div>' : '') +
      '<h2 style="margin-top:6px">' + LEVEL_NAME[S.level] + ' games · ' + (S.level === 'jv' ? '16-minute halves' : '18-minute halves') + '</h2>' + games +
      '<h2 style="margin-top:10px">' + LEVEL_NAME[S.level] + ' opponents</h2>' + (levelOpps().map(t => '<div class="listrow"><span class="sw" style="background:' + t.color + '"></span><div style="flex:1;font-weight:700">' + esc(t.name) + ' <span class="small muted">' + t.roster.length + ' players</span></div><button class="btn" ' + A(() => { S.teamEdit = { id: t.id, text: rosterText(t), name: t.name, short: t.short, color: t.color, ours: false }; S.view = 'team'; render(); }) + '>Edit</button></div>').join('') || '<p class="muted">Opponents are added when you set up a game.</p>') +
      '</div>';
  }
  async function checkUpdate() {
    if (!window.HLUpdate) { toast('Updates are checked when the app opens online'); return; }
    toast('Checking…');
    try { const found = await window.HLUpdate(); toast(found ? 'New version found · the app will reload in a moment' : 'You have the latest version (v' + APP_VERSION + ')'); }
    catch (e) { toast('Could not reach the site · check the connection'); }
  }
  function storageText() { return S.persist === 'granted' ? 'Offline ready · storage protected' : S.persist === 'denied' ? 'Offline ready · add to Home Screen to protect storage' : 'Offline ready'; }
  function rosterText(t) { return t.roster.map(p => p.num + ' ' + p.name).join('\n'); }
  /* one player per line: "12 Name" (or numbers only). Existing players keep their permanent ID
     (matched by name first, then number), so a jersey change never splits a player's stats. */
  function parseRoster(teamId, text, existing, mkId) {
    existing = existing || []; mkId = mkId || (() => uid('p'));
    const out = [], seen = new Set(), used = new Set();
    const lines = [];
    text.split(/\n|,/).map(x => x.trim()).filter(Boolean).forEach(line => {
      const parts = line.split(/\s+/);
      if (parts.length > 1 && parts.every(x => /^#?\d{1,2}$/.test(x))) parts.forEach(n => lines.push([n.replace('#', ''), ''])); 
      else { const m = line.match(/^#?(\d{1,2})\s*(.*)$/); if (m) lines.push([m[1], m[2].trim()]); }
    });
    lines.forEach(([num, name]) => { if (seen.has(num)) return; seen.add(num); out.push({ num, name }); });
    out.forEach(p => { const e = p.name && existing.find(x => !used.has(x.id) && x.name && x.name.toLowerCase() === p.name.toLowerCase()); if (e) { p.id = e.id; used.add(e.id); } });
    out.forEach(p => { if (p.id) return; const e = existing.find(x => !used.has(x.id) && x.num === p.num && (!x.name || !p.name)); if (e) { p.id = e.id; used.add(e.id); } });
    out.forEach(p => { if (!p.id) p.id = mkId(p.num); });
    return out.sort(E.byNum).map(p => ({ id: p.id, num: p.num, name: p.name }));
  }
  function confirmBox(text, yes) {
    S.overlayHome = true;
    const app = $('#app');
    const div = document.createElement('div');
    div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:50';
    div.innerHTML = '<div class="panel" style="padding:20px;max-width:460px;display:flex;flex-direction:column;gap:14px"><div style="font-size:16px">' + esc(text) + '</div><div class="row" style="justify-content:flex-end"><button class="btn ghost" data-x="no">Cancel</button><button class="btn warn" data-x="yes">Yes</button></div></div>';
    div.addEventListener('click', ev => { const b = ev.target.closest('[data-x]'); if (!b) return; div.remove(); if (b.dataset.x === 'yes') yes(); });
    app.appendChild(div);
  }

  /* ---------- our defenses: built-in four + the staff's own (e.g. 1-3-1) ---------- */
  function vDefs() {
    const our = ourTeam(), list = our.defs || (our.defs = []);
    const n = S.defsNew || (S.defsNew = { v: '', press: false, half: 'Man' });
    const halfOpts = ['Man', '23 zone'].concat(list.filter(x => !x.press && !x.hidden).map(x => x.v));
    const back = () => { S.defsNew = null; S.view = S.defsBack === 'live' && S.game ? 'live' : 'home'; render(); };
    const save = async msg => {
      await DB.put('teams', our);
      if (S.game && lvl(S.game) === S.level) { S.game.ours.defs = list.map(x => Object.assign({}, x)); await DB.put('games', S.game); }
      syncDefs(); if (S.game) S.d = E.replay(S.game, S.events); render(); if (msg) toast(msg);
    };
    const add = async () => {
      const v = (n.v || '').trim().replace(/→/g, '-');
      if (!v) { toast('Type a name first'); return; }
      if (E.BASE_OUR_D.concat(list.map(x => x.v)).some(x => x.toLowerCase() === v.toLowerCase())) { toast(v + ' is already on the list'); return; }
      list.push(n.press ? { v, press: true, half: n.half } : { v, press: false }); S.defsNew = { v: '', press: false, half: 'Man' };
      await save(v + ' added · it is on the live screen now');
    };
    const chip = (on, lab, fn) => '<button class="chipd" style="height:44px;font-size:15px;padding:0 16px;' + (on ? 'border:2px solid var(--ours);background:#3D2226;font-weight:800' : '') + '" ' + A(fn) + '>' + esc(lab) + '</button>';
    const row = (name, what, btns) => '<div class="listrow" style="min-height:52px"><b style="width:140px;font-size:17px">' + esc(name) + '</b><span class="muted" style="flex:1">' + esc(what) + '</span>' + (btns || '') + '</div>';
    return '<header class="panel bar hdr"><h1>' + esc(LEVEL_NAME[S.level]) + ' · our defenses</h1><span style="margin-left:auto" class="row"><button class="btn pri" ' + A(back) + '>Done</button></span></header>' +
      '<div class="scroll grid2" style="flex:1">' +
      '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:8px"><div class="lbl">On the live screen</div>' +
      row('Man', 'half court') + row('23 zone', 'half court') + row('22 press', 'press · broken or live ball → 23 Zone') + row('90 press', 'press · broken or live ball → Man') +
      list.map(x => row(x.v, (x.press ? 'press · broken or live ball → ' + x.half : 'half court') + (x.hidden ? ' · hidden' : ''),
        '<button class="btn sm" ' + A(() => { x.hidden = !x.hidden; save(x.v + (x.hidden ? ' hidden from the live screen' : ' back on the live screen')); }) + '>' + (x.hidden ? 'Show' : 'Hide') + '</button>')).join('') +
      '<span class="small muted">Hiding a defense takes it off the live screen only. Games where it was used keep it in their stats and reports.</span></div>' +
      '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:12px"><div class="lbl">Add a defense</div>' +
      '<label class="lbl">Name (as it should appear on the button)<input type="text" data-bind="defsNew.v" value="' + esc(n.v) + '" placeholder="1-3-1" maxlength="14" style="width:100%;margin-top:6px"></label>' +
      '<div class="lbl">Type</div><div class="row" style="gap:8px">' + chip(!n.press, 'Half court', () => { n.press = false; render(); }) + chip(n.press, 'Press (full / 3/4 court)', () => { n.press = true; render(); }) + '</div>' +
      (n.press ? '<div class="lbl">When it is broken, or after a live ball, it becomes</div><div class="row" style="gap:8px;flex-wrap:wrap">' + halfOpts.map(h => chip(n.half === h, h, () => { n.half = h; render(); })).join('') + '</div>' : '<span class="small muted">A half-court defense is tracked like Man or 23: possessions, points allowed, FG, turnovers, rebounding and second chances.</span>') +
      '<button class="btn pri" style="height:56px;font-size:17px" ' + A(add) + '>Add defense</button>' +
      '<span class="small muted">A press gets the Press broken button, faced / broken / turnover-before-half-court stats and its own "after the break" defense, the same as the 22.</span></div></div>';
  }

  /* ---------- team / roster editor ---------- */
  function vTeam() {
    const t = S.teamEdit;
    return '<header class="panel bar hdr"><h1>' + esc(t.ours ? LEVEL_NAME[S.level] + ' roster' : LEVEL_NAME[S.level] + ' opponent') + '</h1><span style="margin-left:auto" class="row"><button class="btn ghost" ' + A(() => { S.view = 'home'; render(); }) + '>Cancel</button><button class="btn pri" ' + A(saveTeam) + '>Save</button></span></header>' +
      '<div class="scroll grid2" style="flex:1">' +
      '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:12px"><label class="lbl">Team name<input type="text" data-bind="teamEdit.name" value="' + esc(t.name) + '" style="width:100%;margin-top:6px"></label>' +
      '<label class="lbl">Short name (on buttons)<input type="text" data-bind="teamEdit.short" value="' + esc(t.short) + '" maxlength="5" style="width:100%;margin-top:6px"></label>' +
      '<div class="lbl">Color</div><div class="row">' + (t.ours ? ['#FF8A8A', '#FF6F6F', '#F7A1A1'] : OPP_COLORS).map(c => '<button class="swatch' + (t.color === c ? ' on' : '') + '" style="background:' + c + '" aria-label="Color ' + c + '" ' + A(() => { t.color = c; render(); }) + '></button>').join('') + '</div></div>' +
      '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:10px"><div class="lbl">Roster · one player per line: number then name</div><textarea data-bind="teamEdit.text" rows="14" placeholder="3 Brooks&#10;11 Hale&#10;23 Price">' + esc(t.text) + '</textarea><div class="small muted">Opponent numbers only is fine: "1 4 10 21 33". Changes apply to new games; past games keep the roster they were played with.</div></div></div>';
  }
  async function saveTeam() {
    const t = S.teamEdit;
    const team = S.teams.find(x => x.id === t.id) || { id: t.id, ours: t.ours };
    team.name = (t.name || '').trim() || team.name || 'Team'; team.short = ((t.short || '').trim() || team.name.slice(0, 3)).toUpperCase(); team.color = t.color;
    team.roster = parseRoster(team.id, t.text || '', team.roster || []);
    await DB.put('teams', team); await loadAll(); S.view = 'home'; render(); toast('Saved');
  }

  /* ---------- game setup ---------- */
  function startSetup() {
    const our = ourTeam();
    if (our.roster.length < 5) { toast('Add at least 5 players to the ' + our.short + ' roster first'); return; }
    const opps = levelOpps();
    S.setup = { mode: S.level === 'jv' ? 'film' : 'live', date: localDate(), home: true, oppId: opps[0] ? opps[0].id : 'new', newName: '', newShort: '', newColor: '#4C9AFF', newText: '', startW: our.roster.slice(0, 5).map(p => p.id), startO: [] };
    S.view = 'setup'; render();
  }
  function vSetup() {
    const s = S.setup, our = ourTeam(), opps = levelOpps();
    const opp = opps.find(t => t.id === s.oppId);
    const oppRoster = opp ? opp.roster : parseRoster('new', s.newText || '', [], n => 'new-' + n);
    if (!opp) s.startO = s.startO.filter(id => oppRoster.find(p => p.id === id));
    const togs = (roster, key, color) => roster.map(p => { const on = s[key].includes(p.id); return '<button class="tog" style="' + (on ? 'border:2px solid ' + color + ';background:' + (key === 'startW' ? '#3D2226' : '#1D3350') : '') + '" ' + A(() => { const a = s[key]; const i = a.indexOf(p.id); if (i >= 0) a.splice(i, 1); else if (a.length < 5) a.push(p.id); render(); }) + '>' + esc(p.num) + '</button>'; }).join('');
    const oppColor = opp ? opp.color : s.newColor;
    const ready = s.startW.length === 5 && s.startO.length === 5;
    return '<header class="panel bar hdr"><h1>New ' + LEVEL_NAME[S.level] + ' game</h1><span class="small muted">WIAA rules · two ' + (LEVEL_SEC[S.level] / 60) + '-minute halves · 1-and-1 at 7, double bonus at 10</span><span style="margin-left:auto" class="row"><button class="btn ghost" ' + A(() => { S.view = 'home'; render(); }) + '>Cancel</button><button class="btn pri" ' + (ready ? '' : 'disabled ') + A(createGame) + '>Start game</button></span></header>' +
      '<div class="scroll grid2" style="flex:1">' +
      '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:12px">' +
      '<div class="row"><label class="lbl">Date<br><input type="date" data-bind="setup.date" value="' + esc(s.date) + '" style="margin-top:6px"></label><span style="flex:1"></span>' +
      '<button class="btn" style="' + (s.home ? 'border:2px solid var(--ours)' : '') + '" ' + A(() => { s.home = true; render(); }) + '>Home</button><button class="btn" style="' + (!s.home ? 'border:2px solid var(--ours)' : '') + '" ' + A(() => { s.home = false; render(); }) + '>Away</button></div>' +
      '<div class="row"><span class="lbl">Tracking</span><button class="btn" style="' + (s.mode === 'live' ? 'border:2px solid var(--ours)' : '') + '" ' + A(() => { s.mode = 'live'; render(); }) + '>Live from the bench</button><button class="btn" style="' + (s.mode === 'film' ? 'border:2px solid var(--ours)' : '') + '" ' + A(() => { s.mode = 'film'; render(); }) + '>From game film</button></div>' +
      '<div class="lbl">' + LEVEL_NAME[S.level] + ' opponent</div><div class="row">' + opps.map(t => '<button class="btn" style="' + (s.oppId === t.id ? 'border:2px solid ' + t.color : '') + '" ' + A(() => { s.oppId = t.id; s.startO = []; render(); }) + '>' + esc(t.name) + '</button>').join('') +
      '<button class="btn" style="' + (s.oppId === 'new' ? 'border:2px solid var(--ink)' : '') + '" ' + A(() => { s.oppId = 'new'; s.startO = []; render(); }) + '>+ New opponent</button></div>' +
      (s.oppId === 'new' ? '<div class="row"><input type="text" placeholder="Opponent name" data-bind="setup.newName" value="' + esc(s.newName) + '" style="flex:1"><input type="text" placeholder="Short" maxlength="5" data-bind="setup.newShort" value="' + esc(s.newShort) + '" style="width:100px"></div>' +
        '<div class="lbl">Their color</div><div class="row">' + OPP_COLORS.map(c => '<button class="swatch' + (s.newColor === c ? ' on' : '') + '" style="background:' + c + '" aria-label="Color ' + c + '" ' + A(() => { s.newColor = c; render(); }) + '></button>').join('') + '</div>' +
        '<div class="lbl">Their roster (numbers are enough)</div><textarea data-bind="setup.newText" rows="5" placeholder="1 4 10 21 33 2 14">' + esc(s.newText) + '</textarea><button class="btn sm" ' + A(() => render()) + '>Update starter buttons</button>' : '') +
      '</div>' +
      '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:12px">' +
      '<div class="lbl">' + esc(our.short) + ' starters (' + s.startW.length + '/5)</div><div class="row">' + togs(our.roster, 'startW', our.color) + '</div>' +
      '<div class="lbl">Opponent starters (' + s.startO.length + '/5)</div><div class="row">' + (oppRoster.length ? togs(oppRoster, 'startO', oppColor) : '<span class="muted small">Add their roster first</span>') + '</div>' +
      '<div class="small muted">Colors: ' + esc(our.short) + ' is light red; pick the opponent color at left (or edit it later from Home).</div></div></div>';
  }
  async function createGame() {
    const s = S.setup, our = ourTeam();
    if (s.oppId === 'new' && !s.newName.trim()) { toast('Enter the opponent name'); return; }
    let opp = S.teams.find(t => t.id === s.oppId);
    if (!opp) {
      const id = uid('t');
      const name = s.newName.trim();
      opp = { id, name, short: (s.newShort.trim() || name.slice(0, 3)).toUpperCase(), color: s.newColor, ours: false, level: S.level, roster: [] };
      opp.roster = parseRoster(id, s.newText || '');
      const map = {}; parseRoster('new', s.newText || '', [], n => 'new-' + n).forEach((p, i) => { map[p.id] = opp.roster[i].id; });
      s.startO = s.startO.map(x => map[x] || x);
      await DB.put('teams', opp);
    }
    const level = S.level;
    const g = { id: uid('g'), date: s.date, home: s.home, rules: 'WIAA', status: 'live', createdAt: Date.now(), level, season: seasonOf(s.date), mode: s.mode || 'live', periodSec: LEVEL_SEC[level],
      ours: { id: our.id, name: our.name, short: our.short, color: our.color, roster: our.roster.map(p => Object.assign({}, p)), defs: (our.defs || []).map(x => Object.assign({}, x)) },
      opp: { id: opp.id, name: opp.name, short: opp.short, color: opp.color, roster: opp.roster.map(p => Object.assign({}, p)) },
      starters: { w: s.startW.slice(), o: s.startO.slice() } };
    await DB.put('games', g); await loadAll(); openGame(g.id);
  }
  async function demoGame() {
    const w = { id: 'whs', name: 'WHS', short: 'WHS', color: '#FF8A8A', ours: true, level: 'varsity', roster: [['3', 'Brooks'], ['11', 'Hale'], ['23', 'Price'], ['32', 'Okafor'], ['44', 'Lindqvist'], ['5', 'Carter'], ['15', 'Reyes'], ['12', 'Novak'], ['20', 'Bauer']].map(([n, nm]) => ({ id: 'whs-' + n, num: n, name: nm })) };
    const o = { id: 'sample-eb', name: 'Eastbrook (sample)', short: 'EBE', color: '#4C9AFF', ours: false, roster: [['1', 'Daniels'], ['4', 'Wells'], ['10', 'Foster'], ['21', 'Mills'], ['33', 'Kowalski'], ['2', 'Grant'], ['14', 'Harmon']].map(([n, nm]) => ({ id: 'sample-eb-' + n, num: n, name: nm })) };
    const L = S.level; if (L === 'jv') { w.id = 'whs-jv'; w.name = 'WHS JV'; w.level = 'jv'; w.roster.forEach(p => { p.id = 'jv-' + p.id; }); o.id += '-jv'; o.roster.forEach(p => { p.id = 'jv-' + p.id; }); }
    o.level = L;
    const ourNow = ourTeam();
    if (ourNow.roster.length < 5) { w.defs = ourNow.defs || []; await DB.put('teams', w); }
    await DB.put('teams', o); await loadAll();
    const our = ourTeam();
    const g = { id: uid('g'), date: localDate(), home: true, rules: 'WIAA', status: 'live', createdAt: Date.now(), sample: true, level: S.level, season: seasonOf(localDate()), mode: 'live', periodSec: LEVEL_SEC[S.level],
      ours: { id: our.id, name: our.name, short: our.short, color: our.color, roster: our.roster.map(p => Object.assign({}, p)), defs: ((ourTeam() || {}).defs || []).map(x => Object.assign({}, x)) },
      opp: { id: o.id, name: o.name, short: o.short, color: o.color, roster: o.roster.map(p => Object.assign({}, p)) },
      starters: { w: our.roster.slice(0, 5).map(p => p.id), o: o.roster.slice(0, 5).map(p => p.id) } };
    await DB.put('games', g); await loadAll(); openGame(g.id);
  }

  /* ---------- season stats: every saved game of the selected team (Varsity or JV) in one season ---------- */
  const fmt = { p: v => (v == null ? '—' : (v * 100).toFixed(1)), n1: v => (v == null ? '—' : v.toFixed(1)), n2: v => (v == null ? '—' : v.toFixed(2)), sg: v => (v == null ? '—' : (v > 0 ? '+' : '') + (Math.round(v * 10) / 10)), r: (a, b) => (b ? (100 * a / b).toFixed(1) : '—') };
  function seasonsFor(level) { return Array.from(new Set(S.games.filter(g => lvl(g) === level && !g.sample).map(g => g.season))).sort().reverse(); }
  async function openSeason(season) {
    const list = seasonsFor(S.level);
    season = season || (S.seasonSel && list.includes(S.seasonSel) ? S.seasonSel : list[0]);
    S.view = 'season'; S.seasonSel = season; S.seasonTab = S.seasonTab || 'pergame'; S.seasonPlayer = null; S.seasonData = null;
    render();
    if (!season) return;
    const games = S.games.filter(g => lvl(g) === S.level && g.season === season && !g.sample);
    const pairs = [];
    for (const g of games) { const evs = await DB.eventsFor(g.id); pairs.push({ game: g, d: E.replay(g, evs) }); }
    S.seasonData = window.HLA.season(pairs); render();
  }
  function seasonCols(tab, r) {
    const pg = (k) => p => (p.gp ? p[k] / p.gp : null);
    const c = (h, f, show) => ({ h, f, show: show || (v => (v == null ? '—' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : v)) });
    const pct = (h, f) => c(h, f, fmt.p);
    const base = [c('GP', p => p.gp), c('MIN', pg('min'))];
    if (tab === 'pergame') return base.concat([c('PTS', pg('pts')), c('REB', pg('reb')), c('OREB', pg('oreb')), c('AST', pg('ast')), c('STL', pg('stl')), c('BLK', pg('blk')), c('TO', pg('to')), c('PF', pg('pf')), c('FD', pg('fd')), c('PRF', pg('prf')), c('+/-', p => p.pm, fmt.sg)]);
    if (tab === 'totals') return [c('GP', p => p.gp), c('MIN', p => p.min), c('PTS', p => p.pts), c('FG', p => p.fgm + '-' + p.fga), c('3PT', p => p.tpm + '-' + p.tpa), c('FT', p => p.ftm + '-' + p.fta), c('REB', p => p.reb), c('AST', p => p.ast), c('STL', p => p.stl), c('BLK', p => p.blk), c('TO', p => p.to), c('PF', p => p.pf), c('FD', p => p.fd), c('CHG', p => p.chg), c('+/-', p => p.pm, fmt.sg), c('PRF', p => p.prf)];
    if (tab === 'shooting') return base.concat([c('FG', p => p.fgm + '-' + p.fga), pct('FG%', p => (p.fga ? p.fgm / p.fga : null)), c('3PT', p => p.tpm + '-' + p.tpa), pct('3P%', p => (p.tpa ? p.tpm / p.tpa : null)), c('FT', p => p.ftm + '-' + p.fta), pct('FT%', p => (p.fta ? p.ftm / p.fta : null)), pct('eFG%', p => p.efg), pct('TS%', p => p.ts), pct('3PA rate', p => (p.fga ? p.tpa / p.fga : null)), c('FT rate', p => (p.fga ? p.fta / p.fga : null), fmt.n2), c('PPU', p => p.ppu, fmt.n2)]);
    if (tab === 'advanced') return base.concat([c('USG%', p => p.usg, fmt.n1), c('TS%', p => p.ts, fmt.p), c('AST%', p => p.astPct, fmt.n1), c('TOV%', p => p.tovPct, fmt.n1), c('ORB%', p => p.orbPct, fmt.n1), c('DRB%', p => p.drbPct, fmt.n1), c('On ORtg', p => p.onOrtg, fmt.n1), c('On DRtg', p => p.onDrtg, fmt.n1), c('On-Off', p => p.onOff, fmt.sg), c('APM', p => (r.apm ? p.apm : null), fmt.sg), c('GmSc /G', p => (p.gp ? p.log.reduce((a, x) => a + (x.gmsc || 0), 0) / p.gp : null), fmt.n1)]);
    return [];
  }
  function vSeason() {
    const r = S.seasonData, seasons = seasonsFor(S.level), our = ourTeam();
    const head = '<header class="panel bar hdr"><h1>' + LEVEL_NAME[S.level] + ' season</h1><span class="row" style="gap:6px">' + seasons.map(se => '<button class="btn sm" style="' + (se === S.seasonSel ? 'border:2px solid var(--ours)' : '') + '" ' + A(() => openSeason(se)) + '>' + esc(se) + '</button>').join('') + '</span>' +
      '<span style="margin-left:auto" class="row">' + (r ? '<button class="btn" ' + A(() => window.HLPDF.share(null, null, 'season', { r, level: S.level, season: S.seasonSel, team: our })) + '>Season PDF</button>' : '') + '<button class="btn pri" ' + A(() => { S.view = 'home'; render(); }) + '>Done</button></span></header>';
    if (!S.seasonSel) return head + '<div class="scroll" style="flex:1"><p class="muted">No ' + LEVEL_NAME[S.level] + ' games saved yet. Season stats build automatically from every saved game (sample games are left out).</p></div>';
    if (!r) return head + '<div class="scroll" style="flex:1"><p class="muted">Adding up ' + LEVEL_NAME[S.level] + ' games…</p></div>';
    if (S.seasonPlayer) return head + vSeasonPlayer(r);
    const T = r.teams.w, O = r.teams.o, G = r.nGames;
    const tile = (lab, v, sub) => '<div class="sntile" style="min-width:0"><div class="lbl">' + esc(lab) + '</div><div style="font-family:var(--num);font-size:26px;font-weight:800">' + v + '</div>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div>';
    const rec = r.record.w + '–' + r.record.l + (r.record.t ? '–' + r.record.t : '');
    const tiles = '<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:8px">' +
      tile('Record', rec, G + ' game' + (G > 1 ? 's' : '') + (r.record.inProgress ? ' · ' + r.record.inProgress + ' not ended' : '')) +
      tile('Points per game', (T.pts / G).toFixed(1) + ' <span class="muted" style="font-size:16px">/ ' + (O.pts / G).toFixed(1) + '</span>', 'us / opponents') +
      tile('Off / Def rating', fmt.n1(T.ortg) + ' <span class="muted" style="font-size:16px">/ ' + fmt.n1(T.drtg) + '</span>', 'net ' + fmt.sg(T.net) + ' per 100 poss') +
      tile('Pace', fmt.n1(r.pace), 'possessions per game') +
      tile('eFG%', fmt.p(T.efg) + ' <span class="muted" style="font-size:16px">/ ' + fmt.p(O.efg) + '</span>', 'TOV% ' + fmt.p(T.tovPct) + ' / ' + fmt.p(O.tovPct)) +
      tile('ORB%', fmt.p(T.orbPct) + ' <span class="muted" style="font-size:16px">/ ' + fmt.p(O.orbPct) + '</span>', 'us / opponents · DRB% ' + fmt.p(O.orbPct == null ? null : 1 - O.orbPct)) + '</div>';
    const tabs = [['pergame', 'Per game'], ['totals', 'Totals'], ['shooting', 'Shooting'], ['advanced', 'Advanced'], ['defense', 'Team defense'], ['offense', 'Their defense'], ['defplayers', 'Defense by player'], ['games', 'Game log']];
    const tabBar = '<div class="row" style="gap:6px">' + tabs.map(([k, l]) => '<button class="btn sm" style="' + (S.seasonTab === k ? 'border:2px solid var(--ours);background:#3D2226' : '') + '" ' + A(() => { S.seasonTab = k; S.seasonSort = null; render(); }) + '>' + l + '</button>').join('') + '<span class="small muted" style="margin-left:auto">Tap a player for his game-by-game log · tap a column to sort</span></div>';
    let table;
    if (S.seasonTab === 'defense') table = defTable(r.defense);
    else if (S.seasonTab === 'defplayers') table = playerDefTable(r.playerDef);
    else if (S.seasonTab === 'offense') table = defTable(r.offense, 'w');
    else if (S.seasonTab === 'games') {
      table = '<table class="box"><thead><tr><th>Date</th><th>Opponent</th><th></th><th>Result</th><th>Score</th><th>Poss</th><th>ORtg</th><th>DRtg</th><th>eFG%</th><th>TOV%</th><th>ORB%</th><th>FT rate</th><th></th></tr></thead><tbody>' +
        r.games.map(gm => '<tr><td>' + esc(gm.date) + '</td><td>' + esc(gm.opp) + '</td><td>' + (gm.home ? 'H' : 'A') + '</td><td style="font-weight:800;color:' + (gm.result === 'W' ? '#3DD6A0' : gm.result === 'L' ? '#FF7A7A' : 'var(--amber)') + '">' + gm.result + '</td><td>' + gm.w + '–' + gm.o + '</td><td>' + gm.poss + '</td><td>' + fmt.n1(gm.ortg) + '</td><td>' + fmt.n1(gm.drtg) + '</td><td>' + fmt.p(gm.efg) + '</td><td>' + fmt.p(gm.tovPct) + '</td><td>' + fmt.p(gm.orbPct) + '</td><td>' + fmt.n2(gm.ftr) + '</td><td><button class="btn sm" ' + A(() => openGame(gm.gameId)) + '>Open</button></td></tr>').join('') + '</tbody></table>';
    } else {
      const cols = seasonCols(S.seasonTab, r);
      let rows = r.players.w.filter(p => p.gp).slice();
      if (S.seasonSort != null) { const f = cols[S.seasonSort].f; const num = v => (v == null ? -1e9 : typeof v === 'number' ? v : parseFloat(v) || 0); rows.sort((a, b) => num(f(b)) - num(f(a))); }
      table = '<table class="box"><thead><tr><th>#</th><th>Player</th>' + cols.map((c, i) => '<th ' + A(() => { S.seasonSort = i; render(); }) + ' style="cursor:pointer;' + (S.seasonSort === i ? 'color:var(--ours)' : '') + '">' + c.h + (S.seasonSort === i ? ' ▼' : '') + '</th>').join('') + '</tr></thead><tbody>' +
        rows.map(p => '<tr ' + A(() => { S.seasonPlayer = p.id; render(); }) + ' style="cursor:pointer"><td>' + esc(p.num) + '</td><td style="font-weight:700">' + esc(p.name || '') + '</td>' + cols.map(c => '<td>' + c.show(c.f(p)) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    }
    const note = S.seasonTab === 'advanced' ? '<p class="small muted" style="margin:4px 0 0">— = not enough data yet (same minimums as the game report). APM ' + (r.apm ? 'uses ' + r.apm.poss + ' possessions across the season' : 'appears once the season has 100+ possessions') + '. Every number is recalculated from the saved games, so edits to any game show up here.</p>' : '';
    return head + '<div class="scroll" style="flex:1;display:flex;flex-direction:column;gap:10px">' + tiles + tabBar + table + note + '</div>';
  }
  /* each WHS player, one line per defense he played: what the opponent did while he was on the floor, plus his own defensive plays */
  function playerDefTable(rows) {
    if (!rows || !rows.length) return '<p class="muted">No opponent possessions yet.</p>';
    const pc = v => (v == null ? '—' : (100 * v).toFixed(0) + '%'), n1 = v => (v == null ? '—' : v.toFixed(1));
    return '<table class="box"><thead><tr><th>#</th><th>Player</th><th>Defense</th><th>Poss</th><th>Pts allowed</th><th>DRtg</th><th>Opp FG</th><th>Opp 3PT</th><th>DRB%</th><th>TO forced</th><th>2nd-ch pts</th><th>STL</th><th>BLK</th><th>CHG</th><th>PF</th></tr></thead><tbody>' +
      rows.map(p => p.phases.map((z, i) => '<tr' + (i === 0 ? ' style="border-top:2px solid var(--line)"' : '') + '><td>' + (i ? '' : esc(p.num)) + '</td><td style="font-weight:700">' + (i ? '' : esc(p.name || '')) + '</td><td>' + esc(z.label) + '</td><td>' + z.poss + '</td><td>' + z.pts + '</td><td style="' + (z.poss < 10 ? 'color:var(--ink2)' : '') + '">' + n1(z.drtg) + '</td><td>' + z.fgm + '-' + z.fga + ' (' + pc(z.fgPct) + ')</td><td>' + z.tpm + '-' + z.tpa + '</td><td>' + pc(z.drbPct) + '</td><td>' + z.to + '</td><td>' + z.sc + '</td><td>' + z.stl + '</td><td>' + z.blk + '</td><td>' + z.chg + '</td><td>' + z.pf + '</td></tr>').join('')).join('') +
      '</tbody></table><p class="small muted">On-floor numbers: everything the opponent did on possessions he was on the floor for, split by our defense. STL, BLK, CHG and PF are his own. DRtg = opponent points per 100 possessions; gray when under 10 possessions. Individual matchups (who guarded whom) are not tracked.</p>';
  }
  function vSeasonPlayer(r) {
    const p = r.players.w.find(x => x.id === S.seasonPlayer); if (!p) { S.seasonPlayer = null; return ''; }
    const g = p.gp || 1, kv = (lab, v) => '<div class="sntile"><div class="lbl">' + lab + '</div><div style="font-family:var(--num);font-size:24px;font-weight:800">' + v + '</div></div>';
    const line = '<div style="display:grid;grid-template-columns:repeat(8,1fr);gap:8px">' + kv('Games', p.gp) + kv('Min / game', (p.min / g).toFixed(1)) + kv('Pts / game', (p.pts / g).toFixed(1)) + kv('Reb / game', (p.reb / g).toFixed(1)) + kv('Ast / game', (p.ast / g).toFixed(1)) + kv('TS%', fmt.p(p.ts)) + kv('Usage', fmt.n1(p.usg)) + kv('PRF / game', (p.prf / g).toFixed(1)) +
      kv('FG', p.fgm + '-' + p.fga) + kv('3PT', p.tpm + '-' + p.tpa) + kv('FT', p.ftm + '-' + p.fta) + kv('+/-', fmt.sg(p.pm)) + kv('On-Off', fmt.sg(p.onOff)) + kv('APM', r.apm ? fmt.sg(p.apm) : '—') + kv('DRB%', fmt.n1(p.drbPct)) + kv('Pts responsible', p.prf) + '</div>';
    const log = '<table class="box"><thead><tr><th>Date</th><th>Opp</th><th>MIN</th><th>PTS</th><th>FG</th><th>3PT</th><th>FT</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TO</th><th>PF</th><th>+/-</th><th>PRF</th><th>GmSc</th></tr></thead><tbody>' +
      p.log.map(x => '<tr><td>' + esc(x.date) + '</td><td>' + (x.home ? 'vs ' : '@ ') + esc(x.opp) + '</td><td>' + x.min.toFixed(0) + '</td><td>' + x.pts + '</td><td>' + x.fgm + '-' + x.fga + '</td><td>' + x.tpm + '-' + x.tpa + '</td><td>' + x.ftm + '-' + x.fta + '</td><td>' + x.reb + '</td><td>' + x.ast + '</td><td>' + x.stl + '</td><td>' + x.blk + '</td><td>' + x.to + '</td><td>' + x.pf + '</td><td>' + fmt.sg(x.pm) + '</td><td>' + (x.prf == null ? '—' : x.prf) + '</td><td>' + (x.gmsc == null ? '—' : x.gmsc.toFixed(1)) + '</td></tr>').join('') + '</tbody></table>';
    return '<div class="scroll" style="flex:1;display:flex;flex-direction:column;gap:10px"><div class="row"><h1 style="margin:0">#' + esc(p.num) + ' ' + esc(p.name || '') + '</h1><span class="muted">' + LEVEL_NAME[S.level] + ' · ' + esc(S.seasonSel) + '</span><button class="btn" style="margin-left:auto" ' + A(() => { S.seasonPlayer = null; render(); }) + '>← All players</button></div>' + line + '<h2 style="margin:6px 0 0">Game by game</h2>' + log + '</div>';
  }

  /* ---------- backup ---------- */
  function vBackup() {
    return '<header class="panel bar hdr"><h1>Backup &amp; restore</h1><span style="margin-left:auto"><button class="btn" ' + A(() => { S.view = 'home'; render(); }) + '>Done</button></span></header>' +
      '<div class="scroll grid2" style="flex:1"><div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:12px"><h2>Save a backup file</h2><p class="muted" style="margin:0">One file with every roster, game and play. Save it to "On My iPad" in Files, or to a USB-C drive. It never leaves the iPad unless you send it.</p><button class="btn pri" ' + A(exportBackup) + '>Save backup file</button>' +
      '<p class="small muted" style="margin:0">The app also keeps its own copies at every halftime and final (last 10).</p><div id="snaps"></div></div>' +
      '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:12px"><h2>Restore</h2><p class="muted" style="margin:0">Pick a backup file. Games already on this iPad are kept; matching ones are replaced by the file\'s copy.</p><label class="btn" style="display:flex;align-items:center;justify-content:center">Choose backup file<input type="file" accept=".json,application/json" id="restoreFile" hidden></label></div></div>';
  }
  async function exportBackup() {
    const data = await DB.exportAll();
    const name = 'hoopslab-backup-' + localDate() + '.json';
    window.HLPDF.shareFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), name);
  }
  document.addEventListener('change', async e => {
    if (e.target.id === 'restoreFile' && e.target.files[0]) {
      try { const data = JSON.parse(await e.target.files[0].text()); await DB.importAll(data, false); await loadAll(); toast('Backup restored'); S.view = 'home'; render(); }
      catch (err) { toast('Could not read that file: ' + err.message, 3500); }
    }
  });

  /* ---------- live tracker ---------- */
  function tapCourt(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(-25, Math.min(25, -25.5 + (e.clientX - r.left) / r.width * 51));
    const y = Math.max(0, Math.min(47, -0.5 + (e.clientY - r.top) / r.height * 48));
    if (['idle', 'pop', 'tip', 'defMenu'].includes(S.mode)) go('pop', { spot: { x, y } });
  }
  function shoot(pid) {
    const p = S.pend, three = p.quick ? p.quick === 3 : E.isThree(p.spot.x, p.spot.y);
    const ev = { k: 'shot', pid, x: p.spot ? +p.spot.x.toFixed(2) : null, y: p.spot ? +p.spot.y.toFixed(2) : null, three, made: !!p.make, blocked: !!p.blocked, play: p.play || null };
    add(ev, p.make ? { mode: 'assist', pend: { shooter: pid } } : p.blocked ? { mode: 'blkWho', pend: { shooter: pid } } : REB());
  }
  function pickPlayer(id) {
    const d = S.d, p = P(id), m = S.mode, pend = S.pend;
    if (m === 'idle' || m === 'defMenu') { if (p.t === 'w' && DET()) go('defMenu', { pid: id }); return; }
    if (m === 'shooter') { if (p.t === d.poss) shoot(id); return; }
    if (m === 'assist') {
      const sh = P(pend.shooter); if (p.t !== sh.t || id === pend.shooter) return;
      add({ k: 'ast', pid: id }); return;
    }
    if (m === 'blkWho') { if (p.t !== d.poss) add({ k: 'blk', pid: id }, REB()); return; }
    if (m === 'rebWho') { const oppO = p.t === 'o' && d.poss === 'o'; add({ k: 'reb', pid: id, team: p.t }, oppO && DET() ? { mode: 'boxout', pend: {} } : null); return; }
    if (m === 'boxout') { if (p.t === 'w') add({ k: 'boxout', pid: id }); return; }
    if (m === 'ftWho') { if (pend.fouledTeam && p.t !== pend.fouledTeam) return; prepFT(id); return; }
    if (m === 'toWho') { if (p.t === d.poss) go('toType', { pid: id }); return; }
    if (m === 'toStealer') { if (p.t !== d.poss) add({ k: 'to', pid: pend.pid, ty: pend.ty, stealer: id }); return; }
    if (m === 'fdWho') { if (p.t === pend.victims) add({ k: 'fdrawn', pid: id }); return; }
    if (m === 'chargeBy') { if (p.t === pend.victims) add({ k: 'charge', pid: id }); return; }
    if (m === 'foulWho') { go('foulType', { pid: id, team: p.t, gt: pend.gt }); return; }
  }
  function prepFT(id) {
    const pend = S.pend, ls = S.d.lastShot;
    if (pend.shooting && pend.expected >= 2 && ls && !ls.made && ls.open && ls.pid === id) { go('ftShots', Object.assign({}, pend, { shooter: id, seq: [], erase: true, expected: ls.three ? 3 : 2 })); return; }
    go('ftShots', Object.assign({}, pend, { shooter: id, seq: [] }));
  }
  function finishFT(seq) {
    const pend = S.pend, sh = P(pend.shooter);
    const made = seq.reduce((a, b) => a + b, 0), lastMiss = seq[seq.length - 1] === 0;
    const next = lastMiss && !pend.tech ? REB() : null;
    const evs = [{ k: 'ft', pid: sh.id, fts: seq, label: pend.label || '', tech: !!pend.tech, erase: !!pend.erase, andOne: pend.expected === 1 && pend.shooting }];
    add(evs, next);
  }
  function recordFoul(ty) {
    const pend = S.pend, d = S.d;
    const next = E.foulNext(d, pend.team, ty);
    const ev = { k: 'foul', pid: pend.pid || null, team: pend.team, ty, gt: gtOf('gt') };
    let nx = null;
    const a1 = ty === 'Shooting' ? andOneShot(pend.team) : null;
    if (a1) nx = { mode: 'ftShots', pend: { fouledTeam: E.other(pend.team), expected: 1, shooting: true, label: 'and-one', shooter: a1.pid, seq: [], auto: true } };
    else if (!next && ['Common', 'Loose ball'].includes(ty) && pend.team !== d.poss) nx = { mode: 'fdWho', pend: { victims: E.other(pend.team) } }; // who drew it (no free throws)
    else if (next) {
      if (next.mode === 'chargeBy') nx = pend.pid ? { mode: 'chargeBy', pend: { victims: next.victims } } : null;
      else nx = { mode: next.mode, pend: next };
    }
    add(ev, nx, foulCard(pend.pid, pend.team, ty, false));
  }
  /* and-one: a shooting foul right after a made basket by the other team gives the scorer one free throw */
  function andOneShot(foulerTeam) {
    for (let i = S.events.length - 1; i >= 0; i--) {
      const e = S.events[i];
      if (['ast', 'sast', 'sub', 'ourD', 'theirD', 'pbrk'].includes(e.k)) continue;
      if (e.k === 'shot' && e.made && P(e.pid) && P(e.pid).t !== foulerTeam) return e;
      return null;
    }
    return null;
  }
  /* big result card after a foul: who, which foul, how many, bonus state. Never blocks; has Undo. */
  function foulCard(pid, team, ty, bench) {
    return d => {
      const p = pid && d.players[pid], tf = d.tf[team], opp = E.other(team), R = d.rules;
      const bon = tf >= R.bonus2 ? tn(opp) + ' in double bonus' : tf >= R.bonus1 ? tn(opp) + ' shooting 1-and-1' : (R.bonus1 - tf) + ' more to bonus';
      let level = 'ok', extra = '';
      if (p && p.pf >= R.foulOut) { level = 'out'; extra = 'FOULED OUT'; }
      else if (p && (p.pf >= R.trouble || (d.half === 1 && p.pf >= R.troubleFirst))) { level = 'warn'; extra = 'FOUL TROUBLE'; }
      return { team, title: (p ? tag(p) : tn(team) + (bench ? ' bench / coach' : ' · player unknown')) + ' — ' + (bench ? 'Technical' : ty), big: p ? ord(p.pf) + ' foul' : '', sub: tn(team) + ' team fouls: ' + tf + ' · ' + bon, extra, level };
    };
  }
  /* BLOB / FB: tag the possession (tapped right after a make, it tags the possession that just scored) */
  function playTypeBtns() {
    const d = S.d, justScored = S.mode === 'assist' && d.lastShot && d.lastShot.made && d.possList.length;
    const cur = justScored ? d.possList[d.possList.length - 1].play : d.cur.play, team = justScored ? d.possList[d.possList.length - 1].team : d.poss;
    return '<span class="lbl" style="margin-left:6px">Play</span><span class="row" style="gap:4px">' + E.PLAY_TYPES.map(v => '<button class="chipd" style="min-width:50px;' + (E.normPlay(cur) === v ? 'border:2px solid var(--amber);background:#3A3220;font-weight:900;color:var(--ink)' : '') + '" ' +
      A(() => add({ k: 'ptype', v: E.normPlay(cur) === v ? null : v, prev: !!justScored }, { mode: S.mode, pend: S.pend })) + ' aria-label="' + (v === 'FB' ? 'Fast break' : 'Baseline out of bounds') + ' for the ' + esc(tn(team)) + ' possession">' + v + '</button>').join('') + '</span>';
  }
  function playChips(pend) {
    return '<div class="row" style="flex-wrap:nowrap;gap:6px">' + E.PLAY_TYPES.map(c => '<button class="btn sm" style="flex:1;' + (pend.play === c ? 'border:2px solid var(--amber);background:#3A3220;color:var(--ink)' : 'background:transparent') + '" ' + A(() => { pend.play = pend.play === c ? null : c; render(); }) + '>' + c + '</button>').join('') + '</div>';
  }
  function vLive() {
    const d = S.d, g = S.game, m = S.mode, pend = S.pend;
    const activeTeams = { shooter: [d.poss], assist: pend.shooter ? [P(pend.shooter).t] : null, blkWho: [E.other(d.poss)], rebWho: ['w', 'o'], boxout: ['w'], ftWho: pend.fouledTeam ? [pend.fouledTeam] : ['w', 'o'], toWho: [d.poss], toStealer: [E.other(d.poss)], chargeBy: [pend.victims], foulWho: ['w', 'o'], fdWho: pend.victims ? [pend.victims] : null }[m];
    const chips = t => d.on[t].map(id => {
      const p = P(id), live = activeTeams ? activeTeams.includes(t) : true;
      const last = p.recent.slice(-4), mk = last.reduce((a, b) => a + b, 0);
      const trouble = p.pf >= d.rules.trouble || (d.half === 1 && p.pf >= d.rules.troubleFirst);
      let badge = '', bc = 'var(--ink2)';
      if (p.pf >= d.rules.foulOut) { badge = 'FOULED OUT'; bc = 'var(--amber)'; }
      else if (trouble) { badge = p.pf + ' PF · foul trouble'; bc = 'var(--amber)'; }
      else if (last.length >= 3 && mk >= 3) { badge = '▲ HOT ' + mk + ' of last ' + last.length; bc = col(t); }
      else if (last.length >= 4 && mk === 0) badge = '▼ 0 of last 4';
      const sel = m === 'defMenu' && pend.pid === id;
      const hl = sel || (activeTeams && live);
      const border = hl ? '3px solid ' + col(t) : trouble ? '2px solid var(--amber)' : '1px solid var(--line)';
      return '<button class="pchip" style="border:' + border + ';background:' + (hl ? tint(t) : 'var(--s1)') + ';opacity:' + (activeTeams && !live ? .35 : 1) + '" ' + A(() => pickPlayer(id)) + '><span class="n">' + esc(p.num) + '</span><span style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="nm">' + esc(p.name || ('#' + p.num)) + '</span><span class="ln">' + p.pts + ' pts · ' + p.reb + ' reb · ' + p.pf + ' PF</span><span class="bd" style="color:' + bc + '">' + esc(badge) + '</span></span></button>';
    }).join('');
    // court markers
    const showT = ['rebWho', 'blkWho'].includes(m) && d.shots.length ? d.shots[d.shots.length - 1].t : d.poss;
    const pos = (x, y) => 'left:' + ((x + 25.5) / 51 * 100).toFixed(2) + '%;top:' + ((y + 0.5) / 48 * 100).toFixed(2) + '%;';
    let marks = d.shots.filter(s => s.t === showT && s.half === d.half && s.x != null).map(s => s.made ? '<span class="mk" style="' + pos(s.x, s.y) + 'width:14px;height:14px;border-radius:50%;background:' + col(s.t) + '"></span>' : '<span class="mk" style="' + pos(s.x, s.y) + 'color:' + col(s.t) + ';font-size:17px;font-weight:900;line-height:1">✕</span>').join('');
    const sp = pend.spot;
    if (sp && m === 'pop') marks += '<span class="mk" style="' + pos(sp.x, sp.y) + 'width:28px;height:28px;border-radius:50%;border:3px solid #fff"></span>';
    let pop = '';
    if (m === 'pop') {
      const px = (pend.spot.x + 25.5) / 51, py = (pend.spot.y + 0.5) / 48;
      const st = 'left:clamp(6px, calc(' + (px * 100).toFixed(1) + '% - 145px), calc(100% - 296px));' + (py > 0.5 ? 'bottom:calc(' + ((1 - py) * 100).toFixed(1) + '% + 24px);' : 'top:calc(' + (py * 100).toFixed(1) + '% + 24px);');
      const three = E.isThree(pend.spot.x, pend.spot.y);
      pop = '<div class="pop" style="' + st + '"><span class="small muted">' + esc(tn(d.poss)) + ' shot · ' + esc(E.zoneName(pend.spot.x, pend.spot.y)) + ' · ' + (three ? '3PT' : '2PT') + '</span>' +
        (DET() ? playChips(pend) : '') +
        '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><button class="bigb" style="border:none;background:' + col(d.poss) + ';color:#0E141B" ' + A(() => go('shooter', Object.assign({}, pend, { make: true }))) + '>Make</button><button class="bigb" ' + A(() => go('shooter', Object.assign({}, pend, { make: false }))) + '>Miss</button><button class="bigb" style="font-size:15px" ' + A(() => go('shooter', Object.assign({}, pend, { make: false, blocked: true }))) + '>Blocked</button></div>' +
        '<button class="btn sm ghost" ' + A(() => go('idle')) + '>Cancel</button></div>';
    }
    if (m === 'quick') pop = '<div class="pop" style="left:50%;top:50%;transform:translate(-50%,-50%);width:320px"><span class="small muted">' + esc(tn(d.poss)) + ' shot without a spot</span>' + (DET() ? playChips(pend) : '') + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
      [[2, true], [3, true], [2, false], [3, false]].map(([v, mk]) => '<button class="bigb" style="' + (mk ? 'border:none;background:' + col(d.poss) + ';color:#0E141B' : '') + '" ' + A(() => go('shooter', { quick: v, make: mk, play: pend.play })) + '>' + v + 'PT ' + (mk ? 'make' : 'miss') + '</button>').join('') + '</div><button class="btn sm ghost" ' + A(() => go('idle')) + '>Cancel</button></div>';
    // defense menu
    let defMenu = '';
    if (m === 'defMenu') {
      const dp = P(pend.pid);
      const rec = (k, r) => () => add(r ? { k, pid: dp.id, r } : { k, pid: dp.id });
      const grid = (list, k) => '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">' + list.map(([lab, r]) => '<button class="mbtn" style="border:1px solid ' + (r === 'good' || r === 'fpu' ? col('w') : 'var(--amber)') + '" ' + A(rec(k, r)) + '>' + lab + '</button>').join('') + '</div>';
      defMenu = '<div class="defmenu" style="border:2px solid ' + col('w') + '"><span style="font-weight:800;font-size:16px">' + esc(tag(dp)) + ' · defense (' + esc(d.ourD) + ')</span><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px"><button class="mbtn" style="border:2px solid ' + col('w') + ';background:#3D2226" ' + A(rec('defl')) + '>Deflection</button><button class="mbtn" style="border:2px solid ' + col('w') + ';background:#3D2226" ' + A(rec('lb')) + '>Loose ball</button></div><span class="lbl">On-ball</span>' + grid(E.OB_RESULTS, 'ob') + '<button class="btn sm ghost" ' + A(() => go('idle')) + '>Cancel</button></div>';
    }
    const banners = { tip: 'Opening tip: who won it?', shooter: 'Tap the ' + tn(d.poss) + ' shooter', assist: 'Assist? Tap the passer, or None', blkWho: 'Who blocked it?', rebWho: 'Who got the rebound?', boxout: 'Missed box-out? (optional)', ftCount: '', ftWho: pend.fouledTeam ? 'Who was fouled? (' + tn(pend.fouledTeam) + ' shoots)' : 'Who is shooting?', toWho: 'Who turned it over? (' + tn(d.poss) + ')', toType: 'Turnover type', toStealer: 'Who caused it? (' + tn(E.other(d.poss)) + ')', chargeBy: 'Charge taken by? (optional)', fdWho: 'Who was fouled? (foul drawn · optional)' };
    const banner = banners[m] ? '<div class="banner"><span>' + esc(banners[m]) + '</span>' + (m !== 'tip' ? '<button style="border:none;background:#0E141B;color:#fff" ' + A(() => go('idle')) + '>' + (['assist', 'boxout', 'chargeBy', 'fdWho'].includes(m) ? 'Skip' : 'Cancel') + '</button>' : '') + '</div>' : '';
    // strip
    let strip = '';
    if (m === 'assist') {
      strip = '<b>Assist</b><span class="muted">tap the passer at the side ·</span>' + sb('None', () => go('idle'));
    }
    else if (m === 'blkWho') strip = '<b>Block</b>' + sb('Unknown', () => go(REB().mode, {}));
    else if (m === 'rebWho') strip = '<b>Team rebound</b>' + sb(tn('w') + ' team', () => add({ k: 'reb', pid: null, team: 'w' }), col('w')) + sb(tn('o') + ' team', () => add({ k: 'reb', pid: null, team: 'o' }, d.poss === 'o' && DET() ? { mode: 'boxout', pend: {} } : null), col('o')) + '<span class="muted">or tap a player</span>';
    else if (m === 'boxout') strip = '<b>Missed box-out by</b><span class="muted">tap the ' + esc(tn('w')) + ' player, or</span>' + sb('No one', () => go('idle'));
    else if (m === 'ftCount') {
      const ft = n => () => { const np = { fouledTeam: pend.fouledTeam, expected: n, shooting: true, label: n === 1 ? 'and-one' : n + ' shots' }; go('ftWho', np); };
      void ft; strip = '<b>Free throws</b><span class="muted">pick the number on the court</span>';
    } else if (m === 'ftShots') {
      const sh = P(pend.shooter), seq = pend.seq, exp = pend.expected;
      const addv = v => () => { const ns = seq.concat([v]); if ((pend.oneAndOne && ns.length === 1 && v === 0) || ns.length >= exp) finishFT(ns); else go('ftShots', Object.assign({}, pend, { seq: ns })); };
      void addv; strip = '<b>' + esc(tag(sh)) + ' at the line</b><span class="muted">enter each free throw on the court · Sub keeps this sequence</span>';
    } else if (m === 'toType') strip = '<b>Turnover #' + esc(P(pend.pid).num) + '</b>' + E.TO_TYPES.map(([ty, kind]) => sb(ty, () => {
      if (kind === 'steal' || kind === 'pass') go('toStealer', { pid: pend.pid, ty, kind });
      else if (kind === 'off') go('foulType', { pid: pend.pid, team: P(pend.pid).t, fromTO: true });
      else add({ k: 'to', pid: pend.pid, ty, stealer: null });
    }, kind === 'steal' || kind === 'pass' ? col(E.other(d.poss)) : null)).join('') + sb('Cancel', () => go('idle'));
    else if (m === 'toStealer') strip = '<b>' + esc(pend.ty) + ' · caused by</b>' + (pend.kind === 'pass' ? sb('No steal · out of bounds', () => add({ k: 'to', pid: pend.pid, ty: pend.ty + ', out of bounds', stealer: null })) : '') + sb('Team / unsure', () => add({ k: 'to', pid: pend.pid, ty: pend.ty, stealer: 'team' })) + sb('Cancel', () => go('idle'));
    else if (m === 'chargeBy') strip = '<b>Charge taken by</b><span class="muted">tap the defender, or</span>' + sb('Skip', () => go('idle'));
    else if (m === 'tip') strip = '<b>Opening tip won by</b>' + sb(g.ours.short, () => add({ k: 'tip', team: 'w' }), col('w')) + sb(g.opp.short, () => add({ k: 'tip', team: 'o' }), col('o')) + '<span class="muted">sets the possession arrow</span>';
    else strip = '<b style="color:var(--ink)">Last:</b>' + d.log.slice(-4).reverse().map(l => '<span class="ev">' + esc(l.text) + '</span>').join('') + (d.log.length ? '' : '<span>Nothing logged yet</span>');
    // large center panels: foul (who / type) and timeout
    let cpanel = '';
    const bigb = (label, fn, color, sub) => '<button class="cpb" style="border-color:' + (color || 'var(--line2)') + '" ' + A(fn) + '>' + esc(label) + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</button>';
    const cancelB = '<button class="btn ghost" style="height:48px" ' + A(() => go('idle')) + '>Cancel</button>';
    if (m === 'foulWho') {
      const benchT = t => () => add({ k: 'foul', pid: null, team: t, ty: 'Technical', bench: true, gt: gtOf('gt') }, { mode: 'ftWho', pend: { fouledTeam: E.other(t), expected: 2, tech: true, label: 'technical' } }, foulCard(null, t, 'Technical', true));
      cpanel = '<div class="cpanel"><div class="cph">Foul · <span style="color:var(--ink)">tap the player who fouled</span></div>' + timeField('gt') +
        '<div class="cpgrid">' + bigb(tn('w') + ' bench / coach T', benchT('w'), col('w')) + bigb(tn('o') + ' bench / coach T', benchT('o'), col('o')) + bigb(tn('w') + ' · player unknown', () => go('foulType', { team: 'w', gt: pend.gt }), col('w')) + bigb(tn('o') + ' · player unknown', () => go('foulType', { team: 'o', gt: pend.gt }), col('o')) + '</div>' + cancelB + '</div>';
    } else if (m === 'foulType') {
      const types = pend.fromTO ? ['Offensive / charge'] : E.FOUL_TYPES;
      const tfNow = d.tf[pend.team] + 1, fp = pend.pid && P(pend.pid);
      const note = pend.team !== d.poss ? (tfNow >= d.rules.bonus2 ? 'A common foul now = double bonus' : tfNow >= d.rules.bonus1 ? 'A common foul now = 1-and-1' : 'Team foul ' + tfNow + ' · ' + (d.rules.bonus1 - tfNow) + ' more to bonus') : 'Team foul ' + tfNow;
      cpanel = '<div class="cpanel" style="border-color:' + col(pend.team) + '"><div class="cph"><span style="font-size:24px;color:var(--ink)">' + (fp ? esc(tag(fp)) : esc(tn(pend.team)) + ' · player unknown') + '</span>' + (fp ? ' <span style="color:' + (fp.pf + 1 >= d.rules.trouble ? 'var(--amber)' : 'var(--ink2)') + '">→ ' + ord(fp.pf + 1) + ' foul</span>' : '') + '</div>' + timeField('gt') +
        '<div class="cpgrid">' + types.map(ty => bigb(ty, () => recordFoul(ty), col(pend.team))).join('') + '</div><div class="small muted">' + esc(note) + '</div>' + cancelB + '</div>';
    } else if (m === 'timeout') {
      const tt = (t, i, label) => bigb(tn(t) + ' · ' + label, () => { if (d.tos[t][i] <= 0) { toast('No ' + label.toLowerCase() + ' timeouts left'); return; } const gt = gtOf('gt'); add({ k: 'timeout', team: t, kind: i, gt }).then(() => { const ev = S.events[S.events.length - 1]; if (ev && ev.k === 'timeout' && !S.insert) { S.overlay = 'tosnap'; S.snapId = ev.id; render(); } else if (S.held) restoreHeld(); }); }, col(t), d.tos[t][i] + ' left');
      const held = S.held && S.held.mode !== 'timeout' ? S.held : null;
      cpanel = '<div class="cpanel"><div class="cph">Timeout · <span style="color:var(--ink)">who called it?</span></div>' + timeField('gt') + '<div class="cpgrid">' + tt('w', 0, 'Full') + tt('o', 0, 'Full') + tt('w', 1, '30-second') + tt('o', 1, '30-second') + '</div>' + (held ? '<div class="small muted">' + esc(heldNote(held)) + ' will be waiting when the timeout ends</div>' : '') + '<button class="btn ghost" style="height:48px" ' + A(restoreHeld) + '>Cancel</button></div>';
    }
    // free throws: count, then one Made / Missed pair per shot; Sub and Change shooter never lose the sequence
    if (m === 'ftCount') {
      const ft = n => () => { const np = { fouledTeam: pend.fouledTeam, expected: n, shooting: true, label: n === 1 ? 'and-one' : n + ' shots' }; go('ftWho', np); };
      cpanel = '<div class="cpanel" style="border-color:' + col(pend.fouledTeam) + '"><div class="cph">Shooting foul · <span style="color:var(--ink)">' + esc(tn(pend.fouledTeam)) + ' shoots how many?</span></div><div class="cpgrid" style="grid-template-columns:1fr 1fr 1fr">' +
        bigb('2 shots', ft(2), col(pend.fouledTeam), 'missed 2') + bigb('3 shots', ft(3), col(pend.fouledTeam), 'missed 3') + bigb('And-one', ft(1), col(pend.fouledTeam), '1 shot') + '</div>' + cancelB + '</div>';
    } else if (m === 'ftShots') {
      const sh = P(pend.shooter), exp = pend.expected, seq = pend.seq || [], n = pend.oneAndOne ? 2 : exp;
      const setv = (i, v) => () => {
        const ns = seq.slice(); ns[i] = v; if (pend.oneAndOne && i === 0) ns.length = 1;
        if (pend.oneAndOne) { if (ns[0] === 0) return finishFT([0]); if (ns[0] === 1 && ns[1] != null) return finishFT([1, ns[1]]); }
        else if (ns.length >= exp && ns.every(x => x != null)) return finishFT(ns.slice(0, exp));
        go('ftShots', Object.assign({}, pend, { seq: ns }));
      };
      const rows = Array.from({ length: n }, (_, i) => {
        const off = pend.oneAndOne && i === 1 && seq[0] !== 1, v = seq[i];
        return '<div class="ftrow" style="opacity:' + (off ? 0.35 : 1) + '"><span class="lbl" style="min-width:64px">FT ' + (i + 1) + (pend.oneAndOne && i === 1 ? ' (bonus)' : '') + '</span>' +
          '<button class="cpb" style="flex:1;min-height:58px;' + (v === 1 ? 'background:' + col(sh.t) + ';color:#0E141B;border-color:' + col(sh.t) : 'border-color:' + col(sh.t)) + '" ' + (off ? 'disabled ' : '') + A(setv(i, 1)) + '>Made</button>' +
          '<button class="cpb" style="flex:1;min-height:58px;' + (v === 0 ? 'background:var(--line2);border-color:var(--ink2)' : '') + '" ' + (off ? 'disabled ' : '') + A(setv(i, 0)) + '>Missed</button></div>';
      }).join('');
      const kind = pend.oneAndOne ? '1-and-1' : pend.label === 'and-one' ? 'and-one · 1 shot' : pend.tech ? (pend.label || 'technical') + ' · ' + exp + ' shots' : exp + ' shot' + (exp > 1 ? 's' : '');
      cpanel = '<div class="cpanel" style="border-color:' + col(sh.t) + '"><div class="cph"><span style="font-size:26px;color:var(--ink)">' + esc(tag(sh)) + '</span> <span style="color:' + col(sh.t) + '">free throws · ' + esc(kind) + '</span></div>' +
        (pend.auto ? '<div class="small muted">And-one: the free throw goes to the player who scored. Use Change shooter if someone else shoots.</div>' : '') + rows +
        '<div class="row" style="flex-wrap:nowrap"><button class="btn" style="flex:1;height:48px" ' + A(() => openSub()) + '>Sub</button><button class="btn" style="flex:1;height:48px" ' + A(() => openTimeout()) + '>Timeout</button><button class="btn" style="flex:1;height:48px" ' + A(() => go('ftWho', Object.assign({}, pend, { shooter: null, seq: [], erase: false, auto: false }))) + '>Change shooter</button><button class="btn ghost" style="flex:1;height:48px" ' + A(() => go('idle')) + '>Cancel</button></div></div>';
    }
    // result card (fouls, timeouts, subs)
    let rcard = '';
    if (S.card && (!cpanel || m === 'ftShots' || m === 'ftCount') && m !== 'pop' && m !== 'quick' && m !== 'defMenu') {
      const c = S.card, canUndo = S.events.length && S.events[S.events.length - 1].id === c.evId;
      const bc = c.level === 'out' ? '#FF5A5A' : c.level === 'warn' ? 'var(--amber)' : col(c.team);
      rcard = '<div class="rcard" style="border-color:' + bc + '"><div style="flex:1;min-width:0"><div class="rct">' + esc(c.title) + '</div><div class="rcs">' + (c.big ? '<b style="color:' + bc + '">' + esc(c.big) + '</b> · ' : '') + esc(c.sub) + '</div></div>' +
        (c.extra ? '<span class="rcx" style="background:' + bc + '">' + esc(c.extra) + '</span>' : '') + (canUndo ? '<button class="btn" style="height:48px;min-width:90px" ' + A(undo) + '>↶ Undo</button>' : '') + '<button class="btn ghost sm" aria-label="Dismiss" ' + A(() => { S.card = null; render(); }) + '>✕</button></div>';
    }
    // header
    const tf = d.tf, R = d.rules;
    const bonus = t => (tf[E.other(t)] >= R.bonus2 ? tn(t) + ' in double bonus' : tf[E.other(t)] >= R.bonus1 ? tn(t) + ' shooting 1-and-1' : '');
    const bonusText = [bonus('w'), bonus('o')].filter(Boolean).join(' · ') || 'Bonus at ' + R.bonus1 + ' · double at ' + R.bonus2;
    const hdr = '<header class="panel bar hdr">' +
      '<span class="sw" style="background:' + col('w') + '"></span><div style="line-height:1.15"><div class="lbl">' + esc(g.ours.short) + '</div><div class="small muted">' + d.tos.w[0] + ' full · ' + d.tos.w[1] + ' 30s</div></div><span class="score">' + d.score.w + '</span>' +
      '<span class="muted">–</span><span class="score">' + d.score.o + '</span><div style="line-height:1.15"><div class="lbl">' + esc(g.opp.short) + '</div><div class="small muted">' + d.tos.o[0] + ' full · ' + d.tos.o[1] + ' 30s</div></div><span class="sw" style="background:' + col('o') + '"></span>' +
      '<span class="sep"></span><div style="line-height:1.2"><div class="num" style="font-size:20px">' + (d.final ? 'Final' : (d.half === 1 ? '1st' : '2nd') + ' half') + (lvl(g) === 'jv' ? ' <span style="font-size:13px;padding:1px 6px;border-radius:6px;background:var(--amber);color:#0E141B;font-family:inherit;font-weight:900">JV</span>' : '') + '</div><div class="small muted">last time ' + E.fmtClock(d.lastClock) + '</div></div>' +
      '<span class="sep"></span><div style="font-size:12px;line-height:1.5">Team fouls ' + esc(g.ours.short) + ' ' + tf.w + ' · ' + esc(g.opp.short) + ' ' + tf.o + '<br><span style="color:var(--amber);font-weight:700">' + esc(bonusText) + '</span></div>' +
      '<span class="row" style="margin-left:auto;gap:6px;flex-wrap:nowrap">' +
      '<button class="btn sm" style="border:none;background:' + col(d.poss) + ';color:#0E141B;font-weight:900" ' + A(() => confirmBox('Change possession to ' + tn(E.other(d.poss)) + '?', () => add({ k: 'flip' }))) + '>' + esc(tn(d.poss)) + ' BALL ⇄</button>' +
      '<button class="btn sm" style="border:2px solid ' + (d.arrow ? col(d.arrow) : 'var(--amber)') + '" ' + A(() => { if (!d.arrow) go('tip'); else add({ k: 'held' }); }) + '>' + (d.arrow ? 'Arrow → ' + esc(tn(d.arrow)) + ' · held ball' : 'Opening tip') + '</button>' +
      '<button class="btn sm" ' + A(() => { S.overlay = 'box'; render(); }) + '>Box</button><button class="btn sm" ' + A(() => { S.overlay = 'glance'; render(); }) + '>Glance</button><button class="btn sm" ' + A(() => { S.overlay = 'menu'; render(); }) + '>Menu</button></span></header>';
    /* a press still selected but not on this possession (live-ball start, nothing tapped yet): dashed, and a tap turns it on */
    const dropped = (t, v) => d.poss === t && !d.final && E.LIVE_HALF[v] && (t === 'o' ? d.dph : d.oph) === E.LIVE_HALF[v];
    const ctx = '<div class="panel bar ctx"><span class="lbl">Our D</span><span class="row" style="gap:4px">' + E.OUR_D.map(v => '<button class="chipd" style="' + (d.ourD === v ? (dropped('o', v) ? 'border:2px dashed ' + col('w') : 'border:2px solid ' + col('w') + ';background:#3D2226;font-weight:800') : '') + '" ' + A(() => { if (d.ourD !== v || dropped('o', v)) add({ k: 'ourD', v }, { mode: S.mode, pend: S.pend }); }) + '>' + esc(v) + '</button>').join('') + '</span>' +
      playTypeBtns() +
      '<span class="lbl" style="margin-left:6px">Their D</span><span class="row" style="gap:4px">' + E.THEIR_D.map(v => '<button class="chipd" style="' + (d.theirD === v ? (dropped('w', v) ? 'border:2px dashed ' + col('o') : 'border:2px solid ' + col('o') + ';background:#1D3350;font-weight:800') : '') + '" ' + A(() => { if (d.theirD !== v || dropped('w', v)) add({ k: 'theirD', v }, { mode: S.mode, pend: S.pend }); }) + '>' + esc(v.replace(' Press', ' press')) + '</button>').join('') + '</span>' +
      (d.poss === 'o' && E.PRESS_FALLBACK[d.dph] && !d.final ? '<button class="btn" style="margin-left:auto;height:44px;padding:0 12px;border:none;background:var(--amber);white-space:nowrap;color:#0E141B;font-weight:900;font-size:15px" ' + A(() => add({ k: 'pbrk' }, { mode: S.mode, pend: S.pend })) + '>' + esc(phLab(d.dph)) + ' broken → ' + esc(d.dph === '22 press' ? '23' : phLab(E.LIVE_HALF[d.dph] || 'Man')) + '</button>'
        : d.poss === 'w' && E.OPP_FALLBACK[d.oph] && !d.final ? '<button class="btn" style="margin-left:auto;height:44px;padding:0 12px;border:none;background:#7FB2FF;white-space:nowrap;color:#0E141B;font-weight:900;font-size:15px" ' + A(() => add({ k: 'obrk' }, { mode: S.mode, pend: S.pend })) + '>We broke the press</button>'
        : '<span class="small muted" style="margin-left:auto">' + (d.poss === 'o' && !d.final ? 'Defending in ' + esc(phLab(d.dph)) : DET() ? 'Tap a ' + esc(g.ours.short) + ' player for defense' : '') + '</span>') + '</div>';
    const court = '<section class="court"><div class="courtbox"><svg viewBox="-25.5 -0.5 51 48" aria-hidden="true"><rect x="-25" y="0" width="50" height="47" fill="#18222C"/><rect x="-6" y="0" width="12" height="19" fill="#1E2B38"/><g fill="none" stroke="#46566A" stroke-width=".18"><rect x="-25" y="0" width="50" height="47"/><rect x="-6" y="0" width="12" height="19"/><path d="M-6 19A6 6 0 0 0 6 19"/><path d="M-19.75 0V5.25A19.75 19.75 0 0 0 19.75 5.25V0"/><path d="M-6 47A6 6 0 0 1 6 47"/><line x1="-3" y1="4" x2="3" y2="4" stroke-width=".35"/><circle cx="0" cy="5.25" r=".75"/></g></svg>' +
      '<button class="courtbtn" id="courtbtn" aria-label="Court: tap where the shot was taken"></button>' + marks + pop + '</div>' + cpanel + rcard +
      '<span class="small muted" style="position:absolute;left:12px;top:10px">' + esc(tn(showT)) + ' shots · ' + (d.half === 1 ? '1st' : '2nd') + ' half · ● make ✕ miss · R offensive rebound</span>' + defMenu + banner + (m === 'idle' && !banner && !S.card ? '<span class="hint">Tap the spot to log a shot</span>' : '') + '</section>';
    const nav = '<nav class="nav">' + [['Quick 2 / 3', () => go('quick')], ['Turnover', () => go('toWho')], ['Foul', () => go('foulWho')], ['Sub', () => openSub()], ['Timeout', () => openTimeout()], ['↶ Undo', undo]].map(([l, f]) => '<button ' + A(f) + (l === '↶ Undo' ? ' style="background:var(--s0);border-color:var(--ink3)"' : '') + '>' + l + '</button>').join('') + '</nav>';
    return '<div class="wrapo">' + hdr + (S.insert ? insBar() : ctx) + '<main class="main"><section class="col" aria-label="Our players on court">' + chips('w') + '</section>' + court + '<section class="col" aria-label="Opponent players on court">' + chips('o') + '</section></main>' + nav + '<footer class="strip">' + strip + '</footer>' + vOverlay() + '</div>';
  }

  /* ---------- overlays: box, glance, sub, menu, plays ---------- */
  function closeBtn() { return '<button class="btn pri" style="margin-left:auto" ' + A(() => { S.overlay = null; restoreHeld(); }) + '>' + (S.held ? 'Back to ' + esc(heldNote(S.held).toLowerCase()) : 'Back to live') + '</button>'; }
  function vOverlay() {
    const d = S.d, g = S.game, o = S.overlay; if (!o) return '';
    if (o === 'box') {
      const team = t => {
        const ps = (t === 'w' ? g.ours : g.opp).roster.map(r => P(r.id)).filter(Boolean).sort(E.byNum);
        const row = (p, bold) => '<tr style="' + (bold ? 'font-weight:800' : '') + '"><td>' + esc(p.num) + '</td><td>' + esc(p.name || '') + (p.id && d.on[t].includes(p.id) ? ' •' : '') + '</td><td>' + (p.secs != null ? Math.round(((p.secs || 0) + (p.since != null ? Math.max(0, p.since - d.lastClock) : 0)) / 60) : '') + '</td><td>' + p.pts + '</td><td>' + p.fgm + '-' + p.fga + '</td><td>' + p.tpm + '-' + p.tpa + '</td><td>' + p.ftm + '-' + p.fta + '</td><td>' + p.reb + '</td><td>' + p.oreb + '</td><td>' + p.ast + '</td><td>' + p.stl + '</td><td>' + p.blk + '</td><td>' + p.to + '</td><td>' + p.pf + '</td><td>' + (p.fd || 0) + '</td></tr>';
        const tot = E.teamTotals(d, t); tot.num = ''; tot.name = 'Team'; tot.secs = null;
        return '<table class="box" style="color:' + col(t) + '"><thead><tr><th>#</th><th>' + esc(t === 'w' ? g.ours.name : g.opp.name) + '</th><th>MIN</th><th>PTS</th><th>FG</th><th>3PT</th><th>FT</th><th>REB</th><th>OR</th><th>AST</th><th>STL</th><th>BLK</th><th>TO</th><th>PF</th><th>FD</th></tr></thead><tbody style="color:var(--ink)">' + ps.map(p => row(p)).join('') + row(tot, true) + '</tbody></table>';
      };
      return '<div class="overlay"><div class="row"><h1>Box score</h1><span class="muted small">MIN uses the times entered at subs</span>' + closeBtn() + '</div><div class="scroll" style="flex:1;display:flex;flex-direction:column;gap:16px">' + team('w') + team('o') + '</div></div>';
    }
    if (o === 'glance') {
      const pl = d.possList.filter(x => !(x.how === 'end' && x.pts === 0));
      const ppp = l => (l.length ? (l.reduce((a, x) => a + x.pts, 0) / l.length).toFixed(2) : '—');
      const card = (title, rows, note) => '<div class="card"><h2>' + esc(title) + '</h2>' + (rows.length ? rows.map(([a, b, c]) => '<div class="kv"><span>' + esc(a) + '</span><b style="color:' + (c || 'var(--ink)') + '">' + esc(b) + '</b></div>').join('') : '<span class="muted">Nothing logged yet</span>') + (note ? '<span class="small muted" style="margin-top:auto">' + esc(note) + '</span>' : '') + '</div>';
      const tw = E.teamTotals(d, 'w'), to = E.teamTotals(d, 'o');
      const wp = Object.values(d.players).filter(p => p.t === 'w');
      const evalRows = k => wp.filter(p => p[k].n).sort((a, b) => b[k].n - a[k].n).slice(0, 5).map(p => { const x = p[k]; const beats = [k === 'ob' && x.fpu ? x.fpu + ' FPU' : '', x.bl ? x.bl + 'L' : '', x.br ? x.br + 'R' : '', k === 'ob' && x.sl ? x.sl + ' straight' : ''].filter(Boolean).join(' '); return [tag(p), x.good + '/' + x.n + (beats ? ' · ' + beats : ''), x.good / x.n >= 0.6 ? col('w') : 'var(--amber)']; });
      const teamEval = k => { const n = wp.reduce((a, p) => a + p[k].n, 0), gd = wp.reduce((a, p) => a + p[k].good, 0); return n ? 'Team: ' + gd + ' good of ' + n : ''; };
      const cards = [
        card('Our defense · by scheme', window.HLA.defSchemes(d).filter(r => r.poss).map(r => [r.label, (r.ppp == null ? '—' : r.ppp.toFixed(2)) + ' PPP · FG ' + r.fgm + '/' + r.fga + ' · TO ' + r.to + ' · OR ' + r.oreb]), 'Full table: Menu → Our defense breakdown'),
        card('Our offense vs their defense', window.HLA.offSchemes(d).filter(r => r.poss).map(r => ['vs ' + r.label, (r.ppp == null ? '—' : r.ppp.toFixed(2)) + ' PPP · ' + r.poss + ' poss' + (r.press && r.faced ? ' · broke ' + r.broken + '/' + r.faced : '')]), 'Full table: Menu → Their defense'),
        card('On-ball (' + g.ours.short + ')', evalRows('ob'), teamEval('ob') || 'Tap a player to log · L/R = the way the driver went'),
        card('Deflections · steals · charges', wp.filter(p => p.defl + p.stl + p.chg + p.blk + p.lb).sort((a, b) => (b.defl + b.stl + b.lb) - (a.defl + a.stl + a.lb)).slice(0, 5).map(p => [tag(p), (p.defl + p.stl) + ' defl' + (p.stl ? ' (' + p.stl + ' stl)' : '') + (p.lb ? ' · ' + p.lb + ' LB' : '') + (p.chg ? ' · ' + p.chg + ' chg' : '') + (p.blk ? ' · ' + p.blk + ' blk' : ''), col('w')]), wp.some(p => p.boxmiss) ? 'Missed box-outs: ' + wp.filter(p => p.boxmiss).map(p => '#' + p.num + ' ' + p.boxmiss).join(', ') : 'Steals count as deflections'),
        card('Fouls', Object.values(d.players).filter(p => p.pf >= 2).sort((a, b) => b.pf - a.pf).slice(0, 6).map(p => [tn(p.t) + ' ' + tag(p), p.pf + ' PF', p.pf >= d.rules.trouble ? 'var(--amber)' : null]), 'Team fouls ' + g.ours.short + ' ' + d.tf.w + ' · ' + g.opp.short + ' ' + d.tf.o + (d.benchT.w + d.benchT.o ? ' · bench T ' + d.benchT.w + '/' + d.benchT.o : '')),
        card('Their threats', Object.values(d.players).filter(p => p.t === 'o').sort((a, b) => b.pts - a.pts).slice(0, 4).map(p => [tag(p), p.pts + ' pts · ' + p.fgm + '/' + p.fga, col('o')]), ''),
        card('How points are scored', [['Paint', tw.paintPts + ' / ' + to.paintPts], ['2nd chance', tw.secondChance + ' / ' + to.secondChance], ['Off turnovers', tw.ptsOffTO + ' / ' + to.ptsOffTO]].concat(E.PLAY_TYPES.filter(pt => tw.playPoss[pt] || to.playPoss[pt]).map(pt => [pt, tw.playPts[pt] + ' / ' + to.playPts[pt]])), g.ours.short + ' / ' + g.opp.short + ' · empty poss ' + tw.empty + '/' + tw.poss + ' · ' + to.empty + '/' + to.poss),
      ];

      if (!DET()) { const keep = ['Our defense · by scheme', 'Our offense vs their defense', 'Fouls', 'Their threats', 'How points are scored']; for (let i = cards.length - 1; i >= 0; i--) if (!keep.some(k => cards[i].includes(esc(k)))) cards.splice(i, 1); }
      return '<div class="overlay"><div class="row"><h1>Coach glance · ' + esc(g.ours.short) + ' ' + d.score.w + ' – ' + d.score.o + ' ' + esc(g.opp.short) + '</h1>' + closeBtn() + '</div><div style="flex:1;min-height:0;display:grid;grid-template-columns:repeat(' + (cards.length > 10 ? 4 : 5) + ',1fr);grid-auto-rows:1fr;gap:10px">' + cards.join('') + '</div></div>';
    }
    if (o === 'sub' && S.pend.five) return vFive();
    if (o === 'sub') {
      const st = S.pend.subTeam || 'w', outs = S.pend.out || [], ins = S.pend.in || [];
      const roster = (st === 'w' ? g.ours : g.opp).roster;
      const tog = (k, id) => () => { const a = S.pend[k]; const i = a.indexOf(id); if (i >= 0) a.splice(i, 1); else a.push(id); render(); };
      const btn = (id, isOn) => { const p = P(id), sel = (isOn ? outs : ins).includes(id); return '<button class="btn subt" style="' + (sel ? 'border:3px solid ' + (isOn ? 'var(--amber)' : col(st)) + ';background:' + (isOn ? '#3A3220' : tint(st)) : '') + '" ' + A(tog(isOn ? 'out' : 'in', id)) + '><span class="num" style="font-size:26px;min-width:44px">' + esc(p.num) + '</span><span style="flex:1">' + esc(p.name || '') + ' <span class="muted small">' + p.pf + ' PF' + (p.pf >= d.rules.foulOut ? ' · fouled out' : '') + '</span></span>' + (sel ? '<b style="color:' + (isOn ? 'var(--amber)' : col(st)) + '">' + (isOn ? 'OUT' : 'IN') + '</b>' : '') + '</button>'; };
      const ok = outs.length > 0 && outs.length === ins.length;
      const nm = id => '#' + P(id).num + (P(id).name ? ' ' + P(id).name : '');
      const pairs = Array.from({ length: Math.max(outs.length, ins.length) }, (_, i) => '<div class="subpair"><span style="color:var(--amber)">OUT</span><b>' + (outs[i] ? esc(nm(outs[i])) : '—') + '</b><span class="muted">→</span><span style="color:' + col(st) + '">IN</span><b>' + (ins[i] ? esc(nm(ins[i])) : '—') + '</b></div>').join('');
      const bench = roster.map(r => r.id).filter(id => P(id) && !d.on[st].includes(id)).sort((a, b) => E.byNum(P(a), P(b)));
      return '<div class="overlay"><div class="row"><h1>Substitution</h1>' + ['w', 'o'].map(t => '<button class="btn" style="' + (st === t ? 'border:2px solid ' + col(t) : '') + '" ' + A(() => { S.pend = { subTeam: t, out: [], in: [], gt: S.pend.gt }; render(); }) + '>' + esc(tn(t)) + '</button>').join('') + '<span style="margin-left:16px">' + timeField('gt') + '</span><button class="btn ghost" style="margin-left:auto" ' + A(closeSub) + '>Cancel</button></div>' +
        '<div class="row"><button class="btn" style="height:52px;font-size:17px" ' + A(() => { S.pend = { subTeam: st, five: [], gt: S.pend.gt }; render(); }) + '>Wave all · pick a new five</button><button class="btn" style="height:52px;font-size:17px" ' + A(() => { S.pend = { subTeam: st, five: (g.starters[st] || []).filter(id => P(id) && P(id).pf < d.rules.foulOut), gt: S.pend.gt }; render(); }) + '>Reselect starters</button></div>' +
        '<div class="grid2 scroll" style="flex:1"><div style="display:flex;flex-direction:column;gap:8px"><h2>On the floor · tap who comes out</h2>' + d.on[st].map(id => btn(id, true)).join('') + '</div><div style="display:flex;flex-direction:column;gap:8px"><h2>Bench · tap who goes in</h2>' + bench.map(id => btn(id, false)).join('') +
        '<div class="row"><input type="text" inputmode="numeric" id="addNum" placeholder="New #" style="width:110px"><button class="btn sm" ' + A(addPlayer) + '>+ Add player</button></div></div></div>' +
        '<div class="subsum" style="border-color:' + (ok ? col(st) : 'var(--line2)') + '"><div style="flex:1;display:flex;flex-direction:column;gap:4px">' + (pairs || '<span class="muted" style="font-size:16px">Tap who comes out, then who goes in</span>') + (outs.length !== ins.length ? '<span class="small" style="color:var(--amber)">Pick the same number going out and coming in</span>' : '') + '</div>' +
        '<button class="btn pri" style="height:64px;min-width:200px;font-size:18px" ' + (ok ? '' : 'disabled ') + A(() => { if (!ok) return; const gt = gtOf('gt'); const o2 = outs.slice(), i2 = ins.slice(); S.overlay = null; const held = S.held; S.held = null; add({ k: 'sub', team: st, outs: o2, ins: i2, gt }, held, () => ({ team: st, title: tn(st) + ' substitution', big: gt, sub: o2.map((id, i) => 'OUT #' + P(id).num + ' → IN #' + P(i2[i]).num).join(' · '), level: 'ok' })); }) + '>Confirm ' + (ok ? outs.length + ' change' + (outs.length > 1 ? 's' : '') : '') + '</button></div></div>';
    }
    if (o === 'menu') {
      if (S.insert) return '<div class="overlay"><div class="row"><h1>Adding missed plays</h1>' + closeBtn() + '</div><p class="muted">Finish adding plays first, then the menu, reports and play list come back.</p><button class="btn pri" style="height:56px;max-width:320px" ' + A(endInsert) + '>Done adding plays</button></div>';
      return '<div class="overlay"><div class="row"><h1>Game menu</h1><span class="small muted">v' + APP_VERSION + '</span><button class="btn sm" ' + A(checkUpdate) + '>Check for updates</button>' + closeBtn() + '</div><div class="grid2" style="flex:1;align-content:start">' +
        '<div class="card"><h2>Tracking</h2><button class="btn" style="' + (DET() ? 'border:2px solid var(--amber)' : '') + '" ' + A(async () => { S.game.detail = !DET(); await DB.put('games', S.game); S.overlay = null; render(); toast(DET() ? 'Player defense taps on' : 'Simple live tracking'); }) + '>Player defense taps: ' + (DET() ? 'ON' : 'OFF') + '</button><span class="small muted">OFF = fastest bench tracking. ON = tap a WHS player to log on-ball defense, deflections and loose balls, plus a missed box-out prompt after an opponent offensive rebound, and FB / BLOB on the shot popup.</span><button class="btn" ' + A(() => { S.overlay = 'defense'; render(); }) + '>Our defense breakdown</button><button class="btn" ' + A(() => { S.overlay = 'theirdef'; render(); }) + '>Their defense breakdown</button><button class="btn" ' + A(() => { S.overlay = null; S.defsBack = 'live'; S.view = 'defs'; render(); }) + '>Our defenses · add 1-3-1 etc.</button></div>' +
        '<div class="card"><h2>Game</h2>' + (!d.final && d.half === 1 ? '<button class="btn" ' + A(() => confirmBox('End the 1st half? Team fouls reset; the arrow team gets the ball.', () => { S.overlay = null; add({ k: 'half' }); })) + '>End 1st half</button>' : '') + (!d.final && d.half === 2 ? '<button class="btn" ' + A(() => confirmBox('End the game? You can still undo.', () => { S.overlay = null; add({ k: 'final' }); })) + '>End game (final)</button>' : '') +
        '<button class="btn" style="border:2px solid var(--amber)" ' + A(() => openFilm()) + '>Film review · possession by possession</button><button class="btn" ' + A(() => openReview()) + '>Defense check · one page</button><button class="btn" ' + A(() => { S.overlay = 'tosnap'; S.snapId = null; render(); }) + '>Snapshot since last timeout</button><button class="btn" ' + A(() => { S.overlay = 'plays'; render(); }) + '>All plays · fix a mistake</button><button class="btn ghost" ' + A(async () => { await loadAll(); S.view = 'home'; S.overlay = null; render(); }) + '>Home</button></div>' +
        '<div class="card"><h2>PDF reports</h2><button class="btn" ' + A(() => window.HLPDF.share(g, d, 'halftime', { events: S.events })) + '>Halftime report (1 page)</button><button class="btn" ' + A(() => window.HLPDF.share(g, d, 'final', { events: S.events })) + '>Game report</button><button class="btn" ' + A(() => window.HLPDF.share(g, d, 'halves', { events: S.events })) + '>1st half / 2nd half report</button><button class="btn" ' + A(() => window.HLPDF.share(g, d, 'advanced', { events: S.events })) + '>Advanced statistics report</button><span class="small muted">Made on this iPad, no internet needed. Use the share sheet to save to Files, print or AirDrop.</span></div></div></div>';
    }
    if (o === 'edit') return vEdit();
    if (o === 'review') return vReview();
    if (o === 'theirdef') return '<div class="overlay"><div class="row"><h1>Their Defense · our offense</h1><span class="small muted">one row per defense · each possession counts once · press rows include what happened after we broke it</span>' + closeBtn() + '</div><div class="scroll" style="flex:1">' + defTable(window.HLA.offSchemes(d), 'w') + theirFlow(window.HLA.theirDFlow(d)) + '</div></div>';
    if (o === 'defense') return '<div class="overlay"><div class="row"><h1>Our Defense</h1><span class="small muted">one row per defense · each possession counts once · press rows include what happened after the break</span>' + closeBtn() + '</div><div class="scroll" style="flex:1">' + defTable(window.HLA.defSchemes(d)) + '</div></div>';
    if (o === 'tosnap') return S.snapId ? vTimeout() : vSnap();
    if (o === 'plays') return vPlays();
    return '';
  }
  /* ---------- play list: half · team color · action · description, with filters and missing-rebound flags ---------- */
  const ACT = { tip: 'Tip', ft: 'Free throws', reb: 'Rebound', to: 'Turnover', foul: 'Foul', fdrawn: 'Foul drawn', charge: 'Charge', ast: 'Assist', blk: 'Block', defl: 'Deflection', lb: 'Loose ball', ob: 'On-ball D', boxout: 'Box-out', sub: 'Sub', timeout: 'Timeout', ourD: 'Our D', theirD: 'Their D', pbrk: 'Press broken', obrk: 'Broke their press', dfix: 'Defense (film)', held: 'Held ball', flip: 'Poss change', half: 'Halftime', final: 'Final', ptype: 'Tag' };
  const ACT_GROUP = { shot: 'shots', ft: 'shots', reb: 'reb', to: 'to', held: 'to', foul: 'fouls', fdrawn: 'fouls', charge: 'fouls', ast: 'ast', blk: 'def', defl: 'def', lb: 'def', ob: 'def', boxout: 'def', ourD: 'def', theirD: 'def', pbrk: 'def' };
  function actLabel(ev, l) {
    if (ev && ev.k === 'shot') return (ev.three ? '3PT' : '2PT') + ' ' + (ev.made ? 'make' : ev.blocked ? 'blocked' : 'miss');
    if (ev && ev.k === 'ft') { const m = (ev.fts || []).filter(x => x).length; return 'FT ' + m + '/' + (ev.fts || []).length; }
    return ACT[l.k] || l.k || '';
  }
  /* a missed shot or a missed last free throw needs a rebound before the next shot, turnover or free throw */
  const PASS_THRU = { blk: 1, boxout: 1, sub: 1, timeout: 1, ptype: 1, ourD: 1, theirD: 1, defl: 1, pt: 1, rev: 1, ftast: 1, sast: 1, co: 1, fdrawn: 1, pbrk: 1, obrk: 1, dfix: 1 };
  function missingRebounds() {
    const out = {}, evs = S.events;
    for (let i = 0; i < evs.length - 1; i++) {
      const e = evs[i];
      const miss = (e.k === 'shot' && !e.made) || (e.k === 'ft' && !e.tech && e.fts && e.fts.length && e.fts[e.fts.length - 1] === 0);
      if (!miss) continue;
      let j = i + 1; while (j < evs.length && PASS_THRU[evs[j].k]) j++;
      if (j >= evs.length) continue; // the live prompt is still open
      const nk = evs[j].k;
      if (['shot', 'to', 'ft', 'tip'].includes(nk)) out[e.id] = evs[j - 1].id; // insert the rebound right before that play
    }
    return out;
  }
  function vPlays() {
    const d = S.d, f = S.playsF || (S.playsF = { team: 'all', half: 'all', grp: 'all', q: '' });
    const miss = missingRebounds(), nMiss = Object.keys(miss).length;
    const evById = {}; S.events.forEach(e => { evById[e.id] = e; });
    const rows = d.log.filter(l => (f.team === 'all' || l.team === f.team) && (f.half === 'all' || String(l.half) === f.half) &&
      (f.grp === 'all' || (f.grp === 'flag' ? miss[l.id] : (ACT_GROUP[l.k] || 'other') === f.grp))).slice().reverse();
    const chip = (key, val, lab) => '<button class="chipd" style="' + (f[key] === val ? 'background:var(--ink);color:#0E141B;border-color:var(--ink)' : '') + '" ' + A(() => { f[key] = val; render(); }) + '>' + esc(lab) + '</button>';
    const bar = '<div class="row" style="gap:6px;flex-wrap:wrap">' + chip('team', 'all', 'Both teams') + chip('team', 'w', S.game.ours.short) + chip('team', 'o', S.game.opp.short) + '<span style="width:10px"></span>' +
      chip('half', 'all', 'Both halves') + chip('half', '1', '1st half') + chip('half', '2', '2nd half') + '</div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap">' + chip('grp', 'all', 'All plays') + chip('grp', 'shots', 'Shots & FTs') + chip('grp', 'reb', 'Rebounds') + chip('grp', 'to', 'Turnovers') + chip('grp', 'fouls', 'Fouls') + chip('grp', 'ast', 'Assists') + chip('grp', 'def', 'Defense') + chip('grp', 'other', 'Subs & other') +
      (nMiss ? '<button class="chipd" style="border-color:var(--amber);color:' + (f.grp === 'flag' ? '#0E141B;background:var(--amber)' : 'var(--amber)') + '" ' + A(() => { f.grp = f.grp === 'flag' ? 'all' : 'flag'; render(); }) + '>⚠ ' + nMiss + ' missing rebound' + (nMiss > 1 ? 's' : '') + '</button>' : '') + '</div>';
    let lastHalf = null;
    const html = rows.map(l => {
      const ev = evById[l.id], t = l.team, c = t ? col(t) : '#46566A', hh = l.half || 1;
      const head = hh !== lastHalf ? '<div class="lbl" style="margin:8px 2px 0">' + (hh === 1 ? '1st half' : '2nd half') + '</div>' : ''; lastHalf = hh;
      const flag = miss[l.id];
      return head + '<div class="listrow" style="padding:0;gap:0;overflow:hidden;min-height:52px' + (flag ? ';border-color:var(--amber)' : '') + '">' +
        '<span style="align-self:stretch;width:8px;background:' + c + ';flex:none"></span>' +
        '<span style="width:44px;flex:none;text-align:center;font-weight:800;font-size:13px;color:var(--ink2)">' + (hh === 1 ? '1H' : '2H') + '<br><span style="font-weight:600;font-size:11px">' + E.fmtClock(l.clock != null ? l.clock : 0) + '</span></span>' +
        '<span style="width:62px;flex:none;font-weight:900;font-size:13px;color:' + (t ? c : 'var(--ink2)') + ';filter:brightness(1.35)">' + (t ? esc(tn(t)) : '—') + '</span>' +
        '<span style="width:118px;flex:none;font-weight:800;font-size:15px">' + esc(actLabel(ev, l)) + '</span>' +
        '<span style="flex:1;min-width:0;font-size:14px;color:var(--ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(l.text) + (ev && ev.inserted ? ' <span style="color:var(--amber)">· added later</span>' : '') + (flag ? ' <span style="color:var(--amber);font-weight:800">· no rebound</span>' : '') + '</span>' +
        '<span style="flex:none;font-size:13px;color:var(--ink2);width:56px;text-align:right">' + (l.score ? l.score.w + '–' + l.score.o : '') + '</span>' +
        '<span class="row" style="gap:4px;flex:none;padding:0 6px 0 10px">' +
        (flag ? '<button class="btn sm" style="background:var(--amber);color:#0E141B;border:none" ' + A(() => addMissingReb(flag)) + '>+ Rebound</button>' : '') +
        (ev && EDITABLE[ev.k] ? '<button class="btn sm" ' + A(() => openEdit(ev.id)) + '>Edit</button>' : '') +
        '<button class="btn sm" title="Add a missed play after this one" ' + A(() => startInsert(l.id)) + '>+ After</button>' +
        '<button class="btn sm warn" aria-label="Remove" ' + A(() => confirmBox('Remove this play and recalculate? "' + l.text + '"', () => deleteEvent(l.id))) + '>✕</button></span></div>';
    }).join('');
    return '<div class="overlay"><div class="row"><h1>All plays</h1><span class="small muted">Newest first · ' + rows.length + ' shown · edit, add or remove and every stat recalculates</span>' + closeBtn() + '</div>' + bar +
      '<div class="scroll" style="flex:1;display:flex;flex-direction:column;gap:5px">' + (html || '<p class="muted">No plays match these filters</p>') + '</div></div>';
  }
  function addMissingReb(afterId) { startInsert(afterId); if (!S.insert) return; const r = REB(); S.mode = r.mode; S.pend = {}; render(); toast('Pick the rebounder · then tap Done'); }
  /* ---------- defense by scheme: one table for the live overlay and the season screen ---------- */
  const phLab = k => E.phaseName(k);
  const sName = v => String(v).replace(/\b[a-z]/g, c => c.toUpperCase());
  function defTable(rows, side) {
    const O = side === 'w';
    const used = rows.filter(r => r.poss || r.fga || r.to);
    if (!used.length) return '<p class="muted">No ' + (O ? 'WHS' : 'opponent') + ' possessions yet.</p>';
    const f1 = v => (v == null ? '—' : v.toFixed(2)), pc = v => (v == null ? '—' : (100 * v).toFixed(0) + '%');
    const anyPress = used.some(r => r.press), anyBlob = used.some(r => r.blobPoss);
    const sec = t => ['§', t];
    const cols = [sec('Results'),
      ['Possessions', r => r.poss, null], ['Points allowed', r => r.pts, null], ['Pts / poss', r => f1(r.ppp), r => r.ppp, 'low'],
      ['Opp FG', r => r.fgm + '-' + r.fga + ' (' + pc(r.fgPct) + ')', r => r.fgPct, 'low'], ['Opp 2PT', r => r.twoM + '-' + r.twoA + ' (' + pc(r.twoPct) + ')', null], ['Opp 3PT', r => r.tpm + '-' + r.tpa + ' (' + pc(r.tpPct) + ')', null], ['Opp eFG%', r => pc(r.efg), r => r.efg, 'low'],
      ['Turnovers forced', r => r.to + (r.stl ? ' (' + r.stl + ' stl)' : ''), null], ['TO per poss', r => pc(r.toPct), r => r.toPct, 'high'],
      ['Fouls (shooting)', r => r.pf + ' (' + r.spf + ')', null], ['Fouls per 10 poss', r => (r.pfPer10 == null ? '—' : r.pfPer10.toFixed(1)), r => r.pfPer10, 'low'], ['Opp FT', r => r.ftm + '-' + r.fta, null],
      sec('Rebounding & second chances'),
      ['Our DRB%', r => pc(r.drbPct), r => r.drbPct, 'high'], ['Off. rebounds allowed', r => r.oreb, null], ['  after missed 2', r => r.oreb2, null], ['  after missed 3', r => r.oreb3, null], ['  after missed FT', r => r.orebFt, null],
      ['2nd-chance opps', r => r.scOpp, null], ['2nd-chance FG', r => r.scFgm + '-' + r.scFga + (r.scFga ? ' (' + pc(r.scFgPct) + ')' : ''), null], ['2nd-chance pts', r => r.sc, r => r.sc, 'low'], ['% of pts on 2nd chances', r => pc(r.scShare), r => r.scShare, 'low']]
      .concat(anyPress ? [sec('Press'), ['Possessions faced', r => (r.press ? r.faced : '—'), null], ['Turnover before half court', r => (r.press ? r.pressTO + ' (' + pc(r.pressTOPct) + ')' : '—'), r => (r.press ? r.pressTOPct : null), 'high'], ['Broken (crossed half court)', r => (r.press ? r.broken + ' (' + pc(r.breakPct) + ')' : '—'), r => (r.press ? r.breakPct : null), 'low'], ['  broken into a fast break (pts)', r => (r.press ? r.fbBrk + ' (' + r.fbBrkPts + ' pts)' : '—'), null], ['  after the break: pts allowed (PPP)', r => (r.press && r.aftPoss ? r.aftPts + ' in ' + r.aftPoss + ' poss (' + f1(r.aftPpp) + ')' : '—'), null]] : [])
      .concat(anyBlob ? [sec('Baseline out of bounds (BLOB)'), ['BLOB possessions', r => r.blobPoss, null], ['BLOB points (pts / poss)', r => r.blobPoss ? r.blobPts + ' (' + f1(r.blobPpp) + ')' : '—', null]] : []);
    if (O) { // same numbers seen from our offense: rename and flip which direction is good
      const OFF = { 'Points allowed': 'Points scored', 'Opp FG': 'Our FG', 'Opp 2PT': 'Our 2PT', 'Opp 3PT': 'Our 3PT', 'Opp eFG%': 'Our eFG%', 'Turnovers forced': 'Our turnovers', 'TO per poss': 'TO per poss', 'Fouls (shooting)': 'Their fouls (shooting)', 'Fouls per 10 poss': 'Their fouls per 10 poss', 'Opp FT': 'Our FT',
        'Our DRB%': 'Our ORB%', 'Off. rebounds allowed': 'Our off. rebounds', '% of pts on 2nd chances': '% of our pts on 2nd chances', 'Possessions faced': 'Press possessions', 'Turnover before half court': 'We turned it over before half court', 'Broken (crossed half court)': 'We broke it (crossed half court)', 'broken into a fast break (pts)': 'we broke it into a fast break (pts)', 'after the break: pts allowed (PPP)': 'after we broke it: our pts (PPP)', 'BLOB possessions': 'Our BLOB possessions', 'BLOB points (pts / poss)': 'Our BLOB points (pts / poss)' };
      for (let i = 0; i < cols.length; i++) { const c = cols[i]; if (c[0] === '§') continue; const h = c[0]; const nh = OFF[h.trim()] ? (h.startsWith('  ') ? '  ' : '') + OFF[h.trim()] : h;
        const fn = h.trim() === 'Our DRB%' ? (r => pc(r.orbPct)) : c[1], vf = h.trim() === 'Our DRB%' ? (r => r.orbPct) : c[2];
        cols[i] = [nh, fn, vf, c[3] === 'low' ? 'high' : c[3] === 'high' ? 'low' : c[3]]; }
    }
    // a row that is zero for every defense was not tracked: leave it out
    const blank = v => v === 0 || v === '0' || v === '—' || v === '' || /^0-0( \(—\))?$/.test(String(v)) || v === '0 (0)';
    for (let i = cols.length - 1; i >= 0; i--) { const c = cols[i]; if (c[0] !== '§' && !['Possessions', 'Points allowed', 'Points scored', 'Pts / poss'].includes(c[0].trim()) && used.every(r => blank(c[1](r)))) cols.splice(i, 1); }
    for (let i = cols.length - 1; i >= 0; i--) if (cols[i][0] === '§' && (i === cols.length - 1 || cols[i + 1][0] === '§')) cols.splice(i, 1);
    const best = {};
    cols.forEach(([h, , val, dir]) => { if (!val || h === '§') return; const v = used.filter(r => r.poss >= 5).map(val).filter(x => x != null); if (v.length > 1) best[h] = dir === 'low' ? Math.min(...v) : Math.max(...v); });
    return '<table class="box"><thead><tr><th>' + (O ? 'Their Defense' : 'Our Defense') + '</th>' + used.map(r => '<th style="font-size:14px">' + esc(r.label) + '</th>').join('') + '</tr></thead><tbody>' +
      cols.map(([h, f, val]) => h === '§' ? '<tr><td colspan="' + (used.length + 1) + '" class="lbl" style="padding-top:12px">' + esc(f) + '</td></tr>' :
        '<tr><td style="font-weight:700' + (h.startsWith('  ') ? ';padding-left:22px;font-weight:600' : '') + '">' + esc(h.trim()) + '</td>' + used.map(r => { const isBest = val && best[h] != null && r.poss >= 5 && val(r) === best[h]; return '<td style="' + (isBest ? 'color:#3DD6A0;font-weight:800' : '') + '">' + f(r) + '</td>'; }).join('') + '</tr>').join('') +
      '</tbody></table>' + (O ? '<p class="small muted">Green = best for us among their defenses with 5+ possessions. Each possession counts once; a press row includes what happened after we broke it. A press only counts on a dead-ball inbound: after a defensive rebound or a steal it counts as their half-court defense (Man / Zone), or Transition O if tagged FB. A press is "broken" when we cross half court (the tap), or when we push a set press into a fast break (FB); a turnover before that is a press win for them.</p>' : '<p class="small muted">Green = best among defenses with 5+ possessions. Each possession counts once; a press row includes the whole possession, and the press lines below split out what happened after the break. A press only counts on a dead-ball inbound (after our basket, made FT, or a dead-ball turnover). After a defensive rebound or a steal it counts as 23 Zone (or Man for the 90), or Transition D if tagged FB. A set press is "broken" when they cross half court (the tap) or push it into a fast break (FB, its points stay with the press); a turnover before that is a press win.</p>');
  }
  /* how their defense changed during the game */
  function theirFlow(f) {
    const rows = Object.keys(f.byHalf);
    if (!rows.length && !f.changes.length) return '';
    const lab = k => { const x = E.THEIR_PHASES.find(p => p[0] === k); return x ? x[1] : k; };
    return '<h2 style="margin-top:16px">How their defense changed</h2><div class="grid2"><div><table class="box"><thead><tr><th>Their D (start of our possession)</th><th>1st half</th><th>2nd half</th></tr></thead><tbody>' +
      rows.map(k => '<tr><td style="font-weight:700">' + esc(lab(k)) + '</td><td>' + (f.byHalf[k][1] || '') + '</td><td>' + (f.byHalf[k][2] || '') + '</td></tr>').join('') + '</tbody></table></div><div>' +
      (f.changes.length ? '<table class="box"><thead><tr><th>Switched to</th><th>When</th><th>Score</th></tr></thead><tbody>' + f.changes.map(c => '<tr><td style="font-weight:700">' + esc(c.v) + '</td><td>' + (c.half > 1 ? '2nd' : '1st') + ' half ' + E.fmtClock(c.clock) + '</td><td>' + c.w + '–' + c.o + '</td></tr>').join('') + '</tbody></table>' : '<p class="muted">No changes tapped</p>') + '</div></div>';
  }

  /* ================= POSTGAME DEFENSE CHECK =================
     The live bench feed is the record. After the game this one page lists every possession with the defense it was
     tracked in, so a coach can scan it against film and fix only what is wrong: the defense, a missed press-break tap,
     or the FB / BLOB tag. Nothing is re-entered and nothing new has to be logged. */
  const RV_HOUSE = { sub: 1, timeout: 1, ourD: 1, theirD: 1, half: 1, final: 1, tip: 1, dfix: 1, ptype: 1, review: 1, pbrk: 1, obrk: 1, pt: 1, rev: 1, sast: 1, ftast: 1, co: 1 };
  function rvGroups() {
    const d = S.d, idx = {}; S.events.forEach((e, i) => { idx[e.id] = i; });
    const recs = d.possList.slice();
    if (!d.final && d.cur.evIds && d.cur.evIds.length) recs.push({ team: d.poss, half: d.half, dStart: d.cur.dStart, broken: d.cur.broken, play: d.cur.play, pts: d.curPts, how: 'live', evIds: d.cur.evIds, onW: d.on.w.slice(), onO: d.on.o.slice() });
    const out = []; let carry = [];
    recs.forEach(r => {
      const ids = (r.evIds || []).filter(id => idx[id] != null).sort((a, b) => idx[a] - idx[b]);
      const real = ids.filter(id => !RV_HOUSE[S.events[idx[id]].k]);
      if (!real.length) { carry = carry.concat(ids); return; }
      const core = real.filter(id => S.events[idx[id]].k !== 'ast'); // an assist trails its basket; plays added "inside" go before the basket
      out.push({ rec: r, ids: carry.concat(ids).sort((a, b) => idx[a] - idx[b]), key: real[0], first: real[0], last: (core.length ? core : real)[(core.length ? core : real).length - 1], real, idx }); carry = [];
    });
    if (carry.length && out.length) out[out.length - 1].ids = out[out.length - 1].ids.concat(carry);
    return out;
  }
  const rvEv = (g, id) => S.events[g.idx[id]];
  const rvBefore = (g, id) => { const i = g.idx[id]; return i > 0 ? S.events[i - 1].id : null; };
  function openReview() {
    if (S.insert) { toast('Tap Done on the yellow bar first'); return; }
    S.review = { mode: 'check', side: 'o', half: 'all', only: false }; S.overlay = 'review'; S.mode = 'idle'; S.pend = {}; render();
  }
  function closeReview() { S.review = null; S.overlay = null; render(); }
  /* add plays right after an event without leaving the check */
  async function quickInsert(afterId, evs) {
    const pos = S.events.findIndex(e => e.id === afterId) + 1; if (pos <= 0) return;
    S.insert = { pos, count: 0, afterText: '' }; S.d = E.replay(S.game, S.events.slice(0, pos));
    try { await add(evs); } finally { S.insert = null; S.d = E.replay(S.game, S.events); S.mode = 'idle'; S.pend = {}; S.card = null; render(); }
  }
  async function patchEvent(ev, patch) { Object.assign(ev, patch, { filmEdit: true }); Object.keys(patch).forEach(k => { if (patch[k] == null) delete ev[k]; }); await DB.put('events', ev); S.d = E.replay(S.game, S.events); render(); }
  async function dropEvents(ids) { for (const id of ids) { const i = S.events.findIndex(e => e.id === id); if (i >= 0) { await DB.del('events', id); S.events.splice(i, 1); } } S.d = E.replay(S.game, S.events); render(); }
  const rvFall = t => (t === 'o' ? E.PRESS_FALLBACK : E.OPP_FALLBACK), rvBrk = t => (t === 'o' ? 'pbrk' : 'obrk');
  async function rvSetD(g, v) {
    const ex = g.ids.map(id => rvEv(g, id)).find(e => e && e.k === 'dfix' && e.team === g.rec.team);
    if (!rvFall(g.rec.team)[v]) { const brks = g.ids.filter(id => { const e = rvEv(g, id); return e && e.k === rvBrk(g.rec.team); }); if (brks.length) await dropEvents(brks); } // a break means nothing outside a press
    const g2 = rvGroups().find(x => x.ids.includes(g.first)) || g;
    if (ex) { if (ex.v !== v) await patchEvent(ex, { v }); }
    else if (g2.rec.dStart !== v) await quickInsert(rvBefore(g2, g2.first), [{ k: 'dfix', team: g2.rec.team, v }]);
  }
  /* where a missed break tap goes: just before the first shot or free throw (you cannot shoot without crossing half court), else before the last play */
  const rvBreakAt = g => { const sh = g.real.find(id => { const e = rvEv(g, id); return e && (e.k === 'shot' || e.k === 'ft'); }); return rvBefore(g, sh || g.last); };
  async function rvToggleBreak(g) {
    const ex = g.ids.filter(id => { const e = rvEv(g, id); return e && e.k === rvBrk(g.rec.team); });
    if (ex.length) await dropEvents(ex); else await quickInsert(rvBreakAt(g), [{ k: rvBrk(g.rec.team) }]);
  }
  async function rvSetPlay(g, v) {
    const ex = g.ids.map(id => rvEv(g, id)).find(e => e && e.k === 'ptype');
    if (ex) { if (E.normPlay(ex.v) === v) await dropEvents([ex.id]); else await patchEvent(ex, { v }); }
    else await quickInsert(rvBefore(g, g.first), [{ k: 'ptype', v, prev: false }]);
  }
  /* a press possession with a shot but no break tap: the ball must have crossed half court, so the tap was probably missed */
  const rvSuspect = g => !!rvFall(g.rec.team)[g.rec.dStart] && E.normPlay(g.rec.play) !== 'FB' && !g.rec.broken && g.real.some(id => { const e = rvEv(g, id); return e && (e.k === 'shot' || e.k === 'ft'); });
  function vReview() { return S.review && S.review.mode === 'film' ? vFilm() : vCheck(); }
  function vCheck() {
    const d = S.d, R = S.review, all = rvGroups(), t = R.side;
    const gs = all.filter(g => g.rec.team === t && (R.half === 'all' || String(g.rec.half > 1 ? 2 : 1) === R.half));
    const sus = all.filter(g => g.rec.team === t && rvSuspect(g));
    const shown = R.only ? gs.filter(rvSuspect) : gs;
    const logOf = id => d.log.find(l => l.id === id) || {};
    const OPTS = t === 'o' ? E.OUR_D : E.THEIR_D, defCol = col(t === 'o' ? 'w' : 'o');
    const tabc = (on, lab, fn) => '<button class="chipd" style="height:44px;font-size:15px;padding:0 14px;' + (on ? 'border:2px solid var(--ink);background:#2A3644;font-weight:800' : '') + '" ' + A(fn) + '>' + lab + '</button>';
    const sm = (on, lab, fn, c) => '<button class="chipd" style="height:36px;font-size:13px;' + (on ? 'border:2px solid ' + (c || 'var(--ink)') + ';background:#2A3644;font-weight:800' : '') + '" ' + A(fn) + '>' + lab + '</button>';
    const rows = shown.map(g => {
      const r = g.rec, L0 = logOf(g.first), isPress = !!rvFall(t)[r.dStart], play = E.normPlay(r.play), bad = rvSuspect(g);
      const res = r.how === 'made' ? 'Scored ' + r.pts : r.how === 'TO' ? 'Turnover' : r.how === 'miss' ? 'Missed · def. rebound' : r.how === 'end' ? 'End of half' : r.how === 'live' ? 'In progress' : 'Possession change';
      const edited = g.ids.some(id => { const e = rvEv(g, id); return e && (e.film || e.filmEdit); });
      return '<div class="listrow" style="padding:0 8px 0 0;gap:8px;min-height:50px;overflow:hidden;' + (bad ? 'border-color:var(--amber)' : '') + '">' +
        '<span style="align-self:stretch;width:8px;background:' + col(t) + ';flex:none"></span>' +
        '<span style="width:62px;flex:none;font-size:13px;color:var(--ink2);text-align:center">' + (r.half > 1 ? '2H' : '1H') + '<br>' + (L0.clock != null ? E.fmtClock(L0.clock) : '') + '</span>' +
        '<span class="row" style="gap:4px;flex:none;flex-wrap:nowrap">' + OPTS.map(v => '<button class="chipd" style="height:36px;font-size:13px;' + (r.dStart === v ? 'border:2px solid ' + defCol + ';background:' + tint(t === 'o' ? 'w' : 'o') + ';font-weight:800' : '') + '" ' + A(() => rvSetD(g, v)) + '>' + esc(v.replace(' Press', ' press')) + '</button>').join('') + '</span>' +
        '<span style="width:128px;flex:none">' + (isPress && play !== 'FB' ? sm(r.broken, r.broken ? 'Broken ✓' : (bad ? '⚠ Not broken' : 'Not broken'), () => rvToggleBreak(g), bad ? 'var(--amber)' : null) : '') + '</span>' +
        '<span class="row" style="gap:4px;flex:none">' + E.PLAY_TYPES.map(v => sm(play === v, v, () => rvSetPlay(g, v), 'var(--amber)')).join('') + '</span>' +
        '<span style="flex:1;min-width:0;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><b>' + esc(res) + '</b>' + (edited ? ' <span style="color:#3DD6A0">· fixed</span>' : '') + '</span>' +
        '<button class="btn sm" ' + A(() => { S.playsF = { team: 'all', half: String(r.half > 1 ? 2 : 1), grp: 'all', q: '' }; S.review = null; S.overlay = 'plays'; render(); }) + '>Plays</button></div>';
    }).join('');
    const agg = (t === 'o' ? window.HLA.defSchemes(d) : window.HLA.offSchemes(d)).filter(r => r.poss);
    const sum = agg.map(r => '<span class="small" style="white-space:nowrap"><b>' + esc(r.label) + '</b> ' + r.poss + ' poss · ' + (r.ppp == null ? '—' : r.ppp.toFixed(2)) + ' PPP' + (r.press && r.faced ? ' · broken ' + r.broken + '/' + r.faced : '') + '</span>').join('<span class="muted"> | </span>');
    return '<div class="overlay" style="gap:10px"><div class="row" style="flex-wrap:nowrap"><h1 style="white-space:nowrap">Defense check</h1>' +
      tabc(t === 'o', 'Our D · ' + esc(S.game.opp.short) + ' ball', () => { R.side = 'o'; R.only = false; render(); }) + tabc(t === 'w', 'Their D · ' + esc(S.game.ours.short) + ' ball', () => { R.side = 'w'; R.only = false; render(); }) +
      '<span style="width:8px"></span>' + ['all', '1', '2'].map(h => tabc(R.half === h, h === 'all' ? 'Both halves' : h === '1' ? '1st' : '2nd', () => { R.half = h; render(); })).join('') +
      '<button class="btn pri" style="margin-left:auto" ' + A(closeReview) + '>Done</button></div>' +
      '<div class="row" style="gap:10px;flex-wrap:wrap">' + sum + '</div>' +
      (sus.length ? '<div class="row" style="gap:10px;padding:8px 12px;border:1px solid var(--amber);border-radius:12px"><span style="color:var(--amber);font-weight:800">⚠ ' + sus.length + ' press possession' + (sus.length > 1 ? 's' : '') + ' had a shot but no break tap</span><span class="small muted">a shot means the ball crossed half court</span>' +
        tabc(R.only, R.only ? 'Show all' : 'Show only these', () => { R.only = !R.only; render(); }) + '<button class="btn" ' + A(async () => { for (const g of sus.slice().reverse()) await quickInsert(rvBreakAt(g), [{ k: rvBrk(g.rec.team) }]); toast('Marked ' + sus.length + ' as broken'); }) + '>Mark all broken</button></div>' : '') +
      '<div class="scroll rvcol" style="flex:1;display:flex;flex-direction:column;gap:4px">' + (rows || '<p class="muted">No possessions</p>') + '</div>' +
      '<span class="small muted">Tap a defense to fix what that possession started in (only that possession changes). Broken = ' + (t === 'o' ? 'they' : 'we') + ' crossed half court. FB / BLOB tag the whole possession. Plays opens the play list to fix anything else.</span></div>';
  }
  /* ================= FILM REVIEW: possession by possession, built on the live feed =================
     Each possession shows what was tracked live. Confirm it (verify & next) or fix it: the defense it started in, where a
     press was broken, FB / BLOB, the assist on a made shot, any play (Edit / ✕), or add a missed play. Only tracked stats. */
  function openFilm() {
    if (S.insert) { toast('Tap Done on the yellow bar first'); return; }
    S.game.reviewed = S.game.reviewed || {};
    const gs = rvGroups(); const i = gs.findIndex(g => !S.game.reviewed[g.key]);
    S.review = { mode: 'film', i: i < 0 ? 0 : i, only: false, pick: null }; S.overlay = 'review'; S.mode = 'idle'; S.pend = {}; render();
  }
  async function rvSetBreak(g, afterId) {
    const kind = rvBrk(g.rec.team), ex = g.ids.filter(id => { const e = rvEv(g, id); return e && e.k === kind; });
    if (ex.length) await dropEvents(ex);
    if (afterId) await quickInsert(afterId, [{ k: kind }]);
  }
  const rvInside = g => rvBefore(g, g.last);
  function rvPick(title, ids, then) { S.review.pick = { title, ids, then }; render(); }
  function rvGrade(title, opts, then) { S.review.pick = { title, opts, then }; render(); }
  function rvPlayers(g, t) { const on = (t === 'w' ? g.rec.onW : g.rec.onO) || [], rest = (t === 'w' ? S.game.ours : S.game.opp).roster.map(r => r.id).filter(id => P(id) && !on.includes(id)); return on.filter(id => P(id)).sort((a, b) => E.byNum(P(a), P(b))).concat(rest.sort((a, b) => E.byNum(P(a), P(b)))); }
  function rvAddEval(g, k, afterId) {
    const at = afterId || rvInside(g), lab = { defl: 'Deflection', lb: 'Loose ball recovered', ob: 'On-ball defense' }[k];
    rvPick(lab + ' · which ' + S.game.ours.short + ' player?', rvPlayers(g, 'w'), pid => {
      if (k === 'defl' || k === 'lb') return quickInsert(at, [{ k, pid }]);
      rvGrade(lab + ' · ' + tag(P(pid)), E.OB_RESULTS, r => quickInsert(at, [{ k, pid, r }]));
    });
  }
  /* "+" on a play: add a missed play right after it */
  function rvAddHere(g, afterId) {
    const opts = [['Play on the court', 'court']].concat(g.rec.team === 'o' ? [['Deflection', 'defl'], ['Loose ball', 'lb'], ['On-ball D', 'ob']] : []);
    rvGrade('Add a play after this one', opts, v => { if (v === 'court') { startInsert(afterId); toast('Enter the play on the court · tap Done to come back'); } else rvAddEval(g, v, afterId); });
  }
  /* drag a play to a new spot: it gets an order value between its new neighbours and the game replays */
  /* keep the review on the possession the moved play now belongs to */
  function rvFollow(id) { if (!S.review || S.review.mode !== 'film') return; const j = rvGroups().findIndex(g => g.ids.includes(id)); if (j >= 0) S.review.i = j; }
  async function rvMove(id, beforeId) {
    const ev = S.events.find(e => e.id === id); if (!ev || id === beforeId) return;
    const rest = S.events.filter(e => e !== ev);
    let i = beforeId ? rest.findIndex(e => e.id === beforeId) : -1;
    if (i < 0) return;
    const prev = rest[i - 1], next = rest[i];
    ev.seq = prev ? (prev.seq + next.seq) / 2 : next.seq - 1; ev.filmEdit = true;
    await DB.put('events', ev); S.events.sort((a, b) => a.seq - b.seq); S.d = E.replay(S.game, S.events); rvFollow(id); render(); toast('Moved · stats recalculated');
  }
  async function rvMoveAfter(id, afterId) {
    const ev = S.events.find(e => e.id === id); if (!ev || id === afterId) return;
    const rest = S.events.filter(e => e !== ev), i = rest.findIndex(e => e.id === afterId); if (i < 0) return;
    const prev = rest[i], next = rest[i + 1];
    ev.seq = next ? (prev.seq + next.seq) / 2 : prev.seq + 1; ev.filmEdit = true;
    await DB.put('events', ev); S.events.sort((a, b) => a.seq - b.seq); S.d = E.replay(S.game, S.events); rvFollow(id); render(); toast('Moved · stats recalculated');
  }
  /* touch drag on the ≡ handle (pointer events, so it works on the iPad) */
  (function dragSetup() {
    let drag = null;
    document.addEventListener('pointerdown', e => {
      const h = e.target.closest('.rvdrag'); if (!h) return;
      const row = h.closest('[data-evid]'); if (!row) return;
      e.preventDefault(); h.setPointerCapture && h.setPointerCapture(e.pointerId);
      drag = { id: row.dataset.evid, row, y0: e.clientY, h };
      row.style.zIndex = 5; row.style.position = 'relative'; row.style.boxShadow = '0 8px 24px rgba(0,0,0,.5)'; row.style.background = '#22303F';
    });
    document.addEventListener('pointermove', e => { if (!drag) return; e.preventDefault(); drag.row.style.transform = 'translateY(' + (e.clientY - drag.y0) + 'px)'; });
    const end = e => {
      if (!drag) return; const dg = drag; drag = null;
      dg.row.style.transform = ''; dg.row.style.boxShadow = ''; dg.row.style.background = ''; dg.row.style.zIndex = '';
      const rows = [...document.querySelectorAll('#rvrows [data-evid]')].filter(r => r !== dg.row);
      if (Math.abs(e.clientY - dg.y0) < 8) return;
      let bi = rows.findIndex(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
      // nothing goes above the opening tip, halftime or the final horn
      const lastFixed = rows.map(r => r.dataset.fixed === '1').lastIndexOf(true);
      if (bi >= 0 && bi <= lastFixed) bi = lastFixed + 1 < rows.length ? lastFixed + 1 : -1;
      if (bi >= 0) rvMove(dg.id, rows[bi].dataset.evid); else if (rows.length) rvMoveAfter(dg.id, rows[rows.length - 1].dataset.evid);
    };
    document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  })();
  function vFilm() {
    const d = S.d, gs = rvGroups(), R = S.review, rv = S.game.reviewed || (S.game.reviewed = {});
    if (!gs.length) return '<div class="overlay"><div class="row"><h1>Film review</h1><button class="btn pri" style="margin-left:auto" ' + A(closeReview) + '>Done</button></div><p class="muted">No possessions tracked yet.</p></div>';
    const ci = Math.min(Math.max(0, R.i), gs.length - 1); // never written back: a redraw mid-insert sees a partial game
    const g = gs[ci], r = g.rec, t = r.team, nRv = gs.filter(x => rv[x.key]).length;
    const logOf = id => d.log.find(l => l.id === id) || {};
    const L0 = logOf(g.first), Lz = logOf(g.last);
    const go = j => { R.i = Math.min(Math.max(0, j), gs.length - 1); R.pick = null; render(); };
    const next = () => { if (!R.only) return go(ci + 1); for (let j = ci + 1; j < gs.length; j++) if (!rv[gs[j].key]) return go(j); toast('Every possession after this one is verified'); };
    const verify = async () => { rv[g.key] = Date.now(); await DB.put('games', S.game); next(); };
    const evs = g.ids.map(id => rvEv(g, id)).filter(e => e && !E.RETIRED[e.k]);
    const touched = evs.some(e => e.film || e.filmEdit);
    // defense this possession
    const OPTS = t === 'o' ? E.OUR_D : E.THEIR_D, FALL = t === 'o' ? E.PRESS_FALLBACK : E.OPP_FALLBACK, start = r.dStart, isPress = !!FALL[start];
    const brk = evs.find(e => e.k === (t === 'o' ? 'pbrk' : 'obrk'));
    const dChips = OPTS.map(v => '<button class="chipd" style="height:44px;font-size:15px;' + (start === v ? 'border:2px solid ' + col(t === 'o' ? 'w' : 'o') + ';background:' + tint(t === 'o' ? 'w' : 'o') + ';font-weight:800' : '') + '" ' + A(() => rvSetD(g, v)) + '>' + esc(v) + '</button>').join('');
    const play = E.normPlay(r.play);
    const tagChips = E.PLAY_TYPES.map(v => '<button class="chipd" style="height:44px;' + (play === v ? 'border:2px solid var(--amber);background:#3A3220;font-weight:800' : '') + '" ' + A(() => rvSetPlay(g, v)) + '>' + v + '</button>').join('');
    const result = r.how === 'made' ? 'Scored ' + r.pts : r.how === 'TO' ? 'Turnover' + (r.pts ? ' · ' + r.pts + ' pts' : '') : r.how === 'miss' ? 'Empty · defensive rebound' + (r.pts ? ' · ' + r.pts + ' pts' : '') : r.how === 'end' ? 'End of half' + (r.pts ? ' · ' + r.pts + ' pts' : '') : r.how === 'live' ? 'In progress' : (r.pts ? r.pts + ' pts' : 'Possession change');
    // the plays
    const chip = (on, lab, fn) => '<button class="chipd" style="height:36px;' + (on ? 'border:2px solid var(--ink);background:#2A3644;font-weight:800' : '') + '" ' + A(fn) + '>' + lab + '</button>';
    const rows = evs.map((ev, n) => {
      const l = logOf(ev.id), tm = l.team, c = tm ? col(tm) : '#46566A', house = RV_HOUSE[ev.k] || ev.k === 'pbrk' || ev.k === 'obrk';
      let extra = '';
      if (ev.k === 'shot') {
        if (ev.made && tm === 'w') { const a = evs.slice(n + 1, n + 3).find(e => e.k === 'ast');
          extra += '<button class="chipd" style="height:36px;' + (a ? 'border:2px solid var(--ink);background:#2A3644;font-weight:800' : '') + '" ' + A(() => openEdit(ev.id)) + '>' + (a ? 'Ast #' + esc(P(a.pid).num) + ' · change' : '+ Assist') + '</button>'; }
      }
      if (isPress && !house && g.idx[ev.id] < g.idx[g.last] && !(brk && S.events.indexOf(brk) < S.events.indexOf(ev))) extra += '<button class="chipd" style="height:36px;color:var(--amber);border-color:var(--amber)" ' + A(() => rvSetBreak(g, ev.id)) + '>Press broken after this</button>';
      const fixed = ev.k === 'tip' || ev.k === 'half' || ev.k === 'final';
      return '<div class="listrow" data-evid="' + esc(ev.id) + '" data-fixed="' + (fixed ? 1 : 0) + '" style="padding:0;gap:0;min-height:50px;overflow:hidden;' + (house ? 'opacity:.78' : '') + '"><span style="align-self:stretch;width:8px;background:' + c + ';flex:none"></span>' +
        (fixed ? '<span style="width:34px;flex:none"></span>' : '<span class="rvdrag" title="Drag to move" style="width:34px;flex:none;align-self:stretch;display:flex;align-items:center;justify-content:center;font-size:20px;color:var(--ink2);touch-action:none;cursor:grab">≡</span>') +
        '<span style="width:58px;flex:none;text-align:center;font-size:12px;color:var(--ink2)">' + (l.clock != null ? E.fmtClock(l.clock) : '') + '</span>' +
        '<span style="width:112px;flex:none;font-weight:800;font-size:15px">' + esc(actLabel(ev, l) || ACT[ev.k] || ev.k) + '</span>' +
        '<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:5px;padding:6px 0"><span style="font-size:14px;color:var(--ink2)">' + esc(l.text || ((ev.k === 'pbrk' || ev.k === 'obrk') ? 'no effect · this possession is not in a press' : ev.k)) + (ev.film ? ' <b style="color:#3DD6A0">· added</b>' : ev.filmEdit ? ' <b style="color:#3DD6A0">· fixed</b>' : '') + '</span>' + (extra ? '<span class="row" style="gap:4px;flex-wrap:wrap">' + extra + '</span>' : '') + '</span>' +
        '<span class="row" style="gap:4px;flex:none;padding:0 8px"><button class="btn sm" title="Add a play after this one" ' + A(() => rvAddHere(g, ev.id)) + '>+</button>' + (EDITABLE[ev.k] ? '<button class="btn sm" ' + A(() => openEdit(ev.id)) + '>Edit</button>' : '') +
        '<button class="btn sm warn" aria-label="Remove" ' + A(() => confirmBox('Remove this play? "' + (l.text || ev.k) + '"', () => dropEvents([ev.id]))) + '>✕</button></span></div>';
    }).join('');
    // film-only adds
    const fb = (lab, fn) => '<button class="btn" style="height:52px;font-size:15px" ' + A(fn) + '>' + lab + '</button>';
    const adds = (t === 'o' ? [fb('Deflection', () => rvAddEval(g, 'defl')), fb('Loose ball', () => rvAddEval(g, 'lb')), fb('On-ball D', () => rvAddEval(g, 'ob'))] : [])
      .concat([fb('Any other play…', () => { startInsert(rvInside(g)); toast('Enter the play on the court · tap Done to come back'); })]);
    // possession list (current half)
    const list = gs.map((x, j) => x.rec.half !== r.half ? '' : '<button class="listrow" style="min-height:40px;padding:4px 8px;gap:6px;text-align:left;' + (j === ci ? 'border:2px solid var(--ink)' : '') + '" ' + A(() => go(j)) + '><span style="width:6px;align-self:stretch;background:' + col(x.rec.team) + '"></span><span style="flex:1;font-size:13px">' + E.fmtClock((logOf(x.first).clock) || 0) + ' · ' + esc(tn(x.rec.team)) + ' ' + (x.rec.pts ? '+' + x.rec.pts : '0') + '</span>' + (rv[x.key] ? '<b style="color:#3DD6A0">✓</b>' : '') + '</button>').join('');
    // picker
    let pick = '';
    if (R.pick) {
      const pk = R.pick, done = v => { S.review.pick = null; pk.then(v); };
      pick = '<div class="cpanel" style="position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(760px,92vw);z-index:50;border-color:var(--amber)"><div class="cph">' + esc(pk.title) + '</div><div class="cpgrid" style="grid-template-columns:repeat(4,1fr)">' +
        (pk.ids ? pk.ids.map(id => '<button class="cpb" ' + A(() => done(id)) + '><span style="font-size:24px;font-weight:900">#' + esc(P(id).num) + '</span><span class="small">' + esc(P(id).name || '') + '</span></button>').join('') : pk.opts.map(([lab, v]) => '<button class="cpb" ' + A(() => done(v)) + '>' + esc(lab) + '</button>').join('')) +
        '</div><button class="btn ghost" style="height:48px" ' + A(() => { S.review.pick = null; render(); }) + '>Cancel</button></div>';
    }
    return '<div class="overlay" style="gap:10px">' +
      '<div class="row" style="flex-wrap:nowrap"><h1>Film review</h1><span style="font-size:17px;font-weight:800">Possession ' + (ci + 1) + ' of ' + gs.length + '</span>' +
      '<span style="flex:1;max-width:260px;height:10px;background:var(--s0);border-radius:6px;overflow:hidden;margin:0 8px"><span style="display:block;height:100%;width:' + Math.round(100 * nRv / gs.length) + '%;background:#3DD6A0"></span></span><span class="small muted">' + nRv + ' verified</span>' +
      '<button class="chipd" style="margin-left:auto;' + (R.only ? 'border:2px solid #3DD6A0' : '') + '" ' + A(() => { R.only = !R.only; render(); }) + '>' + (R.only ? '✓ ' : '') + 'Skip verified</button>' +
      '<button class="btn pri" ' + A(closeReview) + '>Done</button></div>' +
      '<div style="flex:1;min-height:0;display:grid;grid-template-columns:1fr 230px;gap:12px">' +
      '<div class="scroll rvcol" style="display:flex;flex-direction:column;gap:8px">' +
      '<div class="card" style="border-left:8px solid ' + col(t) + ';gap:8px"><div class="row"><span style="font-size:22px;font-weight:900;color:' + col(t) + ';filter:brightness(1.2)">' + esc(tn(t)) + ' ball</span>' +
      '<span class="small muted">' + (r.half > 1 ? '2nd' : '1st') + ' half · ' + E.fmtClock(L0.clock || 0) + ' · score after ' + (Lz.score ? Lz.score.w + '–' + Lz.score.o : '') + '</span><span style="margin-left:auto;font-weight:800;font-size:17px">' + esc(result) + '</span>' + (rv[g.key] ? '<span style="color:#3DD6A0;font-weight:900">✓ verified</span>' : touched ? '<span style="color:#3DD6A0">edited</span>' : '') + '</div>' +
      '<div class="row" style="gap:6px"><span class="lbl" style="width:120px">' + (t === 'o' ? 'Our D' : 'Their D') + '</span>' + dChips +
      (isPress ? '<span class="small" style="margin-left:8px;color:var(--amber)">' + (brk ? 'Broken (' + (t === 'o' ? 'they' : 'we') + ' crossed half court) · <a href="#" ' + A(() => rvSetBreak(g, null)) + '>not broken</a>' : 'Not broken · tap "Press broken after this" on a play') + '</span>' : '') + '</div>' +
      '<div class="row" style="gap:6px"><span class="lbl" style="width:120px">Possession</span>' + tagChips + '<span class="small muted">tap again to clear</span></div></div>' +
      '<div id="rvrows" style="display:flex;flex-direction:column;gap:8px">' + rows + '</div>' +
      '<div class="card" style="gap:8px"><h2>Add a missed play</h2><div class="row" style="gap:6px;flex-wrap:wrap">' + adds.join('') + '</div><span class="small muted">' + (t === 'o' ? 'Player defense plays go inside this possession. ' : '') + '"Any other play" goes in before the possession\'s last play. Tap + on a play to add right after it; drag ≡ to move a play.</span></div>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:8px;min-height:0"><div class="lbl">' + (r.half > 1 ? '2nd' : '1st') + ' half possessions</div><div class="scroll" style="flex:1;display:flex;flex-direction:column;gap:4px">' + list + '</div></div></div>' +
      '<div class="row" style="flex-wrap:nowrap;gap:10px"><button class="btn" style="height:60px;width:150px;font-size:17px" ' + (ci ? '' : 'disabled ') + A(() => go(ci - 1)) + '>◀ Prev</button>' +
      '<button class="btn pri" style="height:60px;flex:1;font-size:19px" ' + A(verify) + '>' + (rv[g.key] ? '✓ Verified · next ▶' : '✓ Looks right · verify &amp; next ▶') + '</button>' +
      '<button class="btn" style="height:60px;width:150px;font-size:17px" ' + A(next) + '>Next ▶</button></div>' + pick + '</div>';
  }
  /* ---------- timeout screen: countdown, score, and the stretch since the last stoppage ---------- */
  function stretchStats(endIdx, inclusive) {
    const evs = S.events, g = S.game;
    let start = -1; for (let i = inclusive ? endIdx : endIdx - 1; i >= 0; i--) if (evs[i].k === 'timeout' || evs[i].k === 'half') { start = i; break; }
    const A0 = E.replay(g, evs.slice(0, start + 1)), B = E.replay(g, evs.slice(0, endIdx + 1));
    const pl = B.possList.slice(A0.possList.length).filter(x => !(x.how === 'end' && x.pts === 0));
    const tt = t => {
      const l = pl.filter(x => x.team === t), a = E.teamTotals(A0, t), b = E.teamTotals(B, t);
      return { pts: B.score[t] - A0.score[t], n: l.length, ppp: l.length ? l.reduce((s, x) => s + x.pts, 0) / l.length : null, to: b.to - a.to, oreb: b.oreb - a.oreb, pf: b.pf - a.pf, sc: l.reduce((s, x) => s + (x.scPts || 0), 0), empty: l.filter(x => x.pts === 0).length,
        fgm: b.fgm - a.fgm, fga: b.fga - a.fga };
    };
    const startClock = start >= 0 && evs[start].k === 'half' ? B.rules.periodSec : A0.lastClock;
    const from = start < 0 || evs[start].k === 'half' ? (B.half === 1 ? 'start of game' : 'start of 2nd half') : 'last timeout';
    return { w: tt('w'), o: tt('o'), from, startClock: start < 0 ? B.rules.periodSec : startClock, endClock: B.lastClock, B };
  }
  function timerText() {
    const ev = S.snapId && S.events.find(e => e.id === S.snapId); if (!ev) return null;
    const len = ev.kind === 0 ? 60 : 30, left = len - (Date.now() - ev.at) / 1000;
    return { left, len, txt: left > 0 ? E.fmtClock(Math.ceil(left)) : '+' + E.fmtClock(Math.floor(-left)) };
  }
  setInterval(() => { const el = document.getElementById('totimer'); if (!el) return; const t = timerText(); if (!t) return; el.textContent = t.txt; el.style.color = t.left <= 0 ? '#FF5A5A' : t.left <= 15 ? 'var(--amber)' : 'var(--ink)'; const n = document.getElementById('tonote'); if (n) n.textContent = t.left <= 0 ? 'Time — teams should be back on the floor' : t.left <= 15 ? 'Warning horn — 15 seconds' : 'Warning horn at 0:15'; }, 250);
  /* timeout screen: only the countdown, the score and the game time, big enough to read from the huddle */
  function vTimeout() {
    const d = S.d, g = S.game, ev = S.events.find(e => e.id === S.snapId), tm = timerText();
    if (!ev || !tm) { S.snapId = null; return vSnap(); }
    const canUndo = S.events[S.events.length - 1].id === ev.id;
    return '<div class="overlay" style="gap:16px">' +
      '<div class="row" style="flex-wrap:nowrap"><span class="lbl" style="font-size:18px;color:' + col(ev.team) + '">' + esc(tn(ev.team)) + ' · ' + (ev.kind === 0 ? 'full' : '30-second') + ' timeout</span><span style="margin-left:auto" class="row">' + (canUndo ? '<button class="btn ghost" ' + A(async () => { const h = S.held; S.held = null; S.overlay = null; S.snapId = null; await undo(); if (h) { S.held = h; restoreHeld(); } }) + '>↶ Undo timeout</button>' : '') + closeBtn() + '</span></div>' +
      '<div class="tobig">' +
      '<div id="totimer" class="totimer">' + esc(tm.txt) + '</div><div id="tonote" class="small muted" style="font-size:16px">Warning horn at 0:15</div>' +
      '<div class="row" style="flex-wrap:nowrap;justify-content:center;gap:28px;align-items:center;margin-top:18px"><span class="snteam" style="font-size:40px;color:' + col('w') + '">' + esc(g.ours.short) + '</span><span class="snscore" style="font-size:120px">' + d.score.w + '</span><span class="muted" style="font-size:56px">–</span><span class="snscore" style="font-size:120px">' + d.score.o + '</span><span class="snteam" style="font-size:40px;color:' + col('o') + '">' + esc(g.opp.short) + '</span></div>' +
      '<div style="font-size:34px;font-weight:800;color:var(--ink2)">' + (d.half === 1 ? '1st half' : '2nd half') + ' · ' + E.fmtClock(d.lastClock) + '</div>' +
      '</div></div>';
  }
  function vSnap() {
    const d = S.d, g = S.game;
    const ev = S.snapId && S.events.find(e => e.id === S.snapId);
    const idx = ev ? S.events.indexOf(ev) : S.events.length - 1;
    const st = stretchStats(idx, !ev), tm = timerText();
    const R = d.rules, bonus = t => { const f = d.tf[E.other(t)]; return tn(t) + (f >= R.bonus2 ? ' in double bonus' : f >= R.bonus1 ? ' in 1-and-1' : ' bonus in ' + (R.bonus1 - f) + ' foul' + (R.bonus1 - f === 1 ? '' : 's')); };
    const tile = (label, wv, ov, note) => '<div class="sntile"><div class="lbl">' + esc(label) + '</div><div class="snv"><span style="color:' + col('w') + '">' + esc(wv) + '</span><span class="muted" style="font-size:18px">/</span><span style="color:' + col('o') + '">' + esc(ov) + '</span></div>' + (note ? '<div class="small muted">' + esc(note) + '</div>' : '') + '</div>';
    const f2 = v => (v == null ? '—' : v.toFixed(2));
    const trouble = Object.values(d.players).filter(p => d.on[p.t].includes(p.id) || p.t === 'w').filter(p => p.pf >= R.trouble || (d.half === 1 && p.pf >= R.troubleFirst)).sort((a, b) => b.pf - a.pf).map(p => tn(p.t) + ' #' + p.num + ' (' + p.pf + ')');
    const tw = E.teamTotals(d, 'w'), to = E.teamTotals(d, 'o');
    const W = st.w, O = st.o;
    const caller = ev ? tn(ev.team) + ' · ' + (ev.kind === 0 ? 'full' : '30-second') + ' timeout' : 'Snapshot';
    const canUndo = ev && S.events[S.events.length - 1].id === ev.id;
    return '<div class="overlay" style="gap:14px">' +
      '<div class="row" style="flex-wrap:nowrap;align-items:stretch;gap:14px">' +
      (tm ? '<div class="snbox" style="flex:none;width:330px;border-color:' + col(ev.team) + '"><div class="lbl" style="color:' + col(ev.team) + '">' + esc(caller) + '</div><div id="totimer" class="sntimer">' + esc(tm.txt) + '</div><div id="tonote" class="small muted">Warning horn at 0:15</div></div>' : '') +
      '<div class="snbox" style="flex:1"><div class="row" style="flex-wrap:nowrap;justify-content:center;gap:22px;align-items:center"><span class="snteam" style="color:' + col('w') + '">' + esc(g.ours.short) + '</span><span class="snscore">' + d.score.w + '</span><span class="muted" style="font-size:40px">–</span><span class="snscore">' + d.score.o + '</span><span class="snteam" style="color:' + col('o') + '">' + esc(g.opp.short) + '</span></div>' +
      '<div style="text-align:center;font-size:24px;font-weight:800">' + (d.half === 1 ? '1st half' : '2nd half') + ' · ' + E.fmtClock(d.lastClock) + '</div>' +
      '<div class="small" style="text-align:center;color:var(--ink2)">Team fouls ' + esc(g.ours.short) + ' ' + d.tf.w + ' · ' + esc(g.opp.short) + ' ' + d.tf.o + ' &nbsp;|&nbsp; ' + esc(bonus('w')) + ' · ' + esc(bonus('o')) + ' &nbsp;|&nbsp; Timeouts left ' + esc(g.ours.short) + ' ' + d.tos.w[0] + '+' + d.tos.w[1] + ' · ' + esc(g.opp.short) + ' ' + d.tos.o[0] + '+' + d.tos.o[1] + '</div></div>' +
      '<div style="display:flex;flex-direction:column;gap:8px;flex:none">' + closeBtn() + (canUndo ? '<button class="btn" ' + A(() => { S.overlay = null; undo(); }) + '>↶ Undo timeout</button>' : '') + '</div></div>' +
      '<div class="row" style="flex-wrap:nowrap"><h2 style="margin:0">Since ' + esc(st.from) + ' <span class="muted" style="font-weight:600">(' + E.fmtClock(st.startClock) + ' → ' + E.fmtClock(st.endClock) + ')</span></h2><span class="small muted" style="margin-left:auto"><span style="color:' + col('w') + '">' + esc(g.ours.short) + '</span> / <span style="color:' + col('o') + '">' + esc(g.opp.short) + '</span></span></div>' +
      '<div class="sngrid">' +
      tile('Score in this stretch', W.pts, O.pts, (W.pts - O.pts > 0 ? '+' : '') + (W.pts - O.pts) + ' for ' + g.ours.short) +
      tile('Points per possession', f2(W.ppp), f2(O.ppp), W.n + ' / ' + O.n + ' possessions') +
      tile('Field goals', W.fgm + '-' + W.fga, O.fgm + '-' + O.fga, 'Empty poss ' + W.empty + ' / ' + O.empty) +
      tile('Turnovers', W.to, O.to, '') +
      tile('Offensive rebounds', W.oreb, O.oreb, O.oreb >= 2 ? 'They are crashing the glass' : '') +
      tile('Second-chance points', W.sc, O.sc, O.sc > W.sc ? 'Box out' : '') +
      tile('Fouls', W.pf, O.pf, trouble.length ? 'Trouble: ' + trouble.join(', ') : '') +
      tile('After timeouts (game)', tw.atoN ? f2(tw.atoPPP) : '—', to.atoN ? f2(to.atoPPP) : '—', 'PPP on the possession after own timeout · ' + tw.atoN + ' / ' + to.atoN) +
      '</div></div>';
  }
  /* ---------- fixing plays: edit details, add missed plays in the right spot ---------- */
  const EDITABLE = { shot: 1, reb: 1, to: 1, foul: 1, ast: 1, blk: 1, defl: 1, lb: 1, ob: 1, charge: 1, boxout: 1, ft: 1, fdrawn: 1, timeout: 1, ptype: 1, dfix: 1 };
  function startInsert(afterId) {
    if (S.insert) { toast('Tap Done on the yellow bar first'); return; }
    const pos = S.events.findIndex(e => e.id === afterId) + 1; if (pos <= 0) return;
    S.insert = { pos, count: 0, afterText: (S.d.log.find(l => l.id === afterId) || {}).text || '' };
    S.d = E.replay(S.game, S.events.slice(0, pos)); S.overlay = null; S.mode = 'idle'; S.pend = {}; S.card = null; render();
  }
  function endInsert() {
    const n = S.insert ? S.insert.count : 0; S.insert = null;
    S.d = E.replay(S.game, S.events); S.mode = 'idle'; S.pend = {}; S.card = null; S.overlay = S.review ? 'review' : 'plays'; render();
    toast(n ? n + ' play' + (n > 1 ? 's' : '') + ' added · stats recalculated' : 'Nothing added');
  }
  function insBar() {
    if (!S.insert) return '';
    return '<div class="insbar"><span style="font-weight:900;white-space:nowrap">ADDING MISSED PLAYS · ' + S.insert.count + ' added</span><span class="small" style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">after: ' + esc(S.insert.afterText) + '</span><button class="btn sm" style="background:#0E141B;color:#fff;border:none;min-width:110px" ' + A(endInsert) + '>Done</button></div>';
  }
  function openEdit(id) {
    if (S.insert) { toast('Tap Done on the yellow bar first'); return; }
    const ev = S.events.find(e => e.id === id); if (!ev) return;
    const i = S.events.indexOf(ev), after = [];
    if (ev.k === 'shot') for (let j = i + 1; j < S.events.length && ['ast', 'sast'].includes(S.events[j].k); j++) after.push(S.events[j]);
    const a = after.find(e => e.k === 'ast'); // older games may have a retired screen-assist play in between; it is skipped
    S.edit = { id, draft: JSON.parse(JSON.stringify(ev)), ast: a ? a.pid : null, astId: a ? a.id : null };
    S.overlay = 'edit'; render();
  }
  function vEdit() {
    const ed = S.edit, dr = ed.draft, d = S.d, g = S.game;
    const pl = dr.pid && P(dr.pid), team = dr.k === 'reb' || (dr.k === 'foul' && !dr.pid) ? dr.team : pl ? pl.t : 'w';
    const roster = t => (t === 'w' ? g.ours : g.opp).roster.map(r => P(r.id)).filter(Boolean).sort(E.byNum);
    const pick = (label, t, cur, set, extra) => '<div class="lbl">' + label + '</div><div class="row" style="gap:6px">' + (extra || []).map(([lab, v]) => '<button class="btn" style="' + (cur === v ? 'border:3px solid var(--ink)' : '') + '" ' + A(() => { set(v); render(); }) + '>' + esc(lab) + '</button>').join('') +
      roster(t).map(p => '<button class="tog" style="' + (cur === p.id ? 'border:3px solid ' + col(t) + ';background:' + tint(t) : '') + '" ' + A(() => { set(p.id); render(); }) + '>' + esc(p.num) + '</button>').join('') + '</div>';
    const choose = (label, opts, cur, set) => '<div class="lbl">' + label + '</div><div class="row" style="gap:6px">' + opts.map(([lab, v]) => '<button class="btn" style="min-width:110px;' + (cur === v ? 'border:3px solid var(--amber);background:#3A3220' : '') + '" ' + A(() => { set(v); render(); }) + '>' + esc(lab) + '</button>').join('') + '</div>';
    let body = '';
    if (dr.k === 'shot') {
      body = pick('Shooter', team, dr.pid, v => { dr.pid = v; if (ed.ast === v) ed.ast = null; }) +
        choose('Shot value', [['2PT', false], ['3PT', true]], !!dr.three, v => { dr.three = v; }) +
        choose('Play type', [['Half court', null]].concat(E.PLAY_TYPES.map(x => [x, x])), dr.play || null, v => { dr.play = v; }) +
        choose('Result', [['Made', 'm'], ['Missed', 'x'], ['Blocked', 'b']], dr.made ? 'm' : dr.blocked ? 'b' : 'x', v => { dr.made = v === 'm'; dr.blocked = v === 'b'; if (v !== 'm') ed.ast = null; }) +
        (dr.made ? pick('Assist', team, ed.ast, v => { ed.ast = v === dr.pid ? null : v; }, [['No assist', null]]) : '<div class="small muted">A miss needs a rebound after it; check the next play after saving.</div>');
    } else if (dr.k === 'reb') body = pick('Rebound by (' + tn(team) + ')', team, dr.pid || null, v => { dr.pid = v; }, [[tn(team) + ' team rebound', null]]);
    else if (dr.k === 'to') {
      const tys = E.TO_TYPES.map(([lab]) => [lab, lab]); if (dr.ty && !tys.some(x => x[1] === dr.ty)) tys.push([dr.ty, dr.ty]);
      body = pick('Turnover by (' + tn(team) + ')', team, dr.pid, v => { dr.pid = v; }) + choose('Type', tys, dr.ty, v => { dr.ty = v; });
      if (dr.stealer !== undefined && /Stolen|Bad pass/.test(dr.ty)) body += pick('Caused by (' + tn(E.other(team)) + ')', E.other(team), dr.stealer || null, v => { dr.stealer = v; }, [['No steal', null], ['Team / unsure', 'team']]);
    } else if (dr.k === 'foul') body = dr.bench ? '<p class="muted">Bench technicals can only be removed.</p>' : pick('Foul by (' + tn(team) + ') · ' + dr.ty, team, dr.pid || null, v => { dr.pid = v; }, [['Player unknown', null]]);
    else if (dr.k === 'ob') body = pick('Defender', 'w', dr.pid, v => { dr.pid = v; }) + choose('On-ball result', E.OB_RESULTS.map(([lab, r]) => [lab, r]), dr.r, v => { dr.r = v; });
    else if (dr.k === 'ft') {
      const fts = dr.fts || (dr.fts = E.ftList(dr).slice());
      body = pick('Shooter', team, dr.pid, v => { dr.pid = v; }) + fts.map((x, i) => choose('Free throw ' + (i + 1), [['Made', 1], ['Missed', 0]], x ? 1 : 0, v => { fts[i] = v; })).join('') +
        '<div class="small muted">The number of free throws can\'t change here; remove the trip and add it again if it was wrong.</div>';
    } else if (dr.k === 'timeout') body = choose('Called by', [[tn('w'), 'w'], [tn('o'), 'o']], dr.team, v => { dr.team = v; }) + choose('Timeout', [['Full', 0], ['30-second', 1]], dr.kind, v => { dr.kind = v; });
    else if (dr.k === 'ptype') body = choose('Possession tag', E.PLAY_TYPES.map(x => [x, x]), E.normPlay(dr.v), v => { dr.v = v; });
    else if (dr.k === 'dfix') body = choose(dr.team === 'o' ? 'Our defense this possession' : 'Their defense this possession', (dr.team === 'o' ? E.OUR_D : E.THEIR_D).map(x => [x, x]), dr.v, v => { dr.v = v; });
    else body = pick('Player', team, dr.pid, v => { dr.pid = v; });
    const title = (S.d.log.find(l => l.id === ed.id) || {}).text || '';
    return '<div class="overlay"><div class="row"><h1>Edit play</h1><span class="muted" style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(title) + '</span><button class="btn ghost" ' + A(() => { S.edit = null; S.overlay = S.review ? 'review' : 'plays'; render(); }) + '>Cancel</button><button class="btn pri" style="min-width:140px;height:52px" ' + A(saveEdit) + '>Save</button></div>' +
      '<div class="scroll" style="flex:1;display:flex;flex-direction:column;gap:12px">' + body + '</div></div>';
  }
  async function saveEdit() {
    const ed = S.edit, ev = S.events.find(e => e.id === ed.id); if (!ev) return;
    const keep = { id: ev.id, gameId: ev.gameId, seq: ev.seq, at: ev.at };
    Object.keys(ev).forEach(k => delete ev[k]); Object.assign(ev, ed.draft, keep);
    if (ev.k === 'shot' && ev.x != null) { /* keep the court spot; a 2/3 change only fixes the value */ }
    await DB.put('events', ev);
    if (ev.k === 'shot') {
      const i = S.events.indexOf(ev);
      if (ed.astId && (!ev.made || !ed.ast)) { await DB.del('events', ed.astId); S.events.splice(S.events.findIndex(e => e.id === ed.astId), 1); }
      else if (ed.astId && ed.ast) { const a = S.events.find(e => e.id === ed.astId); a.pid = ed.ast; await DB.put('events', a); }
      else if (!ed.astId && ed.ast && ev.made) {
        const nx = S.events[i + 1], seq = nx ? ev.seq + (nx.seq - ev.seq) / 2 : ev.seq + 1;
        const a = { id: uid('e'), gameId: S.game.id, seq, at: Date.now(), k: 'ast', pid: ed.ast, inserted: true };
        await DB.put('events', a); S.events.splice(i + 1, 0, a);
      }
    }
    if (S.review) { ev.filmEdit = true; await DB.put('events', ev); }
    S.edit = null; S.d = E.replay(S.game, S.events); S.overlay = S.review ? 'review' : 'plays'; render(); toast('Play updated · stats recalculated');
  }
  /* a substitution never interrupts what was in progress (free throws, a foul, a rebound): it is held and restored */
  /* a timeout can be called in the middle of any prompt (free throws, rebound pick...); that prompt comes back afterward */
  /* pick the five on the floor from the whole roster; outs/ins are worked out from who is on now */
  function vFive() {
    const d = S.d, g = S.game, st = S.pend.subTeam || 'w', five = S.pend.five;
    const roster = (st === 'w' ? g.ours : g.opp).roster.map(r => r.id).filter(id => P(id)).sort((a, b) => E.byNum(P(a), P(b)));
    const on = d.on[st], outs = on.filter(id => !five.includes(id)), ins = five.filter(id => !on.includes(id));
    const full = five.length === 5;
    const b = id => { const p = P(id), sel = five.includes(id), fo = p.pf >= d.rules.foulOut;
      return '<button class="btn subt" ' + (fo && !sel ? 'disabled ' : '') + 'style="' + (sel ? 'border:3px solid ' + col(st) + ';background:' + tint(st) : '') + '" ' + A(() => { const i = five.indexOf(id); if (i >= 0) five.splice(i, 1); else if (five.length < 5) five.push(id); else toast('Five already picked · tap one to remove'); render(); }) + '><span class="num" style="font-size:26px;min-width:44px">' + esc(p.num) + '</span><span style="flex:1">' + esc(p.name || '') + ' <span class="muted small">' + p.pf + ' PF' + (fo ? ' · fouled out' : '') + (on.includes(id) ? ' · on floor now' : '') + '</span></span>' + (sel ? '<b style="color:' + col(st) + '">IN</b>' : '') + '</button>'; };
    const nm = id => '#' + P(id).num;
    const summary = !full ? '<span class="muted" style="font-size:16px">Tap the five who will be on the floor · ' + five.length + ' of 5</span>' : !outs.length ? '<span class="muted" style="font-size:16px">Same five already on the floor · nothing changes</span>' :
      '<span style="font-size:16px"><span style="color:var(--amber)">OUT</span> ' + outs.map(nm).join(' ') + ' &nbsp; <span style="color:' + col(st) + '">IN</span> ' + ins.map(nm).join(' ') + '</span>';
    const confirm = () => { if (!full) return; if (!outs.length) { closeSub(); return; } const gt = gtOf('gt'), o2 = outs.slice(), i2 = ins.slice(); S.overlay = null; const held = S.held; S.held = null;
      add({ k: 'sub', team: st, outs: o2, ins: i2, gt }, held, () => ({ team: st, title: tn(st) + ' substitution', big: gt, sub: 'OUT ' + o2.map(nm).join(' ') + ' → IN ' + i2.map(nm).join(' '), level: 'ok' })); };
    return '<div class="overlay"><div class="row"><h1>New five · ' + esc(tn(st)) + '</h1><button class="btn" ' + A(() => { S.pend = { subTeam: st, out: [], in: [], gt: S.pend.gt }; render(); }) + '>← One-for-one subs</button><button class="btn" ' + A(() => { S.pend.five = (g.starters[st] || []).filter(id => P(id) && P(id).pf < d.rules.foulOut); render(); }) + '>Starters</button><button class="btn" ' + A(() => { S.pend.five = []; render(); }) + '>Clear</button><span style="margin-left:16px">' + timeField('gt') + '</span><button class="btn ghost" style="margin-left:auto" ' + A(closeSub) + '>Cancel</button></div>' +
      '<div class="scroll" style="flex:1;display:grid;grid-template-columns:1fr 1fr;gap:8px;align-content:start">' + roster.map(b).join('') + '</div>' +
      '<div class="subsum" style="border-color:' + (full ? col(st) : 'var(--line2)') + '"><div style="flex:1">' + summary + '</div><button class="btn pri" style="height:64px;min-width:200px;font-size:18px" ' + (full ? '' : 'disabled ') + A(confirm) + '>' + (full && outs.length ? 'Confirm ' + outs.length + ' change' + (outs.length > 1 ? 's' : '') : full ? 'Done' : 'Pick ' + (5 - five.length) + ' more') + '</button></div></div>';
  }
  function openTimeout() { if (S.mode !== 'idle' && S.mode !== 'timeout') S.held = { mode: S.mode, pend: S.pend }; S.mode = 'timeout'; S.pend = {}; render(); }
  function restoreHeld() { const h = S.held; S.held = null; S.mode = h ? h.mode : 'idle'; S.pend = h ? h.pend : {}; render(); }
  function heldNote(h) { return /^ft/.test(h.mode) ? 'Free throws' : /^reb/.test(h.mode) ? 'Rebound' : h.mode === 'assist' ? 'Assist' : 'Your last entry'; }
  function openSub() { if (S.mode !== 'idle' && S.mode !== 'timeout') S.held = { mode: S.mode, pend: S.pend }; S.overlay = 'sub'; S.pend = { subTeam: 'w', out: [], in: [] }; S.mode = 'idle'; render(); }
  function closeSub() { const h = S.held; S.held = null; S.overlay = null; S.mode = h ? h.mode : 'idle'; S.pend = h ? h.pend : {}; render(); }
  async function addPlayer() {
    const inp = $('#addNum'), num = (inp && inp.value || '').trim(); if (!/^\d{1,2}$/.test(num)) { toast('Enter a jersey number'); return; }
    const st = S.pend.subTeam || 'w', team = st === 'w' ? S.game.ours : S.game.opp;
    if (team.roster.find(p => p.num === num)) { toast('#' + num + ' is already listed'); return; }
    const id = uid('p'); team.roster.push({ id, num, name: '' }); team.roster.sort(E.byNum);
    await DB.put('games', S.game);
    S.d = E.replay(S.game, S.events); render(); toast('#' + num + ' added');
  }

  /* ---------------- start ---------------- */
  async function boot() {
    try { await DB.open(); } catch (e) { $('#app').innerHTML = '<p style="padding:20px">This browser is blocking local storage, so games can\'t be saved. Open Hoops Lab from the Home Screen icon in Safari.</p>'; return; }
    S.persist = await DB.persist();
    const lv = await DB.get('meta', 'level'); if (lv && LEVEL_NAME[lv.value]) S.level = lv.value;
    await loadAll();
    const last = await DB.get('meta', 'lastGame');
    const lg = last && S.games.find(g => g.id === last.value && g.status !== 'final');
    if (lg) { await openGame(lg.id); toast('Resumed your game in progress'); }
    else render();
  }
  window.addEventListener('pagehide', () => {}); // every event is already saved when tapped
  /* keep the iPad screen awake while a game is open (Safari 16.4+); silently skipped if unsupported */
  let wake = null;
  async function keepAwake() { try { if (S.view === 'live' && navigator.wakeLock && document.visibilityState === 'visible' && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { wake = null; } }
  document.addEventListener('visibilitychange', keepAwake); document.addEventListener('click', keepAwake);
  window.HLUI = { S, render, openGame };
  boot();
})();
