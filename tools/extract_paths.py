#!/usr/bin/env python3
"""서울숲 산책로 추출기 (2판)

카카오맵 일반 지도 화면 캡처(같은 확대 레벨, 정원 숨김)에서 산책로를 골라
구간(P1, P2 ...)과 넓은 면(W1 ...)으로 나눠 산책로.json 으로 저장한다.
같은 캡처와 같은 설정이면 언제 돌려도 같은 결과가 나온다(무작위 요소 없음).
결과는 tools/check_paths.py 로 스스로 검사한다(끊김·구불거림·바탕 지도와 어긋남).

사용법
  python3 tools/extract_paths.py captures.json 산책로.json [--preview 미리보기.png]

captures.json 예시 (캡처 원본은 공개 저장소에 올리지 않는다)
  {"level": 2,
   "map_box": [52, 186, 1133, 800],          # 화면에서 지도 영역 (x0, y0, x1, y1)
   "center_px": [593, 493],                  # 지도 중심 픽셀
   "mask_boxes": [[1020,186,1136,440],[52,770,200,803]],   # 버튼·축척 막대 제외
   "shots": [{"file": "lv2_north.png", "lat": 37.545901, "lng": 127.039887}, ...]}

캡처 방법: 제설 지도 페이지를 1200x900 창에서 ?lv=2&c=위도,경도 로 열고
'정원 보이기'와 '산책로'를 끈 뒤 화면 전체를 찍는다. 레벨 1 = 0.25 m/px, 레벨 2 = 0.5 m/px.

2판에서 고친 점
  - 지도 글자·아이콘에 가려진 곳을 '가림'으로 따로 보고, 주변 색으로 메운다(글자 자국 톱니 제거).
  - 길 끝이 가림 너머 다른 길과 마주 보면 이어 준다(끊김 제거).
  - 경계를 1 m 정도 부드럽게 다듬는다(구불거림 제거).
"""
import json, math, argparse
from regularize import regularize_mask
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
from skimage import measure
from skimage.draw import line as draw_line
from shapely.geometry import Polygon, Point

CFG = {
    "lawn_rgb": [195, 218, 176],   # 잔디(바탕 초록)
    "path_rgb": [208, 226, 194],   # 공원 안 산책로(연한 초록)
    "grad_tol": 8,
    "plaza_rgb": [[197, 213, 184]], "plaza_tol": 6,   # 무대·광장 빗금 면 색(야외무대). 산책로로 보고 넓은 면으로 나눔
    # 바탕 지도엔 있지만 현장에서 없어진 길(위도, 경도 다각형). 이 안의 산책로 색은 잔디로 봄
    "drop_areas": [{"note": "GS건설 정원 북동쪽 옛 길 조각(js 12-31: 지금은 GS건설 정원)",
                    "poly": [[37.5446577, 127.0398413], [37.5446577, 127.039932], [37.5446234, 127.0400385], [37.5445495, 127.0399966],
                             [37.5444955, 127.0399841], [37.5444505, 127.0399592], [37.5444099, 127.0399433], [37.5444054, 127.0398413]]}],
    "net_min_m2": 2000,
    # 바탕 지도엔 잔디로 그려졌지만 현장에 있는 길(위도, 경도 다각형). 산책로로 더함
    "add_areas": [{"note": "스케이트파크 북서 모서리와 은행나무길 갈림목을 잇는 길(js 12-31)",
                   "poly": [[37.5453538, 127.0420599], [37.5453431, 127.0420287], [37.5452579, 127.0420750], [37.5452686, 127.0421063]]}],
    # 반듯한 직사각형 시설(넓은 면). 이 점이 든 넓은 면은 가는 돌기를 깎고 최소 직사각형으로 바꿈
    "rect_wides": [{"name": "스케이트파크", "at": [37.545036, 127.042336]}],
    # 다리(바탕 지도 회갈색 띠). 산책로로 넣되 따로 B번호·이름을 붙임. 이름은 가장 가까운 점으로 고름
    "bridge_rgb": [[198, 190, 181]], "bridge_tol": 8,
    "bridge_names": [{"name": "보행가교", "at": [37.544360, 127.037392]},
                     {"name": "중앙연못 다리", "at": [37.544720, 127.038450]}],            # 이보다 작고 다른 길과 잔디로 떨어진 산책로 색 덩어리는 '떨어진 포장면'(무대 뒤 공간 등)                 # 잔디~산책로 사이 색(경계 번짐)으로 볼 허용치
    "occ_max_m2": 700,             # 이보다 작은 '다른 색' 덩어리는 글자·아이콘 가림으로 봄
    "occ_max_span_m": 45,
    "occ_small_m2": 120,           # 이보다 작고 가늘면 진한 칸이 없어도 가림(흰 선·글자 테두리 등)
    "halo_m": 1.5, "halo_core_m": 1.25,  # 구조물 둘레 번짐: 1.5 m 안에서 폭 2.5 m 미만이면 뺌
    "straighten": True,            # 테두리를 직선·각진 모서리로 펴기(tools/regularize.py)
    "occ_line_w_m": 1.5,           # 진한 칸 없는 작은 덩어리는 폭이 이 이하일 때만 가림. 더 넓으면 파고라·화장실 같은 구조물
    "dark_sum": 450,               # R+G+B 가 이보다 작으면 '진한 칸'(글자 획·아이콘)
    "occ_dark_share": 0.03,        # 큰 덩어리는 진한 칸이 이만큼 섞여야 글자로 봄(흰 건물 제외)
    "hole_m2": 8,                  # 산책로 안의 이보다 작은 구멍은 메움(화단·나무 섬은 남김)
    "fill_r_m": [2.0, 4.0],         # 가림 메우기: 이 반경 안에서 산책로가 잔디보다 많으면 산책로
    "close_m": 1.0, "open_m": 0.5,
    "thin_m": 0.5,                 # 이 반경으로 열어서 사라지는(폭 약 1.25 m 미만) 산책로 색 조각은 흰 선 번짐으로 봄
    "min_area_m2": 150,
    "smooth_m": 1.0,               # 경계 다듬기(가우시안 시그마)
    "bridge_m": 28,                # 끊긴 길 끝을 이을 최대 거리
    "bridge_dir_m": 6,             # 길 끝 방향을 잴 길이
    "spur_m": 8, "min_seg_m": 20, "simplify_m": 0.35,
    "wide_m": 6, "min_wide_m2": 300,
    "lat0": 37.545, "lng0": 127.04, "m_per_deg_lat": 111000.0, "m_per_deg_lng": 88200.0,
}

