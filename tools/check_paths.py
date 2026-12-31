#!/usr/bin/env python3
"""서울숲 산책로 자동 검사

산책로.json 을 같은 캡처(바탕 지도)와 맞대 보고, 사람이 눈으로 찾던 잘못을 숫자로 찾는다.
  1. 끊김   : 길 끝이 막혔는데, 그 끝 방향 25 m 안에 다른 산책로가 있거나 바로 옆이 글자·아이콘인 곳
  2. 구불거림: 구간 테두리 길이가 부드럽게 다듬은 테두리보다 12% 넘게 긴 구간
  3. 잔디 침범: 구간 면적 중 바탕 지도에서 잔디인 부분이 8% 넘는 구간
  4. 빠진 길 : 바탕 지도의 산책로 색인데 레이어가 덮지 않은 30㎡ 넘는 덩어리
  5. 조각남  : 한 구간이 여러 조각으로 나뉜 경우
  6. 구멍    : 산책로 안에 생긴 8㎡ 미만 빈틈
  8. 잔디 침범 덩어리: 구간 크기와 상관없이 레이어가 잔디를 10㎡ 넘게 덮은 곳
  7. 경계 어긋남: 구간 테두리가 바탕 지도 산책로 색 경계에서 95% 기준 1.5 m 넘게 떨어진 구간
  9. 구조물 덮임: 레이어가 파고라·화장실 같은 흰 구조물(글자 아님)이나 도로를 4㎡ 넘게 덮은 곳
 10. 사진 끝 잘림: 구간이 캡처 범위 끝에 닿아 잘린 곳(그 너머는 찍지 않아 모름)
 11. 잔디 띠 건넘: 바탕 지도에서 잔디로 떨어진 두 산책로 덩어리를 레이어가 하나로 이어 붙인 곳
 (다리 B번호는 바탕 지도 회갈색 띠에서 따로 뗀 구간. 다리 밑으로 갈린 구간은 '조각남'으로 안 셈)
 12. 떨어진 포장면: 산책로와 잔디로 떨어져 산책로에서 뺀 포장면(무대 뒤 공간 등) — 맞게 뺐는지 확인용
결과: 검사결과 JSON(지도에 빨간 표시로 올림) + 터미널 요약. 같은 입력이면 결과도 같다.

사용법
  python3 tools/check_paths.py captures.json 산책로.json 산책로_검사.json [--png 검사그림.png]
"""
import json, math, argparse, sys, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
from skimage.draw import line as draw_line
from shapely.geometry import Polygon
from skimage.graph import MCP_Geometric
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extract_paths as E

LIM = {"struct_m2": 4, "cut_m": 3, "lawn_blob_m2": 10, "edge_p95_m": 1.5, "gap_look_m": 25, "occ_near_m": 3, "wiggle": 1.12, "lawn_share": 0.08, "miss_m2": 30, "edge_m": 8}

def xy(ll):
    C = E.CFG; return ((ll[1] - C["lng0"]) * C["m_per_deg_lng"], (ll[0] - C["lat0"]) * C["m_per_deg_lat"])

def seg_geom(s):
    """rings 를 짝수-홀수 규칙으로 합친 도형"""
    g = None
    for r in s["rings"]:
        p = Polygon([xy(q) for q in r]).buffer(0)
        g = p if g is None else g.symmetric_difference(p)
    return g

def raster(geoms, shape, geo):
    X0, Y1, R = geo; H, W = shape
    im = Image.new("L", (W, H), 0); d = ImageDraw.Draw(im)
    for g in geoms:
        for p in (g.geoms if g.geom_type == "MultiPolygon" else [g]):
            d.polygon([((x - X0) / R, (Y1 - y) / R) for x, y in p.exterior.coords], fill=1)
            for h in p.interiors: d.polygon([((x - X0) / R, (Y1 - y) / R) for x, y in h.coords], fill=0)
    return np.asarray(im).astype(bool)

