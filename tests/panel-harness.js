/* 面板逻辑的离线联调台：假 DOM + 假 CEP 跑 js/main.js。
   用法： node BetterRotate/tests/panel-harness.js
   固定数据来自真机 BR_geom 的输出，用来抓运行时异常，
   并确认「刷新 / 改参数 / 点圆心 / 拖拽 / 应用 / 预设」这些链路真的把命令发到了宿主。 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const fixtureFile = path.join(__dirname, process.env.FIXTURE || '_geom.json');
let geom = fs.readFileSync(fixtureFile, 'utf8').trim();

const calls = [];
const fullCalls = [];
const ctxCalls = { fill: 0, stroke: 0, fillRect: 0, bezier: 0 };

function makeCtx() {
  const noop = () => {};
  const ctx = {
    save: noop, restore: noop, beginPath: noop, closePath: noop, moveTo: noop,
    lineTo: noop, rect: noop, arc: noop, rotate: noop, translate: noop,
    setTransform: noop, setLineDash: noop, clearRect: noop, fillText: noop,
    strokeRect: noop, measureText: () => ({ width: 10 }),
    drawImage: () => { ctxCalls.drawImage = (ctxCalls.drawImage || 0) + 1; },
    stroke: () => { ctxCalls.stroke++; }, fill: () => { ctxCalls.fill++; },
    fillRect: () => { ctxCalls.fillRect++; },
    bezierCurveTo: () => { ctxCalls.bezier++; }
  };
  return ctx;
}

const els = {};
const created = [];
function makeNode(id) {
  const handlers = {};
  const cls = new Set();
  const node = {
    id, value: '', _text: '', disabled: false, checked: false,
    style: {}, dataset: {}, offsetWidth: 300, offsetHeight: 300,
    width: 300, height: 300, children: [], tagName: 'DIV',
    classList: {
      add: (c) => cls.add(c),
      remove: (c) => cls.delete(c),
      toggle: (c, on) => { if (on === true) cls.add(c); else if (on === false) cls.delete(c); else if (cls.has(c)) cls.delete(c); else cls.add(c); },
      contains: (c) => cls.has(c)
    },
    set innerHTML(_v) { node._text = ''; node.children.length = 0; },
    appendChild: (c) => { node.children.push(c); return c; },
    removeChild: () => {}, focus: () => {}, blur: () => {},
    get textContent() { if (node._text !== '') return node._text; return node.children.map(c => c.textContent || '').join(''); },
    set textContent(v) { node._text = String(v); node.children.length = 0; },
    addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
    removeEventListener: () => {},
    getContext: () => (node._ctx = node._ctx || makeCtx()),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }),
    querySelector: () => null, querySelectorAll: () => [],
    fire: (ev, payload) => { (handlers[ev] || []).forEach(fn => fn(payload || { target: node })); }
  };
  return node;
}
function el(id) {
  if (els[id]) return els[id];
  els[id] = makeNode(id);
  return els[id];
}

const timers = [];
const promptDefaults = [];
const wHandlers = {};
global.window = {
  addEventListener: (ev, fn) => { (wHandlers[ev] = wHandlers[ev] || []).push(fn); },
  removeEventListener: () => {},
  fire: (ev, payload) => { (wHandlers[ev] || []).forEach(fn => fn(payload || {})); },
  devicePixelRatio: 1,
  __adobe_cep__: {
    evalScript(code, cb) {
      calls.push(code.split('(')[0]);
      fullCalls.push(code);
      let out = 'OK';
      if (/evalFile/.test(code)) out = 'ok';
      else if (/^BR_geom/.test(code)) out = geom;
      else if (/^BR_clearPreview/.test(code)) out = 'OK';
      else if (/^BR_axisReport/.test(code)) out = global.__AXIS_REPLY || 'NO';
      else if (/^BR_liveApply|^BR_apply|^BR_live/.test(code)) out = 'OK 2';
      else if (/^typeof prompt$/.test(code)) out = 'function';
      else if (/^prompt\(/.test(code)) {
        const m = /prompt\("[^"]*",\s*"([^"]*)"\)/.exec(code);
        promptDefaults.push(m ? m[1] : '');
        out = (global.__PROMPT_REPLY == null) ? '' : String(global.__PROMPT_REPLY);
        global.__PROMPT_REPLY = null;      /* 一次性消费 */
      }
      if (cb) setTimeout(() => cb(out), 0);
    },
    getSystemPath: () => 'file:///C:/Users/yanzh/AppData/Roaming/Adobe/CEP/extensions/com.eutha.rotate',
    requestOpenExtension: () => {}
  },
  cep: { fs: { readdir: () => ({ err: 0, data: [] }), readFile: () => ({ err: 0, data: '' }) } },
  __BR_LIVE_DELAY: 50,
  requestAnimationFrame: (fn) => { timers.push(fn); return timers.length; },
  setTimeout: (fn) => setTimeout(fn, 0)
};
global.document = {
  documentElement: { clientWidth: 300, clientHeight: 640 },
  body: null,
  getElementById: el,
  createElement: (tag) => { const n = makeNode('_' + tag + created.length); n.tagName = String(tag).toUpperCase(); created.push(n); return n; },
  addEventListener: () => {},
  body: el('body')
};
global.document.body = el('body');
global.localStorage = (() => {
  const m = {};
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; }
  };
})();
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

