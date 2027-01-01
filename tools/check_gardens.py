"""정원 모양 자동 검사: 정원을 고칠 때마다 돌린다.
python3 tools/check_gardens.py [--base 깃판] [번호 ...]   (번호를 안 주면 전부)
--base HEAD 처럼 주면 그 판보다 산책로 침범이 1㎡ 넘게 늘어난 것만 침범으로 알림
(정원 안 포장 광장처럼 원래부터 겹친 곳은 빼고, 이번 수정으로 생긴 침범만 잡기 위함)
- 산책로 침범: 정원이 산책로.json 산책로 위로 1㎡ 넘게 올라감
- 정원끼리 겹침: 다른 정원과 1㎡ 넘게 겹침
- 뾰족한 꺾임: 안쪽 각이 25도보다 좁은 꼭짓점
- 홈·꼬리: 1m 폭 아래로 좁게 파이거나 튀어나온 부분이 1㎡ 넘음
- 거친 경계: 꼭짓점이 24개 넘거나 1m보다 짧은 변이 3개 이상 (그리기규칙 R5)
- 길과 사이 자투리: 정원과 산책로 사이 3m 안쪽 빈 곳이 2㎡ 넘음 (R24, 자투리는 기본 정원)
- 움푹 들어간 홈: 3m 폭 아래로 파인 곳이 3㎡ 넘음 (R26)
- 틈에 길 없음: 다른 정원과 6m 안쪽으로 붙어 생긴 틈이 산책로로 덮여 있지 않음 (R3, 틈은 대부분 길)
"""
import csv, json, math, os, sys
from shapely.geometry import Polygon
from shapely.ops import unary_union
sys.path.insert(0, os.path.dirname(__file__))
import check_paths as Q
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def xy(la, ln): return ((ln - 127.04) * 88200, (la - 37.545) * 111000)
def geom(r):
    return unary_union([Polygon([xy(*map(float, p.split())) for p in part.split(' / ')]).buffer(0) for part in r['좌표'].split(' // ')])
import subprocess, io
args = sys.argv[1:]; base = None
if args[:1] == ['--base']: base = args[1]; args = args[2:]
rows = [r for r in csv.DictReader(open(os.path.join(ROOT, '구간.csv'), encoding='utf-8-sig')) if r['종류'] == '정원']
B = {}
if base:
    txt = subprocess.run(['git', '-C', ROOT, 'show', base + ':구간.csv'], capture_output=True, text=True).stdout.lstrip('\ufeff')
    B = {r['번호']: geom(r) for r in csv.DictReader(io.StringIO(txt)) if r['종류'] == '정원'}
G = {r['번호']: (r['이름'], geom(r)) for r in rows}
L = json.load(open(os.path.join(ROOT, '산책로.json')))
PATH = unary_union([Q.seg_geom(s) for s in L['segments'] if s['kind'] != '떨어진 포장면']).buffer(0)
want = args or list(G)
bad = 0
for no in want:
    nm, g = G[no]; msgs = []
    a = g.intersection(PATH).difference(B[no]).area if no in B else g.intersection(PATH).area  # 예전 모양 밖으로 새로 넘어간 넓이만(넓이 빼기는 다른 곳 침범을 가림)
    if a > 1: msgs.append('산책로 침범 %.1f㎡%s' % (a, ' (늘어남)' if no in B else ''))
    for o, (on, og) in G.items():
        if o != no:
            ov = g.intersection(og).area
            if ov > 1: msgs.append('%s번 %s와 겹침 %.1f㎡' % (o, on, ov))
    polys = g.geoms if g.geom_type == 'MultiPolygon' else [g]
    for p in polys:
        P = list(p.exterior.coords)[:-1]; n = len(P)
        if n > 12 and p.area < 400 and p.length**2 / (4 * math.pi * p.area) < 1.3: continue  # 원형은 건너뜀
        for i in range(n):
            ax, ay = P[i - 1]; bx, by = P[i]; cx, cy = P[(i + 1) % n]
            v1 = (ax - bx, ay - by); v2 = (cx - bx, cy - by)
            l1 = math.hypot(*v1); l2 = math.hypot(*v2)
            if l1 < 1e-6 or l2 < 1e-6: continue
            ang = math.degrees(math.acos(max(-1, min(1, (v1[0]*v2[0] + v1[1]*v2[1]) / (l1 * l2)))))
            if ang < 25: msgs.append('뾰족한 꺾임 %.0f도 (꼭짓점 %d)' % (ang, i + 1))
    for p in polys:
        P = list(p.exterior.coords)[:-1]; n = len(P)
        if n > 12 and p.area < 400 and p.length**2 / (4 * math.pi * p.area) < 1.3: continue
        short = sum(1 for i in range(n) if math.hypot(P[i][0]-P[i-1][0], P[i][1]-P[i-1][1]) < 1.0)
        if n > 24 or short >= 3: msgs.append('거친 경계 (꼭짓점 %d, 1m 안 되는 변 %d)' % (n, short))
    for o, (on, og) in G.items():
        if o == no or g.distance(og) > 6 or g.intersection(og).area > 1: continue
        # 두 정원을 3m로 닫았을 때 새로 메워지는 곳 = 틈. (예전 방식은 경계를 딱 맞댄 정원도 양끝 모서리를 틈으로 잘못 셈)
        u = g.union(og); gap = u.buffer(3, join_style=2).buffer(-3, join_style=2).difference(u)  # 합친 것을 한 번에 뺌(차례로 빼면 거의 맞닿은 변에서 계산이 틀어짐)
        if gap.area > 3 and gap.intersection(PATH).area < 0.5 * gap.area:
            msgs.append('%s번 %s와 사이 틈 %.0f㎡에 길 없음(틈이 길인지 확인)' % (o, on, gap.area))
    near = PATH.intersection(g.buffer(4))
    if not near.is_empty:
        others = unary_union([og for o, (on, og) in G.items() if o != no and og.distance(g) < 4])
        sl = g.union(near).buffer(3, join_style=2).buffer(-3, join_style=2).difference(g).difference(PATH)
        if not others.is_empty: sl = sl.difference(others)
        sl = [q for q in (sl.geoms if hasattr(sl, 'geoms') else [sl]) if q.area > 2 and q.intersection(g.convex_hull).area >= 0.5 * q.area and 2 * q.area / q.length >= 0.25]  # 모서리 밖 조각은 자투리 아님(fill_slivers와 같은 기준). 평균 폭 0.25m 안 되는 실선 띠는 좌표 반올림(경도 소수 6자리=0.09m) 자국이라 뺌
        if sl: msgs.append('길과 사이 자투리 %d곳 %.0f㎡(정원에 붙일 곳)' % (len(sl), sum(q.area for q in sl)))
    dent = g.buffer(1.5, join_style=2).buffer(-1.5, join_style=2).difference(g)  # 3m 폭 아래로 움푹 파인 곳(예전 홈 검사는 1m 폭만 봐서 놓침)
    dent = [q for q in (dent.geoms if hasattr(dent, 'geoms') else [dent]) if q.area > 3]
    if dent: msgs.append('움푹 들어간 홈 %d곳 %.0f㎡' % (len(dent), sum(q.area for q in dent)))
    notch = g.buffer(0.5).buffer(-0.5).difference(g).area + g.difference(g.buffer(-0.5).buffer(0.5)).area
    if notch > 1: msgs.append('홈·꼬리 %.1f㎡' % notch)
    if msgs: bad += 1; print('%s. %s: %s' % (no, nm, ' / '.join(msgs)))
print('검사 %d곳, 문제 %d곳' % (len(want), bad))
