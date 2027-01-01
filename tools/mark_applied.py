"""코멘트 반영 표시: 반영한 정원·길 번호를 app.js APPLIED에 지금 시각으로 적는다(그리기규칙 R31).
휴대폰에 남은 코멘트 중 이 시각보다 먼저 쓴 것은 다음에 열 때 지워져, 반영한 코멘트가 다시 올라오지 않는다.
python3 tools/mark_applied.py 40 72 B1 D2
"""
import json, os, re, sys, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
p = os.path.join(ROOT, 'app.js'); s = open(p, encoding='utf-8').read()
m = re.search(r'const APPLIED=(\{[^}]*\});', s)
d = json.loads(re.sub(r'([{,])(\w+):', r'\1"\2":', m.group(1).replace("'", '"')))
now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:00Z')
for k in sys.argv[1:]: d[k] = now
s = s[:m.start(1)] + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + s[m.end(1):]
open(p, 'w', encoding='utf-8').write(s); print('APPLIED', now, ' '.join(sys.argv[1:]), '· 전체', len(d))
