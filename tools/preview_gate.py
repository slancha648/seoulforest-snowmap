"""미리보기 관문: 미리보기를 만들기 전에 꼭 돌린다 (그리기규칙 R18·R19).
python3 tools/preview_gate.py --rules 그리기규칙.md --corr 정정선*.json --gardens 35 36 40
1) 그리기 규칙 파일을 읽어 규칙 수를 찍는다(작업 시작 때 규칙을 실제로 읽었다는 기록)
2) 모양 검사(check_gardens, 이번에 바뀐 정원)와 정정선 검사(check_corrections)를 돌린다
3) 확인표를 사람 판단이 아니라 측정값으로 만든다. 하나라도 실패면 종료 코드 1 → 미리보기를 보내지 않는다
"""
import argparse, glob, os, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser(); ap.add_argument('--rules', required=True); ap.add_argument('--corr', nargs='*', default=[]); ap.add_argument('--gardens', nargs='+', required=True); ap.add_argument('--known', nargs='*', default=[], help='이번 작업과 무관한 기존 경고(정원번호:문구 일부)')
a = ap.parse_args()
rules = re.findall(r'^\| (R\d+) \|', open(a.rules, encoding='utf-8').read(), re.M)
print('규칙 파일 읽음: %d개 (%s~%s)' % (len(rules), rules[0], rules[-1]))
g = subprocess.run([sys.executable, os.path.join(ROOT, 'tools/check_gardens.py'), '--base', 'HEAD'] + a.gardens, capture_output=True, text=True).stdout
# 기존 경고는 정원 줄 전체가 아니라 메시지 하나씩 거른다(줄 전체로 거르면 같은 줄의 새 문제까지 숨음)
probs = []; newp = []
for l in g.splitlines():
    m = re.match(r'^(\d+)\. ([^:]+): (.*)$', l)
    if not m: continue
    for msg in m.group(3).split(' / '):
        item = '%s. %s: %s' % (m.group(1), m.group(2), msg); probs.append(item)
        if not any(k.split(':')[0] == m.group(1) and k.split(':', 1)[1] in msg for k in a.known): newp.append(item)
def known(l): return l not in newp
files = sorted(set(sum([glob.glob(c) for c in a.corr], [])))
c = subprocess.run([sys.executable, os.path.join(ROOT, 'tools/check_corrections.py')] + files, capture_output=True, text=True)
rows = [l for l in c.stdout.splitlines() if l.startswith('| ') and not l.startswith('| 정정선') and '대체됨' not in l]
cbad = [l for l in rows if '⚠' in l]
print('\n| 확인 항목 | 측정값 | 통과 |\n|---|---|---|')
print('| 규칙 파일 읽음 | %d개 | ✓ |' % len(rules))
print('| 모양 검사(산책로 침범·겹침·꺾임·홈·거친 경계·틈) | 새 문제 %d건%s | %s |' % (len(newp), (', 기존 경고 %d건' % (len(probs) - len(newp))) if len(probs) != len(newp) else '', '✓' if not newp else '✗'))
print('| 정정선과 경계 거리 1m 안 | %d개 중 %d개 벗어남 | %s |' % (len(rows), len(cbad), '✓' if not cbad else '✗'))
print('\n' + c.stdout.strip())
if newp: print('\n모양 검사 문제:\n' + '\n'.join(newp))
if probs and len(probs) != len(newp): print('\n기존 경고:\n' + '\n'.join(l for l in probs if known(l)))
sys.exit(1 if (newp or cbad) else 0)
