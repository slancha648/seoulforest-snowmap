#!/usr/bin/env python3
"""서울숲 산책로 추출기

카카오맵 일반 지도 화면 캡처(같은 확대 레벨, 정원 숨김)에서 산책로 색을 골라
산책로 면을 만들고, 구간(P1, P2 ...)으로 나눠 산책로.json 으로 저장한다.
같은 캡처와 같은 설정이면 언제 돌려도 같은 결과가 나온다(무작위 요소 없음).

사용법
  python3 tools/extract_paths.py captures.json 산책로.json [--preview 미리보기.png]

captures.json 예시 (캡처 원본은 공개 저장소에 올리지 않는다)
  {"level": 2,
   "map_box": [52, 186, 1133, 800],          # 화면에서 지도 영역 (x0, y0, x1, y1)
   "center_px": [593, 493],                  # 지도 중심 픽셀
   "mask_boxes": [[1020,186,1136,440],[52,770,200,803]],   # 버튼·축척 막대 제외
   "shots": [{"file": "lv2_north.png", "lat": 37.545901, "lng": 127.039887}, ...]}

캡처 방법: 제설 지도 페이지를 1200x900 창에서 ?lv=2&c=위도,경도 로 열고
'정원 보이기'를 끈 뒤 화면 전체를 찍는다. 레벨 1 = 0.25 m/px, 레벨 2 = 0.5 m/px.
"""
import json, math, sys, argparse
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
from skimage import measure
from shapely.geometry import Polygon
from shapely.ops import unary_union

CFG = {
    "path_rgb": [208, 226, 194],   # 카카오 일반 지도의 공원 안 산책로(연한 초록)
    "tol": 10,                     # 색 차이 허용 (R,G,B 차이 합)
    "close_m": 1.5,                # 글자·아이콘 구멍 메우기
    "open_m": 0.5,                 # 가는 잡티 지우기
    "min_area_m2": 150,            # 이보다 작은 조각은 버림
    "spur_m": 8,                   # 끝이 막힌 짧은 가지(글자 자국 등) 지우기
    "min_seg_m": 20,               # 이보다 짧은 구간은 이웃 구간에 합침
    "simplify_m": 0.4,
    "wide_m": 6,                   # 반지름 6 m 원이 들어가는 넓은 면(광장·운동장)은 길과 따로 묶음
    "min_wide_m2": 300,
    "lat0": 37.545, "lng0": 127.04, "m_per_deg_lat": 111000.0, "m_per_deg_lng": 88200.0,
}

def res_of(level): return 0.25 * 2 ** (level - 1)

def build_mask(cap, base):
    lv = cap["level"]; R = res_of(lv); C = CFG
    x0, y0, x1, y1 = cap["map_box"]; cx, cy = cap["center_px"]
    pts = []
    for s in cap["shots"]:
        mx = (s["lng"] - C["lng0"]) * C["m_per_deg_lng"]; my = (s["lat"] - C["lat0"]) * C["m_per_deg_lat"]
        pts.append((mx, my))
    hw = (x1 - x0) * R / 2 + 5; hh = (y1 - y0) * R / 2 + 5
    X0 = min(p[0] for p in pts) - hw; X1 = max(p[0] for p in pts) + hw
    Y0 = min(p[1] for p in pts) - hh; Y1 = max(p[1] for p in pts) + hh
    W = int(math.ceil((X1 - X0) / R)); H = int(math.ceil((Y1 - Y0) / R))
    path = np.zeros((H, W), bool); known = np.zeros((H, W), bool)
    for s, (mx, my) in zip(cap["shots"], pts):
        a = np.asarray(Image.open(base + s["file"]).convert("RGB")).astype(int)
        ok = np.zeros(a.shape[:2], bool); ok[y0:y1, x0:x1] = True
        for bx0, by0, bx1, by1 in cap.get("mask_boxes", []): ok[by0:by1, bx0:bx1] = False
        ys, xs = np.nonzero(ok)
        gx = (mx + (xs - cx) * R - X0) / R; gy = (Y1 - (my - (ys - cy) * R)) / R
        gc = np.floor(gx + 0.5).astype(int); gr = np.floor(gy + 0.5).astype(int)
        inb = (gc >= 0) & (gc < W) & (gr >= 0) & (gr < H)
        ys, xs, gc, gr = ys[inb], xs[inb], gc[inb], gr[inb]
        new = ~known[gr, gc]                     # 먼저 찍은 캡처를 우선
        d = np.abs(a[ys, xs] - np.array(C["path_rgb"])).sum(-1)
        path[gr[new], gc[new]] = d[new] <= C["tol"]; known[gr[new], gc[new]] = True
    return path, known, (X0, Y1, R)

def clean(path, R):
    C = CFG
    m = ndi.binary_closing(path, iterations=max(1, round(C["close_m"] / R)))
    m = ndi.binary_opening(m, iterations=max(1, round(C["open_m"] / R)))
    lab, n = ndi.label(m)
    if n:
        sizes = ndi.sum(m, lab, range(1, n + 1)) * R * R
        keep = np.zeros(n + 1, bool); keep[1:] = sizes >= C["min_area_m2"]
        m = keep[lab]
    return m

