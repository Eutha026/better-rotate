#target illustrator
/* 更好的旋转 — 宿主脚本 (ExtendScript) */

var BR_CACHE_REL = 'cache/preview.png';

function BR_extDir() {
    return new Folder(Folder.userData + '/Adobe/CEP/extensions/com.eutha.rotate');
}

function BR_js(v) {
    if (typeof v === 'number') {
        if (!isFinite(v)) return '0';
        return '' + (Math.round(v * 1000) / 1000);
    }
    var s = String(v);
    s = s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n\t]/g, ' ');
    return '"' + s + '"';
}

function BR_err(msg) {
    return '{"ok":0,"msg":' + BR_js(msg) + '}';
}

function BR_union(acc, b) {
    if (!b || b.length !== 4) return acc;
    if (!acc) return [b[0], b[1], b[2], b[3]];
    return [
        Math.min(acc[0], b[0]),
        Math.max(acc[1], b[1]),
        Math.max(acc[2], b[2]),
        Math.min(acc[3], b[3])
    ];
}

function BR_boundsOf(items) {
    var acc = null;
    for (var i = 0; i < items.length; i++) {
        try { acc = BR_union(acc, items[i].geometricBounds || items[i].visibleBounds); } catch (e) {}
    }
    return acc;
}

function BR_pushPt(out, x, y, seen) {
    var k = Math.round(x * 100) + '_' + Math.round(y * 100);
    if (seen[k]) return;
    seen[k] = 1;
    out.push([x, y]);
}

function BR_packBounds(it, out, max, seen) {
    try {
        var vb = it.geometricBounds || it.visibleBounds;
        BR_pushPt(out, vb[0], vb[1], seen);
        BR_pushPt(out, vb[2], vb[3], seen);
        BR_pushPt(out, vb[0], vb[3], seen);
        BR_pushPt(out, vb[2], vb[1], seen);
        BR_pushPt(out, (vb[0] + vb[2]) / 2, (vb[1] + vb[3]) / 2, seen);
    } catch (e) {}
}

/* 只处理顶层对象：组内锚点的坐标是相对组的，套用会错位 */
function BR_collectPts(items, out, max, seen) {
    for (var i = 0; i < items.length && out.length < max; i++) {
        var it = items[i];
        try {
            var t = it.typename;
            if (t === 'PathItem') {
                var pts = it.pathPoints;
                for (var j = 0; j < pts.length && out.length < max; j++) {
                    BR_pushPt(out, pts[j].anchor[0], pts[j].anchor[1], seen);
                }
            } else if (t === 'GroupItem') {
                var kids = it.pageItems;
                BR_collectPts(kids, out, max, seen);
                if (out.length === 0) BR_packBounds(it, out, max, seen);
            } else if (t === 'CompoundPathItem') {
                var subs = it.pathItems;
                for (var k = 0; k < subs.length && out.length < max; k++) {
                    var pp = subs[k].pathPoints;
                    for (var m = 0; m < pp.length && out.length < max; m++) {
                        BR_pushPt(out, pp[m].anchor[0], pp[m].anchor[1], seen);
                    }
                }
                if (out.length === 0) BR_packBounds(it, out, max, seen);
            } else {
                BR_packBounds(it, out, max, seen);
            }
        } catch (e2) {}
    }
}

/* 绕点旋转矩阵（脚本坐标系 y 向上；deg 为正表示逆时针） */
function BR_rotAbout(cx, cy, deg) {
    var rad = deg * Math.PI / 180;
    var c = Math.cos(rad);
    var s = Math.sin(rad);
    var m = app.getIdentityMatrix();
    m.mValueA = c;
    m.mValueB = s;
    m.mValueC = -s;
    m.mValueD = c;
    m.mValueTX = cx - (c * cx - s * cy);
    m.mValueTY = cy - (s * cx + c * cy);
    return m;
}

