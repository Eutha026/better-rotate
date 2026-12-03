#target illustrator
function show(v) { return Math.round(v * 100) / 100; }
var L = [];
var doc = null;
try {
  $.evalFile(new File('C:/Users/yanzh/AppData/Roaming/Adobe/CEP/extensions/com.eutha.rotate/jsx/host.jsx'));

  function firstPath(it, depth) {
    if (depth > 6 || !it) return null;
    try {
      if (it.typename === 'PathItem') return it;
      if (it.typename === 'CompoundPathItem') return it.pathItems.length ? it.pathItems[0] : null;
      if (it.typename === 'GroupItem') {
        for (var i = 0; i < it.pageItems.length; i++) {
          var r = firstPath(it.pageItems[i], depth + 1);
          if (r) return r;
        }
      }
    } catch (e) {}
    return null;
  }

  doc = app.documents.add(DocumentColorSpace.RGB, 600, 600);
  var t = doc.pathItems.add();
  t.setEntirePath([[100, 400], [220, 400], [140, 330]]);
  t.closed = true; t.filled = true; t.stroked = false;
  var s2 = doc.pathItems.rectangle(380, 300, 60, 40); s2.stroked = false;
  var g = doc.groupItems.add();
  s2.move(g, ElementPlacement.INSIDE);
  t.move(g, ElementPlacement.INSIDE);
  doc.selection = null;
  g.selected = true;

  var V = [t.pathPoints[0].anchor[0], t.pathPoints[0].anchor[1]];
  var P = [t.pathPoints[2].anchor[0], t.pathPoints[2].anchor[1]];
  L.push('跟踪顶点V=' + show(V[0]) + ',' + show(V[1]) + '   圆心P(锚点)=' + show(P[0]) + ',' + show(P[1]));

  var before = [];
  for (var i = 0; i < doc.pageItems.length; i++) before.push(doc.pageItems[i]);
  function isNew(it) {
    for (var j = 0; j < before.length; j++) { if (before[j] === it) return false; }
    return true;
  }

  var raw = String(BR_preview(600));
  var d = eval('(' + raw + ')');
  var pad = (d.t - d.h) / 2;
  L.push('preview ok=' + d.ok + ' anchors=' + d.anchors.length + ' imgOk=' + d.imgOk +
         '  pad=' + show(pad) + ' ox=' + show(d.ox) + ' oy=' + show(d.oy));

  var res = String(BR_apply(30, 4, P[0], P[1], 1));
  L.push('apply=' + res);

  var fresh = [];
  for (var k = 0; k < doc.pageItems.length; k++) if (isNew(doc.pageItems[k])) fresh.push(doc.pageItems[k]);
  L.push('新增顶层对象=' + fresh.length + ' (应为 1 个组合)');

  var container = fresh.length ? fresh[0] : null;
  if (container && container.typename === 'GroupItem') {
    L.push('组合内成员=' + container.pageItems.length + ' (应为 3)');
    var maxErr = 0;
    for (var m = 0; m < container.pageItems.length; m++) {
      var fp = firstPath(container.pageItems[m], 0);
      var av = [fp.pathPoints[0].anchor[0], fp.pathPoints[0].anchor[1]];
      var best = 1e9, bestK = -1;
      for (var kk = 1; kk < 4; kk++) {
        var rad = -30 * kk * Math.PI / 180;
        var c = Math.cos(rad), si = Math.sin(rad);
        var dx = V[0] - P[0], dy = V[1] - P[1];
        var ex = P[0] + (c * dx - si * dy);
        var ey = P[1] + (si * dx + c * dy);
        var err = Math.sqrt((av[0]-ex)*(av[0]-ex) + (av[1]-ey)*(av[1]-ey));
        if (err < best) { best = err; bestK = kk; }
      }
      if (best > maxErr) maxErr = best;
      L.push('  副本' + m + ' 顶点=' + show(av[0]) + ',' + show(av[1]) + ' 最匹配 k=' + bestK + ' 误差=' + show(best));
    }
    L.push('CHECK 绕锚点顺时针旋转 最大误差 ' + show(maxErr) + '  ' + (maxErr < 0.6 ? 'PASS' : 'FAIL'));
  }
} catch (e) { L.push('EXC ' + e.message); }
try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
var f = new File('C:/Users/yanzh/AppData/Local/Temp/ai_probe_out.txt');
f.encoding='UTF-8'; f.open('w'); f.write(L.join('\n')); f.close();
'ok'
