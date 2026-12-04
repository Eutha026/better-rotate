#target illustrator

var HOST = 'D:/deepseek harness/GongZuoQv/BetterRotate/jsx/host.jsx';
$.evalFile(HOST);

// Precise pivot residual probe: rotate a rectangle about an anchor and measure
// how far the copy's corners are from the theoretical positions.

(function () {
    var out = [];
    var doc = app.documents.add(DocumentColorSpace.RGB, 600, 600);

    function n3(v) { return Math.round(v * 1000) / 1000; }

    var rect = doc.pathItems.rectangle(400, 100, 100, 100); // top=400 left=100
    rect.selected = true;
    var g = BR_geom(400);
    var geom = eval('(' + g + ')');

    // pick the anchor closest to (100,400)
    var px = 0, py = 0, best = 1e9;
    for (var i = 0; i < geom.anchors.length; i++) {
        var a = geom.anchors[i];
        var d = (a[0] - 100) * (a[0] - 100) + (a[1] - 400) * (a[1] - 400);
        if (d < best) { best = d; px = a[0]; py = a[1]; }
    }
    out.push('pivot=' + px + ',' + py + ' bounds=' + geom.l + ',' + geom.t + ',' + geom.r + ',' + geom.b);

    // original corners
    var before = [];
    for (var k = 0; k < rect.pathPoints.length; k++) {
        before.push([rect.pathPoints[k].anchor[0], rect.pathPoints[k].anchor[1]]);
    }

    var res = BR_apply(30, 2, px, py, 0);
    out.push('apply=' + res);

    // find the copy (the item that is not rect)
    var copy = null;
    for (var j = 0; j < doc.pageItems.length; j++) {
        if (doc.pageItems[j] !== rect) { copy = doc.pageItems[j]; }
    }
    if (!copy) { out.push('no copy'); doc.close(SaveOptions.DONOTSAVECHANGES); return out.join('\n'); }

    var rad = 30 * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    var after = [];
    for (var m = 0; m < copy.pathPoints.length; m++) {
        after.push([copy.pathPoints[m].anchor[0], copy.pathPoints[m].anchor[1]]);
    }

    var worst = 0;
    for (var b = 0; b < before.length; b++) {
        var dx = before[b][0] - px, dy = before[b][1] - py;
        var tx = px + (dx * cos - dy * sin);
        var ty = py + (dx * sin + dy * cos);
        // nearest actual corner
        var bd = 1e9, ax = 0, ay = 0;
        for (var c = 0; c < after.length; c++) {
            var dd = (after[c][0] - tx) * (after[c][0] - tx) + (after[c][1] - ty) * (after[c][1] - ty);
            if (dd < bd) { bd = dd; ax = after[c][0]; ay = after[c][1]; }
        }
        var err = Math.sqrt(bd);
        if (err > worst) worst = err;
        out.push('pt' + b + ' theory=' + tx.toFixed(6) + ',' + ty.toFixed(6) +
                 ' actual=' + ax.toFixed(6) + ',' + ay.toFixed(6) + ' err=' + err.toFixed(6));
    }
    out.push('WORST=' + worst.toFixed(6));

    doc.close(SaveOptions.DONOTSAVECHANGES);
    return out.join('\n');
})();
