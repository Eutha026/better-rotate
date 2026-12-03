/* 面板逻辑的离线联调台：用假 DOM + 假 CEP 跑 js/main.js，
   固定数据来自真机 BR_geom / BR_preview 的输出，用来抓运行时异常和
   "点刷新/改参数/点应用" 三条主链是否真的把命令发到了宿主。
   用法： node BetterRotate/tests/panel-harness.js */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const fixtureFile = path.join(__dirname, process.env.FIXTURE || '_geom.json');
const geom = fs.readFileSync(fixtureFile, 'utf8').trim();
const isRaster = /raster/.test(path.basename(fixtureFile));

const calls = [];
const fullCalls = [];
const ctxCalls = { fill: 0, stroke: 0, fillRect: 0, bezier: 0 };

function makeCtx() {
  const noop = () => {};
  const ctx = {
    save: noop, restore: noop, beginPath: noop, closePath: noop, moveTo: noop,
    lineTo: noop, rect: noop, arc: noop, rotate: noop, translate: noop,
    setTransform: noop, setLineDash: noop, clearRect: noop,
    drawImage: () => { ctxCalls.drawImage = (ctxCalls.drawImage || 0) + 1; },
    strokeRect: noop, measureText: () => ({ width: 10 }),
    stroke: () => { ctxCalls.stroke++; }, fill: () => { ctxCalls.fill++; },
    fillRect: () => { ctxCalls.fillRect++; },
    bezierCurveTo: () => { ctxCalls.bezier++; }
  };
  return ctx;
}

const els = {};
function el(id) {
  if (els[id]) return els[id];
  const handlers = {};
  const node = {
    id, value: '', textContent: '', innerHTML: '', disabled: false, checked: false,
    style: {}, dataset: {}, offsetWidth: 300, offsetHeight: 300,
    width: 300, height: 300,
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    appendChild: () => {}, removeChild: () => {}, focus: () => {}, blur: () => {},
    addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
    removeEventListener: () => {},
    getContext: () => (node._ctx = node._ctx || makeCtx()),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }),
    querySelector: () => null, querySelectorAll: () => [],
    fire: (ev, payload) => { (handlers[ev] || []).forEach(fn => fn(payload || { target: node })); }
  };
  els[id] = node;
  return node;
}

const timers = [];
const wHandlers = {};
global.window = {
  addEventListener: (ev, fn) => { (wHandlers[ev] = wHandlers[ev] || []).push(fn); },
  removeEventListener: () => {},
  fire: (ev, payload) => { (wHandlers[ev] || []).forEach(fn => fn(payload || {})); },
  __adobe_cep__: {
    evalScript(code, cb) {
      calls.push(code.split('(')[0]);
      fullCalls.push(code);
      let out = 'OK';
      if (/evalFile/.test(code)) out = 'ok';
      else if (/^BR_geom/.test(code)) out = geom;
      else if (/^BR_preview/.test(code)) out = JSON.stringify({ ok: 1, img: 'cache/p.png', stamp: 1, pxW: 880, pxH: 660, l: 0, t: 600, r: 800, b: 0, w: 800, h: 600, ox: 12, oy: 18, n: 1, imgOk: 1, anchors: [[100, 400], [220, 400]] });
      else if (/^BR_clearPreview/.test(code)) out = 'OK';
      else if (/^BR_liveApply|^BR_apply|^BR_live/.test(code)) out = 'OK 2';
      if (cb) setTimeout(() => cb(out), 0);
    },
    getSystemPath: () => 'file:///C:/Users/yanzh/AppData/Roaming/Adobe/CEP/extensions/com.eutha.rotate',
    requestOpenExtension: () => {}
  },
  cep: { fs: { readdir: () => ({ err: 0, data: [] }), readFile: () => ({ err: 0, data: '' }) } },
  __BR_LIVE_DELAY: 50,
  requestAnimationFrame: (fn) => { timers.push(fn); return timers.length; },
  setTimeout: (fn, ms) => { const t = setTimeout(fn, 0); return t; }
};
global.document = {
  getElementById: el,
  createElement: (tag) => el('_' + tag),
  addEventListener: () => {},
  body: el('body')
};
global.requestAnimationFrame = global.window.requestAnimationFrame;
global.Image = function () {
  const self = this;
  this.onload = null; this.onerror = null; this.width = 880; this.height = 660;
  Object.defineProperty(this, 'src', {
    set() { setTimeout(() => { if (self.onload) self.onload(); }, 0); },
    get() { return ''; }
  });
};

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failures++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function anchorClientPos(a0, g) {
  const PADX = Math.max(0.001, g.r - g.l) * 0.06 + 2;
  const PADY = Math.max(0.001, g.t - g.b) * 0.06 + 2;
  const l = g.l - PADX, r = g.r + PADX, t = g.t + PADY, b = g.b - PADY;
  const sc = Math.min(1100 / (r - l), 820 / (t - b), 8);
  const pxW = Math.max(80, Math.round((r - l) * sc));
  const pxH = Math.max(80, Math.round((t - b) * sc));
  return {
    clientX: (a0[0] - l) / (r - l) * pxW / (pxW / 300),
    clientY: (t - a0[1]) / (t - b) * pxH / (pxH / 300)
  };
}