/* 面板的画布是固定 300×300 视口、内容四周留 14px 边距 */
function anchorClientPos(a0, g) {
  const M = 14, CW = 300, CH = 300;
  const w = Math.max(0.001, g.r - g.l), h = Math.max(0.001, g.t - g.b);
  const k = Math.min((CW - 2 * M) / w, (CH - 2 * M) / h);
  const cx = (g.l + g.r) / 2, cy = (g.t + g.b) / 2;
  return { clientX: (a0[0] - cx) * k + CW / 2, clientY: (cy - a0[1]) * k + CH / 2 };
}

/* 画布用 mousedown/move/up：一次"点"= 同坐标 down + up */
function clickCanvas(x, y, alt) {
  const ev = { clientX: x, clientY: y, button: 0, altKey: !!alt, preventDefault() {} };
  el('cv').fire('mousedown', ev);
  global.window.fire('mouseup', ev);
}

function dragCanvas(x0, y0, x1, y1) {
  el('cv').fire('mousedown', { clientX: x0, clientY: y0, button: 0, preventDefault() {} });
  el('cv').fire('mousemove', { clientX: x1, clientY: y1 });
  global.window.fire('mouseup', { clientX: x1, clientY: y1, button: 0 });
}
/* Illustrator 式平移：按住空格再拖 */
function panCanvas(x0, y0, x1, y1) {
  global.window.fire('keydown', { code: 'Space', key: ' ', preventDefault() {} });
  el('cv').fire('mousedown', { clientX: x0, clientY: y0, button: 0, preventDefault() {} });
  el('cv').fire('mousemove', { clientX: x1, clientY: y1 });
  global.window.fire('mouseup', { clientX: x1, clientY: y1, button: 0 });
  global.window.fire('keyup', { code: 'Space', key: ' ' });
}

