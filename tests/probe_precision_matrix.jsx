#target illustrator
// 精度矩阵探针 v2：结果直接写文件，便于从外部读取
// 全程只操作自己新建的临时文档，测完关闭且不保存
(function () {
    var OUT = 'D:/deepseek harness/GongZuoQv/BetterRotate/tests/_precision_matrix.json';
    var lines = [];
    function log(s) { lines.push(s); }
    function flush() {
        var f = new File(OUT);
        f.encoding = 'UTF-8';
        f.open('w');
        f.write('{' + lines.join(',') + '}');
        f.close();
    }
    function n6(v) { return Math.round(v * 1e6) / 1e6; }
    function q(s) { return '"' + s.replace(/"/g, '\\"') + '"'; }
    function dist(a, b) { var dx = a[0] - b[0], dy = a[1] - b[1]; return Math.sqrt(dx * dx + dy * dy); }
    function rotPt(p, px, py, deg) {
        var r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
        var dx = p[0] - px, dy = p[1] - py;
        return [px + dx * c - dy * s, py + dx * s + dy * c];
    }
    function anchorsOf(it) {
        var a = [];
        for (var i = 0; i < it.pathPoints.length; i++) a.push([it.pathPoints[i].anchor[0], it.pathPoints[i].anchor[1]]);
        return a;
    }
    function worstMatch(theory, after) {
        var worst = 0;
        for (var i = 0; i < theory.length; i++) {
            var bd = 1e18;
            for (var j = 0; j < after.length; j++) { var d = dist(theory[i], after[j]); if (d < bd) bd = d; }
            if (bd > worst) worst = bd;
        }
        return worst;
    }

    try { $.evalFile('D:/deepseek harness/GongZuoQv/BetterRotate/jsx/host.jsx'); }
    catch (eLoad) { log(q('load') + ':' + q('ERR ' + eLoad)); flush(); return 'load error'; }

    // C1：三角形绕顶点 30°
    try {
        var d1 = app.documents.add(DocumentColorSpace.RGB);
        var tri = d1.pathItems.add();
        tri.setEntirePath([[100.1234, 300.9876], [200.4567, 300.9876], [150.7891, 240.1111]]);
        tri.closed = true; tri.selected = true;
        var b1 = anchorsOf(tri), px = b1[0][0], py = b1[0][1];
        var res1 = BR_apply(30, 2, px, py, false);
        var cp1 = null;
        for (var i1 = 0; i1 < d1.pageItems.length; i1++) if (d1.pageItems[i1] !== tri) cp1 = d1.pageItems[i1];
        var th1 = [];
        for (var k1 = 0; k1 < b1.length; k1++) th1.push(rotPt(b1[k1], px, py, 30));
        log(q('C1_tri30') + ':' + (cp1 ? n6(worstMatch(th1, anchorsOf(cp1))) : q('nocopy')) + ',' + q('C1_apply') + ':' + q(String(res1)));
        d1.close(SaveOptions.DONOTSAVECHANGES);
    } catch (e1) { log(q('C1_err') + ':' + q(String(e1))); }
    flush();

    // C2：12 等分（30°）角度偏差
    try {
        var d2 = app.documents.add(DocumentColorSpace.RGB);
        var r2 = d2.pathItems.rectangle(400, 100, 100, 100);
        r2.selected = true;
        var b2 = anchorsOf(r2), c2x = 100, c2y = 400;
        BR_apply(30, 12, c2x, c2y, false);
        var worst2 = 0, cnt2 = 0;
        for (var q2 = 0; q2 < d2.pageItems.length; q2++) {
            if (d2.pageItems[q2] === r2) continue;
            cnt2++;
            var an2 = anchorsOf(d2.pageItems[q2]), far2 = null, fd2 = -1;
            for (var t2 = 0; t2 < an2.length; t2++) {
                var dd2 = dist(an2[t2], [c2x, c2y]);
                if (dd2 > fd2) { fd2 = dd2; far2 = an2[t2]; }
            }
            var ang2 = Math.atan2(far2[1] - c2y, far2[0] - c2x) * 180 / Math.PI;
            var base2 = Math.atan2(b2[0][1] - c2y, b2[0][0] - c2x) * 180 / Math.PI;
            var delta2 = ((ang2 - base2) % 360 + 360) % 360;
            var err2 = delta2 - Math.round(delta2 / 30) * 30;
            if (Math.abs(err2) > Math.abs(worst2)) worst2 = err2;
        }
        log(q('C2_12way_deg') + ':' + n6(worst2) + ',' + q('C2_copies') + ':' + cnt2);
        d2.close(SaveOptions.DONOTSAVECHANGES);
    } catch (e2) { log(q('C2_err') + ':' + q(String(e2))); }
    flush();

    // C3：7 等分 @51.4（面板 1 位小数会给的值）
    try {
        var d3 = app.documents.add(DocumentColorSpace.RGB);
        var r3 = d3.pathItems.rectangle(400, 100, 100, 100);
        r3.selected = true;
        var b3 = anchorsOf(r3), c3x = 100, c3y = 400;
        BR_apply(51.4, 7, c3x, c3y, false);
        var items3 = [];
        for (var q3 = 0; q3 < d3.pageItems.length; q3++) if (d3.pageItems[q3] !== r3) items3.push(d3.pageItems[q3]);
        var last3 = items3[items3.length - 1], an3 = anchorsOf(last3), far3 = null, fd3 = -1;
        for (var t3 = 0; t3 < an3.length; t3++) {
            var dd3 = dist(an3[t3], [c3x, c3y]);
            if (dd3 > fd3) { fd3 = dd3; far3 = an3[t3]; }
        }
        var base3 = Math.atan2(b3[0][1] - c3y, b3[0][0] - c3x) * 180 / Math.PI;
        var ang3 = Math.atan2(far3[1] - c3y, far3[0] - c3x) * 180 / Math.PI;
        var got3 = ((ang3 - base3) % 360 + 360) % 360;
        log(q('C3_7way_lastAngle') + ':' + n6(got3) + ',' + q('C3_gapDeg') + ':' + n6(360 - 7 * 51.4) +
            ',' + q('C3_gapAt100pt') + ':' + n6((360 - 7 * 51.4) * Math.PI / 180 * 100));
        d3.close(SaveOptions.DONOTSAVECHANGES);
    } catch (e3) { log(q('C3_err') + ':' + q(String(e3))); }
    flush();

    // C4：编组
    try {
        var d4 = app.documents.add(DocumentColorSpace.RGB);
        var r4 = d4.pathItems.rectangle(400, 100, 80, 60);
        var e4 = d4.pathItems.ellipse(300, 200, 50, 50);
        r4.selected = true; e4.selected = true;
        var g4 = d4.groupItems.add();
        r4.move(g4, ElementPlacement.INSIDE);
        e4.move(g4, ElementPlacement.INSIDE);
        g4.selected = true;
        var gb4 = g4.visibleBounds, gpx = gb4[0], gpy = gb4[3];
        var pts4 = [];
        for (var i4 = 0; i4 < g4.pathItems.length; i4++) {
            var pp4 = g4.pathItems[i4].pathPoints;
            for (var j4 = 0; j4 < pp4.length; j4++) pts4.push([pp4[j4].anchor[0], pp4[j4].anchor[1]]);
        }
        BR_apply(45, 2, gpx, gpy, false);
        var cg4 = null;
        for (var q4 = 0; q4 < d4.groupItems.length; q4++) if (d4.groupItems[q4] !== g4) cg4 = d4.groupItems[q4];
        var after4 = [];
        if (cg4) {
            for (var i5 = 0; i5 < cg4.pathItems.length; i5++) {
                var pp5 = cg4.pathItems[i5].pathPoints;
                for (var j5 = 0; j5 < pp5.length; j5++) after4.push([pp5[j5].anchor[0], pp5[j5].anchor[1]]);
            }
        }
        var th4 = [];
        for (var t4 = 0; t4 < pts4.length; t4++) th4.push(rotPt(pts4[t4], gpx, gpy, 45));
        log(q('C4_group45') + ':' + (cg4 ? n6(worstMatch(th4, after4)) : q('nocopy')));
        d4.close(SaveOptions.DONOTSAVECHANGES);
    } catch (e4) { log(q('C4_err') + ':' + q(String(e4))); }
    flush();

    // C5：描边对 visibleBounds 中心的影响
    try {
        var d5 = app.documents.add(DocumentColorSpace.RGB);
        var r5 = d5.pathItems.rectangle(400, 100, 100, 100);
        r5.stroked = true; r5.strokeWidth = 20;
        r5.selected = true;
        var vb5 = r5.visibleBounds, gb5 = r5.geometricBounds;
        log(q('C5_visCenter') + ':' + q(n6((vb5[0] + vb5[2]) / 2) + ',' + n6((vb5[1] + vb5[3]) / 2)) +
            ',' + q('C5_geoCenter') + ':' + q(n6((gb5[0] + gb5[2]) / 2) + ',' + n6((gb5[1] + gb5[3]) / 2)));
        d5.close(SaveOptions.DONOTSAVECHANGES);
    } catch (e5) { log(q('C5_err') + ':' + q(String(e5))); }
    flush();

    return 'done';
})();
