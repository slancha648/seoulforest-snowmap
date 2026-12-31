"""R22: 카카오 길 모양은 두고, 길을 짧은 조각(약 10m)으로 나눠 각 조각을 자기 방향의 수직으로만 사진 흙길 띠에 옮긴다.
이웃 조각끼리 이동량이 갑자기 바뀌지 않게(계단 방지) 동적계획으로 고른다."""
import pickle,json,sys,numpy as np,cv2
sys.path.insert(0,'/home/claude/seoulforest-snowmap/tools'); import check_paths as Q
from shapely.geometry import Polygon,LineString,box
from shapely.ops import unary_union
from shapely import affinity
def load(world,lawnmask):
    W=pickle.load(open(world,'rb')); img=W['img'].astype(np.float32); geo=W['geo']
    gray=cv2.GaussianBlur(img.mean(2),(0,0),1.0); lawn=pickle.load(open(lawnmask,'rb')).astype(bool) if lawnmask else np.zeros(gray.shape,bool)
    return gray,lawn,geo
def axis(g):
    mr=g.minimum_rotated_rectangle; c=np.array(mr.exterior.coords); e=[np.linalg.norm(c[i+1]-c[i]) for i in range(2)]
    i=int(np.argmax(e)); ax=(c[i+1]-c[i])/e[i]; return ax,c[i],e[i]
def pieces(g,step=10):
    ax,o0,L=axis(g); n=max(1,int(round(L/step))); out=[]
    nr=np.array([-ax[1],ax[0]])*300
    for j in range(n):
        a=o0+ax*L*j/n-ax*0.01; b=o0+ax*L*(j+1)/n+ax*0.01
        pc=g.intersection(Polygon([tuple(a-nr),tuple(b-nr),tuple(b+nr),tuple(a+nr)]))
        if not pc.is_empty and pc.area>2: out.append(pc)
    return out
def fit_segment(g,gray,lawn,geo,step=10,rng=4.0,lam=1.5,center=0.0,P=None,ref=None,dirs=None):
    X0,Y1,R=geo; H,Wd=gray.shape
    def rast(q):
        m=np.zeros((H,Wd),np.uint8)
        for p in (q.geoms if hasattr(q,'geoms') else [q]):
            if p.is_empty or p.geom_type!='Polygon': continue
            cv2.fillPoly(m,[np.array([((x-X0)/R,(Y1-y)/R) for x,y in p.exterior.coords],np.int32)],1)
            for hh in p.interiors: cv2.fillPoly(m,[np.array([((x-X0)/R,(Y1-y)/R) for x,y in hh.coords],np.int32)],0)  # 고리 안쪽(길 자체)은 비움
        return m.astype(bool)
    offs=np.arange(center-rng,center+rng+.01,0.25); P=P if P is not None else pieces(g,step); S=np.full((len(P),len(offs)),np.nan); NR=[]
    for i,pc in enumerate(P):
        ax=axis(pc)[0] if dirs is None else np.array(dirs[i])/np.linalg.norm(dirs[i]); nrm=np.array([-ax[1],ax[0]])
        if ref is not None and nrm@ref<0: nrm=-nrm  # 조각 법선 방향을 구간 전체 법선과 같은 쪽으로
        NR.append(nrm)
        for j,o in enumerate(offs):
            h=affinity.translate(pc,*(nrm*o)); ring=h.buffer(2.0).difference(h)
            mi=rast(h)&~lawn; mo=rast(ring)&~lawn
            if mi.sum()>=30 and mo.sum()>=30: S[i,j]=gray[mi].mean()-gray[mo].mean()
    # 사진 밖 조각은 이동 0
    S=np.where(np.isnan(S),np.where(np.isclose(offs,center),0,-1e3),S)
    # 동적계획: 점수합 - lam*|이웃 이동 차|
    n=len(P); D=np.zeros_like(S); B=np.zeros(S.shape,int); D[0]=S[0]
    pen=lam*np.abs(offs[:,None]-offs[None,:])
    for i in range(1,n):
        t=D[i-1][:,None]-pen; B[i]=np.argmax(t,0); D[i]=S[i]+t.max(0)
    j=int(np.argmax(D[-1])); ch=[j]
    for i in range(n-1,0,-1): j=B[i][j]; ch.append(j)
    ch=ch[::-1]
    # 사진에 길 띠가 안 보이는 조각(대비 20 미만: 나무 그늘 아래 등)은 옮기지 않고 카카오 위치 그대로
    z0=int(np.argmin(np.abs(offs)))
    ch=[j if (S[i,j]>=20 and S[i,j]-S[i,z0]>=3) else z0 for i,j in enumerate(ch)]
    sh=[float(offs[j]) for j in ch]
    moved=[affinity.translate(pc,*(NR[i]*sh[i])) for i,pc in enumerate(P)]
    out=unary_union([m.buffer(0.35,join_style=2) for m in moved]).buffer(-0.35,join_style=2)
    if out.geom_type!='Polygon': out=unary_union([m.buffer(0.6,join_style=2) for m in moved]).buffer(-0.6,join_style=2)
    best=[float(S[i,ch[i]]) for i in range(n)]; zero=[float(S[i,int(np.argmin(np.abs(offs)))]) for i in range(n)]
    fit_segment.last=(best,zero); fit_segment.acc=[moved[i] for i in range(n) if sh[i]!=0]
    return out,sh