def res_of(level): return 0.25 * 2 ** (level - 1)

def grid_of(cap):
    lv = cap["level"]; R = res_of(lv); C = CFG
    x0, y0, x1, y1 = cap["map_box"]
    pts = [((s["lng"] - C["lng0"]) * C["m_per_deg_lng"], (s["lat"] - C["lat0"]) * C["m_per_deg_lat"]) for s in cap["shots"]]
    hw = (x1 - x0) * R / 2 + 5; hh = (y1 - y0) * R / 2 + 5
    X0 = min(p[0] for p in pts) - hw; X1 = max(p[0] for p in pts) + hw
    Y0 = min(p[1] for p in pts) - hh; Y1 = max(p[1] for p in pts) + hh
    W = int(math.ceil((X1 - X0) / R)); H = int(math.ceil((Y1 - Y0) / R))
    return pts, (X0, Y1, R), (H, W)

def mosaic(cap, base):
    """캡처들을 한 장의 미터 격자로 붙인다. 반환: RGB 격자, 아는 칸."""
    pts, geo, (H, W) = grid_of(cap); X0, Y1, R = geo
    x0, y0, x1, y1 = cap["map_box"]; cx, cy = cap["center_px"]
    rgb = np.zeros((H, W, 3), np.int16); known = np.zeros((H, W), bool)
    for s, (mx, my) in zip(cap["shots"], pts):
        a = np.asarray(Image.open(base + s["file"]).convert("RGB")).astype(np.int16)
        ok = np.zeros(a.shape[:2], bool); ok[y0:y1, x0:x1] = True
        for bx0, by0, bx1, by1 in cap.get("mask_boxes", []): ok[by0:by1, bx0:bx1] = False
        ys, xs = np.nonzero(ok)
        gc = np.floor((mx + (xs - cx) * R - X0) / R + 0.5).astype(int)
        gr = np.floor((Y1 - (my - (ys - cy) * R)) / R + 0.5).astype(int)
        inb = (gc >= 0) & (gc < W) & (gr >= 0) & (gr < H)
        ys, xs, gc, gr = ys[inb], xs[inb], gc[inb], gr[inb]
        new = ~known[gr, gc]                     # 먼저 찍은 캡처를 우선
        rgb[gr[new], gc[new]] = a[ys[new], xs[new]]; known[gr[new], gc[new]] = True
    return rgb, known, geo

