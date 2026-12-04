#target illustrator

// After the fix: a grouped artwork must expose its real anchors (not just the box).

(function () {
    var out = [];
    var doc = app.documents.add(DocumentColorSpace.RGB, 400, 400);

    var r1 = doc.pathItems.rectangle(300, 100, 50, 50);
    var r2 = doc.pathItems.rectangle(300, 200, 50, 50);
    var g = doc.groupItems.add();
    r1.move(g, ElementPlacement.INSIDE);
    r2.move(g, ElementPlacement.INSIDE);
    g.translate(500, 0);
    g.selected = true;

    var geom = eval('(' + BR_geom(400) + ')');
    out.push('items=' + geom.box + ' pts=' + geom.pts + ' anchors=' + geom.anchors.length);
    out.push('bounds=' + geom.l + ',' + geom.t + ',' + geom.r + ',' + geom.b);
    var hasGroupAnchor = false;
    for (var i = 0; i < geom.anchors.length; i++) {
        var a = geom.anchors[i];
        if (Math.abs(a[0] - 600) < 0.01 && Math.abs(a[1] - 300) < 0.01) hasGroupAnchor = true;
    }
    out.push('real anchor (600,300) present=' + hasGroupAnchor);

    // rotate about that real anchor, verify the anchor stays put
    var res = BR_apply(45, 2, 600, 300, 0);
    out.push('apply=' + res);
    var moved = 1e9, best = 1e9;
    for (var j = 0; j < doc.pageItems.length; j++) {
        var it = doc.pageItems[j];
        var vb = it.geometricBounds || it.visibleBounds;
        if (it === g) continue;
        best = Math.min(best, Math.abs(vb[0] - 600), Math.abs(vb[1] - 300));
    }
    out.push('closest copy edge to pivot=' + best.toFixed(6));

    doc.close(SaveOptions.DONOTSAVECHANGES);
    return out.join('\n');
})();
