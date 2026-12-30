"""산책로 경계 곧게 펴기: 테두리를 직선 변으로 나누고, 공원 길 방향에 맞는 변은 그 각도로 맞춘 뒤, 이웃 변의 교점으로 모서리를 각지게 만든다."""
import numpy as np, math
from skimage import measure

def rdp_idx(P, eps):
    """Douglas-Peucker on closed ring P (n,2), returns sorted indices kept."""
    n=len(P)
    # start at two farthest points for closed ring
    i0=0; d=((P-P[0])**2).sum(1); i1=int(np.argmax(d))
    keep={i0,i1}
    stack=[(i0,i1),(i1,n)]
    while stack:
        a,b=stack.pop()
        if b-a<2: continue
        idx=np.arange(a+1,b); A=P[a]; Bp=P[b%n]
        v=Bp-A; L=math.hypot(*v)
        if L<1e-9: dist=np.hypot(*(P[idx]-A).T)
        else: dist=np.abs((P[idx,0]-A[0])*v[1]-(P[idx,1]-A[1])*v[0])/L
        k=int(np.argmax(dist))
        if dist[k]>eps:
            m=idx[k]; keep.add(m); stack+= [(a,m),(m,b)]
    return sorted(keep)

def ang(v): return math.degrees(math.atan2(v[1],v[0]))%180

def dominant(rings, eps=0.4, minlen=3.0, nmax=4):
    h=np.zeros(180)
    for P in rings:
        ks=rdp_idx(P,eps)
        for a,b in zip(ks,ks[1:]+[ks[0]]):
            v=P[b%len(P)]-P[a]; L=math.hypot(*v)
            if L>=minlen: h[int(round(ang(v)))%180]+=L
    k=np.exp(-0.5*(np.arange(-6,7)/2.0)**2); hs=np.array([sum(h[(i+j)%180]*k[j+6] for j in range(-6,7)) for i in range(180)])
    peaks=[]
    order=np.argsort(-hs)
    for i in order:
        if hs[i]<0.04*hs.max(): break
        if all(min(abs(i-p),180-abs(i-p))>=15 for p in peaks): peaks.append(int(i))
        if len(peaks)>=nmax: break
    # refine each peak by weighted mean within ±4°
    out=[]
    for p in peaks:
        js=np.arange(p-4,p+5); w=h[js%180]
        out.append(float((js*w).sum()/max(w.sum(),1e-9))%180)
    return out, h

def angdiff(a,b):
    d=abs(a-b)%180; return min(d,180-d)

def line_fit(Q, theta):
    """line with direction theta (deg) best fitting points Q: returns (point, dir)"""
    t=math.radians(theta); d=np.array([math.cos(t),math.sin(t)]); nrm=np.array([-d[1],d[0]])
    off=(Q@nrm).mean(); c=Q.mean(0); c=c-(c@nrm-off)*nrm
    return c,d

def intersect(p1,d1,p2,d2):
    M=np.array([d1,-d2]).T; det=np.linalg.det(M)
    if abs(det)<1e-6: return None
    s=np.linalg.solve(M,p2-p1)[0]; return p1+s*d1

def tls(Q):
    c=Q.mean(0); u,sv,vt=np.linalg.svd(Q-c,full_matrices=False); d=vt[0]
    return c,d

def resid(Q,p,d):
    nrm=np.array([-d[1],d[0]]); return np.abs((Q-p)@nrm).max()