def classify(rgb, known, R):
    """칸마다 산책로/잔디/가림/그 밖 으로 나눈다."""
    C = CFG; L = np.array(C["lawn_rgb"], float); P = np.array(C["path_rgb"], float)
    v = P - L; t = ((rgb - L) @ v) / (v @ v)
    tc = np.clip(t, 0, 1); proj = L + tc[..., None] * v
    on_grad = (np.abs(rgb - proj).sum(-1) <= C["grad_tol"]) & (t > -0.3) & (t < 1.3) & known
    path = on_grad & (t >= 0.5); lawn = on_grad & (t < 0.5)
    plaza = np.zeros_like(path)
    for pc in C["plaza_rgb"]: plaza |= np.abs(rgb - np.array(pc)).sum(-1) <= C["plaza_tol"]
    plaza &= known & ~on_grad
    for bc in C["bridge_rgb"]: plaza |= (np.abs(rgb - np.array(bc)).sum(-1) <= C["bridge_tol"]) & known & ~on_grad
    path = path | plaza; on_grad = on_grad | plaza
    other = known & ~on_grad
    lab, n = ndi.label(other, structure=np.ones((3, 3)))
    occ = np.zeros_like(other)
    if n:
        objs = ndi.find_objects(lab); area = ndi.sum(other, lab, range(1, n + 1)) * R * R
        near_park = ndi.binary_dilation(on_grad, iterations=2)
        touch = ndi.maximum(near_park, lab, range(1, n + 1))
        dark = rgb.sum(-1) < C["dark_sum"]
        dark_share = ndi.sum(dark & other, lab, range(1, n + 1)) / np.maximum(ndi.sum(other, lab, range(1, n + 1)), 1)
        width = ndi.maximum(ndi.distance_transform_edt(other), lab, range(1, n + 1)) * 2 * R
        ok = np.zeros(n + 1, bool)
        for i, sl in enumerate(objs, 1):
            span = max(sl[0].stop - sl[0].start, sl[1].stop - sl[1].start) * R
            # 글자·아이콘엔 진한 칸이 섞임. 진한 칸 없는 흰 덩어리는 가는 선일 때만 가림이고, 넓으면 구조물(파고라 등)이라 메우지 않음
            textlike = dark_share[i - 1] >= C["occ_dark_share"] or (area[i - 1] <= C["occ_small_m2"] and width[i - 1] <= C["occ_line_w_m"])
            ok[i] = area[i - 1] <= C["occ_max_m2"] and span <= C["occ_max_span_m"] and touch[i - 1] and textlike
        occ = ok[lab]
    return path, lawn, occ

def disk(r):
    yy, xx = np.mgrid[-r:r + 1, -r:r + 1]; return (xx * xx + yy * yy <= r * r).astype(float)

def fill_occluded(path, lawn, occ, R):
    """가림 칸을 주변에서 더 많은 쪽(산책로/잔디)으로 메운다."""
    path = path.copy(); lawn = lawn.copy(); todo = occ.copy()
    for rm in CFG["fill_r_m"]:
        for _ in range(3):
            if not todo.any(): break
            k = disk(max(1, round(rm / R)))
            pc = ndi.convolve(path.astype(float), k, mode="constant")
            lc = ndi.convolve(lawn.astype(float), k, mode="constant")
            dec = todo & ((pc + lc) > 0)
            become = dec & (pc > lc)
            path |= become; lawn |= dec & ~become; todo &= ~dec
    if todo.any():   # 남은 큰 글자 속은 가장 가까운 바탕 칸을 따름(경계가 글자 밑으로 곧게 이어짐)
        _, idx = ndi.distance_transform_edt(~(path | lawn), return_indices=True)
        path = path | (todo & path[idx[0], idx[1]])
    return path

def clean(m, R):
    C = CFG
    m = ndi.binary_closing(m, iterations=max(1, round(C["close_m"] / R)))
    m = ndi.binary_opening(m, iterations=max(1, round(C["open_m"] / R)))
    return drop_small(m, R)

def drop_small(m, R):
    lab, n = ndi.label(m)
    if n:
        sizes = ndi.sum(m, lab, range(1, n + 1)) * R * R
        keep = np.zeros(n + 1, bool); keep[1:] = sizes >= CFG["min_area_m2"]
        m = keep[lab]
    return m

