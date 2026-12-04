#target illustrator

/* 只读：导出选区与每个预览副本的全部路径点，供 python 拟合各自的旋转中心 */
(function () {
    var out = [];

    function num(v) { return Math.round(v * 10000) / 10000; }

    function walk(container, tag) {
        var idx = 0;
        (function rec(node) {
            var i;
            for (i = 0; i < node.pageItems.length; i++) {
                var it = node.pageItems[i];
                if (it.typename === 'PathItem') {
                    var j;
                    for (j = 0; j < it.pathPoints.length; j++) {
                        var a = it.pathPoints[j].anchor;
                        out.push(tag + '\t' + idx + '\t' + j + '\t' + num(a[0]) + '\t' + num(a[1]));
                    }
                    idx++;
                } else if (it.typename === 'GroupItem' || it.typename === 'CompoundPathItem') {
                    rec(it);
                }
            }
        })(container);
    }

    if (app.documents.length === 0) return done('no document');
    var doc = app.activeDocument;
    var sel = doc.selection;
    if (!sel || sel.length === 0) return done('no selection');

    var box = doc.groupItems.add();
    box.name = '_tmp_collect';
    var i;
    for (i = 0; i < sel.length; i++) sel[i].duplicate(box, ElementPlacement.PLACEATEND);
    walk(box, 'orig');
    box.remove();

    var ghost = null;
    for (i = 0; i < doc.layers.length; i++) {
        if (String(doc.layers[i].name).indexOf('BR 预览') === 0) ghost = doc.layers[i];
    }
    if (!ghost) return done('no ghost layer');

    var g, k;
    for (g = 0; g < ghost.groupItems.length; g++) {
        var kids = ghost.groupItems[g].pageItems;
        for (k = 0; k < kids.length; k++) walk(kids[k], 'copy' + k);
    }
    out.push('meta\t' + ghost.groupItems[0].pageItems.length);
    done();

    function done(msg) {
        if (msg) out.push('ERR\t' + msg);
        var f = new File(Folder.temp.fsName + '/br_pts.txt');
        f.encoding = 'UTF-8';
        f.open('w');
        f.write(out.join('\n'));
        f.close();
        return 'ok';
    }
})();