if __name__=='__main__':
    gray,lawn,geo=load(sys.argv[1] if len(sys.argv)>1 else 'world.pkl',sys.argv[2] if len(sys.argv)>2 else 'lawnmask.pkl')
    Lay=json.load(open('산책로.orig.json')); SEG={s['id']:Q.seg_geom(s) for s in Lay['segments']}
    area=box(-125,-85,10,30); FIT={}; WH={}; ACC=[]
    for s in Lay['segments']:
        g=SEG[s['id']]
        if s['kind']!='산책로' or g.intersection(area).area<0.3*g.area: continue
        from centerline import centerline,split_runs
        polys=list(g.geoms) if g.geom_type=='MultiPolygon' else [g]; outs=[]; shs=[]
        whole=unary_union([fit_segment(p,gray,lawn,geo,P=[p])[0] for p in polys])
        for p in polys:
            cl=centerline(p)
            runs,dirs=split_runs(p,cl) if cl is not None else ([p],[axis(p)[0]])
            o,sh=fit_segment(p,gray,lawn,geo,P=runs,dirs=dirs,rng=4.0,lam=0.5); outs.append(o); shs+=sh; ACC.extend(fit_segment.acc)
        out=unary_union(outs); sh=shs; print(s['id'],'곧은 구간',len(sh),'수직 이동(m)',sh)
        WH[s['id']]=whole; FIT[s['id']]=(out,sh)
    pickle.dump({k:v[0] for k,v in FIT.items()},open('fit22.pkl','wb')); pickle.dump(ACC,open('fit22_acc.pkl','wb'))
    # 검증: 정정선
    S3=pickle.load(open('snap3.pkl','rb'))
    lines={k:LineString(v) for k,v in S3['lines'].items() if k in ('l1','l1b','l6','east')}; lines['zoom']=LineString(json.load(open('zoomline.json')))
    use={'l1':'P54','l1b':'P43','l6':'P67','east':'P44','zoom':'P67'}
    t0=[];t1=[]
    print('| 정정선 | 카카오 그대로 | 구간 전체 수직이동 | 굽은 길 조각 |')
    for k,L in lines.items():
        sid=use[k]; g=SEG[sid]; h=FIT[sid][0] if sid in FIT else g
        ps=[L.interpolate(t) for t in np.arange(1.5,L.length-1.5,0.5)]
        w=WH.get(sid,g); dw=np.array([w.boundary.distance(p) for p in ps])
        d0=np.array([g.boundary.distance(p) for p in ps]); d1=np.array([h.boundary.distance(p) for p in ps]); t0+=list(d0); t1+=list(d1)
        print('| %s(%s) | %.0f%% | %.0f%% | %.0f%% |'%(k,sid,100*np.mean(d0<=1),100*np.mean(dw<=1),100*np.mean(d1<=1)))
    t0=np.array(t0);t1=np.array(t1); print('전체 1m 안 %.0f%% → %.0f%%, 0.5m 안 %.0f%% → %.0f%%'%(100*np.mean(t0<=1),100*np.mean(t1<=1),100*np.mean(t0<=.5),100*np.mean(t1<=.5)))