def to_ll_px(r, c, geo):
    X0, Y1, R = geo; return E.to_ll(X0 + c * R, Y1 - r * R)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("captures"); ap.add_argument("layer"); ap.add_argument("out"); ap.add_argument("--png")
    a = ap.parse_args()
    cap = json.load(open(a.captures, encoding="utf-8"))
    base = a.captures.rsplit("/", 1)[0] + "/" if "/" in a.captures else ""
    rgb, known, geo = E.mosaic(cap, base); R = geo[2]
    raw_path, lawn, occ = E.classify(rgb, known, R)
    for da in E.CFG["drop_areas"]:   # 현장에서 없어진 길은 잔디로
        dm = E.poly_mask(da["poly"], known.shape, geo); lawn = lawn | (raw_path & dm); raw_path = raw_path & ~dm; occ = occ & ~dm
    L = json.load(open(a.layer, encoding="utf-8"))
    allsegs = L["segments"]; segs = [s for s in allsegs if s["kind"] != "떨어진 포장면"]; G = {s["id"]: seg_geom(s) for s in segs}
    shape = known.shape
    layer = ndi.binary_closing(raster(list(G.values()), shape, geo), iterations=2)   # 구간 사이 이음매 메움
    wide = raster([G[s["id"]] for s in segs if s["kind"] == "넓은 면"], shape, geo)
    edge = ~ndi.binary_erosion(known, iterations=round(LIM["edge_m"] / R))   # 캡처 가장자리
    issues = []

    # 1. 끊김
    sk = E.prune(skeletonize(layer), R); halfw = ndi.distance_transform_edt(layer)
    occ_near = ndi.binary_dilation(occ, iterations=round(LIM["occ_near_m"] / R))
    look = round(LIM["gap_look_m"] / R); H, W = shape
    wide_near = ndi.binary_dilation(wide, iterations=round(3 / R))
    cost = np.where(layer, 1.0, np.inf)
    def linked(y, x, yy, xx):
        # 레이어 안으로 돌아가는 길이가 곧은 거리의 3배+10 m 안이면 이미 이어진 길로 본다
        straight = math.hypot(yy - y, xx - x) * R; lim = 3 * straight + 10
        r = int(lim / R) + 2
        y0, x0 = max(0, y - r), max(0, x - r); y1, x1 = min(H, y + r + 1), min(W, x + r + 1)
        mcp = MCP_Geometric(cost[y0:y1, x0:x1]); acc, _ = mcp.find_costs([(y - y0, x - x0)])
        return acc[yy - y0, xx - x0] * R <= lim
    idmap = np.zeros(shape, np.int32); ids = list(G.keys())
    for i, k in enumerate(ids, 1): idmap[raster([G[k]], shape, geo)] = i
    for p in E.endpoints(sk):
        y, x = p
        if edge[y, x] or wide_near[y, x]: continue
        d = E.end_dir(sk, p, round(6 / R))
        if d is None: continue
        hit = None; left = False
        for k in range(1, look + 1):
            yy = int(round(y + d[0] * k)); xx = int(round(x + d[1] * k))
            if not (0 <= yy < H and 0 <= xx < W) or not known[yy, xx]: break
            if not layer[yy, xx]: left = True; continue
            if left:
                if not linked(y, x, yy, xx): hit = k
                break
        r0 = max(0, int(halfw[y, x]) + 2)
        ty = int(round(y + d[0] * r0)); tx = int(round(x + d[1] * r0))
        near_txt = 0 <= ty < H and 0 <= tx < W and occ_near[ty, tx]
        if hit or near_txt:
            sid = ids[idmap[y, x] - 1] if idmap[y, x] else "?"
            if hit:
                yy = int(round(y + d[0] * hit)); xx = int(round(x + d[1] * hit))
                rr, cc = draw_line(y, x, yy, xx); gap = ~layer[rr, cc]
                g_occ = occ_near[rr, cc][gap].mean(); g_lawn = (lawn[rr, cc] & ~occ_near[rr, cc])[gap].mean()
                if g_occ >= 0.5: why = "글자·아이콘에 가려 %d m 끊김" % round(hit * R)
                elif g_lawn >= 0.5: why = "바탕 지도에서도 잔디로 %d m 끊김, 현장 확인 필요" % round(hit * R)
                else: continue          # 도로·물·건물 앞에서 끝남: 정상
            else: why = "끝이 지도 글자·아이콘에 닿음"
            issues.append({"type": "끊김", "ids": [sid], "label": to_ll_px(y, x, geo), "msg": "%s 끝: %s" % (sid, why)})

    brs = [G[s["id"]] for s in segs if s["kind"] == "다리"]
    from shapely.ops import unary_union
    BRG = unary_union(brs) if brs else None
    # 2~3, 5. 구간별
    for s in segs:
        g = G[s["id"]]
        if g is None or g.is_empty: continue
        sm = g.buffer(1.0).buffer(-1.0).buffer(-0.6).buffer(0.6)   # 안쪽 톱니 메우고 바깥 가시 깎은 모양
        if not sm.is_empty and s["kind"] == "산책로":
            ratio = g.length / max(sm.length, 1e-6)
            if ratio > LIM["wiggle"]:
                issues.append({"type": "구불거림", "ids": [s["id"]], "label": s["label"], "msg": "%s 테두리가 %d%% 더 김" % (s["id"], round((ratio - 1) * 100))})
        m = raster([g], shape, geo)
        kn = ndi.binary_erosion(m, iterations=1) & known
        if kn.sum() > 20:
            share = (kn & lawn).sum() / kn.sum()
            if share > LIM["lawn_share"]:
                issues.append({"type": "잔디 침범", "ids": [s["id"]], "label": s["label"], "msg": "%s 면적의 %d%%가 잔디 위" % (s["id"], round(share * 100))})
        gj = g.union(BRG.intersection(g.buffer(3))).buffer(0.05) if BRG is not None else g   # 다리 밑으로 갈린 건 한 조각으로 봄
        nparts = len(gj.geoms) if gj.geom_type == "MultiPolygon" else 1
        if nparts > 1:
            issues.append({"type": "조각남", "ids": [s["id"]], "label": s["label"], "msg": "%s가 %d조각" % (s["id"], nparts)})

    # 6. 작은 구멍 (산책로 안에 생긴 빈틈)
    holes = ndi.binary_fill_holes(layer) & ~layer
    hl, hn = ndi.label(holes)
    for i in range(1, hn + 1):
        area = (hl == i).sum() * R * R
        if area < 8:
            cy, cx = ndi.center_of_mass(hl == i)
            issues.append({"type": "구멍", "ids": [], "label": to_ll_px(int(cy), int(cx), geo), "msg": "산책로 안에 %d㎡ 빈틈" % max(1, round(area))})

    # 7. 경계 거리: 레이어 테두리와 바탕 지도 산책로 색 테두리 사이 거리(글자 가림 칸은 뺌)
    base = raw_path & known
    base_edge = base ^ ndi.binary_erosion(base)
    dist_to_base = ndi.distance_transform_edt(~base_edge) * R
    lay_edge = layer ^ ndi.binary_erosion(layer)
    occ_zone = ndi.binary_dilation(occ, iterations=round(2 / R)) | edge
    ev = lay_edge & ~occ_zone
    bd = dist_to_base[ev]
    for s in segs:
        g = G[s["id"]]
        if g is None or g.is_empty: continue
        m = raster([g], shape, geo); e = (m ^ ndi.binary_erosion(m)) & ev & ~ndi.binary_dilation(layer & ~m, iterations=2)
        if e.sum() < 20: continue
        p95 = float(np.percentile(dist_to_base[e], 95))
        if p95 > LIM["edge_p95_m"]:
            yy, xx = np.nonzero(e & (dist_to_base >= p95)); k = len(yy) // 2
            issues.append({"type": "경계 어긋남", "ids": [s["id"]], "label": to_ll_px(int(yy[k]), int(xx[k]), geo),
                           "msg": "%s 테두리가 바탕 지도 경계와 최대 %.1f m 떨어짐" % (s["id"], p95)})

    # 8. 잔디 침범 덩어리: 구간 크기와 상관없이, 레이어가 잔디를 15㎡ 넘게 덮은 곳(가장자리 0.5 m 제외)
    inv = ndi.binary_erosion(layer, iterations=1) & lawn & ~occ & ~edge   # 테두리 한 칸만 빼고 잔디 위 칸
    il, inn = ndi.label(inv)
    for i in range(1, inn + 1):
        area = (il == i).sum() * R * R
        if area >= LIM["lawn_blob_m2"]:
            cy, cx = ndi.center_of_mass(il == i)
            sid = ids[idmap[int(cy), int(cx)] - 1] if idmap[int(cy), int(cx)] else "?"
            issues.append({"type": "잔디 침범", "ids": [sid], "label": to_ll_px(int(cy), int(cx), geo),
                           "msg": "%s가 잔디 %d㎡를 덮음" % (sid, round(area))})

    # 9. 구조물 덮임: 산책로도 잔디도 글자도 아닌 칸(흰 구조물·도로·건물)을 레이어가 덮은 곳
    struct = known & ~raw_path & ~lawn & ~occ
    sv = ndi.binary_erosion(layer, iterations=1) & struct & ~edge
    sl_, sn = ndi.label(sv)
    for i in range(1, sn + 1):
        area = (sl_ == i).sum() * R * R
        if area >= LIM["struct_m2"]:
            cy, cx = ndi.center_of_mass(sl_ == i)
            sid = ids[idmap[int(cy), int(cx)] - 1] if idmap[int(cy), int(cx)] else "?"
            issues.append({"type": "구조물 덮임", "ids": [sid], "label": to_ll_px(int(cy), int(cx), geo),
                           "msg": "%s가 구조물·도로 %d㎡를 덮음" % (sid, round(area))})

    # 10. 사진 끝 잘림: 구간 테두리가 캡처 범위 끝(1 m 안)에 3 m 넘게 닿음
    rim = ~ndi.binary_erosion(np.pad(known, 1), iterations=round(1 / R) + 1)[1:-1, 1:-1]
    for s in segs:
        g = G[s["id"]]
        if g is None or g.is_empty: continue
        m = raster([g], shape, geo); cut = m & rim
        n_cut = cut.sum()
        if n_cut * R >= LIM["cut_m"] * round(1 / R):
            yy, xx = np.nonzero(cut); k = len(yy) // 2
            issues.append({"type": "사진 끝 잘림", "ids": [s["id"]], "label": to_ll_px(int(yy[k]), int(xx[k]), geo),
                           "msg": "%s가 지도 사진 범위 끝에서 잘림(더 찍어야 함)" % s["id"]})

    # 11. 잔디 띠 건넘: 레이어 한 덩어리 안에 바탕 산책로(글자 가림 포함) 덩어리가 둘 이상(각 50㎡ 이상) 들어 있으면 그 사이를 잔디 위로 이은 것
    base_l, base_n = ndi.label((raw_path | ndi.binary_dilation(occ, iterations=2)) & known)
    lay_l, lay_n = ndi.label(layer)
    if base_n:
        bsz = ndi.sum(np.ones_like(base_l), base_l, range(1, base_n + 1)) * R * R
        for j in range(1, lay_n + 1):
            inside = base_l[(lay_l == j) & (base_l > 0)]
            ks = [k for k in np.unique(inside) if bsz[k - 1] >= 50]
            if len(ks) < 2: continue
            ks.sort(key=lambda k: -bsz[k - 1])
            for k in ks[1:]:
                piece = base_l == k
                ring = ndi.binary_dilation(piece, iterations=round(2 / R)) & layer & lawn & ~piece
                if ring.sum() * R * R < 1: continue
                cy, cx = ndi.center_of_mass(ring)
                sid = ids[idmap[int(cy), int(cx)] - 1] if idmap[int(cy), int(cx)] else "?"
                issues.append({"type": "잔디 띠 건넘", "ids": [sid], "label": to_ll_px(int(cy), int(cx), geo),
                               "msg": "%s: 잔디로 떨어진 산책로 색 %d㎡를 잔디 위로 이어 붙임" % (sid, round(bsz[k - 1]))})

    # 12. 떨어진 포장면(확인용)
    for s in allsegs:
        if s["kind"] == "떨어진 포장면":
            issues.append({"type": "떨어진 포장면", "ids": [s["id"]], "label": s["label"],
                           "msg": "%s: 산책로와 잔디로 떨어진 포장면 %d㎡, 산책로에서 뺌(무대 뒤 공간 등인지 확인)" % (s["id"], s["area_m2"])})

    # 4. 빠진 길
    pave_l = raster([seg_geom(s) for s in allsegs if s["kind"] == "떨어진 포장면"], shape, geo)
    miss = raw_path & ~ndi.binary_dilation(layer | pave_l, iterations=2) & ~edge
    ml, mn = ndi.label(miss)
    for i in range(1, mn + 1):
        area = (ml == i).sum() * R * R
        if area >= LIM["miss_m2"]:
            cy, cx = ndi.center_of_mass(ml == i)
            issues.append({"type": "빠진 길", "ids": [], "label": to_ll_px(int(cy), int(cx), geo), "msg": "산책로 색 %d㎡가 레이어에 없음" % round(area)})

    kn = known & ~edge
    rec = (raw_path & layer & kn).sum() / max((raw_path & kn).sum(), 1)
    prec = ((raw_path | occ) & layer & kn).sum() / max((layer & kn).sum(), 1)
    cnt = {}
    for it in issues: cnt[it["type"]] = cnt.get(it["type"], 0) + 1
    for i, it in enumerate(issues, 1): it["no"] = "C%d" % i
    out = {"note": "tools/check_paths.py 자동 검사 결과", "limits": LIM, "layer_bridges": L.get("bridges"),
           "edge_mean_m": round(float(bd.mean()), 2), "edge_p95_m": round(float(np.percentile(bd, 95)), 2),
           "cover_pct": round(rec * 100, 1), "on_path_pct": round(prec * 100, 1), "counts": cnt, "issues": issues}
    json.dump(out, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("바탕 산책로를 덮은 비율 %.1f%%, 레이어가 산책로 위에 있는 비율 %.1f%%" % (rec * 100, prec * 100))
    print("경계 거리 평균 %.2f m, 95%% %.2f m" % (bd.mean(), np.percentile(bd, 95)))
    print("문제", len(issues), cnt)
    if a.png:
        im = np.zeros(shape + (3,), np.uint8); im[known] = (230, 230, 230); im[raw_path] = (190, 215, 170)
        im[occ] = (150, 150, 150); im[layer] = (240, 150, 80); im[layer & lawn] = (200, 60, 60)
        pim = Image.fromarray(im); d = ImageDraw.Draw(pim)
        X0, Y1, R = geo
        for it in issues:
            x, y = xy(it["label"]); c, r = (x - X0) / R, (Y1 - y) / R
            d.ellipse([c - 12, r - 12, c + 12, r + 12], outline=(255, 0, 0), width=3)
        pim.save(a.png)

if __name__ == "__main__":
    main()