def regularize_ring(P, doms, eps=0.4, snap_deg=6, minlen=2.0, short=1.6, maxmove=2.0, tol=0.45):
    n=len(P)
    if n<8: return P
    ks=rdp_idx(P,eps)
    if len(ks)<3: return P
    E=[]  # edges: (p,d,len,snapped,a,b)
    for a,b in zip(ks,ks[1:]+[ks[0]+n]):
        idx=np.arange(a,b+1)%n; Q=P[idx]; v=P[b%n]-P[a]; L=math.hypot(*v)
        th=ang(v); best=None
        if L>=minlen and doms:
            dd=[angdiff(th,g) for g in doms]; j=int(np.argmin(dd))
            if dd[j]<=snap_deg: best=doms[j]
        done=False
        if best is not None:
            p,d=line_fit(Q,best)
            if resid(Q,p,d)<=tol: E.append([p,d,L,True,P[a],P[b%n]]); done=True
        if not done and L>=minlen:
            p,d=tls(Q)
            if resid(Q,p,d)<=tol: E.append([p,d,L,True,P[a],P[b%n]]); done=True
        if not done:
            E.append([P[a].copy(),v/max(L,1e-9),L,False,P[a],P[b%n]])
    # merge consecutive collinear snapped edges
    changed=True
    while changed and len(E)>3:
        changed=False
        for i in range(len(E)):
            e1=E[i]; e2=E[(i+1)%len(E)]
            if e1[3] and e2[3] and angdiff(ang(e1[1]),ang(e2[1]))<1:
                nrm=np.array([-e1[1][1],e1[1][0]])
                if abs((e2[0]-e1[0])@nrm)<0.5:
                    w1,w2=e1[2],e2[2]; p=(e1[0]*w1+e2[0]*w2)/(w1+w2); p=e1[0]+((p-e1[0])@e1[1])*e1[1]+0*nrm
                    off=((e1[0]@nrm)*w1+(e2[0]@nrm)*w2)/(w1+w2); p=p-(p@nrm-off)*nrm
                    E[i]=[p,e1[1],w1+w2,True,e1[4],e2[5]]; del E[(i+1)%len(E)]; changed=True; break
    # drop short unsnapped edges between two snapped edges that meet near
    changed=True
    while changed and len(E)>3:
        changed=False
        for i in range(len(E)):
            e0=E[i-1]; e1=E[i]; e2=E[(i+1)%len(E)]
            if not e1[3] and e1[2]<=short and e0[3] and e2[3] and angdiff(ang(e0[1]),ang(e2[1]))>30:
                X=intersect(e0[0],e0[1],e2[0],e2[1])
                if X is not None and np.hypot(*(X-(e1[4]+e1[5])/2))<=maxmove:
                    del E[i]; changed=True; break
    # vertices
    V=[]
    m=len(E)
    for i in range(m):
        e1=E[i]; e2=E[(i+1)%m]
        if e1[3] or e2[3]:
            X=None
            if angdiff(ang(e1[1]),ang(e2[1]))>20: X=intersect(e1[0],e1[1],e2[0],e2[1])
            joint=e1[5]
            if X is not None and np.hypot(*(X-joint))<=maxmove: V.append(X)
            else:
                # project joint onto each line
                pa=e1[0]+((joint-e1[0])@e1[1])*e1[1] if e1[3] else joint
                pb=e2[0]+((joint-e2[0])@e2[1])*e2[1] if e2[3] else joint
                V.append(pa); 
                if np.hypot(*(pb-pa))>0.05: V.append(pb)
        else:
            V.append(e1[5])
    return np.array(V)


def regularize_mask(m, geo):
    """마스크 m(미터 격자) 테두리를 곧게 편 새 마스크. 반환: (새 마스크, 길 방향들)"""
    from skimage.draw import polygon as fillpoly
    X0, Y1, R = geo; H, W = m.shape
    pm = np.pad(m, 1).astype(float); rings = []
    for c in measure.find_contours(pm, 0.5):
        if len(c) < 8: continue
        rings.append(np.c_[X0 + (c[:, 1] - 1) * R, Y1 - (c[:, 0] - 1) * R][:-1])
    doms, _ = dominant(rings)
    acc = np.zeros((H, W), bool)
    for P in rings:
        Q = regularize_ring(P, doms)
        if len(Q) < 3: continue
        rr, cc = fillpoly(np.array([(Y1 - y) / R for x, y in Q]), np.array([(x - X0) / R for x, y in Q]), shape=(H, W))
        acc[rr, cc] ^= True
    return acc, doms
