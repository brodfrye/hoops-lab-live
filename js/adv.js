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
          id: p.id, num: p.num, name: p.name, min: minutes(d, p), pts: p.pts, reb: p.reb, ast: p.ast, to: p.to, stl: p.stl, blk: p.blk, pf: p.pf,
          fgm: p.fgm, fga: p.fga, tpm: p.tpm, tpa: p.tpa, ftm: p.ftm, fta: p.fta, ftast: p.ftast, pm: p.pm,
          onPossO: onO.length, onPossD: onD.length,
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

  const api = { report, team, players, lineups, apm, shotProfile, elapsedSec, MIN, solve };
  if (typeof module !== 'undefined') module.exports = api; else root.HLA = api;
})(typeof window !== 'undefined' ? window : globalThis);