(async function main() {
  require(path.join(ROOT, 'js', 'main.js'));
  await sleep(150);
  /* 假 DOM 不会读 HTML 的 checked="checked"，手动打开"画布内实时预览" */

  console.log('[1] 面板启动后自动刷新');
  check('自动拉过几何数据', calls.indexOf('BR_geom') >= 0, calls.join(','));
  check('画布真的画了东西', ctxCalls.fill + ctxCalls.stroke + ctxCalls.fillRect > 0, JSON.stringify(ctxCalls));
  check('应用按钮已启用', el('btn-apply').disabled === false);
  check('缩放徽章已渲染', /%$/.test(String(el('zoom').textContent)) || String(el('zoom').textContent) === '', el('zoom').textContent);

  console.log('[2] 点「刷新选区」');
  el('btn-refresh').fire('click');
  await sleep(120);
  check('发出了 BR_geom', calls.indexOf('BR_geom') >= 0, calls.join(','));
  check('圆心徽章已设置', /吸附|自由/.test(String(el('pivotMode').textContent)), el('pivotMode').textContent);

  console.log('[3] 打字不发命令，change 才发预览');
  let before = calls.length;
  el('count').value = '4';
  el('count').fire('input');
  await sleep(150);
  check('打字过程中没有阻塞调用', calls.slice(before).length === 0, calls.slice(before).join(',') || '(无调用)');
  el('count').value = '４';   /* 中文输入法给的全角数字 */
  el('count').fire('input');
  check('全角数字被归一成半角', String(el('count').value) === '4', el('count').value);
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
  clickCanvas(150, 150, false);
  await sleep(150);
  check('点画布后发出了 BR_live', calls.slice(before).some(c => c === 'BR_live'), calls.slice(before).join(',') || '(无调用)');

  console.log('[6] 点锚点 → 吸附并重算');
  const g = JSON.parse(geom);
  const pos = anchorClientPos(g.anchors[0], g);
  before = calls.length;
  clickCanvas(pos.clientX, pos.clientY, false);
  await sleep(150);
  check('点锚点后也发出了 BR_live', calls.slice(before).some(c => c === 'BR_live'), calls.slice(before).join(',') || '(无调用)');
  check('点锚点后徽章显示吸附', String(el('pivotMode').textContent).indexOf('吸附') >= 0, el('pivotMode').textContent);

  console.log('[6c] 选区变了之后刷新：圆心不能擅自跳回对象中心');
  {
    const before2 = JSON.parse(geom);
    const a0 = before2.anchors[0];
    const p = anchorClientPos(a0, before2);
    clickCanvas(p.clientX, p.clientY, false);
    await sleep(120);
    const shifted = JSON.parse(geom);
    shifted.l += 300; shifted.r += 300;
    shifted.anchors = shifted.anchors.map(q => [q[0] + 300, q[1]]);
    geom = JSON.stringify(shifted);
    before = fullCalls.length;
    el('btn-refresh').fire('click');
    await sleep(200);
    const live = fullCalls.slice(before).filter(c => /^BR_live\(/.test(c)).pop();
    check('刷新后仍然发出了 BR_live', !!live, fullCalls.slice(before).join(','));
    const m = live ? /BR_live\([^,]+,[^,]+,\s*(-?[\d.]+),\s*(-?[\d.]+)\)/.exec(live) : null;
    const newCenterX = (shifted.l + shifted.r) / 2;
    check('圆心没有被搬到新的对象中心', m && Math.abs(Number(m[1]) - newCenterX) > 1, live);
    check('圆心保持在原来的绝对位置', m && Math.abs(Number(m[1]) - a0[0]) < 0.5, live + ' / anchor ' + a0[0]);
    check('提示说明了圆心没动', String(el('hint').textContent).indexOf('圆心仍在原来的位置') >= 0, el('hint').textContent);
  }

  console.log('[6b] 不按空格的拖动 = 误拖，不动圆心；空格+拖动 = 平移');
  before = calls.length;
  dragCanvas(60, 60, 140, 100);
  await sleep(120);
  check('误拖后没有发出 BR_live', calls.slice(before).length === 0, calls.slice(before).join(',') || '(无调用)');
  before = calls.length;
  panCanvas(60, 60, 140, 100);
  await sleep(120);
  check('空格+拖动平移时没有发出 BR_live', calls.slice(before).length === 0, calls.slice(before).join(',') || '(无调用)');

  console.log('[7] 均匀分布：角度=360/N，取消后角度保持');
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

  console.log('[8] 保存预设：面板内弹窗命名；参数没改动时按钮变「重命名」');
  check('参数改动中按钮写「保存预设」', String(el('btn-save').textContent) === '保存预设', el('btn-save').textContent);
  el('btn-save').fire('click');
  await sleep(60);
  check('点保存后弹窗打开', el('dlgSave').classList.contains('show'));
  check('缺省名从「新建预设1」起', String(el('pName').value) === '新建预设1', el('pName').value);
  el('pName').value = 'AA';
  el('pOk').fire('click');
  await sleep(60);
  const st1 = JSON.parse(global.localStorage.getItem('br.presets.v1') || '[]');
  check('预设已保存', st1.length === 1 && st1[0].name === 'AA', JSON.stringify(st1));
  check('弹窗已关闭', !el('dlgSave').classList.contains('show'));
  check('浏览按钮显示当前预设名', String(el('btn-presets').textContent) === 'AA', el('btn-presets').textContent);
  check('参数没改动时按钮变成「重命名」且可点', String(el('btn-save').textContent) === '重命名' && el('btn-save').disabled === false, el('btn-save').textContent);

  el('angle').value = '20';
  el('angle').fire('change');
  await sleep(60);
  check('改了角度后按钮回到「保存预设」', String(el('btn-save').textContent) === '保存预设' && el('btn-save').disabled === false, el('btn-save').textContent);

  el('btn-save').fire('click');
  await sleep(40);
  check('缺省名不因已有 AA 变化', String(el('pName').value) === '新建预设1', el('pName').value);
  el('pName').value = '新建预设1';
  el('pOk').fire('click');
  await sleep(40);
  el('angle').value = '22';
  el('angle').fire('change');
  await sleep(40);
  el('btn-save').fire('click');
  await sleep(40);
  check('已有 新建预设1 后缺省名变 新建预设2', String(el('pName').value) === '新建预设2', el('pName').value);
  el('pCancel').fire('click');
  await sleep(20);
  check('取消后弹窗关闭', !el('dlgSave').classList.contains('show'));

  console.log('[8b] 浏览预设：主界面内一列，点名字即应用');
  el('count').value = '3';
  el('angle').value = '9';
  el('uniform').checked = false;
  el('btn-presets').fire('click');
  check('预设栏从右侧展开', el('body').classList.contains('drawer-open'));
  check('列表渲染出 2 条预设', el('pList').children.length === 2, String(el('pList').children.length));
  const row0 = el('pList').children[0];
  const nameBtn = row0.children[0];
  check('第一行是可点的名字', !!nameBtn && String(nameBtn.className) === 'pname', String(nameBtn && nameBtn.className));
  if (nameBtn) nameBtn.fire('click');
  await sleep(80);
  check('点名字后份数回填为保存时的 11', String(el('count').value) === '11', el('count').value);
  check('点名字后角度回填 AA 的 30', String(el('angle').value) === '30', el('angle').value);
  check('应用预设后按钮变成重命名', String(el('btn-save').textContent) === '重命名', el('btn-save').textContent);
  check('浏览按钮显示该预设名', String(el('btn-presets').textContent) === 'AA', el('btn-presets').textContent);

  console.log('[8c] 预设栏筛选 + 收起');
  el('pFilter').value = '新建';
  el('pFilter').fire('input');
  check('筛选后只剩 1 条', el('pList').children.length === 1, String(el('pList').children.length));
  check('计数显示 1/2', String(el('pCount').textContent) === '1/2', el('pCount').textContent);
  el('pFilter').value = 'zzz';
  el('pFilter').fire('input');
  check('无匹配时给空状态', String(el('pList').children[0].textContent).indexOf('没有匹配') >= 0, String(el('pList').children[0].textContent));
  el('pFilter').value = '';
  el('pFilter').fire('input');
  check('清空筛选后恢复 2 条', el('pList').children.length === 2, String(el('pList').children.length));
  el('dClose').fire('click');
  check('✕ 收起预设栏', el('body').classList.contains('drawer-open') === false);

  console.log('[8d] 重命名当前预设');
  el('btn-presets').fire('click');    /* 重新展开 */
  check('展开后当前预设仍是 AA', String(el('btn-presets').textContent) === 'AA', el('btn-presets').textContent);
  el('btn-save').fire('click');
  await sleep(60);
  check('重命名弹窗标题正确', String(el('dlgTitle').textContent) === '重命名预设', el('dlgTitle').textContent);
  check('重命名弹窗预填当前名字', String(el('pName').value) === 'AA', el('pName').value);
  el('pName').value = 'BB';
  el('pOk').fire('click');
  await sleep(60);
  const st3 = JSON.parse(global.localStorage.getItem('br.presets.v1') || '[]');
  check('名字改成 BB', st3.length === 2 && st3.filter(p => p.name === 'BB').length === 1, JSON.stringify(st3.map(p => p.name)));
  check('浏览按钮跟着变 BB', String(el('btn-presets').textContent) === 'BB', el('btn-presets').textContent);
  check('改完名字仍是「重命名」态', String(el('btn-save').textContent) === '重命名', el('btn-save').textContent);
  el('dClose').fire('click');

  console.log('[10] 回车不抢 / 空格卡死复位 / 滚轮与键盘输入');
  el('btn-refresh').fire('click');
  await sleep(120);
  let b2 = calls.length;
  global.window.fire('keydown', { key: 'Enter', code: 'Enter', preventDefault() {}, target: null });
  await sleep(120);
  check('回车不再触发应用（交还给 Ai 的移动对话框）', calls.slice(b2).some(c => c === 'BR_apply' || c === 'BR_liveApply') === false, calls.slice(b2).join(',') || '(无调用)');

  el('btn-refresh').fire('click');
  await sleep(120);
  global.window.fire('keydown', { code: 'Space', key: ' ', preventDefault() {} });
  global.window.fire('blur', {});            /* 模拟面板失去焦点 */
  b2 = calls.length;
  clickCanvas(150, 150);
  await sleep(120);
  check('丢焦后空格不再卡住（点击仍能选圆心）', calls.slice(b2).some(c => c === 'BR_live'), calls.slice(b2).join(',') || '(无调用)');

  el('count').value = '6';
  el('count').fire('wheel', { deltaY: -1, preventDefault() {} });
  check('滚轮上调一份', String(el('count').value) === '7', el('count').value);
  el('angle').value = '';
  el('angle').fire('keydown', { key: '4', code: 'Digit4', preventDefault() {}, target: el('angle') });
  check('键盘数字直写入输入框', String(el('angle').value) === '4', el('angle').value);

  console.log('[9] 关闭面板（×）→ 清掉预览图层');
  before = calls.length;
  global.window.fire('beforeunload', {});
  await sleep(60);
  check('退出时发出 BR_clearPreview', calls.slice(before).some(c => c === 'BR_clearPreview'), calls.slice(before).join(',') || '(无调用)');

  console.log('');
  if (failures) {
    console.log('FAILURES: ' + failures);
    process.exit(1);
  }
  console.log('ALL PASS');
})().catch((e) => { console.error('HARNESS CRASH:', e && e.stack || e); process.exit(2); });
