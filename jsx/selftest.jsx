#target illustrator
/* 自检 v2：不碰你正在编辑的文档。会新建一个测试文档、造 2 个矩形组成一个编组，
   然后跑 BR_preview / BR_apply，逐项报 PASS / FAIL，最后关掉测试文档。
   用法：文件 > 脚本 > 其他脚本… 选本文件。 */
$.evalFile(new File($.fileName).parent + '/host.jsx');

function log_(s) { L.push(s); }
var L = [];
var docBefore = app.documents.length;
var before = docBefore;
var t0 = new Date().getTime();
var doc = null;

try {
    doc = app.documents.add(DocumentColorSpace.RGB, 600, 600);
    var r1 = doc.pathItems.rectangle(400, 100, 150, 100);
    var r2 = doc.pathItems.rectangle(300, 250, 120, 80);
    var g = doc.groupItems.add();
    r2.move(g, ElementPlacement.INSIDE);
    r1.move(g, ElementPlacement.INSIDE);
    doc.selection = null;
    g.selected = true;

    log_('选区类型 = ' + doc.selection[0].typename + '（应为 GroupItem）');

    var raw = BR_preview(600);
    if (String(raw).substring(0, 5) !== '{"ok"') { log_('FAIL 预览返回：' + raw); throw new Error('preview failed'); }
    var d = eval('(' + raw + ')');
    log_('PASS 预览 JSON 可解析  n=' + d.n + '  anchors=' + d.anchors.length + '  imgOk=' + d.imgOk);
    log_('     ox=' + d.ox + '  oy=' + d.oy + '  w=' + d.w + '  h=' + d.h);
    if (d.anchors.length >= 8) log_('PASS 编组锚点已读出（' + d.anchors.length + ' 个，>=8）');
    else log_('FAIL 编组锚点太少：' + d.anchors.length + '（打散可能失败）');

    /* 锚点是否落在画布内（预览坐标 0..docW / 0..docH） */
    var bad = 0;
    for (var i = 0; i < d.anchors.length; i++) {
        var a = d.anchors[i];
        if (a[0] < -1 || a[0] > d.r + 1 || a[1] < -1 || a[1] > d.t + 1) bad++;
    }
    log_((bad === 0 ? 'PASS' : 'FAIL') + ' 锚点全部落在画布内（越界 ' + bad + ' 个）');

    /* 应用：绕编组中心顺时针 30 度、共 4 份（含原对象） */
    var bb = g.visibleBounds;                     // [l, t, r, b] 文档坐标
    var cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
    var res = BR_apply(30, 4, cx, cy, 1);
    log_('BR_apply 返回：' + res);

    if (String(res).indexOf('OK') === 0) {
        var made = Number(String(res).split(/\s+/)[1]);
        log_((made === 3 ? 'PASS' : 'FAIL') + ' 副本数 = ' + made + '（4 份含原对象，应为 3）');

        /* 校验第一份副本的中心 = 绕 (cx,cy) 顺时针 30 度的结果 */
        var dup = null;
        for (var k = 0; k < doc.selection.length; k++) {
            var it = doc.selection[k];
            if (it !== g) { dup = it; break; }
        }
        if (!dup) {
            /* 编组后副本被塞进新建的组里 */
            var gg = doc.groupItems[doc.groupItems.length - 1];
            for (var m = 0; m < gg.pageItems.length; m++) { dup = gg.pageItems[m]; break; }
        }
        if (dup) {
            var db = dup.visibleBounds;
            var ax = (db[0] + db[2]) / 2, ay = (db[1] + db[3]) / 2;
            var rad = -30 * Math.PI / 180;        // 宿主内部用 -deg，y 轴向上
            var co = Math.cos(rad), si = Math.sin(rad);
            var dx = (bb[0] + bb[2]) / 2 - cx, dy = (bb[1] + bb[3]) / 2 - cy;
            var ex = cx + (co * dx - si * dy), ey = cy + (si * dx + co * dy);
            var err = Math.sqrt((ax - ex) * (ax - ex) + (ay - ey) * (ay - ey));
            log_((err < 1.5 ? 'PASS' : 'FAIL') + ' 旋转中心正确，第一份副本中心误差 ' + (Math.round(err * 100) / 100) + ' pt');
            log_('     期望 (' + Math.round(ex) + ',' + Math.round(ey) + ')  实际 (' + Math.round(ax) + ',' + Math.round(ay) + ')');
        } else {
            log_('WARN 取不到副本对象，跳过中心校验');
        }
    } else {
        log_('FAIL 应用失败');
    }
} catch (e) {
    log_('EXCEPTION ' + (e && e.message ? e.message : e));
} finally {
    try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
    var after = app.documents.length;
    log_((after === docBefore ? 'PASS' : 'FAIL') + ' 测试文档已关闭，文档数 ' + before + ' -> ' + after);
}

var probe = new File(Folder.temp.fsName + '/br_probe.json');
if (probe.exists) { probe.encoding = 'UTF-8'; probe.open('r'); log_('probe: ' + probe.read()); probe.close(); }

log_('耗时 ' + (new Date().getTime() - t0) + ' ms');
alert(L.join('\n'));
