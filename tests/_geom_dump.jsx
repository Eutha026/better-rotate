#target illustrator
(function () {
    $.evalFile('D:/deepseek harness/GongZuoQv/BetterRotate/jsx/host.jsx');
    var g = BR_geom(420);
    var f = new File(Folder.temp.fsName + '/br_geom_now.json');
    f.encoding = 'UTF-8';
    f.open('w'); f.write(g); f.close();
    return 'ok';
})();
