#target illustrator
(function () {
    $.evalFile('D:/deepseek harness/GongZuoQv/BetterRotate/jsx/host.jsx');
    var doc = app.documents.add(DocumentColorSpace.RGB, 400, 400);
    var p = doc.pathItems.add();
    p.setEntirePath([[100.1234, 300.9876], [200.4567, 300.9876], [150.7891, 240.1111]]);
    p.closed = true;
    p.selected = true;
    var g = BR_geom(420);
    var f = new File(Folder.temp.fsName + '/br_geom_prec.json');
    f.encoding = 'UTF-8'; f.open('w'); f.write(g); f.close();
    doc.close(SaveOptions.DONOTSAVECHANGES);
    return 'ok';
})();
