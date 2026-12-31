"""위성 사진에서 산책로층에 없는 흙길 후보 찾기 (그리기규칙 R20)
기준: 나무 수관 없음(밝음), 색이 고름(주변 밝기 편차 작음), 폭이 일정한 긴 띠(폭 2~6m, 길이 10m+), 양 끝이 다른 길과 이어짐"""
import pickle,json,sys,numpy as np,cv2
from scipy import ndimage as nd
from skimage.morphology import skeletonize
sys.path.insert(0,'/home/claude/seoulforest-snowmap/tools'); import check_paths as Q
from shapely.geometry import Polygon,LineString,Point
from shapely.ops import unary_union
W=pickle.load(open('world.pkl','rb')); img=W['img'].astype(np.float32); X0,Y1,R=W['geo']; H,Wd=img.shape[:2]
lawn=pickle.load(open('lawnmask.pkl','rb')).astype(bool)
gray=img.mean(2); mu=cv2.blur(gray,(9,9)); sd=np.sqrt(np.maximum(cv2.blur(gray**2,(9,9))-mu**2,0))
b,g,r=img[...,0],img[...,1],img[...,2]
bright=(cv2.blur(gray,(5,5))>118)&(sd<22)&(r>=b)
def rast(geom):
    m=np.zeros((H,Wd),np.uint8)
    for p in (geom.geoms if hasattr(geom,'geoms') else [geom]):
        if p.is_empty: continue
        c=np.array([((x-X0)/R,(Y1-y)/R) for x,y in p.exterior.coords],np.int32); cv2.fillPoly(m,[c],1)
    return m.astype(bool)
Lay=json.load(open(sys.argv[1] if len(sys.argv)>1 else '/home/user/w21/산책로.orig.json'))
PATH=unary_union([Q.seg_geom(s) for s in Lay['segments']]).buffer(0)
S=pickle.load(open('snap3.pkl','rb'))
known=rast(PATH)|lawn|rast(unary_union(list(S['NEWP'].values())))
cand=bright&~known
cand=cv2.morphologyEx(cand.astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5)))
cand=cv2.morphologyEx(cand,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))
lab,n=nd.label(cand); out=[]
pathm=rast(PATH.buffer(1.5))
for i in range(1,n+1):
    m=lab==i; area=m.sum()*R*R
    if area<20: continue
    sk=skeletonize(m); L=sk.sum()*R; w=area/max(L,1e-6)
    if L<10 or not (1.5<=w<=6.5): continue
    # ends touch known path?
    ys,xs=np.nonzero(sk)
    nb=nd.convolve(sk.astype(int),np.ones((3,3)),mode='constant')
    ends=[(y,x) for y,x in zip(ys,xs) if nb[y,x]==2]
    touch=sum(1 for y,x in ends if pathm[max(0,y-8):y+9,max(0,x-8):x+9].any())
    cs,_=cv2.findContours(m.astype(np.uint8),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    P=Polygon([(X0+(x+.5)*R,Y1-(y+.5)*R) for x,y in max(cs,key=cv2.contourArea)[:,0,:]]).buffer(0)
    out.append(dict(id=len(out)+1,area=round(area),length=round(L,1),width=round(w,1),ends=len(ends),ends_on_path=touch,centroid=[round(P.centroid.x,1),round(P.centroid.y,1)],poly=P))
    print(out[-1]['id'],'면적',round(area),'길이',round(L,1),'폭',round(w,1),'끝',len(ends),'길에닿음',touch,'중심',out[-1]['centroid'])
pickle.dump(out,open('dirt_cand.pkl','wb'))
