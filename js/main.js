/* 更好的旋转 — 面板逻辑 */
(function () {
  'use strict';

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
    d: null,        // 宿主返回的数据
    img: null,
    pivot: null,    // {x,y} Ai 坐标
    pivotFree: false,
    hover: -1,
    snapAt: 0,
    count: 6,
    angle: 30,
    ox: 0,          // 预览坐标 = 文档坐标 - ox
    oy: 0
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

  /* ---------- 坐标映射 ---------- */
  function toPx(p, d) {
    return {
      x: (p.x - d.l) / (d.r - d.l) * d.pxW,
      y: (d.t - p.y) / (d.t - d.b) * d.pxH
    };
  }

  function toAI(u, v, d) {
    return {
      x: d.l + u / d.pxW * (d.r - d.l),
      y: d.t - v / d.pxH * (d.t - d.b)
    };
  }

  function inside(d, p) {
    return p.x >= d.l - 0.001 && p.x <= d.r + 0.001 &&
           p.y >= d.b - 0.001 && p.y <= d.t + 0.001;
  }

  function centerOf(d) {
    return { x: (d.l + d.r) / 2, y: (d.t + d.b) / 2 };
  }

  /* ---------- 参数 ---------- */
  function curCount() {
    var raw = String(el.count.value).trim();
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
    var raw = String(el.angle.value).trim();
    var a = parseFloat(raw);
    if (raw !== '' && isFinite(a)) { state.angle = a; return a; }
    return state.angle;
  }

  function dev() {
    if (!cv) return 1;
    var r = cv.getBoundingClientRect();
    return (r && r.width > 4) ? cv.width / r.width : cv.width / 320;
  }

  function rotPt(x, y, cx, cy, degCw) {
    var th = -degCw * Math.PI / 180;   /* 文档 y 向上；面板正角=顺时针 */
    var dx = x - cx, dy = y - cy;
    var c = Math.cos(th), s = Math.sin(th);
    return { x: cx + c * dx - s * dy, y: cy + s * dx + c * dy };
  }

  function makeMapper(d, degCw) {
    var kx = d.pxW / (d.r - d.l), ky = d.pxH / (d.t - d.b);
    var P = state.pivot;
    return function (x, y) {
      if (degCw && P) { var r = rotPt(x, y, P.x, P.y, degCw); x = r.x; y = r.y; }
      return { u: (x - d.l) * kx, v: (d.t - y) * ky };
    };
  }

  function paintVectorItems(items, alpha, degCw) {
    var d = state.d, m = makeMapper(d, degCw);
    ctx.globalAlpha = alpha;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      if (it.k === 'b') {
        var q0 = m(it.l, it.t), q1 = m(it.r, it.b);
        ctx.strokeStyle = '#6f7681';
        ctx.lineWidth = Math.max(0.8, 1 * (d.pxW / (d.r - d.l)));
        ctx.setLineDash([5 * (d.pxW / (d.r - d.l)) * 0.5, 4 * (d.pxW / (d.r - d.l)) * 0.5]);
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
        ctx.lineWidth = Math.max(0.35, it.w * (d.pxW / (d.r - d.l)));
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /* 内容绘制：矢量重绘（含轮廓框）；开了画布内预览就不画面板虚影 */
  function paintContent(n, step) {
    var d = state.d;
    if (!d || !d.items) return;
    var liveOn = !!(el.live && el.live.checked);
    if (!liveOn && state.pivot && n > 1) {
      var skip = n > 48 ? Math.ceil(n / 48) : 1;
      for (var g = 1; g < n; g += skip) paintVectorItems(d.items, 0.16, g * step);
    }
    paintVectorItems(d.items, 1, 0);
  }

  /* ---------- 绘制 ---------- */
  function draw() {
    if (!cv) return;
    var W = cv.width, H = cv.height, k = dev();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(0, 0, W, H);

    var d = state.d;
    if (!d) return;

    var n = curCount();
    var step = curStep();
    var aa = d.anchors || [];

    paintContent(n, step);

    /* 定界框（伪选择框） */
    var tl = toPx({ x: d.l, y: d.t }, d), br = toPx({ x: d.r, y: d.b }, d);
    ctx.save();
    ctx.setLineDash([5 * k, 4 * k]);
    ctx.lineWidth = 1 * k;
    ctx.strokeStyle = 'rgba(111,183,255,.5)';
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
    ctx.restore();

    /* 锚点：仿 AI 选中路径上的方块 */
    var side = 7 * k;
    var onPivotAnchor = !!(state.pivot && !state.pivotFree);
    for (var i = 0; i < aa.length; i++) {
      var q = toPx({ x: aa[i][0], y: aa[i][1] }, d);
      var isPivot = onPivotAnchor &&
        Math.abs(aa[i][0] - state.pivot.x) < 0.01 &&
        Math.abs(aa[i][1] - state.pivot.y) < 0.01;
      var isHover = (i === state.hover);
      var sz = (isPivot || isHover) ? 12 * k : side;
      ctx.beginPath();
      ctx.rect(q.x - sz / 2, q.y - sz / 2, sz, sz);
      ctx.fillStyle = isPivot ? '#ff7a45' : (isHover ? '#6fb7ff' : '#ffffff');
      ctx.fill();
      ctx.lineWidth = 1.2 * k;
      ctx.strokeStyle = '#141414';
      ctx.stroke();
    }

    /* 旋转中心 */
    if (state.pivot) {
      var pp = toPx(state.pivot, d);
      var accent = state.pivotFree ? '#ffb454' : '#ff7a45';

      ctx.save();
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1 * k;
      ctx.beginPath();
      ctx.moveTo(pp.x - 22 * k, pp.y);
      ctx.lineTo(pp.x + 22 * k, pp.y);
      ctx.moveTo(pp.x, pp.y - 22 * k);
      ctx.lineTo(pp.x, pp.y + 22 * k);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(pp.x, pp.y, 13 * k, 0, Math.PI * 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.2 * k;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pp.x, pp.y, 3.4 * k, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();

      /* 吸附成功的一次性脉冲 */
      var age = (Date.now() - state.snapAt) / 460;
      if (!state.pivotFree && age >= 0 && age < 1) {
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, (13 + 30 * age) * k, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,122,69,' + (1 - age).toFixed(3) + ')';
        ctx.lineWidth = 2.4 * k;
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
    var W = Math.max(0.001, g.r - g.l), H = Math.max(0.001, g.t - g.b);
    var px = W * 0.06 + 2, py = H * 0.06 + 2;
    var l = g.l - px, r = g.r + px, t = g.t + py, b = g.b - py;
    var w2 = r - l, h2 = t - b;
    var sc = Math.min(1100 / w2, 820 / h2);
    if (!isFinite(sc) || sc <= 0) sc = 1;
    if (sc > 8) sc = 8;
    var pxW = Math.max(80, Math.round(w2 * sc));
    var pxH = Math.max(80, Math.round(h2 * sc));

    state.mode = 'v';
    state.img = null;
    state.ox = 0;
    state.oy = 0;
    state.d = {
      ok: 1, mode: 'v', n: Number(g.n) || 1,
      l: l, t: t, r: r, b: b, w: W, h: H,
      pxW: pxW, pxH: pxH,
      anchors: g.anchors || [], items: g.items || []
    };
    el.apply.disabled = false;
    if (!state.pivot || !inside(state.d, state.pivot)) {
      state.pivot = centerOf(state.d);
      state.pivotFree = false;
    }
    cv.width = pxW;
    cv.height = pxH;
    hint('');
    draw();
    info();
    pivotLabel();
    if (el.live && el.live.checked) liveUpdate(true);
  }

  /* ---------- 信息 ---------- */
  function info() {
    var d = state.d;
    if (!d) { el.info.textContent = '—'; return; }
    el.info.textContent = d.n + ' 个对象 · ' + round(d.w) + ' × ' + round(d.h) +
      ' pt · 锚点 ' + ((d.anchors && d.anchors.length) || 0) + ' 个 · 共 ' +
      curCount() + ' 份，间隔 ' + round(curStep()) + '° · ' +
      ((d.box && d.box > 0) ? '轮廓+' + (d.box) + '处占位' : '矢量');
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

  /* ---------- 交互 ---------- */
  function canvasPos(ev) {
    var r = cv.getBoundingClientRect();
    return {
      u: (ev.clientX - r.left) * (cv.width / r.width),
      v: (ev.clientY - r.top) * (cv.height / r.height)
    };
  }

  function nearestAnchor(d, u, v, tolPx) {
    var aa = d.anchors || [];
    var best = -1, bestDist = Infinity;
    for (var i = 0; i < aa.length; i++) {
      var q = toPx({ x: aa[i][0], y: aa[i][1] }, d);
      var dx = q.x - u, dy = q.y - v;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
    return (best >= 0 && bestDist <= tolPx) ? best : -1;
  }

  function onCanvasMove(ev) {
    var d = state.d;
    if (!d) return;
    var pos = canvasPos(ev);
    var idx = nearestAnchor(d, pos.u, pos.v, 13 * dev());
    if (idx !== state.hover) {
      state.hover = idx;
      cv.style.cursor = idx >= 0 ? 'pointer' : 'crosshair';
      draw();
    }
  }

  function onCanvasLeave() {
    if (state.hover !== -1) {
      state.hover = -1;
      cv.style.cursor = 'crosshair';
      draw();
    }
  }

  function onPivotInput() { /* 中心只读，不再支持手输 */ }

  function onCanvasClick(ev) {
    var d = state.d;
    if (!d) { toast('先选中对象，再点「刷新选区」'); return; }

    var pos = canvasPos(ev);
    var idx = nearestAnchor(d, pos.u, pos.v, 14 * dev());

    if (idx >= 0 && !ev.altKey) {
      var a = d.anchors[idx];
      state.pivot = { x: a[0], y: a[1] };
      state.pivotFree = false;
      state.snapAt = Date.now();
      toast('已吸附到锚点 ' + round(a[0]) + ', ' + round(a[1]));
    } else {
      state.pivot = toAI(pos.u, pos.v, d);
      state.pivotFree = true;
    }

    state.hover = -1;
    cv.style.cursor = 'crosshair';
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
    if (!el.live || !el.live.checked) return;
    if (liveIdle) clearTimeout(liveIdle);
    var dly = (window.__BR_LIVE_DELAY != null) ? window.__BR_LIVE_DELAY : 450;   /* 测试台可调小 */
    liveIdle = setTimeout(function () { liveIdle = null; liveUpdate(true); }, dly);
  }

  function liveUpdate(immediate) {
    if (!cep || !el.live || !el.live.checked) return;
    var d = state.d;
    if (!d || !state.pivot) return;
    if (liveTimer) clearTimeout(liveTimer);
    liveTimer = setTimeout(function () {
      liveTimer = null;
      var n = curCount(), step = curStep();
      if (n < 2 || !isFinite(step)) return;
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
      var ctx = cv.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#1b1c20';
      ctx.fillRect(0, 0, cv.width, cv.height);
    } catch (e) {}
    el.info.textContent = '—';
    el.apply.disabled = true;
    pivotLabel();
    hint(msg || '在画布上重新选中对象，再点「刷新选区」');
  }

  function apply() {
    var d = state.d;
    if (!d || !state.pivot) { toast('先读取选区'); return; }

    var n = curCount();
    var step = curStep();
    if (!isFinite(step) || Math.abs(step) < 0.0001) { toast('角度不能为 0'); return; }

    var p = state.pivot;
    var useLive = !!(el.live && el.live.checked);
    var code = (useLive ? 'BR_liveApply' : 'BR_apply') + '(' + step + ',' + n + ',' +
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

  /* ---------- 启动 ---------- */
  function init() {
    el.hint = document.getElementById('hint');
    el.info = document.getElementById('info');
    el.mode = document.getElementById('pivotMode');
    el.count = document.getElementById('count');
    el.angle = document.getElementById('angle');
    el.uniform = document.getElementById('uniform');
    el.uniformTip = document.getElementById('uniformTip');
    el.live = document.getElementById('live');
    el.apply = document.getElementById('btn-apply');
    el.apply.disabled = true;   /* 未读取选区前不可应用 */
    el.toast = document.getElementById('toast');
    cv = document.getElementById('cv');
    ctx = cv.getContext('2d');

    if (!cep) {
      hint('请在 Illustrator 中打开此面板');
      return;
    }

    window.addEventListener('beforeunload', clearOnExit);
    window.addEventListener('unload', clearOnExit);

    cv.addEventListener('click', onCanvasClick);
    cv.addEventListener('mousemove', onCanvasMove);
    cv.addEventListener('mouseleave', onCanvasLeave);

    el.angle.addEventListener('input', function () { draw(); info(); });   /* 只画面板，不碰 AI */
    el.count.addEventListener('input', function () {
      if (el.uniform.checked) el.angle.value = String(round(360 / curCount()));  /* 均匀时角度跟着份数走 */
      draw(); info();
    });
    [el.angle, el.count].forEach(function (inp) {
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') inp.blur(); });  /* 回车=提交 */
    });
    el.angle.addEventListener('change', function () { draw(); info(); liveUpdate(true); });  /* 回车/失焦才发预览 */
    el.count.addEventListener('change', function () { draw(); info(); liveUpdate(true); });
    el.uniform.addEventListener('change', function () {
      if (el.uniform.checked) { el.angle.value = String(round(360 / curCount())); }
      el.angle.disabled = el.uniform.checked;
      el.uniformTip.textContent = el.uniform.checked
        ? ('自动 ' + round(360 / curCount()) + '°')
        : '';
      draw();
      info();
      liveUpdate();
    });


    document.getElementById('btn-refresh').addEventListener('click', refresh);
    document.getElementById('btn-reset').addEventListener('click', function () {
      if (!state.d) return;
      state.pivot = centerOf(state.d);
      state.pivotFree = false;
      pivotLabel();
      draw();
      liveUpdate();
    });
    document.getElementById('btn-center').addEventListener('click', function () {
      if (!state.d) return;
      state.pivot = centerOf(state.d);
      state.pivotFree = false;
      pivotLabel();
      draw();
      liveUpdate();
    });
    el.live.addEventListener('change', function () {
      if (el.live.checked) { liveUpdate(true); }
      else { clearLive(); draw(); }
    });
    el.apply.addEventListener('click', apply);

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