/* 应用：stepDeg 每份递增角度（逆时针为正，与 Illustrator 一致） */
function BR_apply(stepDeg, count, cx, cy, doGroup, ghostName, ghostOpacity) {
    try {
        if (app.documents.length === 0) return 'ERR 没有打开的文档';
        var doc = app.activeDocument;
        var sel = doc.selection;
        if (!sel || sel.length === 0) return 'ERR 先在画布上选中对象';

        var items = [];
        for (var i = 0; i < sel.length; i++) items.push(sel[i]);

        var n = Math.round(Number(count));
        if (!(n >= 2)) return 'ERR 份数至少 2';
        if (n > 200) return 'ERR 份数不要超过 200';

        var step = Number(stepDeg);
        if (!isFinite(step) || Math.abs(step) < 0.0001) return 'ERR 角度不能为 0';

        var px = Number(cx);
        var py = Number(cy);
        if (!isFinite(px) || !isFinite(py)) return 'ERR 旋转中心无效';

        var grp = (doGroup === true || String(doGroup) === '1' || String(doGroup) === 'true');
        var made = [];
        var axisCenters = [];
        var axisOrig = null;
        var fixAnchors = [];            /* 每个对象的锚点，用来纠正 AI 自己选的旋转中心 */
        var fixPivot = [px, py];
        try {
            /* 锚点读出来是「父级坐标系」里的值，圆心也得换算到同一坐标系再比 */
            fixPivot = BR_toParentSpace(items[0], px, py) || [px, py];
            for (var fa = 0; fa < items.length; fa++) fixAnchors.push(BR_firstAnchor(items[fa]));
        } catch (eOrig) {}
        var ghostLay = null;
        if (ghostName) { BR_clearPreview(); ghostLay = BR_ghostLayer(doc, true); }

        var job = function () {
            for (var k = 1; k < n; k++) {
                var deg = step * k;
                for (var j = 0; j < items.length; j++) {
                    var cp = null;
                    try { cp = items[j].duplicate(); } catch (eDup) { continue; }
                    /* AI 的 transform(matrix) 旋转分量与文档坐标系的约定和我们不同，
                       改用最稳的两步：先把副本中心平移到圆心，再绕自身中心旋转。
                       这样旋转中心恒等于圆心，不受矩阵约定影响。 */
                    var ok = false;
                    var mx = 0, my = 0;
                    try {
                        var bb = cp.visibleBounds;
                        mx = (bb[0] + bb[2]) / 2;
                        my = (bb[1] + bb[3]) / 2;
                        cp.translate(px - mx, py - my);
                        cp.rotate(deg);        /* AI rotate 正角度=逆时针，与面板一致 */
                        /* 绕自身中心的旋转 ≠ 绕圆心的旋转；把「原中心相对圆心」也一并转过去 */
                        var rad2 = deg * Math.PI / 180;
                        var cc = Math.cos(rad2), ss = Math.sin(rad2);
                        var bx2 = mx - px, by2 = my - py;
                        cp.translate(cc * bx2 - ss * by2, ss * bx2 + cc * by2);
                        ok = true;
                    } catch (eMove) {
                        ok = false;
                    }
                    if (!ok) {
                        try {
                            var bb2 = cp.visibleBounds;
                            cp.translate(px - (bb2[0] + bb2[2]) / 2, py - (bb2[1] + bb2[3]) / 2);
                        } catch (eBack) {}
                        try { cp.transform(BR_rotAbout(px, py, deg)); } catch (eMat) {}
                    }
                    if (ghostLay) {
                        try {
                            cp.move(ghostLay, ElementPlacement.PLACEATBEGINNING);
                            cp.opacity = (ghostOpacity == null) ? 30 : ghostOpacity;
                        } catch (eGhost) {}
                    }
                    /* AI 的 rotate() 绕的是它自己认定的中心（实测比包围盒中心低约半个描边，
                       用户那份图纸量出来是 0.2505pt），所以这里不猜它，摆完再按锚点纠正一次。 */
                    if (ok && fixPivot && fixAnchors[j]) {
                        try {
                            var curA = BR_firstAnchor(cp);
                            if (curA) {
                                var radF = deg * Math.PI / 180;
                                var cf = Math.cos(radF), sf = Math.sin(radF);
                                var vx0 = fixAnchors[j][0] - fixPivot[0];
                                var vy0 = fixAnchors[j][1] - fixPivot[1];
                                var wantX = fixPivot[0] + cf * vx0 - sf * vy0;
                                var wantY = fixPivot[1] + sf * vx0 + cf * vy0;
                                var dxF = wantX - curA[0], dyF = wantY - curA[1];
                                if (Math.abs(dxF) > 1e-6 || Math.abs(dyF) > 1e-6) {
                                    cp.translate(dxF, dyF);
                                }
                            }
                        } catch (eFix) {}
                    }
                    made.push(cp);
                }
            }
            /* 预览副本单独编成一组：万一残留，选中一次就能全删掉 */
            if (ghostLay && made.length > 0) {
                try {
                    var gg = ghostLay.groupItems.add();
                    for (var m2 = made.length - 1; m2 >= 0; m2--) {
                        try { made[m2].move(gg, ElementPlacement.PLACEATBEGINNING); } catch (eg) {}
                    }
                    gg.name = 'BR 预览副本';
                } catch (eg2) {}
            }

            var grouped = null;
            if (grp && made.length > 0 && !ghostLay) {
                /* 副本和原对象一起编组：结果是一个整体，不会出现「一半在组里一半在外」的不对称 */
                var g = doc.groupItems.add();
                for (var m = made.length - 1; m >= 0; m--) {
                    try { made[m].move(g, ElementPlacement.PLACEATBEGINNING); } catch (e6) {}
                }
                for (var i2 = items.length - 1; i2 >= 0; i2--) {
                    try { items[i2].move(g, ElementPlacement.PLACEATBEGINNING); } catch (e7) {}
                }
                try { g.name = '更好的旋转'; } catch (e8) {}
                grouped = g;
            }
            /* duplicate() 会把副本变成选中状态，必须把选区还给用户原来那些对象 */
            try {
                var nowSel = doc.selection, q;
                if (nowSel && nowSel.length) {
                    var snapSel = [];
                    for (q = 0; q < nowSel.length; q++) snapSel.push(nowSel[q]);
                    for (q = 0; q < snapSel.length; q++) { try { snapSel[q].selected = false; } catch (eS0) {} }
                }
                if (grouped) {
                    try { grouped.selected = true; } catch (eS2) {}
                } else {
                    for (q = 0; q < items.length; q++) { try { items[q].selected = true; } catch (eS1) {} }
                }
            } catch (eSel) {}
        };

        var wrapped = false;
        try {
            app.doScript(job, [], UndoModes.ENTIRE_SCRIPT, '更好的旋转');
            wrapped = true;
        } catch (eUndo) {
            if (made.length === 0) job();
        }

        return 'OK ' + made.length;
    } catch (err) {
        return 'ERR ' + (err && err.message ? err.message : String(err));
    }
}