def fill_small_holes(m, R):
    holes = ndi.binary_fill_holes(m) & ~m
    hl, hn = ndi.label(holes)
    if hn:
        hs = ndi.sum(holes, hl, range(1, hn + 1)) * R * R
        small = np.zeros(hn + 1, bool); small[1:] = hs < CFG["hole_m2"]; m = m | small[hl]
    return m

def smooth(m, R):
    return ndi.gaussian_filter(m.astype(float), CFG["smooth_m"] / R) >= 0.5

K8 = np.array([[1, 1, 1], [1, 0, 1], [1, 1, 1]])

def endpoints(sk):
    nb = ndi.convolve(sk.astype(int), K8, mode="constant") * sk
    return np.argwhere(sk & (nb == 1))

def end_dir(sk, p, n):
    """길 끝 p 에서 뼈대를 따라 n칸 거슬러 올라가, 바깥으로 향하는 단위 방향."""
    seen = {tuple(p)}; cur = tuple(p); H, W = sk.shape
    for _ in range(n):
        nxt = None
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                q = (cur[0] + dy, cur[1] + dx)
                if q != cur and 0 <= q[0] < H and 0 <= q[1] < W and sk[q] and q not in seen: nxt = q; break
            if nxt: break
        if not nxt: break
        seen.add(nxt); cur = nxt
    d = np.array(p, float) - np.array(cur, float); L = np.hypot(*d)
    return d / L if L > 0 else None

def bridge(m, occ, lawn, known, R):
    """가림 때문에 끊긴 길 끝을 잇는다. 반환: 새 마스크, 이은 개수.
    1) 서로 마주 보는 두 길 끝(방향이 반대, 28 m 이내)을 먼저 잇고
    2) 남은 끝은 거의 곧게(±20°) 나아가 다른 길 몸통에 닿을 때만 잇는다.
    어느 쪽이든 사이 칸 대부분이 글자·아이콘 가림이어야 하고, 잔디를 가로지르면 잇지 않는다."""
    C = CFG; sk = prune(skeletonize(m), R)
    halfw = ndi.distance_transform_edt(m)
    H, W = m.shape; nmax = round(C["bridge_m"] / R); out = m.copy(); made = 0
    occ_near = ndi.binary_dilation(occ, iterations=round(3 / R))   # 글자 줄 사이 틈까지 가림으로 봄
    ends = []
    for p in endpoints(sk):
        d = end_dir(sk, p, round(C["bridge_dir_m"] / R))
        if d is not None: ends.append((int(p[0]), int(p[1]), d))
    def gap_ok(y, x, yy, xx):
        rr, cc = draw_line(y, x, yy, xx); gap = ~m[rr, cc]
        if gap.sum() == 0: return None
        g_lawn = (lawn[rr, cc] & ~occ_near[rr, cc])[gap].mean()
        if occ_near[rr, cc][gap].mean() < 0.5 or g_lawn > 0.3: return None
        return rr, cc
    def stamp(y, x, yy, xx, rr, cc, w):
        y0, y1 = max(0, min(y, yy) - w - 1), min(H, max(y, yy) + w + 2)
        x0, x1 = max(0, min(x, xx) - w - 1), min(W, max(x, xx) + w + 2)
        ln = np.zeros((y1 - y0, x1 - x0), bool); ln[rr - y0, cc - x0] = True
        out[y0:y1, x0:x1] |= ndi.binary_dilation(ln, structure=disk(w).astype(bool))
    used = set()
    pairs = []
    for i, (y, x, d) in enumerate(ends):
        for j, (yy, xx, e) in enumerate(ends[i + 1:], i + 1):
            dist = math.hypot(yy - y, xx - x)
            if dist == 0 or dist > nmax: continue
            u = np.array([yy - y, xx - x]) / dist
            if d @ u > 0.5 and e @ (-u) > 0.5: pairs.append((dist, i, j))
    for dist, i, j in sorted(pairs):
        if i in used or j in used: continue
        y, x, _ = ends[i]; yy, xx, _ = ends[j]
        g = gap_ok(y, x, yy, xx)
        if not g: continue
        w = max(2, int(round(min(halfw[y, x], halfw[yy, xx]))))
        stamp(y, x, yy, xx, g[0], g[1], w); used |= {i, j}; made += 1
    for i, (y, x, d) in enumerate(ends):
        if i in used: continue
        best = None
        for ang in (0, -10, 10, -20, 20):
            ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
            dv = (d[0] * ca - d[1] * sa, d[0] * sa + d[1] * ca)
            left = False; hit = None
            for k in range(1, nmax + 1):
                yy = int(round(y + dv[0] * k)); xx = int(round(x + dv[1] * k))
                if not (0 <= yy < H and 0 <= xx < W) or not known[yy, xx]: break
                if not m[yy, xx]: left = True; continue
                if left: hit = (yy, xx, k); break
            if not hit: continue
            g = gap_ok(y, x, hit[0], hit[1])
            if g and (best is None or hit[2] < best[2]): best = (hit[0], hit[1], hit[2], g)
        if best is None: continue
        yy, xx, k, g = best
        stamp(y, x, yy, xx, g[0], g[1], max(2, int(round(halfw[y, x])))); made += 1
    return out, made

