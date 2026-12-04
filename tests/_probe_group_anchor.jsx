#target illustrator

// Does a grouped path report anchor coordinates in document space?

(function () {
    var out = [];
    var doc = app.documents.add(DocumentColorSpace.RGB, 400, 400);

    var r1 = doc.pathItems.rectangle(300, 100, 50, 50); // bounds 100..150, 250..300
    var r2 = doc.pathItems.rectangle(300, 200, 50, 50); // bounds 200..250, 250..300
    out.push('r1 anchor0=' + r1.pathPoints[0].anchor[0] + ',' + r1.pathPoints[0].anchor[1]);
    out.push('r2 anchor0=' + r2.pathPoints[0].anchor[0] + ',' + r2.pathPoints[0].anchor[1]);

    var g = doc.groupItems.add();
    r1.move(g, ElementPlacement.INSIDE);
    r2.move(g, ElementPlacement.INSIDE);
    // shift the group far away
    g.translate(500, 0);

    var c1 = g.pathItems[0];
    out.push('grouped child anchor0=' + c1.pathPoints[0].anchor[0] + ',' + c1.pathPoints[0].anchor[1]);
    out.push('group visibleBounds=' + g.visibleBounds.join(','));
    out.push('child visibleBounds=' + c1.visibleBounds.join(','));

    // also check a nested group one level deeper
    var g2 = doc.groupItems.add();
    g.move(g2, ElementPlacement.INSIDE);
    g2.translate(0, -800);
    var inner = g2.pageItems[0];
    out.push('nested first item type=' + inner.typename);
    if (inner.pathPoints && inner.pathPoints.length) {
        out.push('nested child anchor0=' + inner.pathPoints[0].anchor[0] + ',' + inner.pathPoints[0].anchor[1]);
    } else if (inner.pageItems && inner.pageItems.length) {
        var deep = inner.pageItems[0];
        out.push('nested deep type=' + deep.typename + ' anchor0=' + deep.pathPoints[0].anchor[0] + ',' + deep.pathPoints[0].anchor[1]);
    }
    out.push('nested visibleBounds=' + g2.visibleBounds.join(','));

    doc.close(SaveOptions.DONOTSAVECHANGES);
    return out.join('\n');
})();