function BR_ping() { return 'PONG'; }

/* 落盘复核用：记录上一次应用时送出去的圆心、步长与各副本的实际中心 */
var BR_lastReport = 'NO';

/* 取对象里第一个路径的第一个锚点：它会跟着对象一起转，是「刚体上的一个点」。
   不用 .matrix（有些对象读不到），也不用包围盒（会随形状转动而变）。 */
function BR_getMatrix(o) {
    try {
        var m = o.matrix;
        if (m && m.length >= 6) return [m[0], m[1], m[2], m[3], m[4], m[5]];
    } catch (e) {}
    return null;
}

function BR_mapPt(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/* 文档坐标 → 对象所在父级的坐标（父级没有变换时原样返回） */
function BR_toParentSpace(o, x, y) {
    try {
        var par = o.parent;
        if (par && par.matrix) {
            var pm = BR_getMatrix(par);
            if (pm) {
                var det = pm[0] * pm[3] - pm[1] * pm[2];
                if (Math.abs(det) > 1e-12) {
                    var ia = pm[3] / det, ib = -pm[1] / det, ic = -pm[2] / det, id = pm[0] / det;
                    var inv = [ia, ib, ic, id, -(ia * pm[4] + ic * pm[5]), -(ib * pm[4] + id * pm[5])];
                    return BR_mapPt(inv, x, y);
                }
            }
        }
    } catch (e) {}
    return [x, y];
}

function BR_firstAnchor(o) {
    try {
        if (!o) return null;
        if (o.typename === 'PathItem' || (o.pathPoints && o.pathPoints.length)) {
            var pp = o.pathPoints;
            if (pp && pp.length) {
                var a = pp[0].anchor;
                return [a[0], a[1]];
            }
        }
        if (o.pageItems) {
            for (var i = 0; i < o.pageItems.length; i++) {
                var got = BR_firstAnchor(o.pageItems[i]);
                if (got) return got;
            }
        }
        if (o.pathItems && o.pathItems.length) {
            var p0 = o.pathItems[0];
            if (p0.pathPoints && p0.pathPoints.length) {
                var a2 = p0.pathPoints[0].anchor;
                return [a2[0], a2[1]];
            }
        }
    } catch (e) {}
    return null;
}

/* 返回 JSON：对每份副本，用「原对象锚点 + 绕圆心旋转 step*k」预测这个锚点该在哪，
   再和实测锚点比。刚体点 → 差值只可能来自圆心偏移或角度错误。 */


function BR_axisReport() { return BR_lastReport; }

/* ============ 画布内真预览（方案 A） ============ */
var BR_GHOST_LAYER = 'BR 预览';

function BR_ghostLayer(doc, create) {
    for (var i = 0; i < doc.layers.length; i++) {
        var ly = null;
        try { ly = doc.layers[i]; } catch (e) { continue; }
        try { if (ly.name === BR_GHOST_LAYER) return ly; } catch (e2) {}
    }
    if (!create) return null;
    var lay = doc.layers.add();
    lay.name = BR_GHOST_LAYER;
    try { lay.printable = false; } catch (e3) {}
    return lay;
}

function BR_clearPreview() {
    try {
        if (app.documents.length === 0) return 'OK';
        var doc = app.activeDocument;
        var lay = BR_ghostLayer(doc, false);
        if (!lay) return 'OK';
        for (var i = lay.pageItems.length - 1; i >= 0; i--) {
            try { lay.pageItems[i].remove(); } catch (e) {}
        }
        try { lay.remove(); } catch (e2) {}
        return 'OK';
    } catch (err) {
        return 'ERR ' + (err && err.message ? err.message : String(err));
    }
}

/* 参数变化 → 在画布上重画半透明副本 */
function BR_live(stepDeg, count, cx, cy) {
    return BR_apply(stepDeg, count, cx, cy, 0, BR_GHOST_LAYER, 32);
}

/* 应用：先清掉预览，再生成真副本 */
function BR_liveApply(stepDeg, count, cx, cy, doGroup) {
    try { BR_clearPreview(); } catch (e) {}
    return BR_apply(stepDeg, count, cx, cy, doGroup == null ? 1 : doGroup);
}

/* ============ 矢量几何（方案 B） ============ */
function BR_hexColor(c) {
    try {
        if (!c) return null;
        if (c.typename !== 'RGBColor') return null;   /* 渐变/专色/图案/灰/CMYK 交给中性色 */
        var r = Math.round(c.red), g = Math.round(c.green), b = Math.round(c.blue);
        if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return null;
        if (r < 0) r = 0; if (r > 255) r = 255;
        if (g < 0) g = 0; if (g > 255) g = 255;
        if (b < 0) b = 0; if (b > 255) b = 255;
        var v = (r << 16) | (g << 8) | b;
        var h = v.toString(16);
        while (h.length < 6) h = '0' + h;
        return '#' + h;
    } catch (e) { return null; }
}

function BR_n3(v) {
    var x = Math.round(v * 1000) / 1000;
    if (!isFinite(x)) x = 0;
    return '' + x;
}

function BR_geom(targetW) {
    try {
        if (app.documents.length === 0) return BR_err('没有打开的文档');
        var doc = app.activeDocument;
        var sel = doc.selection;
        if (!sel || sel.length === 0) return BR_err('先在画布上选中对象');

        var items = [];
        for (var i0 = 0; i0 < sel.length; i0++) items.push(sel[i0]);

        var raster = 0, totalPts = 0, nObj = 0, boxCount = 0;
        var anchors = [], seen = {};
        var out = [];

        function pushAnchor(x, y) {
            var key = BR_n3(x) + ',' + BR_n3(y);
            if (seen[key]) return;
            if (anchors.length >= 400) return;
            seen[key] = 1;
            anchors.push('[' + BR_n3(x) + ',' + BR_n3(y) + ']');
        }

        function colorsOf(it) {
            var f = null, st = null, sw = 0;
            try {
                var fc = it.fillColor;
                if (fc) {
                    /* 渐变/图案只画中性填充，不再为此去建临时文档 */
                    if (fc.typename !== 'GradientColor' && fc.typename !== 'PatternColor') f = BR_hexColor(fc);
                }
            } catch (eF) {}
            try {
                if (it.stroked && it.strokeWidth > 0) {
                    var sc = it.strokeColor;
                    if (sc) {
                        if (sc.typename !== 'GradientColor' && sc.typename !== 'PatternColor') st = BR_hexColor(sc);
                    }
                    sw = it.strokeWidth;
                }
            } catch (eS) {}
            return { f: f, s: st, w: sw };
        }

        function emitPath(pi, sub) {
            var pts = [], cl = 1;
            try { cl = pi.closed ? 1 : 0; } catch (eC) {}
            var pp = null;
            try { pp = pi.pathPoints; } catch (eP) {}
            if (!pp) return;
            var arr = [];
            for (var i = 0; i < pp.length; i++) {
                var a = pp[i].anchor, l = pp[i].leftDirection, r = pp[i].rightDirection;
                arr.push('[' + BR_n3(a[0]) + ',' + BR_n3(a[1]) + ',' +
                    BR_n3(l[0]) + ',' + BR_n3(l[1]) + ',' +
                    BR_n3(r[0]) + ',' + BR_n3(r[1]) + ']');
                pushAnchor(a[0], a[1]);
            }
            totalPts += pp.length;
            sub.push('{"cl":' + cl + ',"p":[' + arr.join(',') + ']}');
        }

        function emitPathItem(pi) {
            var c = colorsOf(pi);
            var sub = [];
            emitPath(pi, sub);
            if (sub.length === 0) return;
            nObj++;
            out.push('{"k":"p","f":' + (c.f ? BR_js(c.f) : 'null') +
                ',"o":' + BR_n3(pi.opacity == null ? 100 : pi.opacity) +
                ',"s":' + (c.s ? BR_js(c.s) : 'null') +
                ',"w":' + BR_n3(c.w) +
                ',"sub":[' + sub.join(',') + ']}');
        }

        function walk(it, depth) {
            if (depth > 8 || !it) return;
            var tn = '';
            try { tn = it.typename; } catch (eT) { return; }
            if (tn === 'GroupItem') {
                var kids = null;
                try { kids = it.pageItems; } catch (eK) {}
                if (!kids) { raster = 1; return; }
                for (var i = 0; i < kids.length; i++) walk(kids[i], depth + 1);
                return;
            }
            if (tn === 'CompoundPathItem') {
                var c = colorsOf(it);
                var subs = [];
                try {
                    for (var j = 0; j < it.pathItems.length; j++) emitPath(it.pathItems[j], subs);
                } catch (eCP) {}
                if (subs.length) {
                    nObj++;
                    out.push('{"k":"p","f":' + (c.f ? BR_js(c.f) : 'null') +
                        ',"o":' + BR_n3(it.opacity == null ? 100 : it.opacity) +
                        ',"s":' + (c.s ? BR_js(c.s) : 'null') +
                        ',"w":' + BR_n3(c.w) + ',"e":1,"sub":[' + subs.join(',') + ']}');
                }
                return;
            }
            if (tn === 'PathItem') { emitPathItem(it); return; }
            /* 文字、置入图、位图、符号、网格、插件对象：不建临时文档，
               只发一个虚线轮廓框（预览里够用来点锚点，真实效果看画布实时预览） */
            var bb = null;
            try { bb = it.visibleBounds; } catch (eB) {}
            if (!bb) return;
            nObj++;
            out.push('{"k":"b","l":' + BR_n3(bb[0]) + ',"t":' + BR_n3(bb[1]) +
                ',"r":' + BR_n3(bb[2]) + ',"b":' + BR_n3(bb[3]) + '}');
            pushAnchor(bb[0], bb[1]); pushAnchor(bb[2], bb[1]);
            pushAnchor(bb[0], bb[3]); pushAnchor(bb[2], bb[3]);
            pushAnchor((bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2);
            boxCount++;
        }

        for (var m = 0; m < items.length; m++) walk(items[m], 0);

        var b = BR_boundsOf(items);
        if (!b) return BR_err('选区没有可见边界');
        if (totalPts > 6000 || out.length === 0) raster = 1;

        var pj = '{"ok":1,"mode":"v","n":' + nObj +
            ',"l":' + BR_n3(b[0]) + ',"t":' + BR_n3(b[1]) +
            ',"r":' + BR_n3(b[2]) + ',"b":' + BR_n3(b[3]) +
            ',"w":' + BR_n3(b[2] - b[0]) + ',"h":' + BR_n3(b[1] - b[3]) +
            ',"raster":' + raster +
            ',"box":' + boxCount +
            ',"pts":' + totalPts +
            ',"anchors":[' + anchors.join(',') + ']' +
            ',"items":[' + out.join(',') + ']}';
        return pj;
    } catch (err) {
        return '{"ok":0,"msg":' + BR_js(err && err.message ? err.message : String(err)) + '}';
    }
}