def branches(sk):
    nb = ndi.convolve(sk.astype(int), K8, mode="constant") * sk
    junc = sk & (nb >= 3)
    jd = ndi.binary_dilation(junc, structure=np.ones((3, 3)))
    br = sk & ~jd
    lab, n = ndi.label(br, structure=np.ones((3, 3)))
    ends = sk & (nb == 1)
    return lab, n, ends, jd

def prune(sk, R):
    for _ in range(3):
        lab, n, ends, jd = branches(sk)
        if not n: break
        size = ndi.sum(np.ones_like(lab), lab, range(1, n + 1))
        has_end = ndi.maximum(ends, lab, range(1, n + 1))
        drop = np.zeros(n + 1, bool); drop[1:] = (size * R < CFG["spur_m"]) & (has_end > 0)
        if not drop.any(): break
        sk = sk & ~drop[lab]
        sk = skeletonize(sk)
    return sk

def segments(m, R):
    sk = prune(skeletonize(m), R)
    lab, n, ends, jd = branches(sk)
    size = ndi.sum(np.ones_like(lab), lab, range(1, n + 1)) if n else []
    keep = [i + 1 for i in range(n) if size[i] * R >= CFG["min_seg_m"]]
    seeds = np.zeros_like(lab)
    for k, i in enumerate(keep, 1): seeds[lab == i] = k
    if not keep: return seeds, 0
    _, idx = ndi.distance_transform_edt(seeds == 0, return_indices=True)
    near = seeds[idx[0], idx[1]]
    lab2 = np.where(m, near, 0)
    return merge_islands(lab2, len(keep)), len(keep)

def merge_islands(lab2, n):
    """한 구간이 여러 조각이면 큰 조각만 남기고, 작은 조각은 가장 많이 맞닿은 이웃 구간에 붙인다."""
    for _ in range(4):
        changed = False
        for k in range(1, n + 1):
            pk = lab2 == k
            if not pk.any(): continue
            cl, cn = ndi.label(pk)   # 대각선으로만 닿으면 다른 조각
            if cn < 2: continue
            sizes = ndi.sum(pk, cl, range(1, cn + 1)); big = int(np.argmax(sizes)) + 1
            for j in range(1, cn + 1):
                if j == big: continue
                piece = cl == j; ring = ndi.binary_dilation(piece) & ~piece
                nb = lab2[ring]; nb = nb[(nb > 0) & (nb != k)]
                if nb.size: lab2[piece] = np.bincount(nb).argmax(); changed = True
        if not changed: break
    return lab2

def polys(mask, geo):
    X0, Y1, R = geo
    pm = np.pad(mask, 1).astype(float)
    outs = []
    for c in measure.find_contours(pm, 0.5):
        if len(c) < 4: continue
        p = Polygon([(X0 + (q[1] - 1) * R, Y1 - (q[0] - 1) * R) for q in c]).buffer(0)
        if p.area > 0: outs.append(p)
    g = None
    for p in sorted(outs, key=lambda q: -q.area):
        g = p if g is None else g.symmetric_difference(p)
    return g

def robust_rect(g, keep=0.6, step=0.25):
    """반듯한 시설용: 최소 직사각형 방향으로 돌린 뒤, 단면 길이가 가장 긴 단면의 keep배 이상인 범위만 남겨 직사각형으로.
    옆에 붙은 길·돌기·모서리 자투리는 단면이 짧아 잘려 나간다."""
    from shapely import affinity
    from shapely.geometry import LineString, box
    r = g.minimum_rotated_rectangle; cs = list(r.exterior.coords)
    ang = math.degrees(math.atan2(cs[1][1] - cs[0][1], cs[1][0] - cs[0][0]))
    c = g.centroid; h = affinity.rotate(g, -ang, origin=c)
    x0, y0, x1, y1 = h.bounds
    def span(lo, hi, vertical):
        vals = []
        t = lo
        while t <= hi:
            ln = LineString([(t, y0 - 1), (t, y1 + 1)]) if vertical else LineString([(x0 - 1, t), (x1 + 1, t)])
            vals.append((t, h.intersection(ln).length)); t += step
        mx = max(v for _, v in vals); ok = [t for t, v in vals if v >= keep * mx]
        return min(ok), max(ok)
    a0, a1 = span(x0, x1, True); b0, b1 = span(y0, y1, False)
    return affinity.rotate(box(a0, b0, a1, b1), ang, origin=c)