(async function main() {
  el('live').checked = true;
  eval(fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8'));
  await sleep(200);

  console.log('[1] 面板启动后自动刷新（init 里就调了 refresh）');
  check('自动拉过几何数据', calls.indexOf('BR_geom') >= 0, calls.join(','));
  check('画布真的画了东西', ctxCalls.fill + ctxCalls.stroke + ctxCalls.fillRect > 0, JSON.stringify(ctxCalls));
  check('应用按钮已启用', el('btn-apply').disabled === false);

  console.log('[2] 点「刷新选区」→ 矢量路径');
  el('btn-refresh').fire('click');
  await sleep(120);
  check('发出了 BR_geom', calls.indexOf('BR_geom') >= 0, calls.join(','));
  check('信息里标注了预览方式', /矢量|轮廓/.test(String(el('info').textContent)), el('info').textContent);
  check('圆心徽章已设置', /吸附|自由/.test(String(el('pivotMode').textContent)), el('pivotMode').textContent);
  check('应用按钮已启用', el('btn-apply').disabled === false);

  console.log('[3] 打字不发命令，回车/失焦才发预览');
  let before = calls.length;
  el('count').value = '4';
  el('count').fire('input');
  await sleep(150);
  check('打字过程中没有阻塞调用', calls.slice(before).length === 0, calls.slice(before).join(',') || '(无调用)');
  el('count').fire('change');
  await sleep(150);
  check('change 后发出 BR_live', calls.slice(before).some(c => c === 'BR_live'), calls.slice(before).join(',') || '(无调用)');

  console.log('[4] 点「应用」');
  before = calls.length;
  el('btn-apply').fire('click');
  await sleep(150);
  const s4 = calls.slice(before);
  check('发出 BR_liveApply', s4.some(c => c === 'BR_liveApply'), s4.join(','));
  check('应用后按钮重新禁用', el('btn-apply').disabled === true);
  check('应用后圆心徽章清空', /未设定|—/.test(String(el('pivotMode').textContent)), el('pivotMode').textContent);
  check('提示里写了已应用', String(el('toast').textContent).indexOf('已应用') >= 0, el('toast').textContent);

  console.log('[5] 重新刷新后改圆心 → 画布预览要跟着重算');
  el('btn-refresh').fire('click');
  await sleep(120);
  before = calls.length;
  el('cv').fire('click', { clientX: 150, clientY: 150, altKey: false });
  await sleep(150);
  check('点画布后发出了 BR_live', calls.slice(before).some(c => c === 'BR_live'), calls.slice(before).join(',') || '(无调用)');

  console.log('[6] 点锚点 → 吸附并重算');
  const g = JSON.parse(geom);
  const pos = anchorClientPos(g.anchors[0], g);
  before = calls.length;
  el('cv').fire('click', { clientX: pos.clientX, clientY: pos.clientY, altKey: false });
  await sleep(150);
  check('点锚点后也发出了 BR_live', calls.slice(before).some(c => c === 'BR_live'), calls.slice(before).join(',') || '(无调用)');
  check('点锚点后徽章显示吸附', String(el('pivotMode').textContent).indexOf('吸附') >= 0, el('pivotMode').textContent);

  console.log('[7] 均匀分布：角度置灰并填 360/N；取消后角度保持，只改份数即可「亏一个」');
  el('count').value = '12';
  el('uniform').checked = true;
  el('uniform').fire('change');
  check('勾选后角度=30', String(el('angle').value) === '30', el('angle').value);
  check('勾选后角度只读', el('angle').disabled === true, String(el('angle').disabled));
  el('uniform').checked = false;
  el('uniform').fire('change');
  check('取消后角度恢复可输入', el('angle').disabled === false, String(el('angle').disabled));
  check('取消后角度值不变', String(el('angle').value) === '30', el('angle').value);
  el('count').value = '11';
  el('count').fire('input');
  await sleep(200);
  before = calls.length;
  el('btn-apply').fire('click');
  await sleep(150);
  const s7 = fullCalls.slice(before).join(',');
  check('应用参数为 11 份、30°', /\(-?[\d.]+,11,/.test(s7), s7);

  console.log('[8] 关闭面板（×）→ 清掉预览图层');
  before = calls.length;
  global.window.fire('unload');
  await sleep(100);
  check('退出时发出 BR_clearPreview', calls.slice(before).some(c => c === 'BR_clearPreview'), calls.slice(before).join(',') || '(无调用)');

  console.log(failures === 0 ? '\nALL PASS' : '\nFAILURES: ' + failures);
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.log('CRASH ' + (e && e.stack || e)); process.exit(2); });
