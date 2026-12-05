# -*- coding: utf-8 -*-
"""从 .ai（PDF 兼容层）里精确取出每个子路径的「文档坐标」几何，用来量旋转落点误差。

上一个版本 ai_geom.py 的错在于忽略了 `cm`：Illustrator 会把旋转过的圆写成一个
单位圆 + 一个旋转平移矩阵，直接读局部坐标会把圆算成内接正方形的包围盒。

这个版本：
  * 维护 q/Q 栈与 CTM（cm 相乘），把每个点变换到文档坐标；
  * 记录线宽 w 与是否描边/填充，便于认出「0.001 线宽的定位小圆」；
  * 对只有 4 个曲线点的子路径，按「4 段三次贝塞尔 = 圆」反推圆心与半径；
  * 输出按半径排序的圆表 + 点表，给旋转误差分析用。
"""
import re, sys, zlib, math

TOK = re.compile(rb'[-+]?\d*\.?\d+|[A-Za-z\'"*]+')
NUM_RE = re.compile(rb'[-+]?\d*\.?\d+$')


def streams(data):
    out = []
    for m in re.finditer(rb'stream\r?\n', data):
        start = m.end()
        end = data.find(b'endstream', start)
        if end < 0:
            continue
        raw = data[start:end]
        for cand in (raw, raw.rstrip(b'\r\n')):
            try:
                out.append(zlib.decompress(cand))
                break
            except Exception:
                pass
    return out


def mat_mul(a, b):
    """行主序 3x3：返回 a*b（先应用 b 再应用 a 的语义按 PDF 约定写）"""
    a0, a1, a2, a3, a4, a5 = a
    b0, b1, b2, b3, b4, b5 = b
    return (a0 * b0 + a1 * b2,
            a0 * b1 + a1 * b3,
            a2 * b0 + a3 * b2,
            a2 * b1 + a3 * b3,
            a4 * b0 + a5 * b2 + b4,
            a4 * b1 + a5 * b3 + b5)


def apply(m, x, y):
    return (m[0] * x + m[2] * y + m[4],
            m[1] * x + m[3] * y + m[5])


def parse(content):
    """返回 items 列表：每项含 pts(文档坐标)、closed、stroke/fill、lineWidth"""
    items = []
    stack = []
    ctm = (1, 0, 0, 1, 0, 0)
    gs = []
    cur = None
    line_width = 1.0
    stroking = False
    filling = False

    def newpath():
        return {'pts': [], 'ctrl': [], 'closed': False}

    for m in TOK.finditer(content):
        t = m.group(0)
        if NUM_RE.match(t):
            stack.append(float(t))
            continue
        op = t
        if op == b'q':
            gs.append((ctm, line_width))
            stack = []
            continue
        if op == b'Q':
            if gs:
                ctm, line_width = gs.pop()
            stack = []
            continue
        if op == b'cm' and len(stack) >= 6:
            mat = tuple(stack[-6:])
            ctm = mat_mul(ctm, mat)
            stack = []
            continue
        if op == b'w' and stack:
            line_width = stack[-1]
            stack = []
            continue
        if op == b'm' and len(stack) >= 2:
            if cur and cur['pts']:
                items.append(cur)
            cur = newpath()
            cur['pts'].append(apply(ctm, stack[-2], stack[-1]))
            stack = []
            continue
        if op == b'l' and cur is not None and len(stack) >= 2:
            cur['pts'].append(apply(ctm, stack[-2], stack[-1]))
            stack = []
            continue
        if op in (b'c', b'v', b'y') and cur is not None:
            if len(stack) >= 6:
                cur['ctrl'].append(apply(ctm, stack[-2], stack[-1]))
                cur['pts'].append(apply(ctm, stack[-2], stack[-1]))
            elif len(stack) >= 2:
                cur['pts'].append(apply(ctm, stack[-2], stack[-1]))
            stack = []
            continue
        if op == b'h' and cur is not None:
            cur['closed'] = True
            stack = []
            continue
        if op in (b'S', b's', b'f', b'F', b'f*', b'B', b'B*', b'b', b'b*', b'n'):
            if cur is not None and cur['pts']:
                cur['closed'] = cur['closed'] or op in (b's', b'b', b'b*', b'f', b'F', b'f*', b'B', b'B*')
                cur['stroke'] = op in (b'S', b's', b'B', b'B*', b'b', b'b*')
                cur['fill'] = op in (b'f', b'F', b'f*', b'B', b'B*', b'b', b'b*')
                cur['lw'] = line_width
                items.append(cur)
            cur = None
            stack = []
            continue
        stack = []
    if cur is not None and cur['pts']:
        items.append(cur)
    return items


def circle_of(it):
    """4 个曲线点的闭合路径按圆处理：用三点定圆取圆心半径"""
    pts = it['pts']
    if len(pts) != 4 or not it['closed']:
        return None
    (x1, y1), (x2, y2), (x3, y3) = pts[0], pts[1], pts[2]
    d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2))
    if abs(d) < 1e-9:
        return None
    ux = ((x1 * x1 + y1 * y1) * (y2 - y3) + (x2 * x2 + y2 * y2) * (y3 - y1) + (x3 * x3 + y3 * y3) * (y1 - y2)) / d
    uy = ((x1 * x1 + y1 * y1) * (x3 - x2) + (x2 * x2 + y2 * y2) * (x1 - x3) + (x3 * x3 + y3 * y3) * (x2 - x1)) / d
    r = math.hypot(x1 - ux, y1 - uy)
    return (ux, uy, r)


def main(path):
    data = open(path, 'rb').read()
    ss = streams(data)
    best = None
    for s in ss:
        its = parse(s)
        if its and (best is None or len(its) > len(best)):
            best = its
    if not best:
        print('没有找到路径')
        return
    print('子路径数:', len(best))
    circles = []
    others = []
    for it in best:
        c = circle_of(it)
        if c:
            circles.append((c, it))
        else:
            others.append(it)
    circles.sort(key=lambda t: -t[0][2])
    print('\n圆（半径 → 小）：')
    for (ux, uy, r), it in circles:
        print('  r=%-10.5f 圆心=(%10.5f, %10.5f)  lw=%-8s stroke=%-5s fill=%-5s'
              % (r, ux, uy, it.get('lw'), it.get('stroke'), it.get('fill')))
    if others:
        print('\n非圆路径:', len(others))
        for it in others[:6]:
            xs = [p[0] for p in it['pts']]
            ys = [p[1] for p in it['pts']]
            print('  点数%-3d 闭合%-5s bbox=(%.4f, %.4f)-(%.4f, %.4f) lw=%s'
                  % (len(it['pts']), it['closed'], min(xs), min(ys), max(xs), max(ys), it.get('lw')))
    return circles


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\yanzh\Desktop\更好的旋转测试区.ai")
