"""사진 흙길 침범 검사(R20): 정원이 산책로 옆 3m 안의 '밝고 고른 띠'(사진상 흙길)를 3㎡ 넘게 덮으면 실패.
python3 photo_check.py 사진.pkl 산책로.json 구간.csv 번호..."""
import pickle,json,sys,csv,numpy as np,cv2
sys.path.insert(0,'/home/claude/seoulforest-snowmap/tools'); import check_paths as Q
from shapely.geometry import Polygon
from shapely.ops import unary_union
W=pickle.load(open(sys.argv[1],'rb')); img=W['img'].astype(np.float32); X0,Y1,R=W['geo']
lawn=pickle.load(open(sys.argv[1].replace('.pkl','_lawn.pkl'),'rb')).astype(bool)
gray=img.mean(2); mu=cv2.blur(gray,(9,9)); sd=np.sqrt(np.maximum(cv2.blur(gray**2,(9,9))-mu**2,0))
band=((cv2.blur(gray,(5,5))>110)&(sd<28)&~lawn).astype(np.uint8)
band=cv2.morphologyEx(band,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5)))
cs,_=cv2.findContours(band,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
BAND=unary_union([Polygon([(X0+(x+.5)*R,Y1-(y+.5)*R) for x,y in c[:,0,:]]).buffer(0) for c in cs if len(c)>=3 and cv2.contourArea(c)>40])
PATH=unary_union([Q.seg_geom(s) for s in json.load(open(sys.argv[2]))['segments']]).buffer(0)
def xy(la,ln): return ((ln-127.04)*88200,(la-37.545)*111000)
G={r['번호']:(r['이름'],unary_union([Polygon([xy(*map(float,p.split())) for p in part.split(' / ')]).buffer(0) for part in r['좌표'].split(' // ')])) for r in csv.DictReader(open(sys.argv[3],encoding='utf-8-sig')) if r['종류']=='정원'}
bad=0
print('| 정원 | 산책로 옆 사진 흙길 덮은 넓이 | 통과 |\n|---|---|---|')
for no in sys.argv[4:]:
    nm,g=G[no]; a=g.intersection(BAND).intersection(PATH.buffer(3)).area
    ok=a<=3; bad+=not ok
    print('| %s %s | %.1f㎡ | %s |'%(no,nm,a,'✓' if ok else '✗'))
sys.exit(1 if bad else 0)
