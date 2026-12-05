# -*- coding: utf-8 -*-
"""从 .ai（PDF 兼容）里抽出矢量子路径的包围盒与圆心，用来量旋转副本的落点误差。"""
import re, sys, zlib, math

def streams(data):
    out = []
    for m in re.finditer(rb'stream\r?\n', data):
        start = m.end()
        end = data.find(b'endstream', start)
        if end < 0: continue
        raw = data[start:end]
        for cand in (raw, raw.rstrip(b'\r\n')):
            try:
                out.append(zlib.decompress(cand)); break
            except Exception:
                pass
    return out

NUM = re.compile(rb'[-+]?\d*\.?\d+')
TOK = re.compile(rb'[-+]?\d*\.?\d+|[A-Za-z\'"*]+')

def subpaths(content):
    """返回每个子路径的点列表（锚点，不含控制点）与是否闭合"""
    paths, cur = [], None
    stack = []
    for m in TOK.finditer(content):
        t = m.group(0)
        if re.fullmatch(rb'[-+]?\d*\.?\d+', t):
            stack.append(float(t)); continue
        op = t
        if op == b'm' and len(stack) >= 2:
            if cur: paths.append(cur)
            cur = {'pts': [(stack[-2], stack[-1])], 'closed': False}
        elif op == b'l' and cur and len(stack) >= 2:
            cur['pts'].append((stack[-2], stack[-1]))
        elif op in (b'c', b'v', b'y') and cur:
            if len(stack) >= 2:
                pt = (stack[-2], stack[-1])          # 曲线终点 = 最后两个数
                cur['pts'].append(pt)
        elif op == b'h' and cur:
            cur['closed'] = True
        elif op in (b'S', b's', b'f', b'F', b'f*', b'B', b'B*', b'b', b'b*', b'n'):
            if cur:
                cur['closed'] = cur['closed'] or op in (b's', b'b', b'b*', b'f', b'F', b'f*', b'B', b'B*')
                paths.append(cur); cur = None
        stack = []
    if cur: paths.append(cur)
    return paths

def main(path):
    data = open(path, 'rb').read()
    ss = streams(data)
    print('decompressed streams:', len(ss), 'sizes:', [len(s) for s in ss][:6])
    best = None
    for s in ss:
        ps = subpaths(s)
        if ps and (best is None or len(ps) > len(best)):
            best = ps
    if not best:
        print('没有找到路径'); return
    print('子路径数:', len(best))
    items = []
    for p in best:
        xs = [q[0] for q in p['pts']]; ys = [q[1] for q in p['pts']]
        w, h = max(xs) - min(xs), max(ys) - min(ys)
        cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
        items.append({'n': len(p['pts']), 'closed': p['closed'], 'w': w, 'h': h,
                      'cx': cx, 'cy': cy, 'minx': min(xs), 'miny': min(ys)})
    items.sort(key=lambda d: -d['w'])
    for d in items[:12]:
        print("点数%-3d 闭合%-5s w=%.4f h=%.4f 中心=(%.4f, %.4f)  bbox=(%.3f,%.3f)"
              % (d['n'], d['closed'], d['w'], d['h'], d['cx'], d['cy'], d['minx'], d['miny']))
    return items

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\yanzh\Desktop\更好的旋转测试区.ai")