def xy_of(ll):
    C = CFG; return ((ll[1] - C["lng0"]) * C["m_per_deg_lng"], (ll[0] - C["lat0"]) * C["m_per_deg_lat"])

def to_ll(x, y):
    C = CFG
    return [round(C["lat0"] + y / C["m_per_deg_lat"], 7), round(C["lng0"] + x / C["m_per_deg_lng"], 7)]

def rings_of(g):
    parts = g.geoms if g.geom_type == "MultiPolygon" else [g]
    big = [p for p in parts if p.area >= 2]   # 다리 자르기·단순화로 생긴 2㎡ 미만 부스러기는 버림
    parts = big or parts
    rings = []
    for p in parts:
        rings.append([to_ll(x, y) for x, y in list(p.exterior.coords)[:-1]])
        for h in p.interiors: rings.append([to_ll(x, y) for x, y in list(h.coords)[:-1]])
    return rings

def build(cap, base):
    """캡처 → (최종 산책로 마스크, 넓은 면, 구간 라벨, 중간 산물)"""
    rgb, known, geo = mosaic(cap, base); R = geo[2]
    raw_path, lawn, occ = classify(rgb, known, R)
    # 흰 선(구장 테두리·주차선 등)의 번진 가장자리는 산책로 색과 같아 보인다. 가는 조각은 길에서 뺀다.
    for da in CFG["drop_areas"]:
        dm = poly_mask(da["poly"], known.shape, geo)
        lawn = lawn | (raw_path & dm); raw_path = raw_path & ~dm; occ = occ & ~dm
    for aa in CFG["add_areas"]:
        am = poly_mask(aa["poly"], known.shape, geo)
        raw_path = raw_path | am; lawn = lawn & ~am
    lawn_true = lawn & ~ndi.binary_dilation(occ, iterations=round(3 / R))   # 바탕 지도에서 확실한 잔디(글자·아이콘 3 m 안 제외)
    thin = raw_path & ~ndi.binary_opening(raw_path, iterations=max(1, round(CFG["thin_m"] / R)))
    raw_path = raw_path & ~thin; lawn = lawn | thin
    # 파고라·화장실 같은 작은 구조물 둘레의 산책로 색 테두리(번짐)는 길이 아니다: 구조물 1.5 m 안의 폭 2.5 m 미만 부분은 뺀다
    other = known & ~raw_path & ~lawn & ~occ
    ol, on = ndi.label(other, structure=np.ones((3, 3)))
    if on:
        osz = ndi.sum(other, ol, range(1, on + 1)) * R * R
        small = np.zeros(on + 1, bool); small[1:] = osz <= CFG["occ_max_m2"]
        struct = small[ol]
        near_s = ndi.binary_dilation(struct, iterations=round(CFG["halo_m"] / R))
        core = ndi.binary_opening(raw_path, structure=disk(round(CFG["halo_core_m"] / R)).astype(bool))
        halo = raw_path & near_s & ~core
        raw_path = raw_path & ~halo; lawn = lawn | halo
    filled = fill_occluded(raw_path, lawn, occ, R)
    m = clean(filled, R)
    m, nbridge = bridge(m, occ, lawn, known, R)
    m = smooth(m, R)
    # 다듬기·메우기는 좁은 잔디 띠(1 m 안팎)를 메워 떨어진 면을 길에 붙인다. 바탕 지도에서 확실한 잔디 칸은 다시 뺀다
    m = drop_small(m & ~lawn_true, R)
    m = fill_small_holes(m, R)
    if CFG["straighten"]:
        m = drop_small(regularize_mask(m, geo)[0], R)
    # 다른 길과 잔디로 떨어진 작은 산책로 색 덩어리는 산책로가 아니라 '떨어진 포장면'(무대 뒤 운영 공간 등)
    edge_zone = ~ndi.binary_erosion(np.pad(known, 1), iterations=round(3 / R) + 1)[1:-1, 1:-1]
    cl, cn = ndi.label(m); pave = np.zeros_like(m)
    if cn:
        csz = ndi.sum(m, cl, range(1, cn + 1)) * R * R; at_edge = ndi.maximum(edge_zone, cl, range(1, cn + 1))
        sep = np.zeros(cn + 1, bool); sep[1:] = (csz < CFG["net_min_m2"]) & ~at_edge.astype(bool)
        pave = sep[cl]; m = m & ~pave
    # 다리: 회갈색 띠 칸(0.5 m 키움)을 산책로 면에서 떼어 따로 둔다
    brg = np.zeros_like(m)
    for bc in CFG["bridge_rgb"]: brg |= (np.abs(rgb - np.array(bc)).sum(-1) <= CFG["bridge_tol"]) & known
    brg = ndi.binary_closing(brg, iterations=round(1 / R))
    brg = ndi.binary_dilation(brg, iterations=round(0.5 / R)) & m
    brg = drop_small(brg, R) if brg.any() else brg
    m = m & ~brg
    wide = ndi.binary_opening(m, structure=disk(round(CFG["wide_m"] / R)).astype(bool))
    wl, wn = ndi.label(wide)
    if wn:
        ws = ndi.sum(wide, wl, range(1, wn + 1)) * R * R
        keepw = np.zeros(wn + 1, bool); keepw[1:] = ws >= CFG["min_wide_m2"]; wide = keepw[wl]
    # 원 굴리기(열림)로 찾은 넓은 면의 속을 같은 반경만큼 다시 키워 모서리를 되살린다
    # 산책로 면 안에서만 키우므로(잔디를 건너지 않음) 옆을 나란히 지나는 길은 먹지 않는다
    wide = ndi.binary_dilation(wide, iterations=round(0.5 * CFG["wide_m"] / R), mask=m)   # 모서리는 반경의 0.41배만큼 깎이므로 0.5배면 충분
    wide = smooth(wide, R) & m
    m_path = drop_small(m & ~wide, R)
    seg, n = segments(m_path, R)
    # 넓은 면과 구간 어디에도 안 든 자투리는 버리지 않고 가장 가까운 쪽에 붙인다
    wl0, wn0 = ndi.label(wide)
    lab_all = np.where(seg > 0, seg, 0) + np.where(wl0 > 0, wl0 + n, 0)
    rest = m & (lab_all == 0)
    if rest.any() and (lab_all > 0).any():
        _, idx = ndi.distance_transform_edt(lab_all == 0, return_indices=True)
        near = lab_all[idx[0], idx[1]]
        seg = np.where(rest & (near <= n), near, seg)
        wide = wide | (rest & (near > n))
    plaza = classify_plaza(rgb, known)
    return dict(rgb=rgb, known=known, geo=geo, raw_path=raw_path, lawn=lawn, occ=occ,
                m=m | brg, wide=wide, seg=seg, n=n, nbridge=nbridge, pave=pave, plaza=plaza, brg=brg)

