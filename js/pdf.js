/* Hoops Lab Live — PDF reports (jsPDF + autoTable, bundled for offline use). */
(function () {
  'use strict';
  const E = window.HLE;
  const INK = [20, 26, 33], MUTED = [110, 120, 132], LINE = [214, 219, 225];
  const hex = h => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const darker = (c, f) => c.map(v => Math.round(v * f));
  const pct = v => (v == null ? '—' : (v * 100).toFixed(0) + '%');
  const dec = v => (v == null ? '—' : v.toFixed(2));
  const tagP = p => '#' + p.num + (p.name ? ' ' + p.name : '');

  function minutes(d, p) {
    if (p.secs == null) return '';
    const live = p.since != null ? Math.max(0, p.since - d.lastClock) : 0;
    return String(Math.round(((p.secs || 0) + live) / 60));
  }

  function build(game, d, kind) {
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
    const label = kind === 'halftime' ? (d.half === 1 && !d.final ? 'Halftime report (in progress)' : 'Halftime report') : (d.final ? 'Game report · Final' : 'Game report · in progress');
    doc.text(label + ' · ' + game.date + ' · ' + (game.home ? 'Home' : 'Away') + ' · Coaches only', M, y + 24);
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

    // team comparison
    const tw = E.teamTotals(d, 'w'), to = E.teamTotals(d, 'o');
    table({
      head: [['Team', 'PTS', 'Poss', 'PPP', 'eFG%', 'TO%', 'OREB%', 'FT rate', 'FG', '3PT', 'FT', 'TO', 'Pts off TO', 'Team fouls']],
      body: [['w', tw], ['o', to]].map(([t, x]) => [t === 'w' ? game.ours.short : game.opp.short, x.pts, x.poss, dec(x.ppp), pct(x.efg), pct(x.tov), pct(x.orbPct), dec(x.ftr), x.fgm + '-' + x.fga, x.tpm + '-' + x.tpa, x.ftm + '-' + x.fta, x.to, x.ptsOffTO, d.tf[t]]),
      didParseCell: c => { if (c.section === 'body' && c.column.index === 0) { c.cell.styles.textColor = c.row.index === 0 ? cwText : coText; c.cell.styles.fontStyle = 'bold'; } }
    });

    // box scores
    const box = t => {
      const team = t === 'w' ? game.ours : game.opp;
      const ps = team.roster.map(r => d.players[r.id]).filter(p => p && (p.secs || p.fga || p.fta || p.reb || p.pf || p.to || p.ast || d.on[t].includes(p.id) || p.since != null)).sort(E.byNum);
      const tot = E.teamTotals(d, t);
      const strip = r => (t === 'w' ? r : r.filter((v, i) => i !== 10));
      const row = p => strip([p.num, p.name || '', minutes(d, p), p.pts, p.fgm + '-' + p.fga, p.tpm + '-' + p.tpa, p.ftm + '-' + p.fta, p.oreb, p.reb, p.ast, t === 'w' ? p.ftast : '', p.stl, p.blk, p.to, p.pf]);
      table({
        head: [['#', team.name, 'MIN', 'PTS', 'FG', '3PT', 'FT', 'OR', 'REB', 'AST', t === 'w' ? 'FT AST' : '', 'STL', 'BLK', 'TO', 'PF'].filter((h, i) => t === 'w' || i !== 10)],
        body: ps.map(row).concat([strip(['', 'Team', '', tot.pts, tot.fgm + '-' + tot.fga, tot.tpm + '-' + tot.tpa, tot.ftm + '-' + tot.fta, tot.oreb, tot.reb, tot.ast, t === 'w' ? tot.ftast : '', tot.stl, tot.blk, tot.to, tot.pf])]),
        headStyles: { fillColor: t === 'w' ? cw : co, textColor: INK, fontStyle: 'bold' },
        didParseCell: c => {
          if (c.section === 'body' && c.row.index === ps.length) c.cell.styles.fontStyle = 'bold';
          if (c.section === 'body' && c.column.index === (t === 'w' ? 14 : 13) && +c.cell.raw >= d.rules.trouble) c.cell.styles.fillColor = [255, 236, 179];
        }
      });
    };
    h2('Box score'); box('w'); box('o');

    // scheme tables side by side
    const pl = d.possList.filter(x => !(x.how === 'end' && x.pts === 0));
    const ppp = l => (l.length ? (l.reduce((a, x) => a + x.pts, 0) / l.length).toFixed(2) : '—');
    const halfW = (W - 2 * M - 12) / 2;
    ensure(110);
    const y0 = y;
    h2('Our defense · points allowed per possession');
    doc.autoTable({ startY: y, margin: { left: M, right: W - M - halfW }, theme: 'grid', styles: { fontSize: 8, cellPadding: 2.5, textColor: INK, lineColor: LINE, lineWidth: 0.4 }, headStyles: { fillColor: cw, textColor: INK },
      head: [['Our D', 'Poss', 'Pts', 'PPP']],
      body: E.OUR_D.map(v => { const l = pl.filter(x => x.team === 'o' && x.ourD === v); return [v, l.length, l.reduce((a, x) => a + x.pts, 0), ppp(l)]; }) });
    const yA = doc.lastAutoTable.finalY;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('Our offense vs their defense', M + halfW + 12, y0 + 8);
    doc.autoTable({ startY: y, margin: { left: M + halfW + 12, right: M }, theme: 'grid', styles: { fontSize: 8, cellPadding: 2.5, textColor: INK, lineColor: LINE, lineWidth: 0.4 }, headStyles: { fillColor: co, textColor: INK },
      head: [['Their D', 'Poss', 'Pts', 'PPP']],
      body: E.THEIR_D.map(v => { const l = pl.filter(x => x.team === 'w' && x.theirD === v); return [v, l.length, l.reduce((a, x) => a + x.pts, 0), ppp(l)]; }) });
    y = Math.max(yA, doc.lastAutoTable.finalY) + 8;

    // offensive execution: paint touches, reversals, how points are scored
    const thirdW = (W - 2 * M - 24) / 3;
    ensure(120);
    const y1 = y;
    const mini = (x, title, head, body, color) => {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...INK); doc.text(title, x, y1 + 8);
      doc.autoTable({ startY: y1 + 13, margin: { left: x, right: W - x - thirdW }, theme: 'grid', styles: { fontSize: 7.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.4 }, headStyles: { fillColor: color, textColor: INK }, head: [head], body });
      return doc.lastAutoTable.finalY;
    };
    const split = key => { const a = E.touchSplits(d, key, null, 'w'), b = E.touchSplits(d, key, null, 'o'); return a.map((x, i) => [x.label, x.n, x.n ? x.ppp.toFixed(2) : '—', b[i].n, b[i].n ? b[i].ppp.toFixed(2) : '—']); };
    const th = [game.ours.short + ' poss', 'PPP', game.opp.short + ' poss', 'PPP'];
    const ya = mini(M, 'Paint touches (' + game.opp.short + ' = our defense)', ['Touches'].concat(th), split('pt'), [236, 239, 243]);
    const yb = mini(M + thirdW + 12, 'Ball reversals (' + game.opp.short + ' = our defense)', ['Reversals'].concat(th), split('rev'), [236, 239, 243]);
    const yc = mini(M + 2 * (thirdW + 12), 'How points are scored', ['', game.ours.short, game.opp.short],
      [['Paint', tw.paintPts, to.paintPts], ['2nd chance', tw.secondChance, to.secondChance], ['Off turnovers', tw.ptsOffTO, to.ptsOffTO]]
        .concat(E.PLAY_TYPES.map(pt => [pt + ' pts (FG)', tw.playPts[pt] + ' (' + tw.playAtt[pt].join('/') + ')', to.playPts[pt] + ' (' + to.playAtt[pt].join('/') + ')']))
        .concat([['Empty poss', tw.empty + ' of ' + tw.poss, to.empty + ' of ' + to.poss], ['After own timeout', tw.atoN ? tw.atoPts + ' pts / ' + tw.atoN + ' poss' : '—', to.atoN ? to.atoPts + ' pts / ' + to.atoN + ' poss' : '—']]), [236, 239, 243]);
    y = Math.max(ya, yb, yc) + 8;

    // defensive evaluations (WHS only)
    const wp = Object.values(d.players).filter(p => p.t === 'w');
    const evalRows = wp.filter(p => p.ob.n || p.co.n || p.defl || p.stl || p.chg || p.blk || p.boxmiss || p.lb).sort(E.byNum).map(p => [
      tagP(p),
      p.ob.n ? p.ob.good + '/' + p.ob.n : '', p.ob.fpu || '', p.ob.bl || '', p.ob.br || '', p.ob.sl || '',
      p.co.n ? p.co.good + '/' + p.co.n : '', p.co.bl || '', p.co.br || '', p.co.open || '',
      p.defl + p.stl, p.stl, p.lb, p.chg, p.blk, p.boxmiss
    ]);
    h2(game.ours.short + ' defensive evaluations');
    if (evalRows.length) table({
      head: [['Player', 'On-ball good', 'Forced pickup', 'Beat L', 'Beat R', 'Straight', 'Closeout good', 'Beat L', 'Beat R', 'Open shot', 'Defl', 'Stl', 'Loose ball', 'Chg', 'Blk', 'Missed box-out']],
      body: evalRows, headStyles: { fillColor: cw, textColor: INK, fontStyle: 'bold' }
    });
    else { doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text('No defensive evaluations logged.', M, y + 6); y += 14; }

    // watch list
    const watch = [];
    Object.values(d.players).filter(p => p.pf >= 3).sort((a, b) => b.pf - a.pf).forEach(p => watch.push([(p.t === 'w' ? game.ours.short : game.opp.short) + ' ' + tagP(p), p.pf + ' fouls' + (p.pf >= d.rules.foulOut ? ' · fouled out' : '')]));
    Object.values(d.players).filter(p => p.t === 'o').sort((a, b) => b.pts - a.pts).slice(0, 3).filter(p => p.pts > 0).forEach(p => watch.push([game.opp.short + ' ' + tagP(p), p.pts + ' pts · ' + p.fgm + '/' + p.fga + ' FG · ' + p.tpm + '/' + p.tpa + ' 3PT']));
    const bonus = t => (d.tf[t] >= d.rules.bonus2 ? 'double bonus' : d.tf[t] >= d.rules.bonus1 ? '1-and-1' : (d.rules.bonus1 - d.tf[t]) + ' fouls to bonus');
    watch.push(['Team fouls', game.ours.short + ' ' + d.tf.w + ' (opp ' + bonus('w') + ') · ' + game.opp.short + ' ' + d.tf.o + ' (we ' + bonus('o') + ')']);
    watch.push(['Timeouts left', game.ours.short + ' ' + d.tos.w[0] + ' full + ' + d.tos.w[1] + ' 30s · ' + game.opp.short + ' ' + d.tos.o[0] + ' full + ' + d.tos.o[1] + ' 30s']);
    // shot looks (ours)
    const sh = d.shots.filter(x => x.t === 'w');
    const looks = [['Open', true], ['Contested', true], ['Open', false], ['Contested', false]].map(([c, th]) => { const a = sh.filter(x => x.contest === c && x.three === th); return [c + (th ? ' 3s' : ' 2s'), a.length ? a.filter(x => x.made).length + '/' + a.length : '—', a.length ? pct(a.filter(x => x.made).length / a.length) : '—']; });

    // watch list (left, wide) + shot looks (right)
    ensure(90);
    const yw = y, wl = (W - 2 * M - 12) * 0.64, wr = W - 2 * M - 12 - wl;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...INK); doc.text('Watch list', M, yw + 8); doc.text(game.ours.short + ' looks · open vs contested', M + wl + 12, yw + 8);
    doc.autoTable({ startY: yw + 13, margin: { left: M, right: W - M - wl }, theme: 'grid', body: watch, styles: { fontSize: 7.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.4 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 110 } } });
    const ywa = doc.lastAutoTable.finalY;
    doc.autoTable({ startY: yw + 13, margin: { left: M + wl + 12, right: M }, theme: 'grid', head: [['Look', 'Made/Att', 'FG%']], body: looks, styles: { fontSize: 7.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.4 }, headStyles: { fillColor: [236, 239, 243], textColor: INK } });
    y = Math.max(ywa, doc.lastAutoTable.finalY) + 8;

    if (kind === 'final') {
      doc.addPage(); y = M;
      h2('Shot charts · filled dot = make, x = miss (quick shots without a spot are not drawn)');
      const cwid = (W - 2 * M - 16) / 2;
      drawChart(doc, d, 'w', M, y + 4, cwid, game.ours.short, cwText);
      drawChart(doc, d, 'o', M + cwid + 16, y + 4, cwid, game.opp.short, coText);
      y += 4 + cwid * 48 / 51 + 26;
      h2('Shooting by zone');
      const zones = {};
      d.shots.filter(s => s.x != null).forEach(s => { const z = E.zoneName(s.x, s.y); zones[z] = zones[z] || { w: [0, 0], o: [0, 0] }; zones[z][s.t][1]++; if (s.made) zones[z][s.t][0]++; });
      table({ head: [['Zone', game.ours.short, game.opp.short]], body: Object.keys(zones).map(z => [z, zones[z].w[1] ? zones[z].w.join('/') + ' (' + pct(zones[z].w[0] / zones[z].w[1]) + ')' : '—', zones[z].o[1] ? zones[z].o.join('/') + ' (' + pct(zones[z].o[0] / zones[z].o[1]) + ')' : '—']) });
      h2('Possessions by half');
      table({ head: [['Half', game.ours.short + ' poss', game.ours.short + ' PPP', game.opp.short + ' poss', game.opp.short + ' PPP']], body: [1, 2].map(h => { const a = pl.filter(x => x.half === h && x.team === 'w'), b = pl.filter(x => x.half === h && x.team === 'o'); return [h === 1 ? '1st' : '2nd', a.length, ppp(a), b.length, ppp(b)]; }) });
    }

    // footer
    const pages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text('Hoops Lab Live · coaches only · page ' + i + ' of ' + pages, W / 2, doc.internal.pageSize.getHeight() - 14, { align: 'center' }); }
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
    return clean(game.ours.short) + '-vs-' + clean(game.opp.short) + '-' + game.date + '-' + (kind === 'halftime' ? 'halftime' : 'game') + '.pdf';
  }
  async function share(game, d, kind) {
    const doc = build(game, d, kind);
    return shareFile(doc.output('blob'), fileName(game, kind));
  }
  window.HLPDF = { build, share, shareFile, fileName };
})();
