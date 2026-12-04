#target illustrator

/* 验证：绕「选中的锚点」旋转时，该锚点是否保持不动 */
(function () {
    var HOST = 'D:/deepseek harness/GongZuoQv/BetterRotate/jsx/host.jsx';
    $.evalFile(HOST);

    var out = [];
    function say(s) { out.push(s); }

    var doc = app.documents.add(DocumentColorSpace.RGB, 600, 600);
    var tri = doc.pathItems.add();
    tri.setEntirePath([[100, 400], [220, 400], [140, 330]]);
    tri.closed = true;
    doc.selection = null;
    tri.selected = true;

    var g = BR_geom(420);
    var geom = $.global.eval('(' + g + ')');
    say('bounds=' + geom.l.toFixed(3) + ',' + geom.t.toFixed(3) + ',' + geom.r.toFixed(3) + ',' + geom.b.toFixed(3));
    say('anchors=' + geom.anchors.length + ' first=' + geom.anchors[0][0].toFixed(3) + ',' + geom.anchors[0][1].toFixed(3));

    var A = geom.anchors[0];
    say('pivot=' + A[0] + ',' + A[1]);

    var before = BR_count(doc);
    var r = BR_liveApply(30, 3, A[0], A[1], 0);
    say('apply=' + r + ' items before=' + before + ' after=' + BR_count(doc));

    /* 每个副本里离 A 最近的那个顶点，应当仍然等于 A */
    var worst = 0;
    for (var i = 0; i < doc.pathItems.length; i++) {
        var it = doc.pathItems[i];
        if (it === tri) continue;
        var pts = it.pathPoints;
        var best = 1e9;
        for (var j = 0; j < pts.length; j++) {
            var p = pts[j].anchor;
            var dx = p[0] - A[0], dy = p[1] - A[1];
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d < best) best = d;
        }
        if (best > worst) worst = best;
        say('copy ' + i + ' nearest-to-pivot=' + best.toFixed(4));
    }
    say('worst=' + worst.toFixed(4));

    doc.close(SaveOptions.DONOTSAVECHANGES);

    var f = new File(Folder.temp.fsName + '/br_align.txt');
    f.encoding = 'UTF-8';
    f.open('w');
    f.write(out.join('\n'));
    f.close();
    return 'done';
})();

function BR_count(doc) {
    var n = 0;
    for (var i = 0; i < doc.pathItems.length; i++) n++;
    return n;
}
