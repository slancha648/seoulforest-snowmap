import numpy as np,cv2,networkx as nx
from skimage.morphology import skeletonize
from shapely.geometry import LineString,Polygon
from shapely.ops import split,unary_union
def centerline(g,res=0.2,simp=1.5):
    x0,y0,x1,y1=g.bounds; W=int((x1-x0)/res)+5; H=int((y1-y0)/res)+5
    m=np.zeros((H,W),np.uint8)
    cv2.fillPoly(m,[np.array([((x-x0)/res+2,(y1-y)/res+2) for x,y in g.exterior.coords],np.int32)],1)
    sk=skeletonize(m>0); ys,xs=np.nonzero(sk); G=nx.Graph(); idx={(y,x):i for i,(y,x) in enumerate(zip(ys,xs))}
    for (y,x),i in idx.items():
        for dy in (-1,0,1):
            for dx in (-1,0,1):
                j=idx.get((y+dy,x+dx))
                if j is not None and j!=i: G.add_edge(i,j,weight=np.hypot(dx,dy))
    if G.number_of_nodes()<2: return None
    a=max(G.nodes,key=lambda n: len(G[n])==1); 
    d=nx.single_source_dijkstra_path_length(G,list(G.nodes)[0]); a=max(d,key=d.get)
    d=nx.single_source_dijkstra(G,a); b=max(d[0],key=d[0].get); path=d[1][b]
    pts=[(x0+(xs[i]-2)*res,y1-(ys[i]-2)*res) for i in path]
    return LineString(pts).simplify(simp)
def split_runs(g,cl,minlen=6):
    c=np.array(cl.coords); keep=[0]
    for i in range(1,len(c)-1):
        if np.linalg.norm(c[i]-c[keep[-1]])>=minlen: keep.append(i)
    keep.append(len(c)-1); c=c[keep]
    if len(c)<=2: return [g],[c[-1]-c[0]]
    cuts=[]
    for i in range(1,len(c)-1):
        u=(c[i]-c[i-1]); v=(c[i+1]-c[i]); u/=np.linalg.norm(u); v/=np.linalg.norm(v); bis=u+v; bis/=np.linalg.norm(bis)
        n=np.array([-bis[1],bis[0]])*30; cuts.append(LineString([tuple(c[i]-n),tuple(c[i]+n)]))
    parts=[g]
    for L in cuts:
        new=[]
        for p in parts: new+=list(split(p,L).geoms) if p.intersects(L) else [p]
        parts=new
    runs=[];dirs=[]
    for i in range(len(c)-1):
        seg=LineString([c[i],c[i+1]]); mid=seg.interpolate(0.5,normalized=True)
        p=min(parts,key=lambda q:q.distance(mid)); runs.append(p); dirs.append(c[i+1]-c[i])
    return runs,dirs
