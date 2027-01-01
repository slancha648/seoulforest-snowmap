"""R24 자투리 정리: 정원과 산책로 사이 3m 안쪽 빈 곳(2㎡ 넘음)을 옆 정원에 붙인다.
정정선(흙길·잔디 가장자리) 1.2m 띠에 25% 넘게 걸친 조각은 정원이 아니라 길로 본다(정정선이 이김) → 가까운 길에 붙임.
검사(check_gardens)와 같은 파일(구간.csv, 산책로.json)을 읽고 고쳐 써서 검사와 고침이 같은 데이터를 본다.
python3 tools/fill_slivers.py --corr 정정선*.json --gardens 35 36 40
"""
import argparse, csv, glob, json, os, sys
from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union
sys.path.insert(0, os.path.dirname(__file__)); import check_paths as Q
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser(); ap.add_argument('--corr', nargs='*', default=[]); ap.add_argument('--gardens', nargs='+', required=True); ap.add_argument('--passes', type=int, default=3)
a = ap.parse_args()
def xy(la, ln): return ((ln - 127.04) * 88200, (la - 37.545) * 111000)
def ll(x, y): return '%.6f %.6f' % (y / 111000 + 37.545, x / 88200 + 127.04)
def l7(x, y): return [round(y / 111000 + 37.545, 7), round(x / 88200 + 127.04, 7)]
def big(g): return max(g.geoms, key=lambda q: q.area) if g.geom_type != 'Polygon' else g
# 정원은 여러 조각(//)일 수 있어요. 가장 큰 조각만 남기면 나머지 조각이 사라지므로 20㎡ 이상 조각은 모두 남겨요
def keep(g, mn=20):
    ps = [q for q in (g.geoms if hasattr(g, 'geoms') else [g]) if q.geom_type == 'Polygon' and q.area >= mn]
    return unary_union(ps) if ps else big(g)
def plist(g): return list(g.geoms) if hasattr(g, 'geoms') else [g]
CP = os.path.join(ROOT, '구간.csv'); JP = os.path.join(ROOT, '산책로.json')
rows = list(csv.DictReader(open(CP, encoding='utf-8-sig'))); F = list(rows[0].keys())
G = {r['번호']: unary_union([Polygon([xy(*map(float, p.split())) for p in part.split(' / ')]).buffer(0) for part in r['좌표'].split(' // ')]) for r in rows if r['종류'] == '정원'}
L = json.load(open(JP)); SG = {s['id']: Q.seg_geom(s) for s in L['segments'] if s['kind'] != '떨어진 포장면'}
CL = []
for f in sorted(set(sum([glob.glob(c) for c in a.corr], []))):
    for s in json.load(open(f))['선']:
        if not s.get('대체됨') and len(s['좌표']) > 1: CL.append(LineString([xy(*p) for p in s['좌표']]))
CB = unary_union([c.buffer(1.2) for c in CL]) if CL else Polygon()
changed_p = set(); log = {k: [0, 0.0, 0, 0.0] for k in a.gardens}
for _ in range(a.passes):
    for k in a.gardens:
        P = unary_union(list(SG.values())).buffer(0); g = G[k]; near = P.intersection(g.buffer(4))
        if near.is_empty: continue
        oth = unary_union([og for o, og in G.items() if o != k and og.distance(g) < 6])
        sl = g.union(near).buffer(3, join_style=2).buffer(-3, join_style=2).difference(g).difference(P)
        if not oth.is_empty: sl = sl.difference(oth.buffer(0.05))
        toG, toP = [], []
        for q in (sl.geoms if hasattr(sl, 'geoms') else [sl]):
            if q.area <= 2 or 2 * q.area / q.length < 0.25: continue  # 평균 폭 0.25m 안 되는 띠는 좌표 반올림 자국(check_gardens와 같은 기준)
            if q.intersection(g.convex_hull).area < 0.5 * q.area: continue  # 정원 모서리 밖으로 길 따라 뻗은 조각은 자투리가 아님(붙이면 혀처럼 튀어나오고 홈이 생김, R26)
            if True: (toP if q.intersection(CB).area > 0.25 * q.area else toG).append(q)
        if toG:
            u = keep(g.union(unary_union([t.buffer(0.1, join_style=2) for t in toG])).difference(P.buffer(0.05, join_style=2)))
            if not oth.is_empty: u = keep(u.difference(oth))
            G[k] = unary_union([Polygon(q.exterior.coords).simplify(0.3) for q in plist(keep(u.buffer(-0.4, join_style=2).buffer(0.4, join_style=2)))])
        for q in toP:
            sid = min(SG, key=lambda s: SG[s].distance(q))
            nu = big(SG[sid].union(q.buffer(0.1, join_style=2)).difference(unary_union([G[o] for o in G if G[o].distance(q) < 6])))
            SG[sid] = Polygon(nu.exterior.coords); changed_p.add(sid)
        log[k][0] += len(toG); log[k][1] += sum(t.area for t in toG); log[k][2] += len(toP); log[k][3] += sum(t.area for t in toP)
for k in a.gardens:
    print('%s: 정원에 붙임 %d곳 %.0f㎡ / 길로 %d곳 %.0f㎡ → %.0f㎡' % (k, *log[k], G[k].area))
for r in rows:
    if r['종류'] == '정원' and r['번호'] in a.gardens: r['좌표'] = ' // '.join(' / '.join(ll(*p) for p in list(q.exterior.coords)[:-1]) for q in plist(G[r['번호']]))
w = csv.DictWriter(open(CP, 'w', encoding='utf-8-sig', newline=''), F, lineterminator='\n'); w.writeheader(); w.writerows(rows)
for s in L['segments']:
    if s['id'] in changed_p:
        g = SG[s['id']]; s['rings'] = [[l7(x, y) for x, y in list(g.exterior.coords)[:-1]]]; s['area_m2'] = round(g.area)
json.dump(L, open(JP, 'w'), ensure_ascii=False)
print('고친 길:', ', '.join(sorted(changed_p)) or '없음')
