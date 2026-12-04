/* Hoops Lab Live — advanced statistics.
   Everything here is derived from the recorded plays (the engine state); nothing is entered by hand.
   Source tags used in the report:
     R = recorded (a count of tapped plays)
     D = derived exactly from recorded plays (formula on counts)
     E = estimate (depends on entered clock times, or a statistical model)
   Possessions are COUNTED from the play log (each change of possession), not estimated. */
(function (root) {
  'use strict';
  const E = root.HLE || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const other = t => (t === 'w' ? 'o' : 'w');
  const div = (a, b) => (b ? a / b : null);
  const sum = (l, f) => l.reduce((a, x) => a + (f ? f(x) : x), 0);
  /* minimums before a number is shown (below these it prints as "—" or is flagged small-sample) */
  const MIN = { teamPoss: 10, teamFga: 5, possOn: 10, possOff: 10, shots: 5, rebChances: 4, astBase: 3, lineupPoss: 6, apmPoss: 100, paceSec: 300, zoneFga: 3 };

  const counted = d => d.possList.filter(x => !(x.how === 'end' && x.pts === 0));
  const lineup = (x, t) => (t === 'w' ? x.onW : x.onO) || [];

  function elapsedSec(d) {
    const P = d.rules.periodSec;
    if (d.final) return d.rules.periods * P;
    return (d.half - 1) * P + Math.max(0, P - d.lastClock);
  }
  function minutes(d, p) { return ((p.secs || 0) + (p.since != null ? Math.max(0, p.since - d.lastClock) : 0)) / 60; }

  function team(d, t) {
    const tt = E.teamTotals(d, t), ot = E.teamTotals(d, other(t));
    const ps = Object.values(d.players).filter(p => p.t === t);
    const dreb = sum(ps, p => p.reb - p.oreb) + d.teamReb[t].d, oreb = tt.oreb + d.teamReb[t].o;
    const oDreb = sum(Object.values(d.players).filter(p => p.t !== t), p => p.reb - p.oreb) + d.teamReb[other(t)].d;
    const oOreb = ot.oreb + d.teamReb[other(t)].o;
    const pl = counted(d), mine = pl.filter(x => x.team === t), theirs = pl.filter(x => x.team !== t);
    const ptsMine = sum(mine, x => x.pts), ptsTheirs = sum(theirs, x => x.pts);
    const o = {
      pts: d.score[t], poss: mine.length,
      ortg: mine.length ? 100 * ptsMine / mine.length : null,
      drtg: theirs.length ? 100 * ptsTheirs / theirs.length : null,
      fgm: tt.fgm, fga: tt.fga, tpm: tt.tpm, tpa: tt.tpa, ftm: tt.ftm, fta: tt.fta, ast: tt.ast, to: tt.to, stl: tt.stl, blk: tt.blk,
      efg: tt.efg, ts: div(d.score[t], 2 * (tt.fga + 0.44 * tt.fta)),
      tovPct: div(tt.to, mine.length), orbPct: div(oreb, oreb + oDreb), drbPct: div(dreb, dreb + oOreb), ftr: div(tt.fta, tt.fga),
      ftPct: div(tt.ftm, tt.fta), ftaPerPoss: div(tt.fta, mine.length), ftShare: div(tt.ftm, d.score[t]),
      astTo: tt.to ? tt.ast / tt.to : null, astPct: div(tt.ast, tt.fgm), pps: div(d.score[t] - tt.ftm, tt.fga),
      tpaRate: div(tt.tpa, tt.fga), oreb, dreb, empty: mine.filter(x => x.pts === 0).length,
      paintPts: tt.paintPts, secondChance: tt.secondChance, ptsOffTO: tt.ptsOffTO
    };
    // hide team rates until the sample is big enough to mean something
    if (mine.length < MIN.teamPoss) { o.ortg = null; o.tovPct = null; o.ftaPerPoss = null; }
    if (theirs.length < MIN.teamPoss) o.drtg = null;
    if (tt.fga < MIN.teamFga) { o.efg = null; o.ts = null; o.pps = null; o.ftr = null; o.tpaRate = null; }
    if (oreb + oDreb < MIN.rebChances) o.orbPct = null;
    if (dreb + oOreb < MIN.rebChances) o.drbPct = null;
    if (tt.fgm < MIN.astBase) o.astPct = null;
    if (mine.length < MIN.teamPoss) o.emptyPct = null; else o.emptyPct = o.empty / mine.length;
    o.net = o.ortg != null && o.drtg != null ? o.ortg - o.drtg : null;
    // Chaos (WHS only: deflections, forced pickups and loose balls are tracked for our players)
    const oppTO = d.toList.filter(x => x.t !== t);
    o.forcedTO = oppTO.length; o.forcedTOPct = theirs.length >= MIN.teamPoss ? oppTO.length / theirs.length : null;
    if (t === 'w') {
      const defl = sum(ps, p => p.defl), stl = sum(ps, p => p.stl), chg = sum(ps, p => p.chg), blk = sum(ps, p => p.blk), fpu = sum(ps, p => p.ob.fpu), lb = sum(ps, p => p.lb);
      const otherTO = oppTO.filter(x => !x.steal && !x.off).length; // travels, violations, out of bounds (steals and charges counted already)
      o.chaosParts = { deflections: defl, steals: stl, blocks: blk, charges: chg, forcedPickups: fpu, looseBalls: lb, otherForcedTO: otherTO };
      o.chaosEvents = defl + stl + chg + blk + fpu + lb + otherTO;
      o.chaosRate = theirs.length >= MIN.teamPoss ? 100 * o.chaosEvents / theirs.length : null;
    }
    return o;
  }

  function shotProfile(d, t) {
    const sh = d.shots.filter(s => s.t === t), fga = sh.length;
    const grp = (label, f) => { const g = sh.filter(f), m = g.filter(s => s.made); const pts = sum(m, s => (s.three ? 3 : 2)); return { label, fga: g.length, fgm: m.length, share: div(g.length, fga), fgPct: div(m.length, g.length), pps: div(pts, g.length) }; };
    const z = s => (s.x == null ? null : E.zoneOf(s.x, s.y));
    return {
      fga,
      zones: [grp('At the rim', s => z(s) === 'Rim'), grp('Paint (non-rim)', s => z(s) === 'Paint'), grp('Midrange', s => z(s) === 'Midrange'),
        grp('Corner 3', s => z(s) === 'Corner 3'), grp('Above-the-break 3', s => z(s) === 'Wing 3' || z(s) === 'Top 3'), grp('No spot (quick entry)', s => z(s) == null)],
      creation: [grp('Catch & shoot', s => s.cre === 'CS'), grp('Off the dribble', s => s.cre === 'OTD'), grp('Not tagged', s => !s.cre)],
      contest: [grp('Open', s => s.contest === 'Open'), grp('Contested', s => s.contest === 'Contested'), grp('Not tagged', s => !s.contest)],
      play: [grp('Half court', s => !s.play)].concat(E.PLAY_TYPES.map(p => grp(p, s => s.play === p))),
      second: grp('After offensive rebound', s => s.second)
    };
  }

  function players(d, game, t) {
    const pl = counted(d), roster = (t === 'w' ? game.ours : game.opp).roster;
    return roster.map(r => d.players[r.id]).filter(Boolean).filter(p => p.secs || p.since != null || p.fga || p.fta || p.reb || p.pf || p.to || p.ast)
      .sort(E.byNum).map(p => {
        const onO = pl.filter(x => x.team === t && lineup(x, t).includes(p.id)), offO = pl.filter(x => x.team === t && !lineup(x, t).includes(p.id));
        const onD = pl.filter(x => x.team !== t && lineup(x, t).includes(p.id)), offD = pl.filter(x => x.team !== t && !lineup(x, t).includes(p.id));
        const r100 = l => (l.length ? 100 * sum(l, x => x.pts) / l.length : null);
        const tsa = p.fga + 0.44 * p.fta, used = tsa + p.to;
        const onNet = onO.length >= MIN.possOn && onD.length >= MIN.possOn ? r100(onO) - r100(onD) : null;
        const offNet = offO.length >= MIN.possOff && offD.length >= MIN.possOff ? r100(offO) - r100(offD) : null;
        const chaosEv = p.defl + p.stl + p.chg + p.blk + p.ob.fpu + p.lb;
        const gmsc = p.pts + 0.4 * p.fgm - 0.7 * p.fga - 0.4 * (p.fta - p.ftm) + 0.7 * p.oreb + 0.3 * (p.reb - p.oreb) + p.stl + 0.7 * p.ast + 0.7 * p.blk - 0.4 * p.pf - p.to;
        return {
          id: p.id, num: p.num, name: p.name, min: minutes(d, p), pts: p.pts, reb: p.reb, oreb: p.oreb, fd: p.fd, defl: p.defl, chg: p.chg, lb: p.lb, fpu: p.ob.fpu, ast: p.ast, to: p.to, stl: p.stl, blk: p.blk, pf: p.pf,
          fgm: p.fgm, fga: p.fga, tpm: p.tpm, tpa: p.tpa, ftm: p.ftm, fta: p.fta, ftast: p.ftast, pm: p.pm,
          onPossO: onO.length, onPossD: onD.length, offPossO: offO.length, offPossD: offD.length,
          onPtsO: sum(onO, x => x.pts), onPtsD: sum(onD, x => x.pts), offPtsO: sum(offO, x => x.pts), offPtsD: sum(offD, x => x.pts),
          onOrtg: onO.length >= MIN.possOn ? r100(onO) : null, onDrtg: onD.length >= MIN.possOn ? r100(onD) : null, onNet, offNet,
          onOff: onNet != null && offNet != null ? onNet - offNet : null,
          usg: onO.length >= MIN.possOn ? 100 * used / onO.length : null,
          ts: tsa ? p.pts / (2 * tsa) : null, efg: p.fga ? (p.fgm + 0.5 * p.tpm) / p.fga : null, smallShots: tsa < MIN.shots,
          astPct: p.onFgm - p.fgm >= MIN.astBase ? 100 * p.ast / (p.onFgm - p.fgm) : null,
          tovPct: used ? 100 * p.to / used : null, ppu: used ? p.pts / used : null,
          orbPct: p.orebOpp >= MIN.rebChances ? 100 * p.oreb / p.orebOpp : null, drbPct: p.drebOpp >= MIN.rebChances ? 100 * (p.reb - p.oreb) / p.drebOpp : null,
          chaos: chaosEv, chaosRate: t === 'w' && onD.length >= MIN.possOn ? 100 * chaosEv / onD.length : null,
          gmsc, astTo: p.to ? p.ast / p.to : null,
          sast: p.sast, astPts: p.astPts, sastPts: p.sastPts, ftastPts: p.ftastPts,
          prf: p.pts + p.astPts + p.sastPts + p.ftastPts // points responsible for: own points + points from baskets / FTs they set up
        };
      });
  }

  /* defensive breakdown by scheme (WHS defense). Stats are charged to the phase active when they happened:
     a press possession that gets broken counts for the press until the break and for the fallback after it. */
  function defRow(key, label, z, side) {
    const g = k => z[k] || 0, fgm = g('fgm'), fga = g('fga'), tpm = g('tpm'), tpa = g('tpa'), poss = g('poss'), pts = g('pts');
    return { scheme: key, label, press: !!(side === 'w' ? E.OPP_FALLBACK : E.PRESS_FALLBACK)[key], poss, pts, ppp: div(pts, poss),
      fgm, fga, fgPct: div(fgm, fga), twoM: fgm - tpm, twoA: fga - tpa, twoPct: div(fgm - tpm, fga - tpa), tpm, tpa, tpPct: div(tpm, tpa), efg: fga ? (fgm + 0.5 * tpm) / fga : null,
      tpaRate: div(tpa, fga), ftm: g('ftm'), fta: g('fta'), ftRate: div(g('fta'), fga),
      oreb: g('oreb'), oreb2: g('oreb2'), oreb3: g('oreb3'), orebFt: g('orebFt'), dreb: g('dreb'), orbPct: div(g('oreb'), g('oreb') + g('dreb')), drbPct: div(g('dreb'), g('oreb') + g('dreb')),
      scOpp: g('scOpp'), scFgm: g('scFgm'), scFga: g('scFga'), scFgPct: div(g('scFgm'), g('scFga')), sc: g('sc'), scShare: div(g('sc'), pts),
      to: g('to'), stl: g('stl'), toPct: div(g('to'), poss), pf: g('pf'), spf: g('spf'), pfPer10: poss ? 10 * g('pf') / poss : null,
      faced: g('faced'), broken: g('broken'), breakPct: div(g('broken'), g('faced')), pressTO: g('pressTO'), pressTOPct: div(g('pressTO'), g('faced')),
      blobPoss: g('blobPoss'), blobPts: g('blobPts'), blobPpp: div(g('blobPts'), g('blobPoss')) };
  }
  /* defense by phase (Man, 23 Zone, 22 Press, 22 → 23, 90 Press, 90 → Man, Transition D), from the possession list */
  function defSchemes(d) {
    const agg = E.defAgg(d);
    return E.PHASES.map(([k, label]) => defRow(k, label, agg[k] || {}));
  }
  /* our offense against each opponent defense (Man, Man Press, Man Press → Man, Zone, Zone Press, ...): same fields as defSchemes,
     seen from our side — oreb/orbPct are OUR offensive rebounds, faced/broken/pressTO = their press against us */
  function offSchemes(d) {
    const agg = E.defAgg(d, 'w');
    return E.THEIR_PHASES.map(([k, label]) => defRow(k, label, agg[k] || {}, 'w'));
  }
  /* how their defense changed: every switch (half, clock, score) and possessions in each defense by half */
  function theirDFlow(d) {
    const changes = (d.log || []).filter(l => l.k === 'theirD').map(l => ({ half: l.half, clock: l.clock, w: l.score.w, o: l.score.o, v: l.text.replace(/^Their D: /, '') }));
    const byHalf = {};
    E.defPossList(d, 'w').forEach(x => { const k = E.normPlay(x.play) === 'FB' ? 'Transition' : (x.dStart || 'Man'); const r = byHalf[k] || (byHalf[k] = { 1: 0, 2: 0 }); r[x.half > 1 ? 2 : 1]++; });
    return { changes, byHalf };
  }
  /* each WHS player's defense, split by phase (possessions he was on the floor for) */
  function playerDefByPhase(d, roster) {
    const list = E.defPossList(d), out = {};
    list.forEach(x => {
      const ph = E.possPhases(x);
      (x.onW || []).forEach(pid => {
        Object.keys(ph).forEach(k => {
          const z = ph[k], m = (out[pid] = out[pid] || {}), a = m[k] || (m[k] = { poss: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, oreb: 0, dreb: 0, to: 0, sc: 0, pf: 0, blk: 0, stl: 0, chg: 0 });
          a.poss++; ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'oreb', 'dreb', 'to', 'sc'].forEach(f => { a[f] += z[f] || 0; });
          const own = z.pl && z.pl[pid]; if (own) ['pf', 'blk', 'stl', 'chg'].forEach(f => { a[f] += own[f] || 0; });
        });
      });
    });
    const ids = roster.map(r => r.id).filter(id => out[id] && d.players[id]).sort((a, b) => E.byNum(d.players[a], d.players[b]));
    return ids.map(id => ({ id, num: d.players[id].num, name: d.players[id].name, phases: E.PHASES.map(([k, label]) => { const a = out[id][k]; return a ? Object.assign({ key: k, label, drtg: a.poss ? 100 * a.pts / a.poss : null, fgPct: div(a.fgm, a.fga), drbPct: div(a.dreb, a.dreb + a.oreb) }, a) : null; }).filter(Boolean) }));
  }
  /* WHS five-man units by defensive phase */
  function lineupsByPhase(d) {
    const map = {};
    E.defPossList(d).forEach(x => {
      if ((x.onW || []).length !== 5) return;
      const lk = x.onW.slice().sort().join('|'), ph = E.possPhases(x);
      Object.keys(ph).forEach(k => {
        const z = ph[k], key = lk + '#' + k, m = map[key] || (map[key] = { ids: x.onW.slice().sort((a, b) => E.byNum(d.players[a], d.players[b])), phase: k, poss: 0, pts: 0, fgm: 0, fga: 0, oreb: 0, dreb: 0, to: 0 });
        m.poss++; ['pts', 'fgm', 'fga', 'oreb', 'dreb', 'to'].forEach(f => { m[f] += z[f] || 0; });
      });
    });
    return Object.values(map).map(m => Object.assign(m, { label: (E.PHASES.find(p => p[0] === m.phase) || [0, m.phase])[1], drtg: 100 * m.pts / m.poss, fgPct: div(m.fgm, m.fga), drbPct: div(m.dreb, m.dreb + m.oreb), toPct: m.to / m.poss })).sort((a, b) => b.poss - a.poss);
  }
  /* WHS five-man units against each opponent five-man unit on the floor (both ends) */
  function lineupMatchups(d) {
    const map = {};
    counted(d).forEach(x => {
      if ((x.onW || []).length !== 5 || (x.onO || []).length !== 5) return;
      const key = x.onW.slice().sort().join('|') + '#' + x.onO.slice().sort().join('|');
      const m = map[key] || (map[key] = { w: x.onW.slice().sort((a, b) => E.byNum(d.players[a], d.players[b])), o: x.onO.slice().sort((a, b) => E.byNum(d.players[a], d.players[b])), offPoss: 0, defPoss: 0, ptsFor: 0, ptsAgainst: 0 });
      if (x.team === 'w') { m.offPoss++; m.ptsFor += x.pts; } else { m.defPoss++; m.ptsAgainst += x.pts; }
    });
    return Object.values(map).map(m => Object.assign(m, { poss: m.offPoss + m.defPoss, pm: m.ptsFor - m.ptsAgainst, ortg: m.offPoss ? 100 * m.ptsFor / m.offPoss : null, drtg: m.defPoss ? 100 * m.ptsAgainst / m.defPoss : null }))
      .map(m => Object.assign(m, { net: m.ortg != null && m.drtg != null && m.poss >= MIN.lineupPoss ? m.ortg - m.drtg : null })).sort((a, b) => b.poss - a.poss);
  }

  function lineups(d, t) {
    const map = {};
    counted(d).forEach(x => {
      const l = lineup(x, t); if (l.length !== 5) return;
      const k = l.slice().sort().join('|');
      const m = map[k] || (map[k] = { ids: l.slice(), offPoss: 0, defPoss: 0, ptsFor: 0, ptsAgainst: 0 });
      if (x.team === t) { m.offPoss++; m.ptsFor += x.pts; } else { m.defPoss++; m.ptsAgainst += x.pts; }
    });
    return Object.values(map).map(m => Object.assign(m, {
      poss: m.offPoss + m.defPoss, pm: m.ptsFor - m.ptsAgainst,
      ortg: m.offPoss ? 100 * m.ptsFor / m.offPoss : null, drtg: m.defPoss ? 100 * m.ptsAgainst / m.defPoss : null,
      ids: m.ids.slice().sort((a, b) => E.byNum(d.players[a], d.players[b]))
    })).map(m => Object.assign(m, { net: m.ortg != null && m.drtg != null && m.poss >= MIN.lineupPoss ? m.ortg - m.drtg : null })).sort((a, b) => b.poss - a.poss);
  }

  /* Adjusted plus/minus: ridge regression over lineup-vs-lineup stretches.
     Each stretch's net points per 100 possessions is explained by the 10 players on the floor
     (+1 for WHS players, -1 for opponents), weighted by possessions, shrunk toward 0 by LAMBDA
     (worth ~LAMBDA possessions of "average"). Returns null below MIN.apmPoss possessions. */
  const LAMBDA = 150;
  function apm(d) {
    const pl = counted(d);
    if (pl.length < MIN.apmPoss) return null;
    const stints = {};
    pl.forEach(x => {
      if ((x.onW || []).length !== 5 || (x.onO || []).length !== 5) return;
      const k = x.onW.slice().sort().join('|') + '#' + x.onO.slice().sort().join('|');
      const s = stints[k] || (stints[k] = { w: x.onW.slice(), o: x.onO.slice(), nW: 0, nO: 0, pW: 0, pO: 0 });
      if (x.team === 'w') { s.nW++; s.pW += x.pts; } else { s.nO++; s.pO += x.pts; }
    });
    const ids = []; const ix = {};
    Object.values(stints).forEach(s => s.w.concat(s.o).forEach(id => { if (!(id in ix)) { ix[id] = ids.length; ids.push(id); } }));
    const n = ids.length, A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    Object.values(stints).forEach(s => {
      const w = s.nW + s.nO; if (!w) return;
      const y = 100 * (s.pW - s.pO) / (w / 2); // net points per 100 possessions (per team)
      const xs = s.w.map(id => [ix[id], 1]).concat(s.o.map(id => [ix[id], -1]));
      xs.forEach(([i, a]) => { b[i] += w * a * y; xs.forEach(([j, c]) => { A[i][j] += w * a * c; }); });
    });
    for (let i = 0; i < n; i++) A[i][i] += LAMBDA;
    const beta = solve(A, b);
    const out = {}; ids.forEach((id, i) => { out[id] = beta[i]; });
    return { values: out, poss: pl.length, lambda: LAMBDA };
  }
  function solve(A, b) { // Gaussian elimination with partial pivoting
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      const v = M[c][c] || 1e-9;
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / v; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[n] / (r[i] || 1e-9));
  }

  function report(d, game) {
    const el = elapsedSec(d), gameSec = d.rules.periods * d.rules.periodSec;
    const W = team(d, 'w'), O = team(d, 'o');
    const avgPoss = (W.poss + O.poss) / 2;
    const pace = el >= MIN.paceSec ? avgPoss * gameSec / el : null;
    const ap = apm(d);
    const pw = players(d, game, 'w'), po = players(d, game, 'o');
    if (ap) pw.concat(po).forEach(p => { p.apm = ap.values[p.id] != null ? ap.values[p.id] : null; });
    return { elapsed: el, gameSec, pace, avgPoss, teams: { w: W, o: O }, shots: { w: shotProfile(d, 'w'), o: shotProfile(d, 'o') }, players: { w: pw, o: po }, lineups: lineups(d, 'w'), apm: ap, MIN };
  }

  /* ---------- season: every saved game of one team (Varsity or JV) in one season ----------
     The games are pooled into one combined record and the same formulas are run on the pooled counts
     (e.g. season ORtg = all points / all possessions, not an average of game ratings). */
  function addInto(q, p) {
    Object.keys(p).forEach(k => {
      const v = p[k];
      if (typeof v === 'number' && !['since'].includes(k)) q[k] = (q[k] || 0) + v;
      else if (v && typeof v === 'object' && !Array.isArray(v)) { q[k] = q[k] || {}; Object.keys(v).forEach(j => { q[k][j] = (q[k][j] || 0) + (v[j] || 0); }); }
    });
  }
  function season(list) { // list: [{ game, d }] for ONE level, already filtered by season
    if (!list.length) return null;
    const R = list[0].d.rules;
    const m = { rules: R, score: { w: 0, o: 0 }, players: {}, possList: [], shots: [], toList: [], teamReb: { w: { o: 0, d: 0 }, o: { o: 0, d: 0 } }, rebs: [], final: true, half: R.periods, lastClock: 0, on: { w: [], o: [] }, cur: { pt: 0, rev: 0 }, poss: null };
    const gp = {}, playerLog = {}, gameLog = [];
    let possSum = 0, elSum = 0;
    const rosterW = {}, rosterO = {};
    list.forEach(({ game, d }) => {
      m.score.w += d.score.w; m.score.o += d.score.o;
      game.ours.roster.forEach(r => { rosterW[r.id] = r; }); game.opp.roster.forEach(r => { rosterO[r.id] = r; });
      const rep = report(d, game);
      const byId = {}; rep.players.w.concat(rep.players.o).forEach(p => { byId[p.id] = p; });
      Object.values(d.players).forEach(p => {
        const mins = (p.secs || 0) + (p.since != null ? Math.max(0, p.since - d.lastClock) : 0);
        const onCourt = d.possList.some(x => (x.onW || []).includes(p.id) || (x.onO || []).includes(p.id));
        const played = mins > 0 || onCourt || p.fga || p.fta || p.reb || p.pf || p.to || p.ast;
        if (!played) return;
        const q = m.players[p.id] || (m.players[p.id] = { id: p.id, t: p.t, num: p.num, name: p.name, recent: [] });
        const c = Object.assign({}, p, { secs: mins, since: null }); delete c.recent; delete c.id; delete c.t; delete c.num; delete c.name;
        addInto(q, c); q.num = p.num; q.name = p.name;
        gp[p.id] = (gp[p.id] || 0) + 1;
        const r = byId[p.id];
        (playerLog[p.id] = playerLog[p.id] || []).push({ gameId: game.id, date: game.date, opp: game.opp.short, home: game.home, min: mins / 60, pts: p.pts, fgm: p.fgm, fga: p.fga, tpm: p.tpm, tpa: p.tpa, ftm: p.ftm, fta: p.fta, reb: p.reb, ast: p.ast, stl: p.stl, blk: p.blk, to: p.to, pf: p.pf, pm: p.pm, gmsc: r ? r.gmsc : null, prf: r ? r.prf : null });
      });
      d.possList.forEach(x => m.possList.push(Object.assign({ gameId: game.id }, x)));
      d.shots.forEach(s => m.shots.push(Object.assign({ gameId: game.id }, s)));
      d.toList.forEach(x => m.toList.push(x));
      ['w', 'o'].forEach(t => { m.teamReb[t].o += d.teamReb[t].o; m.teamReb[t].d += d.teamReb[t].d; });
      possSum += rep.avgPoss; elSum += rep.elapsed;
      const T = rep.teams.w;
      gameLog.push({ gameId: game.id, date: game.date, opp: game.opp.name, oppShort: game.opp.short, home: game.home, final: !!d.final, w: d.score.w, o: d.score.o,
        result: d.final ? (d.score.w > d.score.o ? 'W' : d.score.w < d.score.o ? 'L' : 'T') : 'in progress', poss: T.poss, ortg: T.ortg, drtg: T.drtg, efg: T.efg, tovPct: T.tovPct, orbPct: T.orbPct, ftr: T.ftr, mode: game.mode });
    });
    const pseudo = { ours: Object.assign({}, list[0].game.ours, { roster: Object.values(rosterW) }), opp: { id: 'opponents', name: 'Opponents', short: 'OPP', color: '#4C9AFF', roster: Object.values(rosterO) } };
    const rep = report(m, pseudo);
    const gameSec = R.periods * R.periodSec;
    rep.pace = elSum >= MIN.paceSec ? possSum * gameSec / elSum : null;
    rep.players.w.forEach(p => { p.gp = gp[p.id] || 0; p.log = (playerLog[p.id] || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')); });
    const finals = gameLog.filter(g => g.final);
    return Object.assign(rep, {
      merged: m, games: gameLog.sort((a, b) => (a.date || '').localeCompare(b.date || '')), nGames: list.length,
      record: { w: finals.filter(g => g.result === 'W').length, l: finals.filter(g => g.result === 'L').length, t: finals.filter(g => g.result === 'T').length, inProgress: gameLog.length - finals.length },
      defense: defSchemes(m), offense: offSchemes(m), playerDef: playerDefByPhase(m, Object.values(rosterW)), lineupsDef: lineupsByPhase(m), matchups: lineupMatchups(m),
      schemes: { ourD: E.pppBy(m, 'o', 'ourD', E.OUR_D), theirD: E.pppBy(m, 'w', 'theirD', E.THEIR_D) },
      touches: { ptW: E.touchSplits(m, 'pt', null, 'w'), ptO: E.touchSplits(m, 'pt', null, 'o'), revW: E.touchSplits(m, 'rev', null, 'w'), revO: E.touchSplits(m, 'rev', null, 'o') }
    });
  }

  const api = { offSchemes, theirDFlow, playerDefByPhase, lineupsByPhase, lineupMatchups, defSchemes, season, report, team, players, lineups, apm, shotProfile, elapsedSec, MIN, solve };
  if (typeof module !== 'undefined') module.exports = api; else root.HLA = api;
})(typeof window !== 'undefined' ? window : globalThis);
