/* Hoops Lab Live — PDF reports (jsPDF + autoTable, bundled for offline use). */
(function () {
  'use strict';
  const E = window.HLE;
  const INK = [20, 26, 33], MUTED = [110, 120, 132], LINE = [214, 219, 225];
  const hex = h => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const darker = (c, f) => c.map(v => Math.round(v * f));
  const pct = v => (v == null ? '—' : (v * 100).toFixed(0) + '%');
  const dec = v => (v == null ? '—' : v.toFixed(2));
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const longDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? MONTHS[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : (s || ''); };
  const LV = g => (g.level === 'jv' ? 'JV' : 'Varsity');
  const tagP = p => '#' + p.num + (p.name ? ' ' + p.name : '');

  function minutes(d, p) {
    if (p.secs == null) return '';
    const live = p.since != null ? Math.max(0, p.since - d.lastClock) : 0;
    return String(Math.round(((p.secs || 0) + live) / 60));
  }


  /* "22 → 23 Zone" in a first-column cell: Helvetica has no arrow, so the cell text is hidden and redrawn with a drawn arrow */
  function arrowHooks(labels, col) {
    col = col || 0;
    const arrows = {}; labels.forEach((l, i) => { if (l.includes('→')) arrows[i] = l.split('→').map(x => x.trim()); });
    return {
      text: l => l.replace('→', '     '),
      didParseCell: c => { if (c.section === 'body' && c.column.index === col && arrows[c.row.index]) c.cell.styles.textColor = [255, 255, 255]; },
      didDrawCell: c => {
        if (c.section !== 'body' || c.column.index !== col || !arrows[c.row.index]) return;
        const [a, b] = arrows[c.row.index], doc = c.doc, fs = c.cell.styles.fontSize;
        doc.setFont('helvetica', c.cell.styles.fontStyle || 'bold'); doc.setFontSize(fs); doc.setTextColor(...INK);
        const x = c.cell.x + c.cell.padding('left'), yb = c.cell.y + c.cell.height / 2 + fs * 0.35, w = doc.getTextWidth(a);
        doc.text(a, x, yb);
        const ax = x + w + 2.5, ay = yb - fs * 0.33;
        doc.setDrawColor(...INK); doc.setLineWidth(0.6); doc.line(ax, ay, ax + 7, ay); doc.line(ax + 7, ay, ax + 5, ay - 1.8); doc.line(ax + 7, ay, ax + 5, ay + 1.8);
        doc.text(b, ax + 10, yb);
      }
    };
  }
  /* defense by phase for PDFs: results table + rebounding / second-chance table, one row per defense used */
  /* a cell that carries no tracked information */
  const blankCell = v => v == null || v === '' || v === '—' || v === 0 || /^(0|0-0|0-0 \(—\)|0 \(0\)|0 \(—\)|0 \(0%\)|0 of 0 \(—\)|0 \(0\.00\)|— \(—\))$/.test(String(v));
  /* drop columns that are blank in every row (never the columns listed in keep) */
  function pruneCols(t, keep) {
    const n = t.head[0].length, drop = [];
    for (let c = 0; c < n; c++) if (!keep.includes(c) && t.body.length && t.body.every(r => blankCell(r[c]))) drop.push(c);
    if (!drop.length) return t;
    const k = r => r.filter((_, i) => !drop.includes(i));
    return Object.assign({}, t, { head: [k(t.head[0])], body: t.body.map(k), dropped: drop });
  }
  /* by-phase tables. side 'o' (default) = our defense; side 'w' = our offense against their defense */
  function defPdfRows(dOrRows, side) {
    const O = side === 'w';
    const all = Array.isArray(dOrRows) ? dOrRows : ((O ? window.HLA.offSchemes(dOrRows) : window.HLA.defSchemes(dOrRows)) || []);
    const rows = all.filter(r => r.poss || r.fga || r.to);
    const pc = v => (v == null ? '—' : (100 * v).toFixed(0) + '%'), f2 = v => (v == null ? '—' : v.toFixed(2));
    const hk = arrowHooks(rows.map(r => r.label)), L = r => hk.text(r.label);
    const anyPress = rows.some(r => r.press), anyBlob = rows.some(r => r.blobPoss);
    let res = { head: [[O ? 'Their Defense' : 'Our Defense', 'Poss', 'Pts', 'PPP', 'FG (%)', '2PT', '3PT', 'eFG%', (O ? 'Our TO' : 'TO forced') + ' (per poss)', O ? 'Their fouls (shoot.)' : 'Fouls (shoot.)', 'FT'].concat(anyPress ? (O ? ['Press: our TO before half ct', 'We broke press'] : ['Press: TO before half ct', 'Press broken']) : [])],
      body: rows.map(r => [L(r), r.poss, r.pts, f2(r.ppp), r.fgm + '-' + r.fga + ' (' + pc(r.fgPct) + ')', r.twoM + '-' + r.twoA, r.tpm + '-' + r.tpa, pc(r.efg), r.to + ' (' + pc(r.toPct) + ')', r.pf + ' (' + r.spf + ')', r.ftm + '-' + r.fta]
        .concat(anyPress ? [r.press ? r.pressTO + ' of ' + r.faced + ' (' + pc(r.pressTOPct) + ')' : '', r.press ? r.broken + ' of ' + r.faced + ' (' + pc(r.breakPct) + ')' : ''] : [])) };
    let reb = { head: [['Rebounding & 2nd chances', O ? 'Our ORB%' : 'Our DRB%', O ? 'Our OREB' : 'OREB allowed', 'after missed 2', 'after missed 3', 'after missed FT', '2nd-ch opps', '2nd-ch FG (%)', '2nd-ch pts', '% of pts'].concat(anyBlob ? ['BLOB poss', 'BLOB pts (PPP)'] : [])],
      body: rows.map(r => [L(r), pc(O ? r.orbPct : r.drbPct), r.oreb, r.oreb2, r.oreb3, r.orebFt, r.scOpp, r.scFgm + '-' + r.scFga + (r.scFga ? ' (' + pc(r.scFgPct) + ')' : ''), r.sc, pc(r.scShare)]
        .concat(anyBlob ? [r.blobPoss || '', r.blobPoss ? r.blobPts + ' (' + f2(r.blobPpp) + ')' : ''] : [])) };
    res = pruneCols(res, [0, 1, 2, 3]); reb = pruneCols(reb, [0]);
    if (reb.head[0].length <= 2) reb = null;
    return { rows, res, reb, head: res.head, body: res.body, hooks: hk };
  }
  /* draw both defense tables; tbl(opts) is the report's own autoTable wrapper */
  function drawDef(doc, dp, place) {
    if (!dp.rows.length) return;
    [dp.res, dp.reb].filter(Boolean).forEach(t => place({ head: t.head, body: t.body, didParseCell: dp.hooks.didParseCell, didDrawCell: dp.hooks.didDrawCell }));
  }
  function build(game, d, kind, extra) {
    extra = extra || {};
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    const W = doc.internal.pageSize.getWidth(), M = 32;
    const cw = hex(game.ours.color), co = hex(game.opp.color);
    const cwText = darker(cw, 0.62), coText = darker(co, 0.7);
    let y = M;

    // header
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...INK);
    doc.text(game.ours.name + ' ' + d.score.w + ' – ' + d.score.o + ' ' + game.opp.name, M, y + 10);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
    const label = LV(game) + (kind === 'halftime' ? ' Halftime Report' : kind === 'halves' ? ' 1st & 2nd Half Report' : ' Game Report') + (kind !== 'halftime' && !d.final ? ' (in progress)' : '');
    doc.text(label + ' · ' + longDate(game.date), M, y + 24);
    const hs = d.halfScore || [];
    const byHalf = hs.length ? hs.map((s, i) => { const prev = i ? hs[i - 1] : { w: 0, o: 0 }; return (i ? '2nd' : '1st') + ' ' + (s.w - prev.w) + '–' + (s.o - prev.o); }).join(' · ') : '';
    doc.text(byHalf, W - M, y + 24, { align: 'right' });
    y += 34;

    const table = (opts, color) => {
      doc.autoTable(Object.assign({
        startY: y, margin: { left: M, right: M }, theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.4 },
        headStyles: { fillColor: color || [236, 239, 243], textColor: INK, fontStyle: 'bold' }
      }, opts));
      y = doc.lastAutoTable.finalY + 8;
    };
    const ensure = h => { if (y + h > doc.internal.pageSize.getHeight() - M) { doc.addPage(); y = M; } };
    const h2 = t => { ensure(30); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...INK); doc.text(t, M, y + 8); y += 13; };

    // the report body; the 1st/2nd-half report runs it once per half
    const body = (d, kind) => {
    // team comparison
    const tw = E.teamTotals(d, 'w'), to = E.teamTotals(d, 'o');
    table({
      head: [['Team', 'PTS', 'Poss', 'PPP', 'eFG%', 'TO%', 'OREB%', 'FT rate', 'FG', '3PT', 'FT', 'TO', 'Pts off TO', 'Team fouls']],
      body: [['w', tw], ['o', to]].map(([t, x]) => [t === 'w' ? game.ours.short : game.opp.short, x.pts, x.poss, dec(x.ppp), pct(x.efg), pct(x.tov), pct(x.orbPct), dec(x.ftr), x.fgm + '-' + x.fga, x.tpm + '-' + x.tpa, x.ftm + '-' + x.fta, x.to, x.ptsOffTO, d.tf[t]]),
      didParseCell: c => { if (c.section === 'body' && c.column.index === 0) { c.cell.styles.textColor = c.row.index === 0 ? cwText : coText; c.cell.styles.fontStyle = 'bold'; } }
    });

    // box scores: core columns always; MIN, OR, STL, BLK, FD, FT AST, SCR AST only when something was recorded
    const box = t => {
      const team = t === 'w' ? game.ours : game.opp;
      const ps = team.roster.map(r => d.players[r.id]).filter(p => p && (p.secs || p.fga || p.fta || p.reb || p.pf || p.to || p.ast || d.on[t].includes(p.id) || p.since != null)).sort(E.byNum);
      const tot = E.teamTotals(d, t);
      const row = p => [p.num, p.name || '', minutes(d, p), p.pts, p.fgm + '-' + p.fga, p.tpm + '-' + p.tpa, p.ftm + '-' + p.fta, p.oreb, p.reb, p.ast, t === 'w' ? p.ftast : 0, t === 'w' ? p.sast : 0, p.stl, p.blk, p.to, p.pf, p.fd];
      let tb = { head: [['#', team.name, 'MIN', 'PTS', 'FG', '3PT', 'FT', 'OR', 'REB', 'AST', 'FT AST', 'SCR AST', 'STL', 'BLK', 'TO', 'PF', 'FD']],
        body: ps.map(row).concat([['', 'Team', '', tot.pts, tot.fgm + '-' + tot.fga, tot.tpm + '-' + tot.tpa, tot.ftm + '-' + tot.fta, tot.oreb, tot.reb, tot.ast, t === 'w' ? tot.ftast : 0, t === 'w' ? tot.sast : 0, tot.stl, tot.blk, tot.to, tot.pf, tot.fd]]) };
      tb = pruneCols(tb, [0, 1, 3, 4, 5, 6, 8, 9, 14, 15]);
      const pfCol = tb.head[0].indexOf('PF');
      table({ head: tb.head, body: tb.body,
        headStyles: { fillColor: t === 'w' ? cw : co, textColor: INK, fontStyle: 'bold' },
        didParseCell: c => {
          if (c.section === 'body' && c.row.index === ps.length) c.cell.styles.fontStyle = 'bold';
          if (c.section === 'body' && c.column.index === pfCol && c.row.index < ps.length && +c.cell.raw >= d.rules.trouble) c.cell.styles.fillColor = [255, 236, 179];
        }
      });
    };
    h2('Box score'); box('w'); box('o');

    // our defense / their defense by phase
    const pTable = (dp, fill) => drawDef(doc, dp, t => { ensure(40); doc.autoTable(Object.assign({ startY: y, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 6.8, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: 0.4, halign: 'center' }, headStyles: { fillColor: fill, textColor: INK, fontSize: 6.3 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 92 } } }, t)); y = doc.lastAutoTable.finalY + 5; });
    const dp = defPdfRows(d), op = defPdfRows(d, 'w');
    if (dp.rows.length) { ensure(90); h2('Our Defense'); pTable(dp, cw); y += 3; }
    if (op.rows.length) { ensure(90); h2('Their Defense · our offense against it'); pTable(op, co); y += 3; }
    if (kind !== 'halftime') {
      const flow = window.HLA.theirDFlow(d);
      if (flow.changes.length) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
        const txt = 'Their defense changes: ' + flow.changes.map(c => c.v + ' (' + (c.half > 1 ? '2nd' : '1st') + ' ' + E.fmtClock(c.clock) + ', ' + c.w + '-' + c.o + ')').join(' · ');
        const lines = doc.splitTextToSize(txt, W - 2 * M); ensure(lines.length * 9 + 6); doc.text(lines, M, y + 6); y += lines.length * 9 + 6;
      }
    }

    // how points are scored (rows with nothing recorded are left out)
    const ptsRows = [['Paint', tw.paintPts, to.paintPts], ['2nd chance', tw.secondChance, to.secondChance], ['Off turnovers', tw.ptsOffTO, to.ptsOffTO]]
      .concat(E.PLAY_TYPES.map(pt => [(pt === 'FB' ? 'Fast break' : 'BLOB') + ' pts (poss)', tw.playPoss[pt] ? tw.playPts[pt] + ' (' + tw.playPoss[pt] + ')' : '', to.playPoss[pt] ? to.playPts[pt] + ' (' + to.playPoss[pt] + ')' : '']))
      .concat([['Empty poss', tw.empty + ' of ' + tw.poss, to.empty + ' of ' + to.poss], ['After own timeout', tw.atoN ? tw.atoPts + ' pts / ' + tw.atoN + ' poss' : '', to.atoN ? to.atoPts + ' pts / ' + to.atoN + ' poss' : '']])
      .filter(r => !(blankCell(r[1]) && blankCell(r[2])));
    if (ptsRows.length) {
      ensure(30 + ptsRows.length * 12); h2('How points are scored');
      doc.autoTable({ startY: y, margin: { left: M, right: W - M - (W - 2 * M - 12) / 2 }, theme: 'grid', styles: { fontSize: 7.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.4 }, headStyles: { fillColor: [236, 239, 243], textColor: INK }, head: [['', game.ours.short, game.opp.short]], body: ptsRows, columnStyles: { 0: { fontStyle: 'bold' } } });
      y = doc.lastAutoTable.finalY + 8;
    }

    // watch list
    const watch = [];
    Object.values(d.players).filter(p => p.pf >= 3).sort((a, b) => b.pf - a.pf).forEach(p => watch.push([(p.t === 'w' ? game.ours.short : game.opp.short) + ' ' + tagP(p), p.pf + ' fouls' + (p.pf >= d.rules.foulOut ? ' · fouled out' : '')]));
    Object.values(d.players).filter(p => p.t === 'o').sort((a, b) => b.pts - a.pts).slice(0, 3).filter(p => p.pts > 0).forEach(p => watch.push([game.opp.short + ' ' + tagP(p), p.pts + ' pts · ' + p.fgm + '/' + p.fga + ' FG · ' + p.tpm + '/' + p.tpa + ' 3PT']));
    const bonus = t => (d.tf[t] >= d.rules.bonus2 ? 'double bonus' : d.tf[t] >= d.rules.bonus1 ? '1-and-1' : (d.rules.bonus1 - d.tf[t]) + ' fouls to bonus');
    watch.push(['Team fouls', game.ours.short + ' ' + d.tf.w + ' (opp ' + bonus('w') + ') · ' + game.opp.short + ' ' + d.tf.o + ' (we ' + bonus('o') + ')']);
    watch.push(['Timeouts left', game.ours.short + ' ' + d.tos.w[0] + ' full + ' + d.tos.w[1] + ' 30s · ' + game.opp.short + ' ' + d.tos.o[0] + ' full + ' + d.tos.o[1] + ' 30s']);
    if (kind === 'halftime') {
      ensure(90); h2('Watch list');
      table({ body: watch, styles: { fontSize: 7.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.4 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 150 } } });
    }

    if (kind === 'final' || kind === 'half') {
      if (kind === 'half') ensure(380); else { doc.addPage(); y = M; }
      h2('Shot charts · filled dot = make, x = miss (quick shots without a spot are not drawn)');
      const cwid = (W - 2 * M - 16) / 2;
      drawChart(doc, d, 'w', M, y + 4, cwid, game.ours.short, cwText);
      drawChart(doc, d, 'o', M + cwid + 16, y + 4, cwid, game.opp.short, coText);
      y += 4 + cwid * 48 / 51 + 26;
      h2('Shooting by zone');
      const zones = {};
      d.shots.filter(s => s.x != null).forEach(s => { const z = E.zoneName(s.x, s.y); zones[z] = zones[z] || { w: [0, 0], o: [0, 0] }; zones[z][s.t][1]++; if (s.made) zones[z][s.t][0]++; });
      table({ head: [['Zone', game.ours.short, game.opp.short]], body: Object.keys(zones).map(z => [z, zones[z].w[1] ? zones[z].w.join('/') + ' (' + pct(zones[z].w[0] / zones[z].w[1]) + ')' : '—', zones[z].o[1] ? zones[z].o.join('/') + ' (' + pct(zones[z].o[0] / zones[z].o[1]) + ')' : '—']) });
    }
    if (kind === 'final') byHalfTable();
    };

    if (kind === 'halves') {
      const band = t => { doc.setFillColor(...cw); doc.rect(M, y, W - 2 * M, 18, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...INK); doc.text(t, M + 8, y + 12.5); y += 26; };
      const h1 = E.halfState(game, extra.events, 1), h2s = E.halfState(game, extra.events, 2);
      band('First half · ' + game.ours.short + ' ' + h1.score.w + ' – ' + h1.score.o + ' ' + game.opp.short); body(h1, 'half');
      if (h2s) { doc.addPage(); y = M; band('Second half · ' + game.ours.short + ' ' + h2s.score.w + ' – ' + h2s.score.o + ' ' + game.opp.short); body(h2s, 'half'); }
      doc.addPage(); y = M; band('Half-to-half comparison');
      halfCompare(h1, h2s); byHalfTable();
    } else body(d, kind);
    sourceNote();

    // 1st vs 2nd half, side by side, with the change
    function halfCompare(a, b) {
      if (!b) return;
      const T = (x, t) => E.teamTotals(x, t);
      const mrow = (lab, f, fmt, good) => { const v1 = f(a), v2 = f(b); const dlt = v1 == null || v2 == null ? '' : (v2 - v1 > 0 ? '+' : '') + (fmt === pct ? Math.round(100 * (v2 - v1)) + ' pts' : fmt === dec ? (v2 - v1).toFixed(2) : String(v2 - v1)); return [lab, fmt(v1), fmt(v2), dlt, good]; };
      const n = v => (v == null ? '—' : String(v));
      const rows = [
        mrow(game.ours.short + ' points', x => T(x, 'w').pts, n, 1), mrow(game.ours.short + ' pts / poss', x => T(x, 'w').ppp, dec, 1), mrow(game.ours.short + ' eFG%', x => T(x, 'w').efg, pct, 1), mrow(game.ours.short + ' TO%', x => T(x, 'w').tov, pct, -1), mrow(game.ours.short + ' OREB%', x => T(x, 'w').orbPct, pct, 1), mrow(game.ours.short + ' FT rate', x => T(x, 'w').ftr, dec, 1),
        mrow(game.opp.short + ' points', x => T(x, 'o').pts, n, -1), mrow(game.opp.short + ' pts / poss (our defense)', x => T(x, 'o').ppp, dec, -1), mrow(game.opp.short + ' eFG%', x => T(x, 'o').efg, pct, -1), mrow(game.opp.short + ' TO% (forced)', x => T(x, 'o').tov, pct, 1), mrow(game.opp.short + ' OREB%', x => T(x, 'o').orbPct, pct, -1), mrow(game.opp.short + ' FT rate', x => T(x, 'o').ftr, dec, -1)];
      table({ head: [['', '1st half', '2nd half', 'Change']], body: rows.map(r => r.slice(0, 4)), styles: { fontSize: 8, cellPadding: 2.4, textColor: INK, lineColor: LINE, lineWidth: 0.4, halign: 'center' }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 190 } },
        didParseCell: c => { if (c.section === 'body' && c.column.index === 3 && c.cell.raw) { const up = !String(c.cell.raw).startsWith('-') && !/^0(\.00)?( pts)?$/.test(String(c.cell.raw)); const goodDir = rows[c.row.index][4]; if (!/^0(\.00)?( pts)?$/.test(String(c.cell.raw))) c.cell.styles.textColor = (up ? goodDir > 0 : goodDir < 0) ? [30, 120, 60] : [176, 40, 40]; } } });
      const cmp = (label, A1, A2) => { const ks = []; A1.concat(A2).forEach(r => { if (r.poss && !ks.includes(r.label)) ks.push(r.label); }); if (!ks.length) return;
        const g = (A, k) => A.find(r => r.label === k) || {};
        h2(label);
        table({ head: [['', '1st half poss', '1st half PPP', '2nd half poss', '2nd half PPP']], body: ks.map(k => [k.replace('→', '>'), g(A1, k).poss || '', g(A1, k).poss ? dec(g(A1, k).ppp) : '', g(A2, k).poss || '', g(A2, k).poss ? dec(g(A2, k).ppp) : '']), styles: { fontSize: 8, cellPadding: 2.4, textColor: INK, lineColor: LINE, lineWidth: 0.4, halign: 'center' }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 190 } } }); };
      cmp('Our defense by half (opponent points per possession)', window.HLA.defSchemes(a), window.HLA.defSchemes(b));
      cmp('Their defense by half (our points per possession)', window.HLA.offSchemes(a), window.HLA.offSchemes(b));
    }
    // what the numbers come from: live bench tracking, and anything verified or added in film review
    function sourceNote() {
      const evs = (extra && extra.events) || [];
      const added = evs.filter(e => e.film).length, fixed = evs.filter(e => e.filmEdit).length, nrv = Object.keys(game.reviewed || {}).length;
      const txt = 'Source: live bench tracking' + (nrv || added || fixed ? ' + film review (' + [nrv ? nrv + ' possessions verified' : '', added ? added + ' plays added' : '', fixed ? fixed + ' corrected' : ''].filter(Boolean).join(', ') + ')' : '') + '. Only statistics that were recorded are shown.';
      const pages = doc.internal.getNumberOfPages(); doc.setPage(pages);
      doc.setFont('helvetica', 'italic'); doc.setFontSize(7); doc.setTextColor(...MUTED);
      doc.text(txt, M, doc.internal.pageSize.getHeight() - 24);
    }

    // by half: full team box by half (bottom of the game report)
    function byHalfTable() {
      const pl = d.possList.filter(x => !(x.how === 'end' && x.pts === 0)), ppp = l => (l.length ? (l.reduce((a, x) => a + x.pts, 0) / l.length).toFixed(2) : '—');
      const h1 = d.half1, H = E.HALF_KEYS;
      const fin = { w: E.halfSums(d, 'w'), o: E.halfSums(d, 'o') };
      const sub = (a, b) => { const o = {}; H.forEach(k => { o[k] = a[k] - (b ? b[k] : 0); }); return o; };
      const possH = (t, h) => pl.filter(x => x.team === t && x.half === h);
      const line = (lab, x, pp) => [lab, x.pts, x.fgm + '-' + x.fga, x.tpm + '-' + x.tpa, x.ftm + '-' + x.fta, x.reb, x.oreb, x.ast, x.to, x.stl, x.blk, x.pf, x.fd, pp.length, ppp(pp)];
      const rowsFor = t => {
        const team = t === 'w' ? game.ours.short : game.opp.short;
        if (!h1) return [line(team + ' · 1st half', fin[t], possH(t, 1))];
        return [line(team + ' · 1st half', h1[t], possH(t, 1)), line(team + ' · 2nd half', sub(fin[t], h1[t]), possH(t, 2)), line(team + ' · Game', fin[t], pl.filter(x => x.team === t))];
      };
      h2('By half');
      const rw = rowsFor('w'), ro = rowsFor('o');
      table({ head: [['', 'PTS', 'FG', '3PT', 'FT', 'REB', 'OREB', 'AST', 'TO', 'STL', 'BLK', 'PF', 'FD', 'Poss', 'PPP']], body: rw.concat(ro),
        styles: { fontSize: 7.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.4, halign: 'center' }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
        didParseCell: c => { if (c.section !== 'body') return; if (c.column.index === 0) c.cell.styles.textColor = c.row.index < rw.length ? cwText : coText; if (String(c.row.raw[0]).endsWith('Game')) c.cell.styles.fillColor = [244, 246, 248]; } });
    }

    // footer
    const pages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text('Page ' + i + ' of ' + pages, W / 2, doc.internal.pageSize.getHeight() - 14, { align: 'center' }); }
    return doc;
  }

  function drawChart(doc, d, t, x0, y0, w, title, textColor) {
    const s = w / 51, X = x => x0 + (x + 25.5) * s, Y = y => y0 + (y + 0.5) * s, h = 48 * s;
    doc.setDrawColor(150, 158, 168); doc.setLineWidth(0.6);
    doc.rect(X(-25), Y(0), 50 * s, 47 * s);
    doc.rect(X(-6), Y(0), 12 * s, 19 * s);
    // free-throw circle (lower half), 3pt arc, rim
    arc(doc, X(0), Y(19), 6 * s, 0, Math.PI);
    doc.line(X(-19.75), Y(0), X(-19.75), Y(5.25)); doc.line(X(19.75), Y(0), X(19.75), Y(5.25));
    arc(doc, X(0), Y(5.25), 19.75 * s, 0, Math.PI);
    doc.circle(X(0), Y(5.25), 0.75 * s, 'S');
    doc.setLineWidth(1); doc.line(X(-3), Y(4), X(3), Y(4));
    const c = textColor;
    d.shots.filter(q => q.t === t && q.x != null).forEach(q => {
      const px = X(q.x), py = Y(q.y);
      if (q.made) { doc.setFillColor(...c); doc.circle(px, py, 3.2, 'F'); }
      else { doc.setDrawColor(...c); doc.setLineWidth(1.1); doc.line(px - 3, py - 3, px + 3, py + 3); doc.line(px - 3, py + 3, px + 3, py - 3); }
    });
    const all = d.shots.filter(q => q.t === t), mk = all.filter(q => q.made).length;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...c);
    doc.text(title + ' · ' + mk + '/' + all.length + ' FG', x0, y0 + h + 12);
  }
  function arc(doc, cx, cy, r, a0, a1) {
    const n = 40; let px = cx + r * Math.cos(a0), py = cy + r * Math.sin(a0);
    for (let i = 1; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, nx = cx + r * Math.cos(a), ny = cy + r * Math.sin(a); doc.line(px, py, nx, ny); px = nx; py = ny; }
  }

  async function shareFile(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return 'shared'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'downloaded';
  }
  function fileName(game, kind) {
    const clean = s => String(s).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return clean(game.ours.short) + (game.level === 'jv' ? '-JV' : '') + '-vs-' + clean(game.opp.short) + '-' + game.date + '-' + (kind === 'halftime' ? 'halftime' : kind === 'advanced' ? 'advanced' : kind === 'halves' ? 'by-half' : 'game') + '.pdf';
  }

  /* ---------------- Advanced Statistics Report (landscape) ---------------- */
  function advDefs(r, MINS, us, them) {
    return [
      ['Possessions (D)', 'Counted directly: a possession ends on a made basket (or last FT), a defensive rebound, a turnover or the end of a half. Offensive rebounds continue the same possession.'],
      ['Offensive / Defensive rating (D)', 'Points scored / allowed per 100 possessions = 100 × points ÷ possessions. Net rating = ORtg - DRtg.'],
      ['Pace (E)', 'Average possessions per team, scaled to a full ' + Math.round(r.gameSec / 60) + '-minute game from the time elapsed. Elapsed time comes from the clock times you enter, so it is an estimate (shown after 5 minutes).'],
      ['Four Factors (D)', 'eFG% = (FGM + 0.5 × 3PM) ÷ FGA.  TOV% = turnovers ÷ possessions.  ORB% = offensive rebounds ÷ (own offensive + opponent defensive rebounds), team rebounds included.  FT rate = FTA ÷ FGA.'],
      ['True shooting % (D)', 'PTS ÷ (2 × (FGA + 0.44 × FTA)). Counts 3s and free throws; 0.44 approximates how many free throws use a possession.'],
      ['Plus / minus (D)', 'Points for minus points against while the player was on the floor, from the substitutions you enter. Team +/- across the five players equals 5 × the score margin.'],
      ['On / Off (D)', 'On Net = net rating while on the floor; Off Net = while on the bench; On-Off = the difference. Needs ' + MINS.possOn + '+ possessions on and off. Lineups are recorded at the end of each possession.'],
      ['Adjusted plus / minus, APM (E)', 'Ridge regression on every lineup-vs-lineup stretch: each stretch\'s net points per 100 possessions is split among the ten players on the floor, accounting for teammates and opponents, and shrunk toward 0 (lambda = ' + (r.apm ? r.apm.lambda : 150) + ' possessions). Shown with ' + MINS.apmPoss + '+ possessions; one game is directional only. It becomes meaningful across a season.'],
      ['Usage % (D)', '100 × (FGA + 0.44 × FTA + TO) ÷ team possessions while the player was on the floor: the share of possessions the player finished.'],
      ['Points per used possession, PPU (D)', 'PTS ÷ (FGA + 0.44 × FTA + TO).'],
      ['Assist % (D)', '100 × AST ÷ (team field goals made while on the floor - own field goals made). Shown when that base is ' + MINS.astBase + '+.'],
      ['Turnover % (D)', '100 × TO ÷ (FGA + 0.44 × FTA + TO).'],
      ['ORB% / DRB% individual (D)', '100 × player offensive (defensive) rebounds ÷ rebound chances while on the floor. Shown at ' + MINS.rebChances + '+ chances.'],
      ['Defensive formations (D)', 'Each opponent possession is split by the defense we were in: Man, 23 Zone, 22 Press, 22-to-23 Zone (the rest of a possession after the 22 press is broken, its own defense, not 23 Zone), 90 Press, 90-to-Man, and Transition D (any opponent possession tagged FB counts entirely as Transition D). A broken press possession counts once for the press and once for the defense after the break.'],
      ['Press broken / TO before half court (D)', 'Faced = opponent possessions that started in the press (not fast breaks). Broken = the opponent crossed half court (the Press broken tap). TO before half court = a turnover or steal while still in the press, before any break.'],
      ['Second chances (D)', '2nd-chance opps = offensive rebounds allowed. 2nd-chance FG = shots taken after an offensive rebound on the same possession. 2nd-chance pts = points scored after an offensive rebound. % of pts = 2nd-chance pts ÷ points allowed in that defense.'],
      ['OREB after missed 2 / 3 / FT (D)', 'Offensive rebounds allowed, split by the shot that was missed. Each rebound is counted once, for the defense we were in when it happened.'],
      ['Our DRB% (D)', 'Defensive rebounds ÷ (our defensive rebounds + opponent offensive rebounds), team rebounds included.'],
      ['Rotations (D)', 'Five-man units from the substitutions entered; a possession is credited to the five on the floor at its end. Rotation matchups pair our five with their five. Individual matchups (who guarded whom) are not tracked.'],
      ['Points responsible for (D)', 'Own points + assist points (value of the basket: 2 or 3) + screen assist points (value of the basket the screen freed up) + FT assist points (free throws made after the pass that drew the shooting foul). Shared credit, so players can add up to more than the team total.'],
      ['Game Score (D)', 'PTS + 0.4 FGM - 0.7 FGA - 0.4 (FTA - FTM) + 0.7 OREB + 0.3 DREB + STL + 0.7 AST + 0.7 BLK - 0.4 PF - TO (Hollinger). A single-number summary of the box score; about 10 is a solid game.'],
      ['Minutes (E)', 'From the clock times entered at substitutions; time between entries is assumed continuous.'],
      ['Small samples', 'A dash (—) means not enough data yet. * marks percentages from fewer than ' + MINS.shots + ' shooting attempts. Halftime versions of this report use the same rules.']
    ];
  }
  function buildAdvanced(game, d, extra) {
    extra = extra || {};
    const A = window.HLA, r = A.report(d, game), MINS = r.MIN;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'landscape' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 30;
    const cw = hex(game.ours.color), co = hex(game.opp.color), cwText = darker(cw, 0.62), coText = darker(co, 0.7);
    const T = r.teams.w, O = r.teams.o, us = game.ours.short, them = game.opp.short;
    const p1 = v => (v == null ? '—' : (v * 100).toFixed(1) + '%');
    const n1 = v => (v == null ? '—' : v.toFixed(1)), n2 = v => (v == null ? '—' : v.toFixed(2));
    const sg = v => (v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(1));
    const sgi = v => (v == null ? '—' : (v > 0 ? '+' : '') + v);
    let y = M;
    const base = { theme: 'grid', styles: { fontSize: 7.6, cellPadding: 2.3, textColor: INK, lineColor: LINE, lineWidth: 0.4, halign: 'center' }, headStyles: { fillColor: [236, 239, 243], textColor: INK, fontStyle: 'bold', fontSize: 7, halign: 'center' }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } } };
    const table = (opts, x, w) => { doc.autoTable(Object.assign({}, base, { startY: y, margin: { left: x == null ? M : x, right: w == null ? M : W - (x == null ? M : x) - w } }, opts, { styles: Object.assign({}, base.styles, opts.styles || {}), headStyles: Object.assign({}, base.headStyles, opts.headStyles || {}), columnStyles: Object.assign({}, base.columnStyles, opts.columnStyles || {}) })); return doc.lastAutoTable.finalY; };
    const ensure = h => { if (y + h > H - M - 14) { doc.addPage(); y = M; } };
    const h2 = (t, sub) => { ensure(40); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...INK); doc.text(t, M, y + 9); const tw = doc.getTextWidth(t); if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text(sub, M + tw + 10, y + 9); } y += 15; };
    const teamCell = (c, i) => { if (c.section === 'body' && c.column.index === 0) { c.cell.styles.textColor = i(c) === 'w' ? cwText : coText; } };

    // header
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...INK);
    doc.text(game.ours.name + ' ' + d.score.w + ' – ' + d.score.o + ' ' + game.opp.name, M, y + 10);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
    const state = d.final ? 'Final' : (d.half === 1 ? '1st half' : '2nd half') + ' · through ' + E.fmtClock(d.lastClock) + ' (in progress)';
    doc.text(LV(game) + ' Advanced Statistics Report · ' + longDate(game.date) + (d.final ? '' : ' · ' + state) + ' · Source tags: R recorded · D derived from recorded plays · E estimate', M, y + 23);
    y += 34;

    // 1. Team efficiency & four factors
    h2('1. Team efficiency and the Four Factors', 'possessions are counted from the play log, not estimated');
    const ff = (label, a, b, fmt, better) => { const edge = a == null || b == null ? '' : (better === 'high' ? (a > b ? us : a < b ? them : 'even') : (a < b ? us : a > b ? them : 'even')); return [label, fmt(a), fmt(b), edge]; };
    const yA = y;
    const left = table({ head: [['Team metric', us, them, 'Edge']], body: [
      ['Points (R)', T.pts, O.pts, ''],
      ['Possessions (D, counted)', T.poss, O.poss, ''],
      ff('Offensive rating · pts / 100 poss (D)', T.ortg, O.ortg, n1, 'high'),
      ff('Defensive rating · allowed / 100 poss (D)', T.drtg, O.drtg, n1, 'low'),
      ff('Net rating (D)', T.net, O.net, sg, 'high'),
      ['Pace · poss per ' + Math.round(r.gameSec / 60) + ' min (E)', r.pace == null ? '—' : n1(r.pace), '', ''],
      ff('Points per shot attempt (D)', T.pps, O.pps, n2, 'high'),
      ff('True shooting % (D)', T.ts, O.ts, p1, 'high'),
      ff('Assist / turnover (D)', T.astTo, O.astTo, n2, 'high'),
      ff('Assist % · assisted FGM (D)', T.astPct, O.astPct, p1, 'high'),
      ff('Empty possessions % (D)', T.emptyPct, O.emptyPct, p1, 'low')
    ], columnStyles: { 0: { halign: 'left', fontStyle: 'normal', cellWidth: 175 } }, didParseCell: c => { if (c.section === 'body' && c.column.index === 3) c.cell.styles.fontStyle = 'bold'; } }, M, 340);
    y = yA;
    const right = table({ head: [['Four Factors', us, them, 'Edge']], body: [
      ff('eFG% · shooting (D)', T.efg, O.efg, p1, 'high'),
      ff('TOV% · turnovers per poss (D)', T.tovPct, O.tovPct, p1, 'low'),
      ff('ORB% · offensive rebounding (D)', T.orbPct, O.orbPct, p1, 'high'),
      ff('FT rate · FTA per FGA (D)', T.ftr, O.ftr, n2, 'high'),
      ['', '', '', ''],
      ff('DRB% · defensive rebounding (D)', T.drbPct, O.drbPct, p1, 'high'),
      ff('FT% (D)', T.ftPct, O.ftPct, p1, 'high'),
      ff('FTA per possession (D)', T.ftaPerPoss, O.ftaPerPoss, n2, 'high'),
      ff('Share of points from FTs (D)', T.ftShare, O.ftShare, p1, null),
      ff('3PA rate · 3PA per FGA (D)', T.tpaRate, O.tpaRate, p1, null),
      ['Paint · 2nd chance · off TO pts (D)', T.paintPts + ' · ' + T.secondChance + ' · ' + T.ptsOffTO, O.paintPts + ' · ' + O.secondChance + ' · ' + O.ptsOffTO, '']
    ], columnStyles: { 0: { halign: 'left', fontStyle: 'normal', cellWidth: 165 } }, didParseCell: c => { if (c.section === 'body' && c.column.index === 3) c.cell.styles.fontStyle = 'bold'; } }, M + 352, W - 2 * M - 352);
    y = Math.max(left, right) + 4;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED);
    doc.text('— = not enough data yet. Ratings and per-possession rates need ' + MINS.teamPoss + '+ possessions; shooting rates need ' + MINS.teamFga + '+ attempts; rebound rates need ' + MINS.rebChances + '+ chances.', M, y + 8);
    y += 16;

    // 2. Our defense by formation
    const ph = A.defSchemes(d), dp = defPdfRows(ph);
    if (dp.rows.length) {
      h2('2. Our Defense by formation', '22-to-23 Zone = after the press is broken (its own defense); opponent fast breaks = Transition D'); y -= 0;
      drawDef(doc, dp, t => { ensure(60); table(Object.assign({ styles: { fontSize: 7.2 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 104 } } }, t)); y = doc.lastAutoTable.finalY + 6; });
      y += 4;
    }
    const op = defPdfRows(A.offSchemes(d), 'w');
    if (op.rows.length) {
      h2('Their Defense · our offense against it', 'Man Press > Man and Zone Press > Zone = after we break the press; our fast breaks = Transition O');
      drawDef(doc, op, t => { ensure(60); table(Object.assign({ styles: { fontSize: 7.2 }, headStyles: { fillColor: co }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 104 } } }, t)); y = doc.lastAutoTable.finalY + 6; });
      const flow = A.theirDFlow(d);
      if (flow.changes.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTED); const lines = doc.splitTextToSize('Their defense changes: ' + flow.changes.map(c => c.v + ' (' + (c.half > 1 ? '2nd' : '1st') + ' ' + E.fmtClock(c.clock) + ', ' + c.w + '-' + c.o + ')').join(' · '), W - 2 * M); doc.text(lines, M, y + 6); y += lines.length * 9 + 8; }
      y += 4;
    }

    // 3. Rotations: overall, by defensive formation, vs the opponent's five
    ensure(260);
    const nm = id => '#' + d.players[id].num;
    h2('3. Rotations', 'five-man units; lineups are recorded at the end of each possession');
    const lu = r.lineups.slice(0, 10), yL0 = y;
    const lyA = table({ head: [['Lineup (' + us + ')', 'Poss (off/def)', 'Pts for–against', '+/-', 'ORtg', 'DRtg', 'Net (D)']], body: lu.map(l => [l.ids.map(nm).join(' '), l.offPoss + ' / ' + l.defPoss, l.ptsFor + '–' + l.ptsAgainst, sgi(l.pm), l.offPoss >= 3 ? n1(l.ortg) : '—', l.defPoss >= 3 ? n1(l.drtg) : '—', l.net == null ? 'small' : sg(l.net)]),
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 112 } }, didParseCell: c => { if (c.section === 'body' && c.column.index === 6) { const v = lu[c.row.index].net; if (v != null) c.cell.styles.textColor = v < 0 ? [176, 40, 40] : [30, 120, 60]; } } }, M, 352);
    y = yL0;
    const lbp = A.lineupsByPhase(d).filter(l => l.poss >= 2).sort((a, b) => E.PHASES.findIndex(x => x[0] === a.phase) - E.PHASES.findIndex(x => x[0] === b.phase) || b.poss - a.poss);
    const perPh = {}; const lbpTop = lbp.filter(l => (perPh[l.phase] = (perPh[l.phase] || 0) + 1) <= 3);
    const hkL = arrowHooks(lbpTop.map(l => l.label));
    const lyB = lbpTop.length ? table({ head: [['Defense', 'Lineup (' + us + ')', 'Def poss', 'Pts allowed', 'DRtg', 'Opp FG', 'DRB%', 'TO forced']], body: lbpTop.map(l => [hkL.text(l.label), l.ids.map(nm).join(' '), l.poss, l.pts, l.poss >= 5 ? n1(l.drtg) : '—', l.fgm + '-' + l.fga, l.oreb + l.dreb ? p1(l.drbPct) : '—', l.to + (l.poss ? ' (' + Math.round(100 * l.toPct) + '%)' : '')]),
      styles: { fontSize: 7 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 74 }, 1: { halign: 'left', cellWidth: 96 } }, didParseCell: hkL.didParseCell, didDrawCell: hkL.didDrawCell }, M + 364, W - 2 * M - 364) : y;
    y = Math.max(lyA, lyB) + 4;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED);
    doc.text('Left: most-used units, both ends (net shown at ' + MINS.lineupPoss + '+ poss). Right: up to 3 units per defense with 2+ defensive possessions; DRtg shown at 5+.', M, y + 8); y += 16;
    const mu = A.lineupMatchups(d).slice(0, 10);
    if (mu.length) {
      h2('Rotation matchups · our five vs their five', 'who was on the floor together at each end');
      table({ head: [[us + ' five', them + ' five', 'Poss (off/def)', 'Pts for–against', '+/-', 'ORtg', 'DRtg', 'Net (D)']], body: mu.map(m => [m.w.map(nm).join(' '), m.o.map(nm).join(' '), m.offPoss + ' / ' + m.defPoss, m.ptsFor + '–' + m.ptsAgainst, sgi(m.pm), m.offPoss >= 3 ? n1(m.ortg) : '—', m.defPoss >= 3 ? n1(m.drtg) : '—', m.net == null ? 'small' : sg(m.net)]),
        columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 120, textColor: cwText }, 1: { halign: 'left', fontStyle: 'bold', cellWidth: 120, textColor: coText } },
        didParseCell: c => { if (c.section === 'body' && c.column.index === 7) { const v = mu[c.row.index].net; if (v != null) c.cell.styles.textColor = v < 0 ? [176, 40, 40] : [30, 120, 60]; } } });
      y = doc.lastAutoTable.finalY + 10;
    }

    // 4. Individual advanced
    doc.addPage(); y = M;
    h2('4. ' + game.ours.name + ' individual advanced statistics', 'on-court numbers need ' + MINS.possOn + '+ possessions; off-court needs ' + MINS.possOff + '+');
    const pw = r.players.w;
    const flag = (v, small, f) => (v == null ? '—' : f(v) + (small ? '*' : ''));
    const indHead = [['Player', 'MIN (E)', 'PTS', '+/- (D)', 'On ORtg', 'On DRtg', 'On Net', 'On-Off (D)', 'APM (E)', 'USG% (D)', 'TS% (D)', 'eFG% (D)', 'PPU (D)', 'AST% (D)', 'AST/TO', 'TOV% (D)', 'ORB% (D)', 'DRB% (D)', 'Game Score (D)']];
    const rankCols = { 3: 'pm', 7: 'onOff', 8: 'apm', 10: 'ts', 13: 'astPct', 18: 'gmsc' };
    const ranks = {};
    Object.entries(rankCols).forEach(([ci, k]) => { const vals = pw.filter(p => p[k] != null && !(k === 'ts' && p.smallShots)).map(p => p[k]).sort((a, b) => b - a); ranks[ci] = vals.slice(0, 1)[0]; });
    table({ head: indHead, body: pw.map(p => ['#' + p.num + ' ' + (p.name || ''), p.min.toFixed(1), p.pts, sgi(p.pm), n1(p.onOrtg), n1(p.onDrtg), sg(p.onNet), sg(p.onOff), r.apm ? sg(p.apm) : 'n/a', n1(p.usg), flag(p.ts, p.smallShots, p1), flag(p.efg, p.smallShots, p1), p.ppu == null ? '—' : n2(p.ppu), n1(p.astPct), p.astTo == null ? (p.ast ? p.ast + '-0' : '—') : n2(p.astTo), n1(p.tovPct), n1(p.orbPct), n1(p.drbPct), p.gmsc.toFixed(1)]),
      styles: { fontSize: 7.2, cellPadding: 2.1 }, headStyles: { fontSize: 6.4 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 82 } },
      didParseCell: c => {
        if (c.section !== 'body') return;
        const k = rankCols[c.column.index], p = pw[c.row.index]; if (!k || p[k] == null) return;
        if (p[k] === ranks[c.column.index] && !(k === 'ts' && p.smallShots)) { c.cell.styles.fillColor = [255, 236, 236]; c.cell.styles.fontStyle = 'bold'; }
        if ((k === 'pm' || k === 'onOff' || k === 'apm') && p[k] < 0) c.cell.styles.textColor = [176, 40, 40];
      } });
    y = doc.lastAutoTable.finalY + 4;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED);
    doc.text('Shaded = team leader in that column. * = fewer than ' + MINS.shots + ' shooting attempts (small sample). APM: ' + (r.apm ? 'single-game estimate from ' + r.apm.poss + ' possessions, heavily shrunk toward 0; most reliable over a season.' : 'needs ' + MINS.apmPoss + '+ possessions (about a full game); shown as n/a until then.'), M, y + 8);
    y += 16;

    // leaders
    const lead = (title, k, f, filt) => { const l = pw.filter(p => p[k] != null && (!filt || filt(p))).sort((a, b) => b[k] - a[k]).slice(0, 3); return [title, l.map(p => '#' + p.num + ' ' + f(p[k])).join('   ') || '—']; };
    const yL = y;
    const ly = table({ head: [['Team leaders', 'Top 3']], body: [
      lead('Plus / minus', 'pm', sgi), lead('On-Off net rating', 'onOff', sg), lead('True shooting (5+ attempts)', 'ts', p1, p => !p.smallShots), lead('Usage', 'usg', n1),
      lead('Points responsible for', 'prf', v => String(v)), lead('Defensive rebound %', 'drbPct', n1), lead('Game Score', 'gmsc', v => v.toFixed(1))
    ], columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 130 }, 1: { halign: 'left' } } }, M, 340);
    y = ly + 10;

    // individual by defensive formation
    const pdp = A.playerDefByPhase(d, game.ours.roster || []);
    const pdRows = []; pdp.forEach(p => p.phases.forEach((z, i) => pdRows.push({ p, z, first: i === 0 })));
    if (pdRows.length) {
      ensure(80);
      h2(game.ours.name + ' individual defense by formation', 'opponent results while he was on the floor; STL, BLK, CHG and PF are his own');
      const hkP = arrowHooks(pdRows.map(x => x.z.label), 1);
      table({ head: [['Player', 'Defense', 'Def poss', 'Pts allowed', 'DRtg', 'Opp FG (%)', 'Opp 3PT', 'DRB%', 'TO forced', '2nd-ch pts', 'STL', 'BLK', 'CHG', 'PF']],
        body: pdRows.map(x => [x.first ? '#' + x.p.num + ' ' + (x.p.name || '') : '', hkP.text(x.z.label), x.z.poss, x.z.pts, x.z.poss >= 10 ? n1(x.z.drtg) : '—', x.z.fgm + '-' + x.z.fga + (x.z.fga ? ' (' + Math.round(100 * x.z.fgPct) + '%)' : ''), x.z.tpm + '-' + x.z.tpa, x.z.dreb + x.z.oreb ? p1(x.z.drbPct) : '—', x.z.to, x.z.sc, x.z.stl || '', x.z.blk || '', x.z.chg || '', x.z.pf || '']),
        styles: { fontSize: 7, cellPadding: 1.9 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 92 }, 1: { halign: 'left', fontStyle: 'bold', cellWidth: 80 } },
        didParseCell: c => { hkP.didParseCell(c); if (c.section === 'body' && pdRows[c.row.index].first) c.cell.styles.lineWidth = { top: 1.1, bottom: 0.4, left: 0.4, right: 0.4 }; }, didDrawCell: hkP.didDrawCell });
      y = doc.lastAutoTable.finalY + 4;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED);
      doc.text('DRtg = opponent points per 100 possessions with him on the floor (shown at 10+). Individual matchups (who guarded whom) are not tracked; these are on-floor results.', M, y + 8); y += 16;
    }

    // points responsible for
    h2('Points responsible for (' + us + ')', 'own points + value of every basket or free throw they set up');
    const teamPts = d.score.w;
    const prfRows = pw.slice().sort((a, b) => b.prf - a.prf);
    table({ head: [['Player', 'Own points (R)', 'Assists (R)', 'Assist pts (D)', 'Screen assists (R)', 'Screen assist pts (D)', 'FT assists (R)', 'FT assist pts (D)', 'Points responsible for (D)', 'Share of team pts (D)']],
      body: prfRows.map(p => ['#' + p.num + ' ' + (p.name || ''), p.pts, p.ast, p.astPts, p.sast, p.sastPts, p.ftast, p.ftastPts, p.prf, teamPts ? (100 * p.prf / teamPts).toFixed(0) + '%' : '—']),
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 }, 8: { fontStyle: 'bold', fillColor: [255, 236, 236] } } });
    y = doc.lastAutoTable.finalY + 4;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED);
    doc.text('An assist or screen assist is worth the basket it set up (2 or 3). A FT assist is worth the free throws actually made. Shares add up to more than 100% because one basket can credit the scorer, the passer and the screener.', M, y + 8);
    y += 16;

    // 3. Shot profile
    ensure(170);
    h2('5. Shot profile', 'share of field-goal attempts, FG% and points per shot (PPS) by location, creation, defense and play type');
    const sp = (t, key) => r.shots[t][key];
    const rowsFor = key => sp('w', key).map((g, i) => { const h = sp('o', key)[i]; const cell = x => (x.fga ? x.fgm + '/' + x.fga : '—'); const pct = x => (x.fga >= MINS.zoneFga ? p1(x.fgPct) : x.fga ? 'small' : '—'); return [g.label, cell(g), p1(g.share), pct(g), g.fga >= MINS.zoneFga ? n2(g.pps) : '—', cell(h), p1(h.share), pct(h), h.fga >= MINS.zoneFga ? n2(h.pps) : '—']; });
    const shotHead = [['', us + ' FGM/FGA', 'Share', 'FG%', 'PPS', them + ' FGM/FGA', 'Share', 'FG%', 'PPS']];
    const half = (W - 2 * M - 12) / 2;
    ensure(150);
    const tagged = key => ['w', 'o'].some(t => r.shots[t][key].some(g => g.label !== 'Not tagged' && g.fga));
    const cs = { styles: { fontSize: 7.2 }, columnStyles: { 0: { halign: 'left', fontStyle: 'normal', cellWidth: 92 } } };
    const blocks = [Object.assign({ head: [['Location'].concat(shotHead[0].slice(1))], body: rowsFor('zones') }, cs), { head: [['Play type'].concat(shotHead[0].slice(1))], body: rowsFor('play').concat([[r.shots.w.second.label].concat((() => { const g = r.shots.w.second, h = r.shots.o.second; return [g.fga ? g.fgm + '/' + g.fga : '—', p1(g.share), g.fga >= MINS.zoneFga ? p1(g.fgPct) : '—', g.fga >= MINS.zoneFga ? n2(g.pps) : '—', h.fga ? h.fgm + '/' + h.fga : '—', p1(h.share), h.fga >= MINS.zoneFga ? p1(h.fgPct) : '—', h.fga >= MINS.zoneFga ? n2(h.pps) : '—']; })())]), styles: { fontSize: 7.2 }, columnStyles: { 0: { halign: 'left', fontStyle: 'normal', cellWidth: 92 } } }]
      .concat(tagged('creation') ? [Object.assign({ head: [['Creation (film)'].concat(shotHead[0].slice(1))], body: rowsFor('creation') }, cs)] : [])
      .concat(tagged('contest') ? [Object.assign({ head: [['Defense on shot (film)'].concat(shotHead[0].slice(1))], body: rowsFor('contest') }, cs)] : []);
    for (let i = 0; i < blocks.length; i += 2) { const ys = y; const a = table(blocks[i], M, half); y = ys; const b = blocks[i + 1] ? table(blocks[i + 1], M + half + 12, half) : a; y = Math.max(a, b) + 6; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED);
    doc.text('FG% and PPS are shown once a group has at least ' + MINS.zoneFga + ' attempts. C&S / OTD, Open / Contested and play type only cover shots you tagged; "Not tagged" shows how many were left blank.', M, y + 8); y += 14;

    // film review breakdown: only what was logged with the film detail tools or in film review
    (() => {
      const wp = Object.values(d.players).filter(p => p.t === 'w');
      const evalRows = wp.filter(p => p.ob.n || p.co.n || p.defl || p.boxmiss || p.lb).sort(E.byNum);
      const anyTouch = d.possList.some(x => x.pt || x.rev);
      if (!evalRows.length && !anyTouch) return;
      doc.addPage(); y = M;
      h2('Film review breakdown', 'detail logged with the film detail tools or in film review; nothing here comes from estimates');
      if (evalRows.length) {
        let tb = { head: [['Player', 'On-ball good', 'Forced pickup', 'Beat L', 'Beat R', 'Straight line', 'Closeout good', 'Beat L', 'Beat R', 'Open shot', 'Deflections', 'Loose balls', 'Missed box-outs']],
          body: evalRows.map(p => ['#' + p.num + ' ' + (p.name || ''), p.ob.n ? p.ob.good + '/' + p.ob.n : '', p.ob.fpu || '', p.ob.bl || '', p.ob.br || '', p.ob.sl || '', p.co.n ? p.co.good + '/' + p.co.n : '', p.co.bl || '', p.co.br || '', p.co.open || '', p.defl || '', p.lb || '', p.boxmiss || '']) };
        tb = pruneCols(tb, [0]);
        table({ head: tb.head, body: tb.body, headStyles: { fillColor: cw }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 110 } } });
        y = doc.lastAutoTable.finalY + 10;
      }
      if (anyTouch) {
        const half2 = (W - 2 * M - 12) / 2, ys2 = y;
        const split = key => { const a = E.touchSplits(d, key, null, 'w'), b = E.touchSplits(d, key, null, 'o'); return a.map((x, i) => [x.label, x.n, x.n ? x.ppp.toFixed(2) : '—', b[i].n, b[i].n ? b[i].ppp.toFixed(2) : '—']); };
        const th = [us + ' poss', 'PPP', them + ' poss (our D)', 'PPP'];
        const a1 = table({ head: [['Paint touches'].concat(th)], body: split('pt') }, M, half2); y = ys2;
        const a2 = table({ head: [['Ball reversals'].concat(th)], body: split('rev') }, M + half2 + 12, half2);
        y = Math.max(a1, a2) + 10;
      }
    })();

    // opponent individual (short)
    ensure(90);
    h2('6. ' + game.opp.name + ' individual (scouting)');
    table({ head: [['Player', 'MIN (E)', 'PTS', 'FG', '3PT', 'FT', '+/- (D)', 'USG% (D)', 'TS% (D)', 'TOV% (D)', 'ORB% (D)', 'DRB% (D)', 'Game Score (D)']], body: r.players.o.map(p => ['#' + p.num + ' ' + (p.name || ''), p.min.toFixed(1), p.pts, p.fgm + '-' + p.fga, p.tpm + '-' + p.tpa, p.ftm + '-' + p.fta, sgi(p.pm), n1(p.usg), flag(p.ts, p.smallShots, p1), n1(p.tovPct), n1(p.orbPct), n1(p.drbPct), p.gmsc.toFixed(1)]),
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 } }, headStyles: { fillColor: [222, 234, 252] } });
    y = doc.lastAutoTable.finalY + 10;

    {
      const evs = extra.events || [], added = evs.filter(e => e.film).length, fixed = evs.filter(e => e.filmEdit).length, nrv = Object.keys(game.reviewed || {}).length;
      doc.setFont('helvetica', 'italic'); doc.setFontSize(7); doc.setTextColor(...MUTED);
      ensure(14); doc.text('Source: live bench tracking' + (nrv || added || fixed ? ' + film review (' + [nrv ? nrv + ' possessions verified' : '', added ? added + ' plays added' : '', fixed ? fixed + ' corrected' : ''].filter(Boolean).join(', ') + ')' : '') + '. Only statistics that were recorded are shown.', M, y + 8); y += 14;
    }
    // 6. Definitions
    doc.addPage(); y = M;
    h2('7. How each number is calculated');
    const defs = advDefs(r, MINS, us, them);
    table({ body: defs, styles: { fontSize: 7.8, cellPadding: 3.2, halign: 'left', valign: 'top' }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 170, halign: 'left' }, 1: { halign: 'left' } } });

    const pages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text('Page ' + i + ' of ' + pages, W / 2, H - 12, { align: 'center' }); }
    return doc;
  }

  /* ---------------- Season report (landscape) ---------------- */
  function buildSeason(o) {
    const r = o.r, team = o.team, MINS = r.MIN, LV = o.level === 'jv' ? 'JV' : 'Varsity';
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'landscape' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 30;
    const cw = hex(team.color), T = r.teams.w, O = r.teams.o, G = r.nGames, us = team.short, them = 'Opp';
    const p1 = v => (v == null ? '—' : (v * 100).toFixed(1) + '%'), n1 = v => (v == null ? '—' : v.toFixed(1)), n2 = v => (v == null ? '—' : v.toFixed(2));
    const sg = v => (v == null ? '—' : (v > 0 ? '+' : '') + (Math.round(v * 10) / 10));
    let y = M;
    const base = { theme: 'grid', styles: { fontSize: 7.6, cellPadding: 2.3, textColor: INK, lineColor: LINE, lineWidth: 0.4, halign: 'center' }, headStyles: { fillColor: [236, 239, 243], textColor: INK, fontStyle: 'bold', fontSize: 7, halign: 'center' }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } } };
    const table = (opts, x, w) => { doc.autoTable(Object.assign({}, base, { startY: y, margin: { left: x == null ? M : x, right: w == null ? M : W - (x == null ? M : x) - w } }, opts, { styles: Object.assign({}, base.styles, opts.styles || {}), headStyles: Object.assign({}, base.headStyles, opts.headStyles || {}), columnStyles: Object.assign({}, base.columnStyles, opts.columnStyles || {}) })); return doc.lastAutoTable.finalY; };
    const h2 = (t, sub) => { if (y + 50 > H - M) { doc.addPage(); y = M; } doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...INK); doc.text(t, M, y + 9); const tw = doc.getTextWidth(t); if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text(sub, M + tw + 10, y + 9); } y += 15; };
    const note = t => { doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text(t, M, y + 8); y += 14; };
    const rec = r.record.w + '-' + r.record.l + (r.record.t ? '-' + r.record.t : '');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...INK);
    doc.text(team.name.replace(/ JV$/, '') + ' ' + LV + ' · ' + o.season + ' season · ' + rec, M, y + 10);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
    doc.text(G + ' game' + (G > 1 ? 's' : '') + (r.record.inProgress ? ' (' + r.record.inProgress + ' not ended, included in stats, not in record)' : '') + ' · built from every saved ' + LV + ' game · R recorded · D derived · E estimate', M, y + 23);
    y += 34;
    h2('Team summary', 'season numbers come from pooled counts (all points ÷ all possessions), not averages of game numbers');
    const row = (l, a, b, f) => [l, f(a), f(b)];
    const yA = y;
    const l1 = table({ head: [['', us, 'Opponents']], body: [
      ['Points per game (D)', (T.pts / G).toFixed(1), (O.pts / G).toFixed(1)], ['Possessions per game (D)', (T.poss / G).toFixed(1), (O.poss / G).toFixed(1)],
      row('Offensive rating · pts / 100 poss (D)', T.ortg, O.ortg, n1), row('Defensive rating (D)', T.drtg, O.drtg, n1), row('Net rating (D)', T.net, O.net, sg),
      ['Pace · poss per game (E)', n1(r.pace), ''], row('True shooting % (D)', T.ts, O.ts, p1), row('Assist / turnover (D)', T.astTo, O.astTo, n2), row('Assist % (D)', T.astPct, O.astPct, p1)
    ], columnStyles: { 0: { halign: 'left', fontStyle: 'normal', cellWidth: 170 } } }, M, 330);
    y = yA;
    const l2 = table({ head: [['Four Factors', us, 'Opponents']], body: [
      row('eFG% (D)', T.efg, O.efg, p1), row('TOV% · per possession (D)', T.tovPct, O.tovPct, p1), row('ORB% (D)', T.orbPct, O.orbPct, p1), row('FT rate · FTA / FGA (D)', T.ftr, O.ftr, n2),
      row('FT% (D)', T.ftPct, O.ftPct, p1), row('3PA rate (D)', T.tpaRate, O.tpaRate, p1), ['Paint / 2nd chance / off TO pts per game (D)', [T.paintPts, T.secondChance, T.ptsOffTO].map(v => (v / G).toFixed(1)).join(' · '), [O.paintPts, O.secondChance, O.ptsOffTO].map(v => (v / G).toFixed(1)).join(' · ')],
      ['Opponent turnovers forced per game (D)', (T.forcedTO / G).toFixed(1), ''], ['Opp 2nd-chance pts per game · share of opp pts (D)', (() => { const sc = (r.defense || []).reduce((a, x) => a + x.sc, 0); return (sc / G).toFixed(1) + ' · ' + (O.pts ? Math.round(100 * sc / O.pts) + '%' : '—'); })(), '']
    ], columnStyles: { 0: { halign: 'left', fontStyle: 'normal', cellWidth: 175 } } }, M + 342, W - 2 * M - 342);
    y = Math.max(l1, l2) + 10;
    h2('Game log');
    table({ head: [['Date', 'Opponent', 'H/A', 'Result', 'Score', 'Poss', 'ORtg', 'DRtg', 'Net', 'eFG%', 'TOV%', 'ORB%', 'FT rate', 'Tracked']], body: r.games.map(g => [g.date, g.opp, g.home ? 'H' : 'A', g.result, g.w + '-' + g.o, g.poss, n1(g.ortg), n1(g.drtg), g.ortg != null && g.drtg != null ? sg(g.ortg - g.drtg) : '—', p1(g.efg), p1(g.tovPct), p1(g.orbPct), n2(g.ftr), g.mode === 'film' ? 'film' : 'live']),
      columnStyles: { 0: { halign: 'left', fontStyle: 'normal' }, 1: { halign: 'left' } }, didParseCell: c => { if (c.section === 'body' && c.column.index === 3) { c.cell.styles.fontStyle = 'bold'; c.cell.styles.textColor = c.cell.raw === 'W' ? [30, 120, 60] : c.cell.raw === 'L' ? [176, 40, 40] : INK; } } });
    y = doc.lastAutoTable.finalY + 6;

    // players: per game + shooting
    doc.addPage(); y = M;
    const ps = r.players.w.filter(p => p.gp);
    const pg = (p, k) => (p.gp ? (p[k] / p.gp).toFixed(1) : '—');
    const nm = p => '#' + p.num + ' ' + (p.name || '');
    h2('Players · per game', 'averages over games played');
    table({ head: [['Player', 'GP', 'MIN', 'PTS', 'REB', 'OREB', 'AST', 'SCR AST', 'FT AST', 'STL', 'BLK', 'TO', 'PF', 'FD', 'CHG', 'PRF', '+/- (total)']],
      body: ps.map(p => [nm(p), p.gp, (p.min / p.gp).toFixed(1), pg(p, 'pts'), pg(p, 'reb'), pg(p, 'oreb'), pg(p, 'ast'), pg(p, 'sast'), pg(p, 'ftast'), pg(p, 'stl'), pg(p, 'blk'), pg(p, 'to'), pg(p, 'pf'), pg(p, 'fd'), p.chg, pg(p, 'prf'), sg(p.pm)]),
      headStyles: { fillColor: cw }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 } } });
    y = doc.lastAutoTable.finalY + 10;
    h2('Players · shooting and season totals');
    table({ head: [['Player', 'MIN', 'PTS', 'FG', 'FG%', '3PT', '3P%', 'FT', 'FT%', 'eFG% (D)', 'TS% (D)', '3PA rate', 'FT rate', 'REB', 'AST', 'TO', 'PRF']],
      body: ps.map(p => [nm(p), p.min.toFixed(0), p.pts, p.fgm + '-' + p.fga, p1(p.fga ? p.fgm / p.fga : null), p.tpm + '-' + p.tpa, p1(p.tpa ? p.tpm / p.tpa : null), p.ftm + '-' + p.fta, p1(p.fta ? p.ftm / p.fta : null), p1(p.efg) + (p.smallShots ? '*' : ''), p1(p.ts) + (p.smallShots ? '*' : ''), p1(p.fga ? p.tpa / p.fga : null), n2(p.fga ? p.fta / p.fga : null), p.reb, p.ast, p.to, p.prf]),
      headStyles: { fillColor: cw }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 } } });
    y = doc.lastAutoTable.finalY + 4;
    note('* fewer than ' + MINS.shots + ' shooting attempts. PRF = points responsible for (own points + points from assists, screen assists and FT assists).');

    // players: advanced
    doc.addPage(); y = M;
    h2('Players · advanced (season)', 'on-court numbers need ' + MINS.possOn + '+ possessions');
    const lead = {};
    ['pm', 'onOff', 'apm', 'usg'].forEach(k => { const v = ps.map(p => p[k]).filter(v => v != null); lead[k] = v.length ? Math.max(...v) : null; });
    table({ head: [['Player', 'GP', '+/- (D)', 'On ORtg', 'On DRtg', 'On Net', 'Off Net', 'On-Off (D)', 'APM (E)', 'USG% (D)', 'TS% (D)', 'AST% (D)', 'TOV% (D)', 'ORB% (D)', 'DRB% (D)', 'GmSc / G (D)']],
      body: ps.map(p => [nm(p), p.gp, sg(p.pm), n1(p.onOrtg), n1(p.onDrtg), sg(p.onNet), sg(p.offNet), sg(p.onOff), r.apm ? sg(p.apm) : 'n/a', n1(p.usg), p1(p.ts), n1(p.astPct), n1(p.tovPct), n1(p.orbPct), n1(p.drbPct), (p.log.reduce((a, x) => a + (x.gmsc || 0), 0) / p.gp).toFixed(1)]),
      headStyles: { fillColor: cw, fontSize: 6.6 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 } },
      didParseCell: c => {
        if (c.section !== 'body') return; const p = ps[c.row.index];
        const k = { 2: 'pm', 7: 'onOff', 8: 'apm', 9: 'usg' }[c.column.index]; if (!k || p[k] == null) return;
        if (p[k] === lead[k]) { c.cell.styles.fillColor = [255, 236, 236]; c.cell.styles.fontStyle = 'bold'; }
        if (['pm', 'onOff', 'apm'].includes(k) && p[k] < 0) c.cell.styles.textColor = [176, 40, 40];
      } });
    y = doc.lastAutoTable.finalY + 4;
    note('Shaded = team leader. APM ' + (r.apm ? 'uses ' + r.apm.poss + ' possessions from ' + G + ' game(s); it gets more reliable as the season grows.' : 'appears once the season has ' + MINS.apmPoss + '+ possessions.'));
    h2('Points responsible for (season)');
    table({ head: [['Player', 'Own pts', 'Assists', 'Assist pts', 'Screen assists', 'Screen ast pts', 'FT assists', 'FT ast pts', 'PRF total', 'PRF / game', 'Share of team pts']],
      body: ps.slice().sort((a, b) => b.prf - a.prf).map(p => [nm(p), p.pts, p.ast, p.astPts, p.sast, p.sastPts, p.ftast, p.ftastPts, p.prf, (p.prf / p.gp).toFixed(1), T.pts ? (100 * p.prf / T.pts).toFixed(0) + '%' : '—']),
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 }, 8: { fontStyle: 'bold', fillColor: [255, 236, 236] } } });
    y = doc.lastAutoTable.finalY + 10;

    // team play: schemes, touches, shot profile, lineups
    doc.addPage(); y = M;
    const half = (W - 2 * M - 12) / 2; let ys;
    h2('Our Defense by formation', '22-to-23 Zone = after the press is broken; opponent fast breaks = Transition D; each stat counts once');
    const dps = defPdfRows(r.defense || []);
    if (dps.rows.length) drawDef(doc, dps, t => { table(Object.assign({ styles: { fontSize: 7 }, headStyles: { fillColor: cw, fontSize: 6.4 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 104 } } }, t)); y = doc.lastAutoTable.finalY + 6; });
    y += 4;
    const ops = defPdfRows(r.offense || [], 'w');
    if (ops.rows.length) { h2('Their Defense · our offense against it', 'Man Press > Man and Zone Press > Zone = after we break the press'); drawDef(doc, ops, t => { table(Object.assign({ styles: { fontSize: 7 }, headStyles: { fillColor: [222, 234, 252], fontSize: 6.4 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 104 } } }, t)); y = doc.lastAutoTable.finalY + 6; }); y += 4; }
    void half;

    // individual defense by formation + rotations by formation
    doc.addPage(); y = M;
    const pdRows = []; (r.playerDef || []).forEach(p => p.phases.forEach((z, i) => pdRows.push({ p, z, first: i === 0 })));
    if (pdRows.length) {
      h2('Individual defense by formation', 'opponent results while he was on the floor; STL, BLK, CHG and PF are his own');
      const hkP = arrowHooks(pdRows.map(x => x.z.label), 1);
      table({ head: [['Player', 'Defense', 'Def poss', 'Pts allowed', 'DRtg', 'Opp FG (%)', 'Opp 3PT', 'DRB%', 'TO forced', '2nd-ch pts', 'STL', 'BLK', 'CHG', 'PF']],
        body: pdRows.map(x => [x.first ? nm(x.p) : '', hkP.text(x.z.label), x.z.poss, x.z.pts, x.z.poss >= 10 ? n1(x.z.drtg) : '—', x.z.fgm + '-' + x.z.fga + (x.z.fga ? ' (' + Math.round(100 * x.z.fgPct) + '%)' : ''), x.z.tpm + '-' + x.z.tpa, x.z.dreb + x.z.oreb ? p1(x.z.drbPct) : '—', x.z.to, x.z.sc, x.z.stl || '', x.z.blk || '', x.z.chg || '', x.z.pf || '']),
        styles: { fontSize: 6.9, cellPadding: 1.8 }, headStyles: { fillColor: cw }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 }, 1: { halign: 'left', fontStyle: 'bold', cellWidth: 80 } },
        didParseCell: c => { hkP.didParseCell(c); if (c.section === 'body' && pdRows[c.row.index].first) c.cell.styles.lineWidth = { top: 1.1, bottom: 0.4, left: 0.4, right: 0.4 }; }, didDrawCell: hkP.didDrawCell });
      y = doc.lastAutoTable.finalY + 4;
      note('DRtg = opponent points per 100 possessions with him on the floor (shown at 10+). Individual matchups (who guarded whom) are not tracked.');
    }
    const nmi0 = id => '#' + r.merged.players[id].num;
    const perPh = {}; const lbp = (r.lineupsDef || []).filter(l => l.poss >= 3).sort((a, b) => E.PHASES.findIndex(x => x[0] === a.phase) - E.PHASES.findIndex(x => x[0] === b.phase) || b.poss - a.poss).filter(l => (perPh[l.phase] = (perPh[l.phase] || 0) + 1) <= 4);
    if (lbp.length) {
      h2('Rotations by defensive formation', 'up to 4 most-used five-man units per defense (3+ possessions)');
      const hkL = arrowHooks(lbp.map(l => l.label));
      table({ head: [['Defense', 'Lineup', 'Def poss', 'Pts allowed', 'DRtg', 'Opp FG (%)', 'DRB%', 'TO forced (per poss)']], body: lbp.map(l => [hkL.text(l.label), l.ids.map(nmi0).join(' '), l.poss, l.pts, l.poss >= 5 ? n1(l.drtg) : '—', l.fgm + '-' + l.fga + (l.fga ? ' (' + Math.round(100 * l.fgPct) + '%)' : ''), l.oreb + l.dreb ? p1(l.drbPct) : '—', l.to + ' (' + Math.round(100 * (l.toPct || 0)) + '%)']),
        headStyles: { fillColor: cw }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 }, 1: { halign: 'left', cellWidth: 120 } }, didParseCell: hkL.didParseCell, didDrawCell: hkL.didDrawCell });
      y = doc.lastAutoTable.finalY + 10;
    }
    doc.addPage(); y = M;
    h2('Shot profile (' + us + ' vs opponents)');
    const rows = key => r.shots.w[key].map((g, i) => { const h = r.shots.o[key][i]; const c = x => (x.fga ? x.fgm + '/' + x.fga : '—'); const pc = x => (x.fga >= MINS.zoneFga ? p1(x.fgPct) : '—'); return [g.label, c(g), p1(g.share), pc(g), g.fga >= MINS.zoneFga ? n2(g.pps) : '—', c(h), p1(h.share), pc(h), h.fga >= MINS.zoneFga ? n2(h.pps) : '—']; });
    const sh = k => [[k, us + ' FGM/FGA', 'Share', 'FG%', 'PPS', 'Opp FGM/FGA', 'Share', 'FG%', 'PPS']];
    ys = y;
    const c1 = table({ head: sh('Location'), body: rows('zones'), styles: { fontSize: 7 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 90, fontStyle: 'normal' } } }, M, half);
    y = ys;
    const c2 = table({ head: sh('Play type'), body: rows('play'), styles: { fontSize: 7 }, columnStyles: { 0: { halign: 'left', fontStyle: 'normal', cellWidth: 90 } } }, M + half + 12, half);
    y = Math.max(c1, c2) + 6; ys = y;
    const c3 = y;
    const lu = r.lineups.slice(0, 8), nmi = id => '#' + r.merged.players[id].num;
    y = ys;
    const c4 = table({ head: [['Lineup (both ends)', 'Poss', 'Pts for-against', '+/-', 'Net (D)']], body: lu.map(l => [l.ids.map(nmi).join(' '), l.poss, l.ptsFor + '-' + l.ptsAgainst, sg(l.pm), l.net == null ? 'small' : sg(l.net)]), styles: { fontSize: 7 }, columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 110 } } }, M, half);
    y = Math.max(c3, c4) + 10;

    doc.addPage(); y = M;
    h2('How each number is calculated');
    table({ body: advDefs(r, MINS, us, 'Opponents').concat([['Season numbers', 'Every saved ' + LV + ' game of the season is pooled: counts are added up first and then the same formulas are applied (season ORtg = all points ÷ all possessions). Per-game columns divide totals by games played. Sample games are left out. Editing or adding plays in any game updates the season the next time it is opened.']]),
      styles: { fontSize: 7.8, cellPadding: 3.2, halign: 'left', valign: 'top' }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 170, halign: 'left' }, 1: { halign: 'left' } } });
    const pages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text('Page ' + i + ' of ' + pages, W / 2, H - 12, { align: 'center' }); }
    return doc;
  }
  async function share(game, d, kind, extra) {
    if (kind === 'season') return shareFile(buildSeason(extra).output('blob'), 'WHS-' + (extra.level === 'jv' ? 'JV' : 'Varsity') + '-season-' + extra.season + '.pdf');
    const doc = kind === 'advanced' ? buildAdvanced(game, d, extra) : build(game, d, kind, extra);
    return shareFile(doc.output('blob'), fileName(game, kind));
  }
  window.HLPDF = { build, buildAdvanced, buildSeason, share, shareFile, fileName };
})();
