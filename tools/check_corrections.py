"""정정선 검사: js님이 그어 준 정정선과 최종 정원 경계의 거리를 잰다 (그리기규칙 R18).
python3 tools/check_corrections.py 정정선.json [정정선2.json ...]
정정선 파일: {"선":[{"id":..,"정원":"35","이름":..,"좌표":[[위도,경도],...]}]}
선 양 끝 1.5m는 붓 끝 흔들림이라 빼고, 나머지에서 정원 경계와 1m 넘게 떨어진 구간이 있으면 경고.
"""
import csv, json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def xy(la, ln): return ((ln - 127.04) * 88200, (la - 37.545) * 111000)
G = {}
for r in csv.DictReader(open(os.path.join(ROOT, '구간.csv'), encoding='utf-8-sig')):
    if r['종류'] == '정원':
        G[r['번호']] = unary_union([Polygon([xy(*map(float, p.split())) for p in part.split(' / ')]).buffer(0) for part in r['좌표'].split(' // ')])
L = json.load(open(os.path.join(ROOT, '산책로.json')))
import check_paths as Q
PATH = unary_union([Q.seg_geom(x) for x in L['segments'] if x['kind'] != '떨어진 포장면']).buffer(0)
bad = 0; n = 0
print('| 정정선 | 정원 | 길이(m) | 최대 거리(m) | 평균(m) | 1m 넘는 구간 |')
print('|---|---|---|---|---|---|')
for f in sys.argv[1:]:
    for s in json.load(open(f))['선']:
        L = LineString([xy(*p) for p in s['좌표']]); ids = str(s['정원']).split(',')
        g = (unary_union([G[i] for i in ids if i in G]) if all(i in G for i in ids) else None) if not s.get('길') else PATH
        if s.get('대체됨'): print('| %s | %s | - | - | - | 뒤 정정선으로 대체됨 |' % (s['이름'], s['정원'])); continue
        if g is None: print('|', s['이름'], '|', s['정원'], '| 정원 없음 |'); bad += 1; continue
        b = PATH.boundary if s.get('길') else unary_union([G[i].boundary for i in ids])  # '길' 표시 선은 길 가장자리와 잼  # 정원 사이 경계선도 잡히게 각 정원 경계를 합침(합집합 경계는 안쪽 경계를 지움)
        ts = np.arange(1.5, max(1.5, L.length - 1.5), 0.5)
        pts = [L.interpolate(t) for t in ts]
        if not s.get('길'): pts = [p for p in pts if not PATH.buffer(-0.3).contains(p)] or pts  # 길 안으로 그어진 끝부분은 정원이 갈 수 없으니 뺌
        d = np.array([b.distance(p) for p in pts]) if len(pts) else np.array([0.0])
        over = (d > 1).mean() * 100; n += 1
        flag = ' ⚠' if d.max() > 1 else ''
        if flag: bad += 1
        print('| %s | %s | %.0f | %.1f%s | %.2f | %.0f%% |' % (s['이름'], s['정원'], L.length, d.max(), flag, d.mean(), over))
print('\n정정선 %d개, 1m 넘게 벗어난 선 %d개' % (n, bad))
sys.exit(1 if bad else 0)
