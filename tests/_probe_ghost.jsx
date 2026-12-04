#target illustrator

/* 只读排查：找出「BR 预览」图层里的副本，反推它们实际绕哪个点旋转 */
(function () {
    var out = [];
    function say(s) { out.push(s); }
    function num(v) { return Math.round(v * 1000) / 1000; }

    if (app.documents.length === 0) { say('no document'); return done(); }
    var doc = app.activeDocument;
    say('doc=' + doc.name + ' layers=' + doc.layers.length);

    var ghost = null;
    for (var i = 0; i < doc.layers.length; i++) {
        if (String(doc.layers[i].name).indexOf('BR 预览') === 0) ghost = doc.layers[i];
    }
    if (!ghost) { say('ghost layer: none'); return done(); }
    say('ghost layer=' + ghost.name + ' items=' + ghost.pageItems.length);

    var grp = null;
    for (var g = 0; g < ghost.groupItems.length; g++) grp = ghost.groupItems[g];
    if (!grp) { say('no group in ghost layer'); return done(); }
    say('group=' + grp.name + ' children=' + grp.pageItems.length);

    var kids = [];
    for (var c = 0; c < grp.pageItems.length; c++) {
        var it = grp.pageItems[c];
        var pts = [];
        if (it.typename === 'PathItem') {
            for (var p = 0; p < it.pathPoints.length; p++) pts.push(it.pathPoints[p].anchor);
        }
        kids.push({ name: it.name, pts: pts, bb: it.visibleBounds });
    }
    for (var k = 0; k < kids.length; k++) {
        var kk = kids[k];
        var s = 'kid ' + k + ' ' + kk.name + ' pts=' + kk.pts.length + ' bb=[';
        for (var q = 0; q < kk.bb.length; q++) s += num(kk.bb[q]) + (q < 3 ? ',' : ']');
        say(s);
    }

    /* 用第 0 个与第 1 个孩子的对应顶点求旋转中心：所有顶点对的中垂线交于圆心 */
    if (kids.length >= 2 && kids[0].pts.length === kids[1].pts.length && kids[0].pts.length >= 2) {
        var A1 = kids[0].pts, A2 = kids[1].pts;
        var p1 = { x: A1[0][0], y: A1[0][1] }, p2 = { x: A2[0][0], y: A2[0][1] };
        var q1 = { x: A1[1][0], y: A1[1][1] }, q2 = { x: A2[1][0], y: A2[1][1] };
        /* p1,p2 与 q1,q2 各自的中垂线交点 */
        var m1 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        var d1 = { x: -(p2.y - p1.y), y: (p2.x - p1.x) };
        var m2 = { x: (q1.x + q2.x) / 2, y: (q1.y + q2.y) / 2 };
        var d2 = { x: -(q2.y - q1.y), y: (q2.x - q1.x) };
        var den = d1.x * d2.y - d1.y * d2.x;
        if (Math.abs(den) > 1e-9) {
            var t = ((m2.x - m1.x) * d2.y - (m2.y - m1.y) * d2.x) / den;
            var cx = m1.x + d1.x * t, cy = m1.y + d1.y * t;
            say('recovered pivot=' + num(cx) + ',' + num(cy));
        } else {
            say('degenerate lines');
        }
    }

    var sels = doc.selection;
    say('selection=' + sels.length);
    if (sels.length > 0) {
        var bb = sels[0].visibleBounds;
        say('sel bb=' + num(bb[0]) + ',' + num(bb[1]) + ',' + num(bb[2]) + ',' + num(bb[3]));
    }
    done();

    function done() {
        var f = new File(Folder.temp.fsName + '/br_ghost_forensic.txt');
        f.encoding = 'UTF-8';
        f.open('w');
        f.write(out.join('\n'));
        f.close();
        return 'ok';
    }
})();
