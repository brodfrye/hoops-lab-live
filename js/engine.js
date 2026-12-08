/* Hoops Lab Live — game engine.
   The game is an append-only list of events. State is always rebuilt by
   replaying the events through apply(), so undo / delete / correction
   never leaves stats out of sync. Works in the browser and in Node. */
(function (root) {
  'use strict';
  const RULES = {
    WIAA: { id: 'WIAA', name: 'WIAA (Wisconsin)', periods: 2, periodSec: 18 * 60, bonus1: 7, bonus2: 10, foulOut: 5, timeouts: [3, 2], troubleFirst: 3, trouble: 4 }
  };
  const OUR_D = ['Man', '23 zone', '22 press', '90 press'];
  /* a full-court press falls back into a half-court defense once it is broken */
  /* defensive phases. A press runs until the opponent crosses half court ("press broken"); the rest of that possession is its own
     phase (22→23, 90→Man), kept apart from possessions that start in the half-court 23 or Man. Any opponent possession tagged FB
     is Transition D as a whole. */
  const PRESS_FALLBACK = { '22 press': '22→23', '90 press': '90→Man' };
  /* a press can only be set on a dead ball. A possession that starts live (defensive rebound, steal, opening tip) with a press
     selected is played in that press's half-court defense instead, or as Transition if it is tagged FB */
  const LIVE_HALF = { '22 press': '23 zone', '90 press': 'Man', 'Man Press': 'Man', 'Zone Press': 'Zone' };
  /* report rows: one per defense. A press row covers the whole possession, before and after the break; the press-broken tap
     still splits it inside the press section (turnovers before half court, broken %, what happened after the break) */
  const PHASES = [['Man', 'Man'], ['23 zone', '23 Zone'], ['22 press', '22 Press → 23'], ['90 press', '90 Press → Man'], ['Transition', 'Transition D']];
  /* names for the live screen, which still knows the moment the press is broken */
  const LIVE_NAMES = { 'Man': 'Man', '23 zone': '23 Zone', '22 press': '22 Press', '22→23': '22 → 23 Zone', '90 press': '90 Press', '90→Man': '90 → Man', 'Transition': 'Transition D' };
  /* custom defenses added by the staff (e.g. 1-3-1). Each is { v: name, press: bool, half: defense a press falls back to,
     hidden: bool }. They are added to the shared lists in place, so every screen and report picks them up. A hidden defense
     stays known (old games that used it still report it) but is not offered on the live screen. */
  const BASE_LIVE_NAMES = Object.assign({}, LIVE_NAMES), BASE_OUR_D = OUR_D.slice(), BASE_PHASES = PHASES.slice(), BASE_FALL = Object.assign({}, PRESS_FALLBACK), BASE_LIVE = Object.assign({}, LIVE_HALF);
  let CUSTOM = [];
  function setOurDefs(list) {
    const seen = {}; CUSTOM = (list || []).filter(x => x && x.v && !BASE_OUR_D.includes(x.v) && !seen[x.v] && (seen[x.v] = 1));
    const lab = k => (PHASES.find(p => p[0] === k) || BASE_PHASES.find(p => p[0] === k) || CUSTOM.map(c => [c.v, c.v]).find(p => p[0] === k) || [k, k])[1];
    OUR_D.length = 0; BASE_OUR_D.concat(CUSTOM.filter(c => !c.hidden).map(c => c.v)).forEach(v => OUR_D.push(v));
    Object.keys(PRESS_FALLBACK).forEach(k => delete PRESS_FALLBACK[k]); Object.assign(PRESS_FALLBACK, BASE_FALL);
    Object.keys(LIVE_HALF).forEach(k => delete LIVE_HALF[k]); Object.assign(LIVE_HALF, BASE_LIVE);
    const extra = [];
    Object.keys(LIVE_NAMES).forEach(k => delete LIVE_NAMES[k]); Object.assign(LIVE_NAMES, BASE_LIVE_NAMES);
    CUSTOM.forEach(c => {
      LIVE_NAMES[c.v] = c.v;
      if (c.press) { const half = c.half || 'Man', key = c.v + '→' + half; PRESS_FALLBACK[c.v] = key; LIVE_HALF[c.v] = half; extra.push([c.v, c.v + ' → ' + lab(half)]); LIVE_NAMES[key] = c.v + ' → ' + lab(half); }
      else extra.push([c.v, c.v]);
    });
    PHASES.length = 0; BASE_PHASES.filter(p => p[0] !== 'Transition').concat(extra, BASE_PHASES.filter(p => p[0] === 'Transition')).forEach(p => PHASES.push(p));
  }
  const ourDefs = () => CUSTOM.slice();
  const THEIR_D = ['Man', 'Man Press', 'Zone', 'Zone Press'];
  /* opponent defense, as our offense sees it: a press possession switches to its half-court defense when we break it */
  const OPP_FALLBACK = { 'Man Press': 'Man Press→Man', 'Zone Press': 'Zone Press→Zone' };
  const OPP_PHASES = [['Man', 'Man'], ['Man Press', 'Man Press → Man'], ['Zone', 'Zone'], ['Zone Press', 'Zone Press → Zone'], ['Press', 'Press (older games)'], ['Transition', 'Transition O']];
  const TO_TYPES = [['Stolen dribble', 'steal'], ['Bad pass', 'pass'], ['Travel', 'dead'], ['Offensive foul', 'off'], ['Out of bounds', 'dead'], ['Violation', 'dead'], ['Other', 'dead']];
  const FOUL_TYPES = ['Shooting', 'Common', 'Offensive / charge', 'Loose ball', 'Technical', 'Intentional / flagrant'];
  const OB_RESULTS = [['Good', 'good'], ['Forced pickup', 'fpu'], ['Beat left', 'bl'], ['Beat right', 'br'], ['Straight line', 'sl']];
  /* possession play types: FB (fast break) and BLOB. Older games' 'Transition' tags count as FB; SLOB is no longer tracked. */
  const PLAY_TYPES = ['FB', 'BLOB'];
  const normPlay = v => (v === 'Transition' ? 'FB' : v === 'FB' || v === 'BLOB' ? v : null);
  const byNum = (a, b) => (parseInt(a.num, 10) - parseInt(b.num, 10)) || String(a.num).localeCompare(String(b.num));
  /* categories no longer tracked (v2.1). Old events of these kinds stay saved on the iPad but replay skips them,
     so they count toward nothing: paint touches, ball reversals, screen assists, FT assists, closeouts */
  const RETIRED = { pt: 1, rev: 1, sast: 1, ftast: 1, co: 1 };

  const other = t => (t === 'w' ? 'o' : 'w');
  function isThree(x, y) { return y <= 5.25 ? Math.abs(x) >= 19.75 : Math.hypot(x, y - 5.25) >= 19.75; }
  function zoneOf(x, y) {
    const d = Math.hypot(x, y - 5.25);
    if (isThree(x, y)) return y < 14 ? 'Corner 3' : Math.abs(x) > 8 ? 'Wing 3' : 'Top 3';
    if (d < 4) return 'Rim';
    if (Math.abs(x) < 6 && y < 19) return 'Paint';
    return 'Midrange';
  }
  function zoneName(x, y) {
    const side = x < -3 ? 'left ' : x > 3 ? 'right ' : '';
    const z = zoneOf(x, y);
    return { 'Corner 3': side + 'corner 3', 'Wing 3': side + 'wing 3', 'Top 3': 'top of the key 3', Rim: 'at the rim', Paint: 'paint', Midrange: side + 'midrange' }[z];
  }
  function parseClock(s) { // "11:40" or "1140" -> seconds remaining in the half
    if (s == null || s === '') return null;
    s = String(s).trim();
    let m, sec;
    if (s.includes(':')) { [m, sec] = s.split(':').map(Number); }
    else if (/^\d{3,4}$/.test(s)) { m = Number(s.slice(0, -2)); sec = Number(s.slice(-2)); }
    else if (/^\d{1,2}$/.test(s)) { m = Number(s); sec = 0; }
    else return null;
    if (!isFinite(m) || !isFinite(sec) || sec > 59) return null;
    return m * 60 + sec;
  }
  function fmtClock(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }

  function blankPlayer(id, t, num, name) {
    return { id, t, num, name, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, reb: 0, oreb: 0, ast: 0, fd: 0, stl: 0, blk: 0, defl: 0, chg: 0, to: 0, pf: 0, boxmiss: 0, lb: 0, pm: 0, astPts: 0, onFgm: 0, orebOpp: 0, drebOpp: 0,
      ob: { n: 0, good: 0, fpu: 0, bl: 0, br: 0, sl: 0 }, recent: [], secs: 0, since: null };
  }
  /* game = { rules, ours:{name,short,color,roster:[{id,num,name}]}, opp:{...}, starters:{w:[ids],o:[ids]} } */
  function newState(game) {
    const R = Object.assign({}, RULES[game.rules || 'WIAA']);
    if (game.periodSec) R.periodSec = game.periodSec;
    const players = {};
    game.ours.roster.forEach(p => { players[p.id] = blankPlayer(p.id, 'w', p.num, p.name); });
    game.opp.roster.forEach(p => { players[p.id] = blankPlayer(p.id, 'o', p.num, p.name); });
    const d = { rules: R, score: { w: 0, o: 0 }, halfScore: [], half: 1, tf: { w: 0, o: 0 }, tos: { w: R.timeouts.slice(), o: R.timeouts.slice() },
      poss: 'w', ourD: 'Man', theirD: 'Man', players, on: { w: game.starters.w.slice(), o: game.starters.o.slice() },
      shots: [], log: [], possList: [], curPts: 0, cur: blankPoss(), toList: [], teamReb: { w: { o: 0, d: 0 }, o: { o: 0, d: 0 } }, arrow: null, lastShot: null, benchT: { w: 0, o: 0 },
      evals: [], lastClock: R.periodSec, final: false, tipped: false, dph: 'Man', oph: 'Man' };
    ['w', 'o'].forEach(t => { sortOn(d, t); d.on[t].forEach(id => { if (players[id]) players[id].since = R.periodSec; }); });
    return d;
  }
  /* free-throw results live in ev.fts (v1.4+); games saved earlier kept them in ev.seq */
  const ftList = ev => (Array.isArray(ev.fts) ? ev.fts : Array.isArray(ev.seq) ? ev.seq : []);
  /* value of the basket an assist or screen assist created */
  const shotVal = d => (d.lastShot && d.lastShot.made ? (d.lastShot.three ? 3 : 2) : 0);
  function blankPoss() { return { play: null, oreb: 0, scPts: 0, ato: null, segs: {}, dStart: null, broken: false, acts: 0, evIds: [] }; }
  /* ---- defensive phases: every opponent possession starts in the defense selected in Our D; "press broken"
     switches the rest of that possession to the half-court fallback. Each stat is charged to the phase active
     when it happened. ---- */
  const blankDef = () => ({ pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 0, oreb2: 0, oreb3: 0, orebFt: 0, dreb: 0, to: 0, stl: 0, pf: 0, spf: 0, sc: 0, scOpp: 0, scFga: 0, scFgm: 0, pl: {} });
  /* the defensive segment a stat belongs to: the opponent possession in progress, or the one that just ended (an and-one foul) */
  function segOf(d, s, t) {
    t = t || 'o';
    let c = d.poss === t ? d.cur : null;
    if (!c) { const lp = d.possList[d.possList.length - 1]; if (lp && lp.team === t) c = lp; }
    if (!c) return blankDef();
    c.segs = c.segs || {}; return c.segs[s] || (c.segs[s] = blankDef());
  }
  const segPl = (z, pid) => z.pl[pid] || (z.pl[pid] = { pf: 0, blk: 0, stl: 0, chg: 0, defl: 0, lb: 0 });
  /* the segment of team t's possession, in the defense being played against it (our D for 'o', their D for 'w') */
  const segT = (d, t) => segOf(d, t === 'o' ? d.dph : d.oph, t);
  function markPhase(d, s, t) { t = t || 'o'; if (d.poss === t) segOf(d, s, t); }
  function startDefPoss(d) {
    const ph = v => (d.cur.live && LIVE_HALF[v] ? LIVE_HALF[v] : v);
    if (d.poss === 'o') { const v = ph(d.ourD); d.dph = v; d.cur.dStart = v; markPhase(d, v); }
    else { const v = ph(d.theirD); d.oph = v; d.cur.dStart = v; markPhase(d, v, 'w'); }
  }
  /* a defense tapped before anything has happened in the possession is the defense that possession started in */
  /* a defense tapped before anything has happened in the possession is the defense that possession started in.
     A tap is the coach saying what is on the floor, so it is honored as is, even a press after a live ball
     (only the press carried over from the previous possession drops to 23 / Man on a live-ball start) */
  function freshStart(d, t, v) { if (d.poss === t && !d.cur.acts && !d.curPts) { d.cur.segs = {}; d.cur.dStart = v; d.cur.broken = false; } return v; }
  function countDefPoss() { /* defensive possessions are counted from the possession list (defAgg) */ }

  /* on-court list is always kept in jersey order, whatever order players came in */
  function sortOn(d, t) { d.on[t] = d.on[t].filter(id => d.players[id]).sort((a, b) => byNum(d.players[a], d.players[b])); }
  function possRec(d, how) { const c = d.cur; return { team: d.poss, pts: d.curPts, ourD: d.poss === 'o' ? d.dph : d.ourD, dStart: c.dStart, broken: c.broken, segs: c.segs, acts: c.acts, evIds: c.evIds, theirD: d.theirD, half: d.half, how, live: !!c.live, play: c.play, oreb: c.oreb, scPts: c.scPts, ato: c.ato, onW: d.on.w.slice(), onO: d.on.o.slice() }; }
  const tname = (d, t, game) => (t === 'w' ? (game ? game.ours.short : 'WHS') : (game ? game.opp.short : 'OPP'));

  function endPoss(d, how, live) {
    if (how !== 'gap' || d.curPts) { countDefPoss(d, how); d.possList.push(possRec(d, how || 'other')); }
    d.poss = other(d.poss); d.curPts = 0; d.cur = blankPoss(); d.cur.live = !!live; d.lastShot = null; startDefPoss(d);
    if (d.atoPending === d.poss) { d.cur.ato = d.poss; d.atoPending = null; }
  }
  function addPts(d, team, n) { d.score[team] += n; d.on[team].forEach(id => { if (d.players[id]) d.players[id].pm += n; }); d.on[other(team)].forEach(id => { if (d.players[id]) d.players[id].pm -= n; }); if (team === d.poss) { d.curPts += n; if (d.cur.oreb) d.cur.scPts += n; const z = segT(d, team); z.pts += n; if (d.cur.oreb) z.sc += n; } }
  function tag(p) { return '#' + p.num + ' ' + p.name; }
  function closeStints(d, atSec) {
    Object.values(d.players).forEach(p => { if (p.since != null) { p.secs += Math.max(0, p.since - atSec); p.since = null; } });
  }

  /* apply one event to the state (mutates d). game gives team names for log text. */
  function apply(d, ev, game) {
    const T = t => tname(d, t, game);
    const P = id => d.players[id];
    const say = text => { // each line keeps half, team and kind so the play list can show and filter them
      const q = ev.pid && d.players[ev.pid];
      const team = q ? q.t : ev.team ? ev.team : (ev.k === 'ourD' || ev.k === 'pbrk') ? 'w' : ev.k === 'theirD' ? 'o' : null;
      d.log.push({ id: ev.id, text, half: d.half, team, k: ev.k, clock: d.lastClock, score: { w: d.score.w, o: d.score.o } });
    };
    if (ev.gt != null) { const s = parseClock(ev.gt); if (s != null) d.lastClock = s; }
    if (RETIRED[ev.k]) return d;
    const c0 = d.cur; let owner = null;
    switch (ev.k) {
      case 'tip': d.poss = ev.team; d.cur = blankPoss(); d.cur.live = true; startDefPoss(d); d.arrow = other(ev.team); d.tipped = true; say('Opening tip · ' + T(ev.team) + ' · arrow to ' + T(other(ev.team))); break;
      case 'shot': {
        const q = P(ev.pid); if (!q) break;
        if (q.t !== d.poss) endPoss(d, 'gap'); // a play added later can leave the ball with the wrong team; the shooter's team must have it
        q.fga++; if (ev.three) q.tpa++; q.recent.push(ev.made ? 1 : 0); d.cur.acts++;
        const zs = segT(d, q.t); zs.fga++; if (ev.three) zs.tpa++; if (ev.made) { zs.fgm++; if (ev.three) zs.tpm++; } if (d.cur.oreb) { zs.scFga++; if (ev.made) zs.scFgm++; }
        if (!ev.made) d.lastMiss = ev.three ? '3' : '2';
        d.shots.push({ possN: d.possList.length, id: ev.id, t: q.t, x: ev.x, y: ev.y, made: !!ev.made, pid: ev.pid, half: d.half, blocked: !!ev.blocked, three: !!ev.three, ourD: d.ourD, theirD: d.theirD, play: normPlay(ev.play) || (q.t === d.poss ? d.cur.play : null), second: d.cur.oreb > 0 && q.t === d.poss });
        if (normPlay(ev.play) && q.t === d.poss && !d.cur.play) d.cur.play = normPlay(ev.play);
        say(tag(q) + ' · ' + (ev.three ? '3PT' : '2PT') + ' ' + (ev.made ? 'make' : ev.blocked ? 'blocked' : 'miss') + (ev.play ? ' · ' + ev.play : '') + (ev.x == null ? ' (no spot)' : ''));
        if (ev.made) { d.on[q.t].forEach(id => { if (d.players[id]) d.players[id].onFgm++; }); q.fgm++; if (ev.three) q.tpm++; const v = ev.three ? 3 : 2; q.pts += v; addPts(d, q.t, v); endPoss(d, 'made'); d.lastShot = { id: ev.id, pid: ev.pid, made: true, three: !!ev.three, team: q.t }; }
        else d.lastShot = { pid: ev.pid, made: false, three: !!ev.three, team: q.t, shotId: ev.id, open: true, z: zs, sc: d.cur.oreb > 0 };
        break;
      }
      case 'ast': { const q = P(ev.pid); if (q) { q.ast++; q.astPts += shotVal(d); say('Assist ' + tag(q)); }
        // the basket ended its possession before the assist was entered: file the assist with that possession
        if (d.lastShot && d.lastShot.made) { for (let i = d.possList.length - 1; i >= 0 && i >= d.possList.length - 3; i--) if ((d.possList[i].evIds || []).includes(d.lastShot.id)) { owner = d.possList[i]; break; } }
        break; }
      case 'blk': { const q = P(ev.pid); if (q) { q.blk++; if (q.t === 'w' && d.poss === 'o') segPl(segOf(d, d.dph), q.id).blk++; say(tag(q) + ' · block'); } break; }
      case 'reb': {
        const off = ev.team === d.poss; d.cur.acts++;
        { const z = segT(d, d.poss); if (off) { z.oreb++; z.scOpp++; z[{ 2: 'oreb2', 3: 'oreb3', ft: 'orebFt' }[d.lastMiss || '2']]++; } else z.dreb++; }
        d.on[d.poss].forEach(id => { if (d.players[id]) d.players[id].orebOpp++; }); d.on[other(d.poss)].forEach(id => { if (d.players[id]) d.players[id].drebOpp++; });
        if (!ev.pid) d.teamReb[ev.team][off ? 'o' : 'd']++;
        if (ev.pid) { const q = P(ev.pid); q.reb++; if (off) q.oreb++; say(tag(q) + ' · ' + (off ? 'O-reb' : 'D-reb')); }
        else say(T(ev.team) + ' team ' + (off ? 'O-reb' : 'D-reb'));
        if (off) d.cur.oreb++;
        if (d.lastShot) d.lastShot.open = false;
        if (!off) endPoss(d, 'miss', true); // defensive rebound: live ball
        break;
      }
      case 'boxout': { const q = P(ev.pid); if (q) { q.boxmiss++; say(tag(q) + ' · missed box-out'); } break; }
      case 'to': {
        const q = P(ev.pid); if (!q) break; if (q.t !== d.poss) endPoss(d, 'gap'); q.to++; d.cur.acts++; { const z = segT(d, q.t); z.to++; if (ev.stealer && ev.stealer !== 'team' && P(ev.stealer)) { z.stl++; if (q.t === 'o') segPl(z, ev.stealer).stl++; } } d.toList.push({ half: d.half, t: q.t, ty: ev.ty, steal: !!(ev.stealer && ev.stealer !== 'team' && P(ev.stealer)), off: false });
        let txt = tag(q) + ' · TO (' + ev.ty.toLowerCase() + ')';
        if (ev.stealer && ev.stealer !== 'team') { const s = P(ev.stealer); if (s) { s.stl++; txt += ' · steal ' + tag(s); } }
        say(txt); endPoss(d, 'TO', !!ev.stealer); // a steal (or a pass picked off) is live; travel, out of bounds, violations are dead
        break;
      }
      case 'foul': {
        const team = ev.team, offensive = ev.ty === 'Offensive / charge' || (ev.ty === 'Common' && team === d.poss);
        d.tf[team]++; d.cur.acts++;
        // the offense this foul belongs to: the team with the ball, or the team that just scored (and-one)
        const offT = d.poss === 'o' || (d.lastShot && d.lastShot.made && d.lastShot.team === 'o') ? 'o' : (ev.ty === 'Shooting' && d.lastShot && d.lastShot.made && d.lastShot.team === 'w') ? 'w' : d.poss;
        { const z = segT(d, offT); if (team !== offT && !ev.bench) { z.pf++; if (ev.ty === 'Shooting') z.spf++; if (ev.pid && team === 'w') segPl(z, ev.pid).pf++; } if (team === offT && offensive && ev.pid) z.to++; }
        let who = T(team) + (ev.bench ? ' bench / coach' : ' team');
        if (ev.bench) d.benchT[team]++;
        if (ev.pid) { const q = P(ev.pid); q.pf++; who = tag(q); if (offensive) q.to++; }
        if (offensive && ev.pid) d.toList.push({ half: d.half, t: team, ty: 'Offensive foul', steal: false, off: true });
        const nf = d.tf[team];
        const bonusTxt = !offensive && !ev.bench && ['Common', 'Loose ball'].includes(ev.ty) ? (nf >= d.rules.bonus2 ? ' · double bonus' : nf >= d.rules.bonus1 ? ' · 1-and-1' : '') : '';
        say(who + ' · ' + (ev.bench ? 'technical' : 'foul (' + ev.ty.toLowerCase() + ')') + (ev.pid ? ' · ' + P(ev.pid).pf + ' PF' : '') + bonusTxt);
        if (offensive && d.poss === team) endPoss(d, 'TO');
        else if (ev.ty === 'Loose ball' && nf < d.rules.bonus1 && d.poss === team) endPoss(d, 'other');
        break;
      }
      case 'fdrawn': { const q = P(ev.pid); if (q) { q.fd++; say(tag(q) + ' · foul drawn'); } break; }
      case 'ptype': { // BLOB / FB tag for the possession; tapped right after a make, it tags the possession that just scored
        const v = normPlay(ev.v);
        const just = ev.prev && d.lastShot && d.lastShot.made && d.lastShot.team !== d.poss && d.possList.length ? d.possList[d.possList.length - 1] : null;
        if (just) { owner = just; just.play = v; const s = d.shots.find(x => x.id === d.lastShot.id); if (s) s.play = v; }
        else { d.cur.play = v; d.shots.forEach(s => { if (s.possN === d.possList.length && s.t === d.poss) s.play = v; }); }
        say((v ? v + ' · ' : 'Play type cleared · ') + T(just ? just.team : d.poss) + ' possession'); break;
      }
      case 'charge': { const q = P(ev.pid); if (q) { q.chg++; if (q.t === 'w') { const lp = d.possList[d.possList.length - 1]; if (lp && lp.team === 'o' && lp.segs) { const ks = Object.keys(lp.segs); if (ks.length) segPl(lp.segs[ks[ks.length - 1]], q.id).chg++; } } say(tag(q) + ' · charge taken'); } break; }
      case 'ft': {
        const q = P(ev.pid); if (!q) break;
        if (ev.erase && d.lastShot && !d.lastShot.made && d.lastShot.open && d.lastShot.pid === ev.pid) {
          const s = d.lastShot, i = d.shots.findIndex(x => x.id === s.shotId);
          q.fga--; if (s.three) q.tpa--; q.recent.pop(); if (i >= 0) d.shots.splice(i, 1); if (s.z) { s.z.fga--; if (s.three) s.z.tpa--; if (s.sc) s.z.scFga--; }
          say('Fouled on the shot · miss removed from FGA');
        }
        if (ev.andOne && d.poss !== q.t) { const lp = d.possList[d.possList.length - 1]; if (lp && lp.team === q.t && lp.how === 'made') { d.possList.pop(); d.poss = q.t; d.curPts = lp.pts; d.cur = Object.assign(blankPoss(), { play: lp.play, oreb: lp.oreb, scPts: lp.scPts, ato: lp.ato, segs: lp.segs || {}, dStart: lp.dStart || null, broken: !!lp.broken, acts: lp.acts || 0, evIds: lp.evIds || [] }); } }
        const fts = ftList(ev);
        const made = fts.reduce((a, b) => a + b, 0), lastMiss = fts[fts.length - 1] === 0;
        d.cur.acts++; if (q.t === d.poss && !ev.tech) { const z = segT(d, q.t); z.fta += fts.length; z.ftm += made; }
        if (lastMiss) d.lastMiss = 'ft';
        q.fta += fts.length; q.ftm += made; q.pts += made; if (!(ev.tech && /tech/i.test(ev.label || 'technical'))) q.fd++; addPts(d, q.t, made);
        say(tag(q) + ' · FT ' + made + '/' + fts.length + (ev.label ? ' (' + ev.label + ')' : ''));
        d.lastShot = null;
        if (ev.tech) { if (d.poss !== q.t) endPoss(d, 'other'); }
        else if (!lastMiss && d.poss === q.t) endPoss(d, 'made');
        break;
      }
      case 'defl': { const q = P(ev.pid); if (q) { q.defl++; if (q.t === 'w' && d.poss === 'o') segPl(segOf(d, d.dph), q.id).defl++; d.evals.push({ kind: 'defl', pid: ev.pid, ourD: d.ourD, half: d.half }); say(tag(q) + ' · deflection'); } break; }
      case 'ob': {
        const q = P(ev.pid); if (!q || !(ev.r in q.ob)) break;
        q.ob.n++; q.ob[ev.r]++; if (ev.r === 'fpu') q.ob.good++;
        d.evals.push({ kind: 'ob', pid: ev.pid, r: ev.r, ourD: d.ourD, half: d.half });
        const lab = (OB_RESULTS.find(x => x[1] === ev.r) || [String(ev.r)])[0];
        say(tag(q) + ' · on-ball ' + lab.toLowerCase() + ' · ' + d.ourD);
        break;
      }
      case 'sub': {
        const at = parseClock(ev.gt) ?? d.lastClock;
        ev.outs.forEach((id, i) => {
          const o = P(id), n = P(ev.ins[i]);
          if (o && o.since != null) { o.secs += Math.max(0, o.since - at); o.since = null; }
          if (n) n.since = at;
        });
        d.on[ev.team] = d.on[ev.team].filter(id => !ev.outs.includes(id)).concat(ev.ins.filter(id => P(id)));
        sortOn(d, ev.team);
        say(T(ev.team) + ' sub ' + fmtClock(at) + ' · in ' + ev.ins.map(id => '#' + P(id).num).join(' ') + ', out ' + ev.outs.map(id => '#' + P(id).num).join(' '));
        break;
      }
      case 'timeout': { d.tos[ev.team][ev.kind]--; if (d.poss === ev.team) { d.cur.ato = ev.team; d.atoPending = null; } else d.atoPending = ev.team; say(T(ev.team) + ' timeout · ' + (ev.kind === 0 ? 'full' : '30s') + (ev.gt ? ' · ' + ev.gt : '')); break; }
      case 'lb': { const q = P(ev.pid); if (q) { q.lb++; if (q.t === 'w' && d.poss === 'o') segPl(segOf(d, d.dph), q.id).lb++; say(tag(q) + ' · loose ball recovered'); } break; }
      case 'ourD': { d.ourD = ev.v; const v = freshStart(d, 'o', ev.v); d.dph = v; markPhase(d, v); say('Our D: ' + ev.v); break; }
      case 'pbrk': {
        const fb = PRESS_FALLBACK[d.dph];
        if (d.poss === 'o' && fb) { say((LIVE_NAMES[d.dph] || d.dph) + ' broken · crossed half court'); d.dph = fb; d.cur.broken = true; markPhase(d, fb); }
        break;
      }
      case 'theirD': { d.theirD = ev.v; const v = freshStart(d, 'w', ev.v); d.oph = v; markPhase(d, v, 'w'); say('Their D: ' + ev.v); break; }
      case 'obrk': { // we broke their press: the rest of our possession is against their half-court defense
        const fb = OPP_FALLBACK[d.oph];
        if (d.poss === 'w' && fb) { say(T('w') + ' broke the ' + d.oph.toLowerCase() + ' · crossed half court'); d.oph = fb; d.cur.broken = true; markPhase(d, fb, 'w'); }
        break;
      }
      case 'dfix': { // film review: the defense this possession actually started in (live selection is left alone)
        if (d.poss !== ev.team) break;
        const z = blankDef(); Object.keys(d.cur.segs || {}).forEach(k => addDef(z, d.cur.segs[k]));
        d.cur.segs = {}; d.cur.segs[ev.v] = z; d.cur.dStart = ev.v; d.cur.broken = false;
        if (ev.team === 'o') d.dph = ev.v; else d.oph = ev.v;
        say('Film: ' + (ev.team === 'o' ? 'our D' : 'their D') + ' this possession · ' + ev.v);
        break;
      }
      case 'review': break; // marker only
      case 'held': { const a = d.arrow || other(d.poss); say('Held ball · ' + T(a) + ' ball (arrow)'); if (d.poss !== a) endPoss(d, 'TO'); d.arrow = other(a); break; }
      case 'flip': endPoss(d, 'other'); say('Possession changed manually · ' + T(d.poss) + ' ball'); break;
      case 'half': {
        d.halfScore.push({ w: d.score.w, o: d.score.o });
        countDefPoss(d, 'end'); d.possList.push(possRec(d, 'end'));
        d.half1 = { w: halfSums(d, 'w'), o: halfSums(d, 'o') };
        closeStints(d, 0);
        d.half++; d.tf = { w: 0, o: 0 }; d.curPts = 0; d.cur = blankPoss(); d.atoPending = null; d.lastShot = null; d.lastClock = d.rules.periodSec;
        if (d.arrow) { d.poss = d.arrow; d.arrow = other(d.arrow); }
        startDefPoss(d);
        ['w', 'o'].forEach(t => d.on[t].forEach(id => { P(id).since = d.rules.periodSec; }));
        say('Halftime · team fouls reset · ' + T(d.poss) + ' ball (arrow)');
        break;
      }
      case 'final': {
        if (!d.final) { countDefPoss(d, 'end'); d.possList.push(possRec(d, 'end')); closeStints(d, 0); d.halfScore.push({ w: d.score.w, o: d.score.o }); }
        d.final = true; say('Final · ' + T('w') + ' ' + d.score.w + ' – ' + d.score.o + ' ' + T('o'));
        break;
      }
    }
    // the possession each play belongs to (film review walks the game possession by possession)
    const cx = owner || (ev.k === 'tip' || ev.k === 'half' ? d.cur : (ev.andOne ? d.cur : c0)); (cx.evIds || (cx.evIds = [])).push(ev.id);
    return d;
  }
  function replay(game, events) { const d = newState(game); events.forEach(ev => apply(d, ev, game)); return d; }

  /* what a foul leads to (pure) — used by the UI to choose the next step */
  function foulNext(d, foulerTeam, ty) {
    const victims = other(foulerTeam), after = d.tf[foulerTeam] + 1, R = d.rules;
    const offensive = ty === 'Offensive / charge' || (ty === 'Common' && foulerTeam === d.poss);
    if (ty === 'Shooting') return { mode: 'ftCount', fouledTeam: victims };
    if (ty === 'Technical' || ty === 'Intentional / flagrant') return { mode: 'ftWho', fouledTeam: victims, expected: 2, tech: true, label: ty === 'Technical' ? 'technical' : 'intentional' };
    if (offensive) return { mode: 'chargeBy', victims };
    if (after >= R.bonus2) return { mode: 'ftWho', fouledTeam: victims, expected: 2, label: 'double bonus' };
    if (after >= R.bonus1) return { mode: 'ftWho', fouledTeam: victims, expected: 2, oneAndOne: true, label: '1-and-1' };
    return null;
  }

  /* defense by phase, totalled from the opponent possessions (so a later FB tag or an older game is classified by today's rules) */
  function addDef(z, s) { Object.keys(s).forEach(k => { if (k === 'pl') Object.keys(s.pl).forEach(pid => { const a = z.pl[pid] || (z.pl[pid] = { pf: 0, blk: 0, stl: 0, chg: 0, defl: 0, lb: 0 }); Object.keys(s.pl[pid]).forEach(j => { a[j] += s.pl[pid][j]; }); }); else z[k] = (z[k] || 0) + s[k]; }); }
  function defPossList(d, t) {
    t = t || 'o';
    const l = d.possList.filter(x => x.team === t && !(x.how === 'end' && !x.acts && !x.pts) && x.segs && Object.keys(x.segs).length);
    if (d.poss === t && !d.final && (d.cur.acts || d.curPts) && Object.keys(d.cur.segs || {}).length) l.push(possRec(d, 'live'));
    return l;
  }
  /* the phases one defensive possession counts for: { phase: segment } (FB-tagged = all of it as Transition) */
  function possPhases(x) {
    const raw = x.segs || {}, back = {};
    Object.keys(PRESS_FALLBACK).forEach(p => { back[PRESS_FALLBACK[p]] = p; }); Object.keys(OPP_FALLBACK).forEach(p => { back[OPP_FALLBACK[p]] = p; });
    let segs = raw;
    if (Object.keys(raw).some(k => back[k])) { segs = {}; Object.keys(raw).forEach(k => { const kk = back[k] || k; addDef(segs[kk] || (segs[kk] = blankDef()), raw[k]); }); }
    if (normPlay(x.play) !== 'FB') return segs;
    const z = blankDef(); Object.keys(segs).forEach(k => addDef(z, segs[k]));
    // FB from a set press (dead-ball start) is the press failing: the whole possession stays with the press. Otherwise it is transition.
    return PRESS_FALLBACK[x.dStart] || OPP_FALLBACK[x.dStart] ? { [x.dStart]: z } : { Transition: z };
  }
  function defAgg(d, t) {
    t = t || 'o'; const FB = t === 'o' ? PRESS_FALLBACK : OPP_FALLBACK;
    const out = {}, get = s => out[s] || (out[s] = Object.assign(blankDef(), { poss: 0, faced: 0, broken: 0, pressTO: 0, fbBrk: 0, fbBrkPts: 0, aftPoss: 0, aftPts: 0, aftFgm: 0, aftFga: 0, aftTo: 0, blobPoss: 0, blobPts: 0 }));
    defPossList(d, t).forEach(x => {
      const ph = possPhases(x), keys = Object.keys(ph);
      keys.forEach(k => { const z = get(k); z.poss++; addDef(z, ph[k]); });
      if (FB[x.dStart]) { const z = get(x.dStart), fb = normPlay(x.play) === 'FB'; z.faced++; if (x.broken || fb) { z.broken++; if (fb) { z.fbBrk++; z.fbBrkPts += x.pts; } } else if ((x.segs[x.dStart] || {}).to) z.pressTO++;
        const af = x.segs[FB[x.dStart]]; if (x.broken && af && !fb) { z.aftPoss++; z.aftPts += af.pts; z.aftFgm += af.fgm; z.aftFga += af.fga; z.aftTo += af.to; } } // what the half-court defense gave up after the break
      if (normPlay(x.play) === 'BLOB') { const z = get(keys[0]); z.blobPoss++; z.blobPts += x.pts; }
    });
    return out;
  }
  /* team box totals used for the by-half table (snapshotted at halftime; 2nd half = final − 1st) */
  const HALF_KEYS = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'reb', 'oreb', 'ast', 'to', 'stl', 'blk', 'pf', 'fd'];
  function halfSums(d, t) {
    const o = {}; HALF_KEYS.forEach(k => { o[k] = Object.values(d.players).filter(p => p.t === t).reduce((a, p) => a + (p[k] || 0), 0); });
    o.reb += d.teamReb[t].o + d.teamReb[t].d; o.oreb += d.teamReb[t].o; return o;
  }
  /* ---------- derived analytics ---------- */
  function ppp(list) { return list.length ? list.reduce((a, x) => a + x.pts, 0) / list.length : null; }
  function teamTotals(d, t) {
    const ps = Object.values(d.players).filter(p => p.t === t);
    const sum = k => ps.reduce((a, p) => a + p[k], 0);
    const o = {}; ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'reb', 'oreb', 'ast', 'fd', 'stl', 'blk', 'to', 'pf', 'defl', 'chg', 'boxmiss', 'lb', 'astPts'].forEach(k => (o[k] = sum(k)));
    const poss = d.possList.filter(x => x.team === t && x.how !== 'end' || (x.team === t && x.how === 'end' && x.pts > 0));
    o.poss = poss.length; o.ppp = ppp(poss);
    o.efg = o.fga ? (o.fgm + 0.5 * o.tpm) / o.fga : null;
    o.tov = o.poss ? o.to / o.poss : null;
    const oppDreb = Object.values(d.players).filter(p => p.t === other(t)).reduce((a, p) => a + (p.reb - p.oreb), 0);
    o.orbPct = o.oreb + oppDreb ? o.oreb / (o.oreb + oppDreb) : null;
    o.ftr = o.fga ? o.fta / o.fga : null;
    let offTO = 0; const pl = d.possList; for (let i = 0; i < pl.length - 1; i++) if (pl[i].how === 'TO' && pl[i + 1].team === t) offTO += pl[i + 1].pts;
    o.ptsOffTO = offTO;
    const all = d.possList.filter(x => x.team === t).concat(d.poss === t && !d.final ? [possRec(d, 'live')] : []);
    o.secondChance = all.reduce((a, x) => a + (x.scPts || 0), 0);
    const madeShots = d.shots.filter(s => s.t === t && s.made), val = s => (s.three ? 3 : 2);
    o.paintPts = madeShots.filter(s => s.x != null && ['Rim', 'Paint'].includes(zoneOf(s.x, s.y))).reduce((a, s) => a + val(s), 0);
    o.playPts = {}; o.playPoss = {}; PLAY_TYPES.forEach(pt => { const l = all.filter(x => normPlay(x.play) === pt); o.playPts[pt] = l.reduce((a, x) => a + x.pts, 0); o.playPoss[pt] = l.length; }); void madeShots; void val;
    o.playAtt = {}; PLAY_TYPES.forEach(pt => { const a = d.shots.filter(s => s.t === t && s.play === pt); o.playAtt[pt] = [a.filter(s => s.made).length, a.length]; });
    o.empty = poss.filter(x => x.pts === 0).length;
    const atoL = poss.filter(x => x.ato === t); o.atoN = atoL.length; o.atoPts = atoL.reduce((a, x) => a + x.pts, 0); o.atoPPP = ppp(atoL);
    return o;
  }
  function pppBy(d, team, key, values) {
    return values.map(v => { const l = d.possList.filter(x => x.team === team && x[key] === v && !(x.how === 'end' && x.pts === 0)); return { v, n: l.length, ppp: ppp(l) }; });
  }

  /* one half of a game as its own state: first half = the state at the halftime tap, second half = full game minus that */
  function halfState(game, events, h) {
    const i = events.findIndex(e => e.k === 'half');
    if (i < 0) return h === 1 ? replay(game, events) : null;
    const d1 = replay(game, events.slice(0, i + 1));
    if (h === 1) { d1.halfOnly = 1; return d1; }
    const dF = replay(game, events), d = Object.assign({}, dF);
    const sub = (a, b) => { const o = Array.isArray(a) ? a.slice() : Object.assign({}, a); Object.keys(a).forEach(k => { if (typeof a[k] === 'number' && typeof (b && b[k]) === 'number') o[k] = a[k] - b[k]; else if (a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && b && b[k] && typeof b[k] === 'object') o[k] = sub(a[k], b[k]); }); return o; };
    d.players = {}; Object.keys(dF.players).forEach(id => { const p = sub(dF.players[id], d1.players[id]); p.secs = (dF.players[id].secs || 0) - (d1.players[id].secs || 0); ['id', 't', 'num', 'name', 'since', 'recent'].forEach(k => { p[k] = dF.players[id][k]; }); d.players[id] = p; });
    d.score = sub(dF.score, d1.score); d.teamReb = sub(dF.teamReb, d1.teamReb); d.benchT = sub(dF.benchT, d1.benchT);
    ['possList', 'shots', 'toList', 'evals', 'log'].forEach(k => { d[k] = (dF[k] || []).filter(x => x.half === 2); });
    d.halfOnly = 2; return d;
  }
  const phaseName = k => LIVE_NAMES[k] || (OPP_PHASES.find(p => p[0] === k) || [0, k])[1];
  const api = { phaseName, setOurDefs, ourDefs, BASE_OUR_D, THEIR_PHASES: OPP_PHASES, OPP_FALLBACK, halfState, PHASES, defAgg, defPossList, possPhases, halfSums, HALF_KEYS, normPlay, PRESS_FALLBACK, ftList, PLAY_TYPES, byNum, RETIRED, LIVE_HALF, RULES, OUR_D, THEIR_D, TO_TYPES, FOUL_TYPES, OB_RESULTS, other, isThree, zoneOf, zoneName, parseClock, fmtClock, newState, apply, replay, foulNext, teamTotals, pppBy, tag };
  if (typeof module !== 'undefined') module.exports = api; else root.HLE = api;
})(typeof window !== 'undefined' ? window : globalThis);