K8 = np.array([[1, 1, 1], [1, 0, 1], [1, 1, 1]])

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
    return np.where(m, near, 0), len(keep)

def polys(mask, geo):
    X0, Y1, R = geo
    pm = np.pad(mask, 1).astype(float)
    outs = []
    for c in measure.find_contours(pm, 0.5):
        if len(c) < 4: continue
        p = Polygon([(X0 + (q[1] - 1) * R, Y1 - (q[0] - 1) * R) for q in c]).buffer(0)
        if p.area > 0: outs.append(p)
    # 바깥 경계와 구멍을 짝수-홀수 규칙으로 합성
    g = None
    for p in sorted(outs, key=lambda q: -q.area):
        g = p if g is None else g.symmetric_difference(p)
    return g

def to_ll(x, y):
    C = CFG
    return [round(C["lat0"] + y / C["m_per_deg_lat"], 7), round(C["lng0"] + x / C["m_per_deg_lng"], 7)]

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("captures"); ap.add_argument("out"); ap.add_argument("--preview")
    a = ap.parse_args()
    cap = json.load(open(a.captures, encoding="utf-8"))
    base = a.captures.rsplit("/", 1)[0] + "/" if "/" in a.captures else ""
    path, known, geo = build_mask(cap, base)
    R = geo[2]
    m = clean(path, R)
    r = round(CFG["wide_m"] / R); yy, xx = np.mgrid[-r:r + 1, -r:r + 1]; disk = xx * xx + yy * yy <= r * r
    wide = ndi.binary_opening(m, structure=disk)
    wl, wn = ndi.label(wide)
    if wn:
        ws = ndi.sum(wide, wl, range(1, wn + 1)) * R * R
        keepw = np.zeros(wn + 1, bool); keepw[1:] = ws >= CFG["min_wide_m2"]; wide = keepw[wl]
    m_path = clean(m & ~ndi.binary_dilation(wide, iterations=2), R)
    seg, n = segments(m_path, R)
    wl, wn = ndi.label(wide)
    halfw = ndi.distance_transform_edt(m) * R
    items = []
    for k in range(1, n + 1):
        sm = seg == k
        g = polys(sm, geo)
        if g is None or g.is_empty: continue
        g = g.simplify(CFG["simplify_m"], preserve_topology=True)
        if g.area < 4: continue
        ys, xs = np.nonzero(sm)
        cx, cy = geo[0] + xs.mean() * R, geo[1] - ys.mean() * R
        sk = skeletonize(sm); w = float(np.median(halfw[sk]) * 2) if sk.any() else 0
        parts = g.geoms if g.geom_type == "MultiPolygon" else [g]
        rings = []
        for p in parts:
            rings.append([to_ll(x, y) for x, y in list(p.exterior.coords)[:-1]])
            for h in p.interiors: rings.append([to_ll(x, y) for x, y in list(h.coords)[:-1]])
        lab_pt = g.representative_point()
        items.append({"cx": cx, "cy": cy, "kind": "산책로", "width_m": round(w, 1), "area_m2": round(g.area),
                      "label": to_ll(lab_pt.x, lab_pt.y), "rings": rings})
    wides = []
    for k in range(1, wn + 1):
        g = polys(wl == k, geo)
        if g is None or g.is_empty: continue
        g = g.simplify(CFG["simplify_m"], preserve_topology=True)
        parts = g.geoms if g.geom_type == "MultiPolygon" else [g]
        rings = []
        for p in parts:
            rings.append([to_ll(x, y) for x, y in list(p.exterior.coords)[:-1]])
            for h in p.interiors: rings.append([to_ll(x, y) for x, y in list(h.coords)[:-1]])
        lab_pt = g.representative_point(); c = g.centroid
        wides.append({"cx": c.x, "cy": c.y, "kind": "넓은 면", "area_m2": round(g.area), "label": to_ll(lab_pt.x, lab_pt.y), "rings": rings})
    wides.sort(key=lambda s: (-math.floor(s["cy"] / 40), s["cx"]))
    for i, s in enumerate(wides, 1):
        s["id"] = "W%d" % i; del s["cx"]; del s["cy"]
    # 번호: 북쪽 띠(40 m)부터, 띠 안에서는 서쪽부터
    items.sort(key=lambda s: (-math.floor(s["cy"] / 40), s["cx"]))
    for i, s in enumerate(items, 1):
        s["id"] = "P%d" % i; del s["cx"]; del s["cy"]
    out = {"note": "카카오맵 일반 지도 화면 색으로 자동 추출한 산책로 면. tools/extract_paths.py로 다시 만들 수 있음.",
           "params": CFG, "level": cap["level"], "count": len(items), "segments": items + wides}
    json.dump(out, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("segments", len(items), "wide", len(wides), "total area m2", sum(s["area_m2"] for s in items))
    if a.preview:
        rgb = np.zeros(m.shape + (3,), np.uint8); rgb[known] = (235, 235, 235); rgb[m] = (120, 170, 90)
        rng = np.random.RandomState(1); cols = rng.randint(60, 230, (n + 1, 3)); cols[0] = 0
        rgb[seg > 0] = cols[seg[seg > 0]]; rgb[wide] = (250, 200, 120)
        Image.fromarray(rgb).save(a.preview)

if __name__ == "__main__":
    main()
