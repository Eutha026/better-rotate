/* 更好的旋转 — 面板逻辑 */
(function () {
  'use strict';

  var APP_VERSION = '1.1.2';

  var cep = window.__adobe_cep__ || null;

  function sysPath(kind) {
    try {
      if (cep && cep.getSystemPath) {
        var v = cep.getSystemPath(kind);
        if (v) return String(v);
      }
    } catch (e) {}
    return '';
  }

  /* CEP 的 getSystemPath 在 2025 版返回 file:///C:/... 形式的 URL，这里统一转成原生路径 */
  function normPath(p) {
    p = String(p == null ? '' : p).trim();
    if (/^file:\/\//i.test(p)) {
      p = p.replace(/^file:\/\//i, '');
      try { p = decodeURIComponent(p); } catch (e) {}
    }
    p = p.replace(/\\/g, '/').replace(/\/+$/, '');
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
    return p;
  }

  var EXT = normPath(sysPath('extension'));
  if (!EXT) {
    var ud = normPath(sysPath('userData'));
    if (ud) EXT = ud + '/Adobe/CEP/extensions/com.eutha.rotate';
  }

  var state = {
    view: { z: 1, px: 0, py: 0 },
    d: null,        // 宿主返回的数据
    img: null,
    pivot: null,    // {x,y} Ai 坐标
    pivotFree: false,
    magnetOn: false,  // 包围盒 9 个关键点：默认关，关掉时点画布只吸真正的锚点
    hover: -1,
    snapAt: 0,
    count: 6,
    angle: 30,
    ox: 0,          // 预览坐标 = 文档坐标 - ox
    oy: 0,
    preset: null,   // 当前正在使用的预设名
    presetSig: '',  // 使用该预设时的参数签名
    filter: '',     // 预设栏的筛选关键词
    grew: 0         // 自动加宽过多少（关栏时按此还原）
  };

  var el = {};
  var cv = null, ctx = null;

  /* ---------- 基础 ---------- */
  function evalJs(code, cb) {
    if (!cep) { if (cb) cb('ERR 不在 Illustrator 中'); return; }
    try {
      cep.evalScript(code, function (r) { if (cb) cb(r == null ? '' : String(r)); });
    } catch (e) { if (cb) cb('ERR ' + e.message); }
  }

  function parse(raw) {
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  function round(v, p) {
    p = p == null ? 1 : p;
    var m = Math.pow(10, p);
    return Math.round(v * m) / m;
  }

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.toast.classList.remove('show'); }, 2400);
  }

  function hint(msg) {
    el.hint.textContent = msg || '';
    el.hint.style.display = msg ? 'flex' : 'none';
  }

  /* ---------- 视口：固定画布 + 平移/缩放 ---------- */
  var VIEW_MARGIN = 14;

  function canvasSize() {
    var r = cv.getBoundingClientRect();
    return { w: Math.max(1, r.width || 300), h: Math.max(1, r.height || 300) };
  }

  /* 画布尺寸由 CSS 写死；这里只同步背板分辨率与缩放变换 */
  function syncCanvas() {
    if (!cv) return;
    var sz = canvasSize();
    var dpr = window.devicePixelRatio || 1;
    var w = Math.round(sz.w * dpr), h = Math.round(sz.h * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    try { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); } catch (e) {}   /* 之后统一用 CSS 像素作画 */
  }

  function inside(d, p) {
    return p.x >= d.l - 0.001 && p.x <= d.r + 0.001 &&
           p.y >= d.b - 0.001 && p.y <= d.t + 0.001;
  }

  function centerOf(d) {
    return { x: (d.l + d.r) / 2, y: (d.t + d.b) / 2 };
  }

  /* 1 pt 对应多少 CSS 像素（适应窗口 × 用户缩放） */
  function pxScale() {
    var d = state.d;
    if (!d) return 1;
    var sz = canvasSize();
    var fit = Math.min((sz.w - 2 * VIEW_MARGIN) / Math.max(0.001, d.r - d.l),
                       (sz.h - 2 * VIEW_MARGIN) / Math.max(0.001, d.t - d.b));
    if (!isFinite(fit) || fit <= 0) fit = 1;
    return fit * state.view.z;
  }

  function docToPx(x, y) {
    var d = state.d, sz = canvasSize(), c = centerOf(d), k = pxScale();
    return { u: (x - c.x) * k + sz.w / 2 + state.view.px,
             v: (c.y - y) * k + sz.h / 2 + state.view.py };
  }

  function pxToDoc(u, v) {
    var d = state.d, sz = canvasSize(), c = centerOf(d), k = pxScale();
    return { x: (u - sz.w / 2 - state.view.px) / k + c.x,
             y: c.y - (v - sz.h / 2 - state.view.py) / k };
  }

  function fitView() { state.view = { z: 1, px: 0, py: 0 }; }

  /* 以光标为中心缩放：先记下光标下的文档点，缩放后再把它挪回原位 */
  function zoomBy(u, v, f) {
    var before = pxToDoc(u, v);
    state.view.z = Math.min(16, Math.max(0.15, state.view.z * f));
    var after = docToPx(before.x, before.y);
    state.view.px += (u - after.u);
    state.view.py += (v - after.v);
  }

  function zoomText() {
    if (!el.zoom) return;
    el.zoom.textContent = Math.round(state.view.z * 100) + '%';
  }

  /* ---------- 参数 ---------- */
  /* 中文输入法常常给出全角数字/全角句点，这里统一成半角，否则 parseFloat 会失败 */
  function normNum(v) {
    return String(v == null ? '' : v)
      .replace(/[\uFF10-\uFF19]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/[\uFF0E\u3002]/g, '.').replace(/[\uFF0D\u2212\u2013]/g, '-').replace(/\s+/g, '');
  }

  function curCount() {
    var raw = normNum(el.count.value);
    var n = parseInt(raw, 10);
    if (raw !== '' && isFinite(n)) {
      if (n < 2) n = 2;
      if (n > 200) n = 200;
      state.count = n;
      return n;
    }
    return state.count;
  }

  function curStep() {
    if (el.uniform.checked) return 360 / curCount();
    var raw = normNum(el.angle.value);
    var a = parseFloat(raw);
    if (raw !== '' && isFinite(a)) { state.angle = a; return a; }
    return state.angle;
  }

  function rotPt(x, y, cx, cy, degCw) {
    var th = degCw * Math.PI / 180;   /* 文档 y 向上；面板正角=顺时针 */
    var dx = x - cx, dy = y - cy;
    var c = Math.cos(th), s = Math.sin(th);
    return { x: cx + c * dx - s * dy, y: cy + s * dx + c * dy };
  }

  function makeMapper(degCw) {
    var P = state.pivot;
    return function (x, y) {
      if (degCw && P) { var r = rotPt(x, y, P.x, P.y, degCw); x = r.x; y = r.y; }
      return docToPx(x, y);
    };
  }

  function paintVectorItems(items, alpha, degCw) {
    var m = makeMapper(degCw), k = pxScale();
    ctx.globalAlpha = alpha;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      if (it.k === 'b') {
        var q0 = m(it.l, it.t), q1 = m(it.r, it.b);
        ctx.strokeStyle = '#6f7681';
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(Math.min(q0.u, q1.u), Math.min(q0.v, q1.v), Math.abs(q1.u - q0.u), Math.abs(q1.v - q0.v));
        ctx.setLineDash([]);
        continue;
      }
      if (it.k !== 'p' || !it.sub) continue;
      ctx.beginPath();
      for (var si = 0; si < it.sub.length; si++) {
        var sub = it.sub[si], pts = sub.p;
        if (!pts || !pts.length) continue;
        var p0 = m(pts[0][0], pts[0][1]);
        ctx.moveTo(p0.u, p0.v);
        var total = sub.cl ? pts.length : pts.length - 1;
        for (var k = 0; k < total; k++) {
          var prev = pts[k], cur = pts[(k + 1) % pts.length];
          var c1 = m(prev[4], prev[5]), c2 = m(cur[2], cur[3]), end = m(cur[0], cur[1]);
          ctx.bezierCurveTo(c1.u, c1.v, c2.u, c2.v, end.u, end.v);
        }
      }
      ctx.fillStyle = it.f || '#9aa3ae';
      ctx.fill(it.e ? 'evenodd' : 'nonzero');
      if (it.s && it.w > 0) {
        ctx.strokeStyle = it.s;
        ctx.lineWidth = Math.max(0.35, it.w * k);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /* 内容绘制：矢量重绘；副本由画布上的真预览负责，面板里只画原图 */
  function paintContent() {
    var d = state.d;
    if (!d || !d.items) return;
    paintVectorItems(d.items, 1, 0);
  }

  /* 九个磁吸点：中心 + 四边中点 + 四角（文档坐标） */
  function magnetPoints(d) {
    if (!d) return [];
    var cx = (d.l + d.r) / 2, cy = (d.t + d.b) / 2;
    return [
      [d.l, d.t], [cx, d.t], [d.r, d.t],
      [d.l, cy], [cx, cy], [d.r, cy],
      [d.l, d.b], [cx, d.b], [d.r, d.b]
    ];
  }

  function nearestSnap(d, u, v) {
    var mags = state.magnetOn ? magnetPoints(d) : [], i, q, dx, dy, dist;
    var best = null, bestDist = 17;
    for (i = 0; i < mags.length; i++) {
      q = docToPx(mags[i][0], mags[i][1]);
      dx = q.u - u; dy = q.v - v; dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= bestDist) {
        bestDist = dist;
        best = { x: mags[i][0], y: mags[i][1], kind: 'mag', idx: i };
      }
    }
    var aa = d.anchors || [];
    for (i = 0; i < aa.length; i++) {
      q = docToPx(aa[i][0], aa[i][1]);
      dx = q.u - u; dy = q.v - v; dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= 12 && dist < bestDist) {
        bestDist = dist;
        best = { x: aa[i][0], y: aa[i][1], kind: 'anchor', idx: i };
      }
    }
    return best;
  }

  /* 选区变了以后，尽量把圆心留在"有意义的点"上：先看锚点/磁吸点，再退化为原地不动 */
  function resnapPivot(d, p) {
    if (!d || !p) return null;
    var k = pxScale();
    var tol = 12 / (k || 1);           /* 12 个屏幕像素折算成文档单位 */
    var best = null, bestDist = tol;
    var i, q, dx, dy, dist;
    var mags = state.magnetOn ? magnetPoints(d) : [];
    for (i = 0; i < mags.length; i++) {
      dx = mags[i][0] - p.x; dy = mags[i][1] - p.y;
      dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= bestDist) { bestDist = dist; best = { x: mags[i][0], y: mags[i][1], kind: 'mag' }; }
    }
    var aa = d.anchors || [];
    for (i = 0; i < aa.length; i++) {
      dx = aa[i][0] - p.x; dy = aa[i][1] - p.y;
      dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= bestDist) { bestDist = dist; best = { x: aa[i][0], y: aa[i][1], kind: 'anchor' }; }
    }
    return best;
  }

  /* ---------- 绘制 ---------- */
  function draw() {
    if (!cv) return;
    syncCanvas();
    var sz = canvasSize();
    ctx.clearRect(0, 0, sz.w, sz.h);
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(0, 0, sz.w, sz.h);
    zoomText();

    var d = state.d;
    if (!d) return;

    var n = curCount();
    var step = curStep();
    var aa = d.anchors || [];

    paintContent(n, step);

    /* 九个磁吸点：开关关闭时数组为空，循环跳过，蓝点不显示也不参与吸附 */
    var mags = state.magnetOn ? magnetPoints(d) : [];
    for (var mi = 0; mi < mags.length; mi++) {
      var mq = docToPx(mags[mi][0], mags[mi][1]);
      var onPivotMag = !state.pivotFree && state.pivot &&
        Math.abs(mags[mi][0] - state.pivot.x) < 0.01 &&
        Math.abs(mags[mi][1] - state.pivot.y) < 0.01;
      var hoverMag = (mi === state.hoverMag);
      var mr = onPivotMag ? 7 : (hoverMag ? 6.5 : 5);
      ctx.beginPath();
      ctx.arc(mq.u, mq.v, mr, 0, Math.PI * 2);
      ctx.fillStyle = onPivotMag ? '#bfe8ff' : (hoverMag ? '#8fd4ff' : '#4fb3e8');
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#0d1620';
      ctx.stroke();
      if (onPivotMag) {
        ctx.beginPath();
        ctx.arc(mq.u, mq.v, 12.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(191,232,255,.7)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    /* 定界框（伪选择框） */
    var tl = docToPx(d.l, d.t), br = docToPx(d.r, d.b);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(111,183,255,.5)';
    ctx.strokeRect(tl.u, tl.v, br.u - tl.u, br.v - tl.v);
    ctx.restore();

    /* 锚点：仿 AI 选中路径上的方块 */
    var onPivotAnchor = !!(state.pivot && !state.pivotFree);
    for (var i = 0; i < aa.length; i++) {
      var q = docToPx(aa[i][0], aa[i][1]);
      var isPivot = onPivotAnchor &&
        Math.abs(aa[i][0] - state.pivot.x) < 0.01 &&
        Math.abs(aa[i][1] - state.pivot.y) < 0.01;
      var isHover = (i === state.hover);
      var side = (isPivot || isHover) ? 12 : 7;
      ctx.beginPath();
      ctx.rect(q.u - side / 2, q.v - side / 2, side, side);
      ctx.fillStyle = isPivot ? '#ff7a45' : (isHover ? '#6fb7ff' : '#ffffff');
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#141414';
      ctx.stroke();
    }

    /* 旋转中心 */
    if (state.pivot) {
      var pp = docToPx(state.pivot.x, state.pivot.y);
      var accent = state.pivotFree ? '#ffb454' : '#ff7a45';

      ctx.save();
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pp.u - 22, pp.v);
      ctx.lineTo(pp.u + 22, pp.v);
      ctx.moveTo(pp.u, pp.v - 22);
      ctx.lineTo(pp.u, pp.v + 22);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(pp.u, pp.v, 13, 0, Math.PI * 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pp.u, pp.v, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();

      /* 吸附成功的一次性脉冲 */
      var age = (Date.now() - state.snapAt) / 460;
      if (!state.pivotFree && age >= 0 && age < 1) {
        ctx.beginPath();
        ctx.arc(pp.u, pp.v, 13 + 30 * age, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,122,69,' + (1 - age).toFixed(3) + ')';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        requestAnimationFrame(draw);
      }
    }
  }

  /* ---------- 读选区 ---------- */
  function refresh() {
    clearLive();
    hint('读取选区…');
    evalJs('BR_geom(1100)', function (raw) {
      var g = parse(raw);
      if (!g || !g.ok) {
        clearAll((g && g.msg) ? g.msg : ('读取失败 ' + raw));
        return;
      }
      useVector(g);
    });
  }

  function useVector(g) {
    var notice = '';
    var W = Math.max(0.001, g.r - g.l), H = Math.max(0.001, g.t - g.b);
    state.mode = 'v';
    state.img = null;
    state.ox = 0;
    state.oy = 0;
    state.d = {
      ok: 1, mode: 'v', n: Number(g.n) || 1,
      l: g.l, t: g.t, r: g.r, b: g.b, w: W, h: H,
      box: Number(g.box) || 0,
      anchors: g.anchors || [], items: g.items || []
    };
    fitView();                    /* 每次重新读取都回到"适应窗口" */
    el.apply.disabled = false;
    if (!state.pivot) {
      state.pivot = centerOf(state.d);
      state.pivotFree = false;
    } else if (!inside(state.d, state.pivot)) {
      /* 选区变了：不要擅自把圆心搬回对象中心——先试着吸附到最近的可吸附点，
         吸不上就保持原来的绝对坐标（绕一个固定点旋转本身是合法用法）。 */
      var snap = resnapPivot(state.d, state.pivot);
      if (snap) {
        state.pivot = { x: snap.x, y: snap.y };
        state.pivotFree = false;
        notice = '选区变了，圆心已跟随到最近的' + (snap.kind === 'mag' ? '对象关键点' : '锚点');
      } else {
        notice = '选区变了，圆心仍在原来的位置';
      }
    }
    syncCanvas();
    hint(notice);
    draw();
    pivotLabel();
    liveUpdate(true);
  }


  /* 中心坐标是只读展示：可能是 span 也可能是 input */
  function setOut(node, txt) {
    if (!node) return;
    if (node.tagName === 'INPUT') node.value = txt; else node.textContent = txt;
  }

  function pivotLabel() {
    if (!el.mode) return;
    if (!state.d || !state.pivot) {
      el.mode.textContent = '未设定';
      el.mode.className = 'badge none';
      return;
    }
    el.mode.textContent = state.pivotFree ? '自由取点' : '吸附锚点';
    el.mode.className = 'badge ' + (state.pivotFree ? 'free' : 'snap');
  }

  function matchAnchor(d, x, y, tol) {
    var aa = (d && d.anchors) || [];
    tol = tol == null ? 0.5 : tol;
    for (var i = 0; i < aa.length; i++) {
      if (Math.abs(aa[i][0] - x) <= tol && Math.abs(aa[i][1] - y) <= tol) return true;
    }
    return false;
  }

  /* ---------- 交互：拖拽平移 / 滚轮 / 选圆心 ---------- */
  function canvasPos(ev) {
    var r = cv.getBoundingClientRect();
    return { u: ev.clientX - r.left, v: ev.clientY - r.top };
  }

  function nearestAnchor(d, u, v, tolPx) {
    var aa = d.anchors || [];
    var best = -1, bestDist = Infinity;
    for (var i = 0; i < aa.length; i++) {
      var q = docToPx(aa[i][0], aa[i][1]);
      var dx = q.u - u, dy = q.v - v;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
    return (best >= 0 && bestDist <= tolPx) ? best : -1;
  }

  var drag = null, spaceDown = false, downOnCanvas = false, downAt = null;

  function isTyping(ev) {
    var t = ev && ev.target;
    return !!(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'));
  }

  function baseCursor() { return spaceDown ? 'grab' : 'default'; }

  function onMouseDown(ev) {
    if (!state.d) return;
    /* 空格+左键拖动、或中键拖动 = 抓手平移（和 Illustrator 一致） */
    if (ev.button === 1 || (ev.button === 0 && spaceDown)) {
      var p0 = canvasPos(ev);
      drag = { u0: p0.u, v0: p0.v, px0: state.view.px, py0: state.view.py };
      cv.style.cursor = 'grabbing';
      downOnCanvas = false;
      if (ev.preventDefault) ev.preventDefault();
      return;
    }
    if (ev.button !== 0) return;
    downOnCanvas = true;
    downAt = canvasPos(ev);
  }

  function onMouseMove(ev) {
    var d = state.d;
    if (!d) return;
    var p = canvasPos(ev);
    if (drag) {
      state.view.px = drag.px0 + (p.u - drag.u0);
      state.view.py = drag.py0 + (p.v - drag.v0);
      state.hover = -1;
      state.hoverMag = -1;
      draw();
      return;
    }
    var snap = spaceDown ? null : nearestSnap(d, p.u, p.v);
    var idx = (snap && snap.kind === 'anchor') ? snap.idx : -1;
    var midx = (snap && snap.kind === 'mag') ? snap.idx : -1;
    if (idx !== state.hover || midx !== state.hoverMag) {
      state.hover = idx;
      state.hoverMag = midx;
      cv.style.cursor = snap ? 'pointer' : baseCursor();
      draw();
    }
  }

  function onMouseUp(ev) {
    if (drag) { drag = null; cv.style.cursor = baseCursor(); return; }
    if (!downOnCanvas) return;
    downOnCanvas = false;
    if (ev.button !== 0 || spaceDown) return;
    var p = canvasPos(ev);
    /* 没按空格却拖了 >3px：当成误拖，不动圆心（防止手滑把圆心甩走） */
    if (downAt && (Math.abs(p.u - downAt.u) + Math.abs(p.v - downAt.v)) > 3) { downAt = null; return; }
    downAt = null;
    pickPivot(p, ev.altKey);
  }

  function onMouseLeave() {
    downOnCanvas = false;
    if (state.hover !== -1) { state.hover = -1; if (!drag) cv.style.cursor = baseCursor(); draw(); }
  }

  /* 视口操作刻意对齐 Illustrator 本体：
     滚轮=上下平移 | Shift+滚轮=左右 | Alt+滚轮=以光标为中心缩放
     空格+拖动 / 中键拖动=平移 | Ctrl+0=适应窗口 | Ctrl+1=100% */
  function onWheel(ev) {
    if (!state.d) return;
    if (ev.preventDefault) ev.preventDefault();
    var p = canvasPos(ev);
    if (ev.altKey) {
      zoomBy(p.u, p.v, ev.deltaY < 0 ? 1.12 : 1 / 1.12);
    } else if (ev.shiftKey) {
      state.view.px -= (ev.deltaY || ev.deltaX || 0);
    } else {
      state.view.py -= (ev.deltaY || 0);
      state.view.px -= (ev.deltaX || 0);
    }
    state.hover = -1;
    draw();
  }

  function onKeyDown(ev) {
    if (isTyping(ev)) return;
    if (ev.code === 'Space' || ev.key === ' ' || ev.keyCode === 32) {
      if (!spaceDown) { spaceDown = true; if (!drag && state.d) cv.style.cursor = 'grab'; }
      if (ev.preventDefault) ev.preventDefault();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key === '0') {
      if (ev.preventDefault) ev.preventDefault();
      if (state.d) { fitView(); draw(); }
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key === '1') {
      if (ev.preventDefault) ev.preventDefault();
      if (state.d) { state.view.z = 1; draw(); }
      return;
    }
  }

  function onKeyUp(ev) {
    if (ev.code === 'Space' || ev.key === ' ' || ev.keyCode === 32) {
      spaceDown = false;
      if (!drag) cv.style.cursor = baseCursor();
    }
  }

  /* 面板失去焦点/切到后台时 keyup 会被吞，必须主动重置，否则下一次拖就一直是平移 */
  function resetSpace() {
    if (!spaceDown) return;
    spaceDown = false;
    if (!drag) cv.style.cursor = baseCursor();
  }

  function onDblClick() { if (!state.d) return; fitView(); draw(); }

  var hintTimer = null;
  function pivotHint(kind) {
    var p = state.pivot;
    if (!p) return;
    if (hintTimer) clearTimeout(hintTimer);
    hint('圆心 ' + p.x.toFixed(3) + ', ' + p.y.toFixed(3) + ' · ' + kind);
    hintTimer = setTimeout(function () { hintTimer = null; hint(''); }, 4000);
  }

  function pickPivot(pos, alt) {
    var d = state.d;
    if (!d) { toast('先选中对象，再点「刷新选区」'); return; }
    var snap = alt ? null : nearestSnap(d, pos.u, pos.v);
    if (snap) {
      state.pivot = { x: snap.x, y: snap.y };
      state.pivotFree = false;
      state.snapAt = Date.now();
      toast((snap.kind === 'mag' ? '已吸附到对象关键点 ' : '已吸附到锚点 ') + snap.x.toFixed(3) + ', ' + snap.y.toFixed(3));
      pivotHint(snap.kind === 'mag' ? '吸附到对象关键点' : '吸附到锚点');
    } else {
      state.pivot = pxToDoc(pos.u, pos.v);
      state.pivotFree = true;
    }
    if (!snap) pivotHint('自由取点');
    state.hover = -1;
    state.hoverMag = -1;
    cv.style.cursor = baseCursor();
    pivotLabel();
    draw();
    liveUpdate(true);   /* 圆心变了，画布上的真副本要立刻绕着新圆心重排 */
  }

  /* ---------- 画布内实时预览 ---------- */
  var liveTimer = null;

  function clearLive() {
    if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
    if (cep) evalJs('BR_clearPreview()');
  }

  var liveIdle = null;

  function liveLater() {          /* 停手 450ms 后再发预览：CEP 的 evalScript 是同步阻塞的，逐键发会卡住输入 */
    if (liveIdle) clearTimeout(liveIdle);
    var dly = (window.__BR_LIVE_DELAY != null) ? window.__BR_LIVE_DELAY : 450;   /* 测试台可调小 */
    liveIdle = setTimeout(function () { liveIdle = null; liveUpdate(true); }, dly);
  }

  function liveUpdate(immediate) {
    if (!cep) return;
    var d = state.d;
    if (!d || !state.pivot) return;
    if (liveTimer) clearTimeout(liveTimer);
    liveTimer = setTimeout(function () {
      liveTimer = null;
      var n = curCount(), step = curStep();
      if (n < 2 || !isFinite(step) || Math.abs(step) < 1e-6) return;
      var p = state.pivot;
      evalJs('BR_live(' + step + ',' + n + ',' + (p.x + state.ox) + ',' + (p.y + state.oy) + ')',
        function (raw) {
          raw = String(raw || '');
          if (raw.indexOf('ERR') === 0) hint(raw.slice(4));
        });
    }, immediate ? 60 : 190);
  }

  /* 清空预览面板：一次应用/一次读取失败后都归零，防止连续叠加 */
  function clearAll(msg) {
    if (cep) evalJs('BR_clearPreview()');
    state.d = null;
    state.img = null;
    state.pivot = null;
    state.hover = -1;
    state.snapAt = 0;
    state.pivotFree = false;
    try {
      syncCanvas();
      var sz = canvasSize();
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, sz.w, sz.h);
      ctx.fillStyle = '#1b1b1b';   // 空态与有内容时同色，不再叠冷色 tint（2026-12-11 对齐更好的螺旋）
      ctx.fillRect(0, 0, sz.w, sz.h);
    } catch (e) {}
    el.apply.disabled = true;
    pivotLabel();
    hint(msg || '在画布上重新选中对象，再点「刷新选区」');
  }

  /* 落盘复核：用 JSX 回传的副本中心拟合出「实际轴」，和面板送出去的圆心对比。
     只为把「差在哪一侧」变成屏幕上的一个数字，不参与任何几何计算。 */
  function apply() {
    var d = state.d;
    if (!d || !state.pivot) { toast('先读取选区'); return; }

    var n = curCount();
    var step = curStep();
    if (!isFinite(step) || Math.abs(step) < 0.0001) { toast('角度不能为 0'); return; }

    var p = state.pivot;
    var code = 'BR_liveApply(' + step + ',' + n + ',' +
      (p.x + state.ox) + ',' + (p.y + state.oy) + ',1)';

    el.apply.disabled = true;
    evalJs(code, function (raw) {
      el.apply.disabled = false;
      raw = String(raw || '');
      if (raw.indexOf('OK') === 0) {
        var made = raw.split(/\s+/)[1] || '?';
        clearAll('已生成 ' + made + ' 个副本（撤销一次即可）· 如需继续，重新选中后再点「刷新选区」');
        toast('已应用：' + made + ' 个副本');
      } else {
        toast(raw.replace(/^ERR\s*/, '') || '执行失败');
      }
    });
  }

  /* ---------- 退出清理：点 × 关掉面板时，把「BR 预览」图层一起删掉 ---------- */
  function clearOnExit() {
    try {
      if (window.__adobe_cep__ && window.__adobe_cep__.evalScript) {
        window.__adobe_cep__.evalScript('BR_clearPreview()', function () {});
      }
    } catch (e) {}
  }

  /* 路轨按钮里的文字必须逐字堆叠：CEF 不认 writing-mode，所以用 span */
  function setVert(node, text) {
    if (!node) return;
    node.innerHTML = '';
    for (var i = 0; i < text.length; i++) {
      var sp = document.createElement('span');
      sp.textContent = text.charAt(i);
      node.appendChild(sp);
    }
  }

  /* ---------- 预设 ---------- */
  var PRESET_KEY = 'br.presets.v1';

  function loadPresets() {
    try {
      var raw = (typeof localStorage !== 'undefined') ? localStorage.getItem(PRESET_KEY) : null;
      var a = raw ? JSON.parse(raw) : [];
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }

  function storePresets(a) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(PRESET_KEY, JSON.stringify(a));
    } catch (e) {}
  }

  /* 缺省名 = 新建预设(n+1)，n = 名字形如「新建预设k」的预设数量。
     只算一次：命名框打开后绝不跟着输入动态刷新。 */
  function defaultPresetName() {
    var a = loadPresets(), n = 0;
    for (var i = 0; i < a.length; i++) {
      if (/^新建预设\d+$/.test(String(a[i].name || ''))) n++;
    }
    return '新建预设' + (n + 1);
  }

  function showDlg(node, on) {
    state.dlgOpen = !!on;
    if (!node) return;
    node.classList[on ? 'add' : 'remove']('show');
    if (!on) return;
    /* CEF 里有时代焦点会留在画布上，晚一拍再抢一次，IME 才接得到输入 */
    setTimeout(function () {
      try { window.focus(); if (el.pName) { el.pName.focus(); el.pName.select(); } } catch (e) {}
    }, 30);
  }

  /* 参数签名：用来判断"当前参数有没有被改动过" */
  function paramsSig() {
    return String(round(curStep(), 6)) + '|' + curCount() + '|' + (el.uniform.checked ? 1 : 0);
  }

  function isDirty() { return !state.preset || paramsSig() !== state.presetSig; }

  function markPreset(name) {
    state.preset = name || null;
    state.presetSig = paramsSig();
    refreshPresetUI();
  }

  function refreshPresetUI() {
    if (!el.save) return;
    var dirty = isDirty();
    var renaming = !!state.preset && !dirty;
    setVert(el.save, renaming ? '重命名' : '保存预设');
    el.save.disabled = renaming ? false : !dirty;
    el.save.title = renaming ? '给当前预设改名' : (dirty ? '把当前角度/份数存成预设' : '当前预设的参数没有改动，不需要保存');
    if (el.presets) {
      var shown = state.preset || '浏览预设';
      if (shown.length > 6) shown = shown.slice(0, 6) + '…';
      setVert(el.presets, shown);
      el.presets.title = state.preset ? ('当前预设：' + state.preset + '（点击浏览）') : '浏览 / 选择预设';
    }
    if (el.pCount) el.pCount.textContent = String(loadPresets().length);
  }

  function openSavePreset() {
    /* 存预设只依赖参数，不要求当前有选区（应用后画布会被清空，此时也能存） */
    if (!isDirty()) { toast('参数没有变化，不需要保存'); return; }
    state.dlgMode = 'save';
    if (el.dlgTitle) el.dlgTitle.textContent = '保存预设';
    if (el.pOk) el.pOk.textContent = '保存';
    el.pName.value = defaultPresetName();   /* 缺省名一律「新建预设n」，覆盖同名需手输 */
    showDlg(el.dlgSave, true);
    try { window.focus(); el.pName.focus(); el.pName.select(); } catch (e) {}
  }

  /* 当前正用着某个预设且参数没改 → 这个按钮变成「重命名」 */
  function openRenamePreset() {
    if (!state.preset) return;
    state.dlgMode = 'rename';
    if (el.dlgTitle) el.dlgTitle.textContent = '重命名预设';
    if (el.pOk) el.pOk.textContent = '重命名';
    el.pName.value = state.preset;
    showDlg(el.dlgSave, true);
    try { window.focus(); el.pName.focus(); el.pName.select(); } catch (e) {}
  }

  function renamePreset(name) {
    var old = state.preset, arr = loadPresets(), hit = -1;
    for (var i = 0; i < arr.length; i++) if (String(arr[i].name) === old) { hit = i; break; }
    if (hit < 0) { savePresetNamed(name); return; }
    for (var j = 0; j < arr.length; j++) {
      if (j !== hit && String(arr[j].name) === name) { toast('已经有同名预设「' + name + '」'); return; }
    }
    arr[hit].name = name;
    storePresets(arr);
    markPreset(name);
    renderPresets();
    showDlg(el.dlgSave, false);
    toast('已重命名为「' + name + '」');
  }

  function savePresetNamed(name) {
    var arr = loadPresets();
    var item = { name: name, angle: round(curStep(), 6), count: curCount(), uniform: !!el.uniform.checked };
    var hit = -1;
    for (var i = 0; i < arr.length; i++) if (String(arr[i].name) === name) hit = i;
    if (hit >= 0) { arr[hit] = item; toast('已覆盖预设「' + name + '」'); }
    else { arr.push(item); toast('已保存预设「' + name + '」'); }
    storePresets(arr);
    markPreset(name);
    renderPresets();
    showDlg(el.dlgSave, false);
  }

  function confirmSavePreset() {
    var name = String(el.pName.value || '').trim();
    if (!name) name = (state.dlgMode === 'rename') ? (state.preset || defaultPresetName()) : defaultPresetName();
    if (state.dlgMode === 'rename') renamePreset(name); else savePresetNamed(name);
  }

  function applyPreset(p) {
    el.uniform.checked = !!p.uniform;
    el.count.value = String(p.count || 6);
    el.angle.value = String(round(p.angle == null ? 30 : p.angle, 6));
    syncUniform();
    draw();
    markPreset(p.name);
    liveUpdate(true);
    toast('已应用预设「' + p.name + '」');
  }

  function renderPresets() {
    var box = el.pList;
    if (!box) return;
    var all = loadPresets();
    var kw = String(state.filter || '').trim().toLowerCase();
    var arr = all;
    if (kw) {
      arr = [];
      for (var q = 0; q < all.length; q++) {
        if (String(all[q].name || '').toLowerCase().indexOf(kw) >= 0) arr.push(all[q]);
      }
    }
    box.innerHTML = '';
    if (el.pCount) el.pCount.textContent = kw ? (arr.length + '/' + all.length) : String(all.length);
    if (!arr.length) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = kw ? ('没有匹配「' + state.filter + '」的预设') : '还没有预设。调好角度和份数后点「保存预设」。';
      box.appendChild(empty);
      return;
    }
    for (var i = 0; i < arr.length; i++) {
      (function (idx) {
        var pr = arr[idx];
        var row = document.createElement('div');
        row.className = 'prow' + (state.preset === pr.name ? ' active' : '');
        var nm = document.createElement('button');
        nm.className = 'pname';
        nm.textContent = pr.name;
        nm.title = '应用这个预设';
        nm.addEventListener('click', function () { applyPreset(pr); });
        var meta = document.createElement('div'); meta.className = 'pmeta';
        meta.textContent = (pr.uniform ? '均匀 ' : '') + (pr.count || 6) + ' 份 · ' + round(pr.angle, 3) + '°';
        var del = document.createElement('button'); del.className = 'mini ghost'; del.textContent = '删除';
        del.addEventListener('click', function () {
          var a2 = loadPresets();
          for (var k = 0; k < a2.length; k++) {
            if (String(a2[k].name) === String(pr.name)) { a2.splice(k, 1); break; }
          }
          storePresets(a2);
          if (state.preset === pr.name) markPreset(null);
          renderPresets();
          refreshPresetUI();
        });
        row.appendChild(nm); row.appendChild(meta); row.appendChild(del);
        box.appendChild(row);
      })(i);
    }
  }

  /* ---------- 预设栏：从主窗口右边延出来的一块 ---------- */
  var DRAWER_W = 300;

  function panelWidth() {
    try { return (document.documentElement && document.documentElement.clientWidth) || 0; } catch (e) { return 0; }
  }

  function isDrawerOpen() { return document.body.classList.contains('drawer-open'); }

  /* 宿主要是支持 resizeContent，就把面板往右撑开一块；不支持就退回单栏视图 */
  function resizePanel(w) {
    try {
      var api = window.__adobe_cep__;
      if (!api || typeof api.resizeContent !== 'function') return false;
      var h = 0;
      try { h = document.documentElement.clientHeight || 0; } catch (e2) {}
      api.resizeContent(Math.round(w), Math.round(h));
      return true;
    } catch (e) { return false; }
  }

  function toggleDrawer(force) {
    var on = (force == null) ? !isDrawerOpen() : !!force;
    document.body.classList[on ? 'add' : 'remove']('drawer-open');
    if (on) {
      renderPresets();
      var w = panelWidth();
      if (w && w < 620) {
        document.body.classList.add('resizing');
        if (resizePanel(w + DRAWER_W)) state.grew = w + DRAWER_W;
        setTimeout(function () {
          document.body.classList.remove('resizing');
          if (state.d) draw();
        }, 240);
      }
      return;
    }
    if (state.grew) {
      var w2 = panelWidth();
      /* 只有宽度还是我们撑出来的那个值才收回，用户手动拖过就不动它 */
      if (w2 && Math.abs(w2 - state.grew) < 60) {
        document.body.classList.add('resizing');
        resizePanel(w2 - DRAWER_W);
        setTimeout(function () {
          document.body.classList.remove('resizing');
          if (state.d) draw();
        }, 240);
      }
      state.grew = 0;
    }
  }

  /* 均匀分布：勾上时角度=360/N（仍可手改，改了就取消勾选） */
  function syncUniform() {
    if (el.uniform.checked) el.angle.value = String(round(360 / curCount(), 6));
    el.angle.disabled = el.uniform.checked;
    el.uniformTip.textContent = el.uniform.checked
      ? ('自动 ' + round(360 / curCount(), 6) + '°')
      : '含原对象';
    refreshPresetUI();
  }

  /* ---------- 启动 ---------- */
  /* ---------------- 更新 ----------------
     走 js/update.js：查 version.json → 比版本 → 下载 zip → 校验 sha256 → 覆盖自身。
     没有 node 集成时只提示，不报错。 */
  var Upd = (typeof window !== 'undefined' && window.BRUpdate) || null;
  var pendingMeta = null;

  function paintVersion() {
    var v = document.getElementById('ver');
    if (v) v.textContent = 'v' + APP_VERSION;
  }

  function updMsg(text, cls) {
    var e = document.getElementById('updMsg');
    if (!e) return;
    e.textContent = text || '';
    e.className = 'upd-msg' + (cls ? ' ' + cls : '');
  }

  function updBtn(text) {
    var b = document.getElementById('btn-upd');
    if (b) b.textContent = text;
  }

  function doCheck(silent) {
    if (!Upd || !Upd.NODE) {
      if (!silent) updMsg('需要重启 Illustrator 才能联网检查', 'warn');
      return;
    }
    if (!silent) updMsg('检查中…');
    Upd.check(APP_VERSION, function (err, meta, hasNew) {
      if (err) {
        if (!silent) updMsg('检查失败：' + (err.message || err), 'warn');
        return;
      }
      if (!hasNew) {
        pendingMeta = null;
        updBtn('检查更新');
        if (!silent) updMsg('已是最新版本 v' + APP_VERSION, 'ok');
        return;
      }
      pendingMeta = meta;
      updBtn('更新到 v' + meta.version);
      updMsg('发现新版本 v' + meta.version + '（点按钮更新）');
    });
  }

  function doUpdate(meta) {
    if (!Upd || !Upd.NODE) { updMsg('需要重启 Illustrator 才能联网更新', 'warn'); return; }
    var self = normPath(sysPath('extension'));
    if (!self) { updMsg('定位不到扩展目录，更新中止', 'warn'); return; }

    if (typeof clearLive === 'function') clearLive();
    updBtn('下载中…');
    updMsg('下载中 0%');

    Upd.updateNow(meta, self, {
      onProgress: function (got, total) {
        var pct = total ? Math.round(got / total * 100) : 0;
        updMsg('下载中 ' + pct + '%');
      },
      onStage: function (stage) {
        if (stage === 'extract') updMsg('解压中…');
        else if (stage === 'install') updMsg('安装中…');
        else if (stage === 'verify') updMsg('校验中…');
      }
    }, function (err) {
      if (err) {
        updBtn('重试更新');
        updMsg('更新失败：' + (err.message || err), 'warn');
        return;
      }
      updBtn('已更新');
      updMsg('已更新到 v' + meta.version + '，关闭并重开面板（或重启 AI）生效', 'ok');
      pendingMeta = null;
    });
  }

  function initUpdate() {
    paintVersion();
    var btn = document.getElementById('btn-upd');
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (pendingMeta) doUpdate(pendingMeta);
      else doCheck(false);
    });
    /* 不自动联网：只有用户点「检查更新」时才发请求 */
  }

  function init() {
    el.hint = document.getElementById('hint');
    el.mode = document.getElementById('pivotMode');
    el.count = document.getElementById('count');
    el.angle = document.getElementById('angle');
    el.uniform = document.getElementById('uniform');
    el.uniformTip = document.getElementById('uniformTip');
    el.apply = document.getElementById('btn-apply');
    el.apply.disabled = true;   /* 未读取选区前不可应用 */
    el.toast = document.getElementById('toast');
    el.zoom = document.getElementById('zoom');
    el.dlgSave = document.getElementById('dlgSave');
    el.pName = document.getElementById('pName');
    el.dlgTitle = document.getElementById('dlgTitle');
    el.pOk = document.getElementById('pOk');
    el.pList = document.getElementById('pList');
    el.presets = document.getElementById('btn-presets');
    el.save = document.getElementById('btn-save');
    el.pCount = document.getElementById('pCount');
    el.dClose = document.getElementById('dClose');
    el.pFilter = document.getElementById('pFilter');
    cv = document.getElementById('cv');
    ctx = cv.getContext('2d');

    initUpdate();

    if (!cep) {
      hint('请在 Illustrator 中打开此面板');
      return;
    }

    window.addEventListener('beforeunload', clearOnExit);
    window.addEventListener('unload', clearOnExit);

    cv.addEventListener('mousedown', onMouseDown);
    cv.addEventListener('mousemove', onMouseMove);
    cv.addEventListener('mouseleave', onMouseLeave);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('dblclick', onDblClick);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    var rzTimer = 0;
    window.addEventListener('blur', resetSpace);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) resetSpace();
    });
    window.addEventListener('resize', function () {
      clearTimeout(rzTimer);
      rzTimer = setTimeout(function () { if (state.d) draw(); }, 60);
    });

    function onNumInput(inp, ev) {
      if ((ev && ev.isComposing) || state.composing) return;   /* 输入法组字中，别动 value */
      var v = normNum(inp.value);
      if (v !== inp.value) inp.value = v;
      if (inp === el.count && el.uniform.checked) el.angle.value = String(round(360 / curCount(), 6));
      draw();                                  /* 只画面板，不碰 AI */
    }
    el.angle.addEventListener('input', function (ev) { onNumInput(el.angle, ev); });
    el.count.addEventListener('input', function (ev) { onNumInput(el.count, ev); });
    /* 输入法会把数字当组字吞掉：另开一条不依赖 input 事件的通路 */
    [el.angle, el.count].forEach(function (inp) {
      inp.addEventListener('wheel', function (e) {
        e.preventDefault();
        var step = (inp === el.angle) ? (e.shiftKey ? 15 : 1) : 1;
        var cur = parseFloat(normNum(inp.value));
        if (!isFinite(cur)) cur = 0;
        var ng = Math.round((cur + (e.deltaY < 0 ? step : -step)) * 1e6) / 1e6;
        if (inp === el.count && ng < 1) ng = 1;
        inp.value = String(ng);
        draw(); refreshPresetUI(); liveLater();
      }, { passive: false });
      inp.addEventListener('focus', function () {
        state.composing = false;
        try { inp.select(); } catch (eF) {}
      });
      inp.addEventListener('blur', function () { state.composing = false; });
      inp.addEventListener('keydown', function (e) {
        /* 0.5.9：不再因为「组字中」就放手 —— 中文输入法正是靠组字把数字吃掉的。
           数字一律用物理键位 e.code 认，认出来就自己落字，输入法拿不到这个键。 */
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        var k = null;
        var mm = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || '');
        if (mm) k = mm[1];
        else if (e.key && /^[0-9]$/.test(e.key)) k = e.key;
        else if (e.key && /^[\uFF10-\uFF19]$/.test(e.key)) k = String.fromCharCode(e.key.charCodeAt(0) - 0xFEE0);
        else if (inp === el.angle && (e.key === '.' || e.key === '\uFF0E' || e.key === '\u3002')) k = '.';
        else if (inp === el.angle && (e.key === '-' || e.key === '\uFF0D' || e.key === '\u2212')) k = '-';
        if (k == null) return;
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        var v = inp.value, a = inp.selectionStart, b = inp.selectionEnd;
        if (typeof a !== 'number') { a = v.length; b = v.length; }
        inp.value = v.slice(0, a) + k + v.slice(b);
        var pos = a + 1;
        try { inp.setSelectionRange(pos, pos); } catch (eS) {}
        draw(); refreshPresetUI(); liveLater();
      });
    });
    [el.angle, el.count, el.pName].forEach(function (t) {
      if (!t) return;
      t.addEventListener('compositionstart', function () { state.composing = true; });
      t.addEventListener('compositionend', function () { state.composing = false; });
    });
    [el.angle, el.count].forEach(function (inp) {
      inp.addEventListener('keydown', function (e) {
        if (state.composing || e.isComposing) return;      /* 输入法组字中的回车是在选词 */
        if (e.key === 'Enter') inp.blur();
      });  /* 回车=提交 */
    });
    el.angle.addEventListener('change', function () { draw(); refreshPresetUI(); liveUpdate(true); });  /* 回车/失焦才发预览 */
    el.count.addEventListener('change', function () { draw(); refreshPresetUI(); liveUpdate(true); });
    el.uniform.addEventListener('change', function () {
      syncUniform();
      draw();
      liveUpdate();
    });


    document.getElementById('btn-refresh').addEventListener('click', refresh);
    el.save.addEventListener('click', function () {
      if (state.preset && !isDirty()) openRenamePreset(); else openSavePreset();
    });
    el.presets.addEventListener('click', function () { toggleDrawer(); });
    el.dClose.addEventListener('click', function () { toggleDrawer(false); });
    el.pFilter.addEventListener('input', function () {
      state.filter = String(el.pFilter.value || '');
      renderPresets();
    });
    el.pFilter.addEventListener('keydown', function (e) { if (e.key === 'Escape') el.pFilter.blur(); });
    document.getElementById('pCancel').addEventListener('click', function () { showDlg(el.dlgSave, false); });
    document.getElementById('pOk').addEventListener('click', confirmSavePreset);
    el.pName.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (state.composing || e.isComposing) return;         /* 组字中不提交 */
      if (e.key === 'Enter') confirmSavePreset();
      else if (e.key === 'Escape') showDlg(el.dlgSave, false);
    });
    el.dlgSave.addEventListener('mousedown', function (e) {
      if (e.target === el.dlgSave) showDlg(el.dlgSave, false);   /* 点遮罩关闭 */
    });
    /* 关键点开关：默认关闭。关掉时点画布只吸真正的路径锚点，同一点击永远同一个结果；
       打开后显示并吸附包围盒的 9 个关键点（四角、四边中点、中心），点中心那一点即过去的「居中」。 */
    el.magnet = document.getElementById('magnet');
    try { state.magnetOn = localStorage.getItem('br.magnet.v1') === '1'; } catch (e) { state.magnetOn = false; }
    el.magnet.checked = !!state.magnetOn;
    el.magnet.addEventListener('change', function () {
      state.magnetOn = !!this.checked;
      try { localStorage.setItem('br.magnet.v1', state.magnetOn ? '1' : '0'); } catch (e) {}
      draw();
    });
    el.apply.addEventListener('click', apply);

    refreshPresetUI();
    if (!EXT) { hint('定位不到扩展目录，无法加载宿主脚本'); return; }
    var host = EXT.replace(/\\/g, '/') + '/jsx/host.jsx';
    evalJs('$.evalFile(' + JSON.stringify(host) + ')', function () {
      evalJs('BR_clearPreview()', function () { refresh(); });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