def poly_mask(poly_ll, shape, geo):
    from skimage.draw import polygon as fillpoly
    X0, Y1, R = geo; C = CFG
    xs = [((q[1] - C["lng0"]) * C["m_per_deg_lng"] - X0) / R for q in poly_ll]
    ys = [(Y1 - (q[0] - C["lat0"]) * C["m_per_deg_lat"]) / R for q in poly_ll]
    m = np.zeros(shape, bool); rr, cc = fillpoly(ys, xs, shape=shape); m[rr, cc] = True
    return m

def classify_plaza(rgb, known):
    pl = np.zeros(known.shape, bool)
    for pc in CFG["plaza_rgb"]: pl |= np.abs(rgb - np.array(pc)).sum(-1) <= CFG["plaza_tol"]
    return pl & known

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("captures"); ap.add_argument("out"); ap.add_argument("--preview")
    a = ap.parse_args()
    cap = json.load(open(a.captures, encoding="utf-8"))
    base = a.captures.rsplit("/", 1)[0] + "/" if "/" in a.captures else ""
    B = build(cap, base); geo = B["geo"]; R = geo[2]; seg = B["seg"]; n = B["n"]
    halfw = ndi.distance_transform_edt(B["m"]) * R
    items = []
    for k in range(1, n + 1):
        sm = seg == k
        g = polys(sm, geo)
        if g is None or g.is_empty: continue
        g = g.simplify(CFG["simplify_m"], preserve_topology=True)
        if g.area < 4: continue
        ys, xs = np.nonzero(sm)
        sk = skeletonize(sm); w = float(np.median(halfw[sk]) * 2) if sk.any() else 0
        lab_pt = g.representative_point()
        items.append({"cx": geo[0] + xs.mean() * R, "cy": geo[1] - ys.mean() * R, "kind": "산책로",
                      "width_m": round(w, 1), "area_m2": round(g.area), "label": to_ll(lab_pt.x, lab_pt.y), "rings": rings_of(g)})
    wides = []
    wl, wn = ndi.label(B["wide"])
    for k in range(1, wn + 1):
        g = polys(wl == k, geo)
        if g is None or g.is_empty: continue
        g = g.simplify(CFG["simplify_m"], preserve_topology=True)
        if g.area < 20: continue   # 자투리 붙이기에서 남은 아주 작은 조각
        rname = None
        for rw in CFG["rect_wides"]:
            if g.buffer(1).contains(Point(*xy_of(rw["at"]))):
                g = robust_rect(g); rname = rw["name"]
        lab_pt = g.representative_point(); c = g.centroid
        wk = wl == k; it = {"cx": c.x, "cy": c.y, "kind": "넓은 면", "area_m2": round(g.area), "label": to_ll(lab_pt.x, lab_pt.y), "rings": rings_of(g)}
        if rname: it["name"] = rname
        if (B["plaza"] & wk).sum() * R * R >= 100: it["surface"] = "무대"
        wides.append(it)
    paves = []
    pl, pn = ndi.label(B["pave"])
    for k in range(1, pn + 1):
        g = polys(pl == k, geo)
        if g is None or g.is_empty: continue
        g = g.simplify(CFG["simplify_m"], preserve_topology=True)
        lab_pt = g.representative_point(); c = g.centroid
        paves.append({"cx": c.x, "cy": c.y, "kind": "떨어진 포장면", "area_m2": round(g.area), "label": to_ll(lab_pt.x, lab_pt.y), "rings": rings_of(g)})
    brs = []
    bl, bn = ndi.label(B["brg"])
    for k in range(1, bn + 1):
        g = polys(bl == k, geo)
        if g is None or g.is_empty: continue
        g = g.simplify(CFG["simplify_m"], preserve_topology=True)
        lab_pt = g.representative_point(); c = g.centroid
        nm = min(CFG["bridge_names"], key=lambda b: g.distance(Point(*xy_of(b["at"])))) if CFG["bridge_names"] else None
        brs.append({"cx": c.x, "cy": c.y, "kind": "다리", "name": nm["name"] if nm else "다리", "area_m2": round(g.area),
                    "label": to_ll(lab_pt.x, lab_pt.y), "rings": rings_of(g)})
    for lst, pre in ((items, "P"), (wides, "W"), (paves, "S"), (brs, "B")):
        lst.sort(key=lambda s: (-math.floor(s["cy"] / 40), s["cx"]))   # 북쪽 띠(40 m)부터, 띠 안에서는 서쪽부터
        for i, s in enumerate(lst, 1):
            s["id"] = "%s%d" % (pre, i); del s["cx"]; del s["cy"]
    out = {"note": "카카오맵 일반 지도 화면 색으로 자동 추출한 산책로 면(2판). tools/extract_paths.py로 다시 만들고 tools/check_paths.py로 검사함.",
           "params": CFG, "level": cap["level"], "count": len(items), "bridges": B["nbridge"], "segments": items + wides + paves + brs}
    json.dump(out, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("segments", len(items), "bridges_named", [(b["name"], b["area_m2"]) for b in brs], "wide", len(wides), "separate", len(paves), [s["area_m2"] for s in paves], "bridges", B["nbridge"], "total area m2", sum(s["area_m2"] for s in items))
    if a.preview:
        rgb = np.zeros(B["m"].shape + (3,), np.uint8); rgb[B["known"]] = (235, 235, 235); rgb[B["m"]] = (120, 170, 90)
        rng = np.random.RandomState(1); cols = rng.randint(60, 230, (n + 1, 3)); cols[0] = 0
        rgb[seg > 0] = cols[seg[seg > 0]]; rgb[B["wide"]] = (250, 200, 120); rgb[B["occ"] & ~B["m"]] = (200, 60, 60)
        Image.fromarray(rgb).save(a.preview)

if __name__ == "__main__":
    main()
