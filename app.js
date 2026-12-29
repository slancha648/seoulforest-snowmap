/* 서울숲 제설 지도 — 데이터는 구간.csv, 지점.csv, 조.csv 에서 읽습니다. */
(function(){
'use strict';
const HEX={1:'#e8251a',2:'#1240e0',3:'#2f8a4c'};
const col=p=>`var(--p${p})`;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DRAFT='seoulforest-snow-draft-v2';
const HEAD=['번호','종류','순위','이름','조','설명','장비','좌표','카카오맵링크'];

function parseCSV(t){
  t=t.replace(/^\ufeff/,'');const rows=[];let row=[],f='',q=false;
  for(let i=0;i<t.length;i++){const c=t[i];
    if(q){if(c=='"'){if(t[i+1]=='"'){f+='"';i++}else q=false}else f+=c}
    else if(c=='"')q=true;else if(c==','){row.push(f);f=''}
    else if(c=='\n'||c=='\r'){if(c=='\r'&&t[i+1]=='\n')i++;row.push(f);f='';if(row.some(x=>x.trim()!==''))rows.push(row);row=[]}
    else f+=c}
  row.push(f);if(row.some(x=>x.trim()!==''))rows.push(row);
  const h=(rows.shift()||[]).map(x=>x.trim());
  return rows.map(r=>Object.fromEntries(h.map((k,i)=>[k,(r[i]??'').trim()])));
}
const cell=v=>{v=String(v??'');return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
const toCSV=list=>[HEAD.join(',')].concat(list.map(s=>[s.no,s.kind,s.pri,s.name,s.team,s.memo,s.eq,s.path.map(p=>p[0].toFixed(6)+' '+p[1].toFixed(6)).join(' / '),s.url].map(cell).join(','))).join('\n')+'\n';
const parsePath=s=>String(s||'').split('/').map(x=>x.trim().split(/\s+/).map(Number)).filter(a=>a.length==2&&a.every(isFinite));

async function load(name){const r=await fetch(encodeURIComponent(name)+'?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw new Error(name+' 읽기 실패');return parseCSV(await r.text())}

let shapes=[],points=[],teams=[],orig='',cur=0,map=null,editing=false;
let objs=[],sel=null,draw=null,handles=[];

function fromRows(rows){return rows.map((r,i)=>({id:'s'+i+'_'+Math.random().toString(36).slice(2,7),no:+r['번호']||i+1,kind:r['종류']==='구역'?'구역':'길',pri:[1,2,3].includes(+r['순위'])?+r['순위']:3,name:r['이름']||'',team:r['조']||'',memo:r['설명']||'',eq:r['장비']||'',path:parsePath(r['좌표']),url:r['카카오맵링크']||''})).filter(s=>s.path.length>=(s.kind==='구역'?3:2))}

function saveDraft(){const csv=toCSV(shapes);try{if(csv===orig)localStorage.removeItem(DRAFT);else localStorage.setItem(DRAFT,csv)}catch(e){}$('draft').hidden=(csv===orig)}

/* 길이·면적: 카카오 지도 계산을 쓰고, 지도가 없으면 근사 계산 */
function measure(s){
  if(map){const k=kakao.maps,ll=s.path.map(p=>new k.LatLng(p[0],p[1]));
    if(s.kind==='길')return new k.Polyline({path:ll}).getLength();
    return new k.Polygon({path:ll}).getArea()}
  const R=6371000,rad=x=>x*Math.PI/180,lat0=rad(s.path[0][0]);
  const xy=s.path.map(p=>[R*rad(p[1])*Math.cos(lat0),R*rad(p[0])]);
  if(s.kind==='길'){let d=0;for(let i=1;i<xy.length;i++)d+=Math.hypot(xy[i][0]-xy[i-1][0],xy[i][1]-xy[i-1][1]);return d}
  let a=0;for(let i=0;i<xy.length;i++){const j=(i+1)%xy.length;a+=xy[i][0]*xy[j][1]-xy[j][0]*xy[i][1]}return Math.abs(a)/2}
const fmt=(s,v)=>s.kind==='길'?Math.round(v).toLocaleString('ko-KR')+' m':Math.round(v).toLocaleString('ko-KR')+' ㎡';

function renderLists(){
  const sorted=[...shapes].sort((a,b)=>a.no-b.no);
  [1,2,3].forEach(p=>$('c'+p).textContent=shapes.filter(s=>s.pri===p).length);
  const titles=['','1순위 진입·중앙축','2순위 시설 연결로','3순위 숲 안쪽 구역'];
  $('list').innerHTML=!shapes.length?'<p class="empty">아직 그린 길·구역이 없어요. 지도 아래 지도 편집을 눌러 그려 주세요.</p>':[1,2,3].map(p=>`<div class="pri" style="--c:${col(p)}"><h2 style="font-size:22px">${titles[p]}</h2>`+sorted.filter(s=>s.pri===p).map(s=>`<div class="seg" id="L${s.id}" style="--c:${col(p)}"><div class="n">${esc(s.no)}</div><div><div class="t">${esc(s.name)} · ${esc(s.team)}조</div><div class="d">${esc(s.memo)} · ${s.kind} ${fmt(s,measure(s))}<br>장비: ${esc(s.eq)}</div></div>${s.url?`<a href="${esc(s.url)}" target="_blank" rel="noopener">카카오맵</a>`:''}</div>`).join('')+'</div>').join('');
  const tn=[...new Set(teams.map(t=>t['조']).concat(shapes.map(s=>s.team)).filter(Boolean))];
  $('teams').innerHTML=tn.map(k=>{const t=teams.find(x=>x['조']===k)||{};return `<div class="team"><h3>${esc(k)}조</h3><p class="note">${esc(t['담당구역']||'')}</p><ol>${sorted.filter(s=>s.team===k).map(s=>`<li><span style="color:${col(s.pri)};font-weight:800">${esc(s.no)}</span> ${esc(s.name)}</li>`).join('')}</ol><p><b>조장</b> ${esc(t['조장']||'—')}<br><b>조원</b> ${esc(t['조원']||'—')}<br><b>장비</b> ${esc(t['맡은장비']||'—')}</p></div>`}).join('');
  const sum={};let tot={len:0,area:0};
  shapes.forEach(s=>{const k=s.team+'|'+s.pri;sum[k]=sum[k]||{len:0,area:0};const v=measure(s);if(s.kind==='길'){sum[k].len+=v;tot.len+=v}else{sum[k].area+=v;tot.area+=v}});
  const n=v=>Math.round(v).toLocaleString('ko-KR');
  let h='<thead><tr><th class="name">조</th><th>순위</th><th>길 길이(m)</th><th>구역 면적(㎡)</th></tr></thead><tbody>';
  tn.forEach(t=>[1,2,3].forEach(p=>{const v=sum[t+'|'+p];if(v)h+=`<tr><td class="name">${esc(t)}조</td><td>${p}순위</td><td>${n(v.len)}</td><td>${n(v.area)}</td></tr>`}));
  tn.forEach(t=>{let l=0,a=0;[1,2,3].forEach(p=>{const v=sum[t+'|'+p];if(v){l+=v.len;a+=v.area}});h+=`<tr class="sub"><td class="name">${esc(t)}조 합계</td><td></td><td>${n(l)}</td><td>${n(a)}</td></tr>`});
  h+=`<tr class="tot"><td class="name">전체</td><td></td><td>${n(tot.len)}</td><td>${n(tot.area)}</td></tr></tbody>`;
  $('sum').innerHTML=h;
}

function jump(s){const el=$('L'+s.id);if(!el)return;document.querySelectorAll('.seg.hi').forEach(x=>x.classList.remove('hi'));el.classList.add('hi');el.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'})}

const ANCH={'위':[.5,1.4],'아래':[.5,-.5],'왼쪽':[1.08,.5],'오른쪽':[-.08,.5]};
function drawMap(){
  if(!map)return;const k=kakao.maps,LL=p=>new k.LatLng(p[0],p[1]);
  objs.forEach(o=>o.setMap(null));objs=[];
  for(const s of shapes){
    if(cur&&s.pri!==cur)continue;
    const on=sel&&sel.id===s.id,c=HEX[s.pri],path=s.path.map(LL);let o;
    if(s.kind==='길')o=new k.Polyline({path,strokeWeight:on?11:(s.pri==1?8:6),strokeColor:c,strokeOpacity:on?1:.85});
    else o=new k.Polygon({path,strokeWeight:on?4:3,strokeColor:c,strokeOpacity:.9,strokeStyle:on?'solid':'dash',fillColor:c,fillOpacity:on?.3:.15});
    o.setMap(map);objs.push(o);k.event.addListener(o,'click',e=>{if(draw){if(e&&e.latLng)addPt(e.latLng);return}editing?select(s):jump(s)});
    let la=0,lo=0;
    if(s.kind==='길'){const m=s.path.length>2?s.path[Math.floor(s.path.length/2)]:[(s.path[0][0]+s.path[1][0])/2,(s.path[0][1]+s.path[1][1])/2];la=m[0];lo=m[1]}
    else{s.path.forEach(p=>{la+=p[0];lo+=p[1]});la/=s.path.length;lo/=s.path.length}
    const d=document.createElement('div');d.className='badge';d.style.background=c;d.textContent=s.no;
    d.addEventListener('click',()=>{if(draw)return;editing?select(s):jump(s)});
    const b=new k.CustomOverlay({position:new k.LatLng(la,lo),content:d,xAnchor:.5,yAnchor:.5,zIndex:3});b.setMap(map);objs.push(b);
  }
  if($('pOn').checked)for(const p of points){
    const la=+p['위도'],lo=+p['경도'];if(!isFinite(la)||!isFinite(lo))continue;
    const a=ANCH[p['이름표']]||ANCH['위'];const d=document.createElement('div');d.className='ov';d.textContent=p['지점'];
    const o=new k.CustomOverlay({position:new k.LatLng(la,lo),content:d,xAnchor:a[0],yAnchor:a[1],zIndex:2});o.setMap(map);objs.push(o);
    const dot=document.createElement('div');dot.className='dot';
    const o2=new k.CustomOverlay({position:new k.LatLng(la,lo),content:dot,xAnchor:.5,yAnchor:.5,zIndex:2});o2.setMap(map);objs.push(o2);
  }
  setTimeout(raiseVectors,0);
}

/* ---------- 편집 ---------- */
function clearHandles(){handles.forEach(h=>h.setMap(null));handles=[]}
function select(s){sel=s;clearHandles();$('form').hidden=!s;if(!s){drawMap();return}
  $('fName').value=s.name;$('fKind').value=s.kind;$('fPri').value=s.pri;$('fNo').value=s.no;$('fEq').value=s.eq;$('fMemo').value=s.memo;
  const ts=[...new Set(teams.map(t=>t['조']).concat(shapes.map(x=>x.team)).filter(Boolean))];
  $('fTeam').innerHTML=ts.map(t=>`<option value="${esc(t)}">${esc(t)}조</option>`).join('');$('fTeam').value=s.team;
  $('fMeasure').textContent=(s.kind==='길'?'길이 ':'면적 ')+fmt(s,measure(s));drawMap();$('form').scrollIntoView({block:'nearest'})}
function changed(){saveDraft();renderLists();drawMap();if(sel)$('fMeasure').textContent=(sel.kind==='길'?'길이 ':'면적 ')+fmt(sel,measure(sel))}
['fName','fEq','fMemo'].forEach(id=>$(id).addEventListener('input',()=>{if(!sel)return;sel[{fName:'name',fEq:'eq',fMemo:'memo'}[id]]=$(id).value;saveDraft();renderLists()}));
$('fNo').addEventListener('change',()=>{if(sel){sel.no=+$('fNo').value||sel.no;changed()}});
$('fPri').addEventListener('change',()=>{if(sel){sel.pri=+$('fPri').value;changed()}});
$('fTeam').addEventListener('change',()=>{if(sel){sel.team=$('fTeam').value;changed()}});
$('fKind').addEventListener('change',()=>{if(!sel)return;const k=$('fKind').value;if(k==='구역'&&sel.path.length<3){$('fKind').value=sel.kind;$('hint').textContent='구역은 점이 3개 이상 있어야 해요.';return}sel.kind=k;changed()});
$('closeForm').addEventListener('click',()=>select(null));
$('delBtn').addEventListener('click',()=>{if(!sel)return;if($('delBtn').dataset.ok!=='1'){$('delBtn').dataset.ok='1';$('delBtn').textContent='한 번 더 누르면 지워져요';setTimeout(()=>{$('delBtn').dataset.ok='';$('delBtn').textContent='이 도형 지우기'},6000);return}
  shapes=shapes.filter(x=>x!==sel);$('delBtn').dataset.ok='';$('delBtn').textContent='이 도형 지우기';sel=null;$('form').hidden=true;clearHandles();changed()});
$('moveBtn').addEventListener('click',()=>{if(!sel||!map)return;clearHandles();const k=kakao.maps;
  sel.path.forEach((p,i)=>{const m=new k.Marker({position:new k.LatLng(p[0],p[1]),draggable:true,zIndex:5});m.setMap(map);handles.push(m);
    k.event.addListener(m,'dragend',()=>{const q=m.getPosition();sel.path[i]=[q.getLat(),q.getLng()];changed()})});
  $('hint').textContent='빨간 핀을 끌어서 꼭짓점을 옮기세요. 다 옮기면 닫기를 누르세요.'});

function startDraw(kind){if(!map)return;if(draw)endDraw(false);select(null);document.body.classList.add('drawing');draw={kind,path:[],tmp:null,dots:[]};
  $('undoPt').disabled=true;$('finish').disabled=true;
  $('hint').textContent=kind==='길'?'지도를 눌러 길의 점을 차례로 찍고, 다 찍으면 그리기 완료를 누르세요.':'지도를 눌러 구역 모서리를 차례로 찍고, 다 찍으면 그리기 완료를 누르세요.'}
function addPt(q){if(!draw)return;draw.path.push([q.getLat(),q.getLng()]);drawTmp()}
function drawTmp(){const k=kakao.maps;if(draw.tmp)draw.tmp.setMap(null);draw.dots.forEach(d=>d.setMap(null));draw.dots=[];
  const path=draw.path.map(p=>new k.LatLng(p[0],p[1]));
  draw.tmp=draw.kind==='길'||draw.path.length<3?new k.Polyline({path,strokeWeight:5,strokeColor:'#111',strokeOpacity:.8,strokeStyle:'shortdash'}):new k.Polygon({path,strokeWeight:3,strokeColor:'#111',strokeStyle:'shortdash',fillColor:'#111',fillOpacity:.12});
  draw.tmp.setMap(map);setTimeout(raiseVectors,0);
  draw.path.forEach(p=>{const d=document.createElement('div');d.className='vtx';const o=new k.CustomOverlay({position:new k.LatLng(p[0],p[1]),content:d,xAnchor:.5,yAnchor:.5,zIndex:6});o.setMap(map);draw.dots.push(o)});
  const need=draw.kind==='길'?2:3;$('undoPt').disabled=!draw.path.length;$('finish').disabled=draw.path.length<need;
  if(draw.path.length>=2){const s={kind:draw.path.length>=3?draw.kind:'길',path:draw.path};$('hint').textContent=s.kind===draw.kind?(draw.kind==='길'?'지금까지 길이 ':'지금까지 면적 ')+fmt(s,measure(s)):'점을 하나 더 찍으면 면적이 나와요.'}}
function endDraw(save){if(!draw)return;const d=draw;draw=null;document.body.classList.remove('drawing');if(d.tmp)d.tmp.setMap(null);d.dots.forEach(o=>o.setMap(null));
  $('undoPt').disabled=true;$('finish').disabled=true;
  if(save){const no=Math.max(0,...shapes.map(s=>s.no))+1;const s={id:'n'+Date.now(),no,kind:d.kind,pri:3,name:d.kind==='길'?'새 길 '+no:'새 구역 '+no,team:(teams[0]||{})['조']||'A',memo:'',eq:'',path:d.path,url:''};shapes.push(s);changed();select(s);$('hint').textContent='이름·순위·조를 정해 주세요.'}
  else $('hint').textContent='길이나 구역을 누르면 고칠 수 있어요.'}
$('drawLine').addEventListener('click',()=>startDraw('길'));
$('drawArea').addEventListener('click',()=>startDraw('구역'));
$('undoPt').addEventListener('click',()=>{if(draw&&draw.path.length){draw.path.pop();drawTmp()}});
$('finish').addEventListener('click',()=>endDraw(true));

async function copyOut(){const csv=toCSV(shapes);const ta=$('copyArea');ta.value=csv;
  try{await navigator.clipboard.writeText(csv);$('copyMsg').textContent='복사했어요. GitHub 구간.csv 열기를 눌러 내용을 전부 지우고 붙여 넣은 뒤 Commit 하세요. 반영되면 이 휴대폰의 임시 저장은 자동으로 정리돼요.'}
  catch(e){ta.hidden=false;ta.focus();ta.select();$('copyMsg').textContent='자동 복사가 안 돼서 아래 칸에 내용을 띄웠어요. 길게 눌러 전체 선택 후 복사하세요.'}}
$('copyBtn').addEventListener('click',copyOut);
$('draftCopy').addEventListener('click',()=>{if(!editing)$('editBtn').click();copyOut()});
$('draftDrop').addEventListener('click',()=>{if($('draftDrop').dataset.ok!=='1'){$('draftDrop').dataset.ok='1';$('draftDrop').textContent='한 번 더 누르면 버려요';return}
  try{localStorage.removeItem(DRAFT)}catch(e){}shapes=fromRows(parseCSV(orig));sel=null;$('form').hidden=true;clearHandles();$('draftDrop').dataset.ok='';$('draftDrop').textContent='수정 버리기';changed()});

$('editBtn').addEventListener('click',()=>{editing=!editing;$('editBtn').setAttribute('aria-pressed',editing);$('editor').hidden=!editing;
  if(!editing){endDraw(false);select(null)}else if(!map)$('hint').textContent='지도가 열려야 그릴 수 있어요. 키를 먼저 확인해 주세요.'});
$('filt').addEventListener('click',e=>{const b=e.target.closest('button[data-p]');if(!b)return;cur=+b.dataset.p;document.querySelectorAll('#filt button[data-p]').forEach(x=>x.setAttribute('aria-pressed',x===b));drawMap()});


/* ---------- 정원지도 겹치기 ---------- */
const GKEY='seoulforest-garden-align-v1';
let gpts=[],gorig='',gImg=null,gOv=null,gAff=null,gMarks=[],gW=0,gH=0;
const gCSV=()=>'기준점,그림x,그림y,위도,경도\n'+gpts.map(p=>[p.name,Math.round(p.x),Math.round(p.y),p.lat.toFixed(6),p.lng.toFixed(6)].map(cell).join(',')).join('\n')+'\n';
function gFromRows(rows){return rows.map(r=>({name:r['기준점']||'',x:+r['그림x'],y:+r['그림y'],lat:+r['위도'],lng:+r['경도']})).filter(p=>[p.x,p.y,p.lat,p.lng].every(isFinite))}
function solve3(A,b){/* 최소제곱: (A^T A) w = A^T b, 3x3 */
  const M=[[0,0,0],[0,0,0],[0,0,0]],v=[0,0,0];
  A.forEach((r,i)=>{for(let j=0;j<3;j++){v[j]+=r[j]*b[i];for(let k=0;k<3;k++)M[j][k]+=r[j]*r[k]}});
  const det=m=>m[0][0]*(m[1][1]*m[2][2]-m[1][2]*m[2][1])-m[0][1]*(m[1][0]*m[2][2]-m[1][2]*m[2][0])+m[0][2]*(m[1][0]*m[2][1]-m[1][1]*m[2][0]);
  const D=det(M);if(Math.abs(D)<1e-12)return null;
  return [0,1,2].map(c=>det(M.map((row,i)=>row.map((x,j)=>j===c?v[i]:x)))/D)}
function gFit(){if(gpts.length<3){gAff=null;return}
  const A=gpts.map(p=>[p.x,p.y,1]);const la=solve3(A,gpts.map(p=>p.lat)),lo=solve3(A,gpts.map(p=>p.lng));gAff=la&&lo?{la,lo}:null}
const gTo=(x,y)=>[gAff.la[0]*x+gAff.la[1]*y+gAff.la[2],gAff.lo[0]*x+gAff.lo[1]*y+gAff.lo[2]];
function gPlace(){
  if(!map||!gAff||!gImg||!gW)return;const k=kakao.maps,pr=map.getProjection();
  const c=(x,y)=>{const q=gTo(x,y);return pr.containerPointFromCoords(new k.LatLng(q[0],q[1]))};
  const p0=c(0,0),p1=c(gW,0),p2=c(0,gH);
  const a=(p1.x-p0.x)/gW,b=(p1.y-p0.y)/gW,cc=(p2.x-p0.x)/gH,d=(p2.y-p0.y)/gH;
  gImg.style.transform=`matrix(${a},${b},${cc},${d},0,0)`;
  const q=gTo(0,0);if(gOv)gOv.setPosition(new k.LatLng(q[0],q[1]));
  gImg.style.opacity=$('gOp').value/100;gImg.style.display=$('gOn').checked?'block':'none';
  raiseVectors();
}
function raiseVectors(){/* 그린 선·면이 정원지도 그림 위에 보이도록 */
  try{const root=$('kmap'),svg=root.querySelector('svg'),img=gImg;if(!svg||!img)return;
    const anc=new Set();let p=img.parentElement;while(p&&p!==root){anc.add(p);p=p.parentElement}anc.add(root);
    let s=svg;while(s.parentElement&&!anc.has(s.parentElement))s=s.parentElement;
    let o=img;while(o.parentElement&&o.parentElement!==s.parentElement)o=o.parentElement;
    if(o.parentElement===s.parentElement&&o!==s){const z=parseInt(getComputedStyle(o).zIndex)||0;if((parseInt(s.style.zIndex)||0)<=z)s.style.zIndex=z+1}}catch(e){}}
function gInit(){
  const k=kakao.maps;gImg=document.createElement('img');gImg.className='gimg';gImg.alt='서울숲 정원지도';
  gImg.onload=()=>{gW=gImg.naturalWidth;gH=gImg.naturalHeight;gPlace()};
  const box=document.createElement('div');box.style.cssText='position:relative;width:0;height:0;pointer-events:none';box.appendChild(gImg);
  gOv=new k.CustomOverlay({position:new k.LatLng(37.545,127.04),content:box,xAnchor:0,yAnchor:0,zIndex:0,clickable:false});gOv.setMap(map);
  gImg.src='정원지도.jpg?t='+Date.now();
  k.event.addListener(map,'zoom_changed',gPlace);k.event.addListener(map,'idle',gPlace);
}
function gSave(){const csv=gCSV();try{if(csv===gorig)localStorage.removeItem(GKEY);else localStorage.setItem(GKEY,csv)}catch(e){}}
function gShowMarks(on){gMarks.forEach(m=>m.setMap(null));gMarks=[];if(!on||!map)return;const k=kakao.maps;
  gpts.forEach(p=>{const q=gTo(p.x,p.y);const m=new k.Marker({position:new k.LatLng(q[0],q[1]),draggable:true,title:p.name,zIndex:6});m.setMap(map);gMarks.push(m);
    k.event.addListener(m,'dragend',()=>{const ll=m.getPosition();p.lat=ll.getLat();p.lng=ll.getLng();gFit();gPlace();gSave();
      gMarks.forEach((mm,i)=>{const r=gTo(gpts[i].x,gpts[i].y);if(mm!==m)mm.setPosition(new k.LatLng(r[0],r[1]))});$('gMsg').textContent=p.name+' 위치를 옮겼어요.'})})}
$('gOn').addEventListener('change',gPlace);$('gOp').addEventListener('input',gPlace);$('pOn').addEventListener('change',drawMap);
$('gAlign').addEventListener('click',()=>{const on=$('gAlign').getAttribute('aria-pressed')!=='true';$('gAlign').setAttribute('aria-pressed',on);$('alignBox').hidden=!on;if(on){$('gOn').checked=true;gPlace()}gShowMarks(on)});
$('gCopy').addEventListener('click',async()=>{const csv=gCSV();try{await navigator.clipboard.writeText(csv);$('gMsg').textContent='복사했어요. GitHub 정원지도맞춤.csv 내용을 전부 지우고 붙여 넣은 뒤 Commit 하면 모두에게 반영돼요.'}catch(e){$('gArea').value=csv;$('gArea').hidden=false;$('gArea').select();$('gMsg').textContent='아래 칸 내용을 길게 눌러 복사하세요.'}});
$('gReset').addEventListener('click',()=>{try{localStorage.removeItem(GKEY)}catch(e){}gpts=gFromRows(parseCSV(gorig));gFit();gPlace();gShowMarks($('gAlign').getAttribute('aria-pressed')==='true');$('gMsg').textContent='처음 맞춤으로 되돌렸어요.'});

function boot(key){
  const sc=document.createElement('script');
  sc.src='https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey='+encodeURIComponent(key);
  sc.onload=()=>kakao.maps.load(()=>{
    $('keybox').classList.remove('on');
    map=new kakao.maps.Map($('kmap'),{center:new kakao.maps.LatLng(37.5449,127.0392),level:4});
    map.addControl(new kakao.maps.ZoomControl(),kakao.maps.ControlPosition.RIGHT);
    map.addControl(new kakao.maps.MapTypeControl(),kakao.maps.ControlPosition.TOPRIGHT);
    kakao.maps.event.addListener(map,'click',e=>{if(draw)addPt(e.latLng)});
    gInit();drawMap();renderLists();
  });
  sc.onerror=()=>{$('keybox').classList.add('on');$('keymsg').textContent='지도를 불러오지 못했어요. 키, 등록한 도메인, 카카오맵 사용 설정(ON)을 확인하세요.'};
  document.head.appendChild(sc);
}
$('keygo').addEventListener('click',()=>{const v=$('keyin').value.trim();if(!v)return;try{localStorage.setItem('seoulforest-kakao-key',v)}catch(e){}boot(v)});

(async()=>{
  try{
    const [sr,pr,tr,gr]=await Promise.all([fetch(encodeURIComponent('구간.csv')+'?t='+Date.now(),{cache:'no-store'}).then(r=>r.text()),load('지점.csv'),load('조.csv'),load('정원지도맞춤.csv').catch(()=>[])]);
    gpts=gFromRows(gr);gorig=gCSV();let gd=null;try{gd=localStorage.getItem(GKEY)}catch(e){}if(gd&&gd!==gorig)gpts=gFromRows(parseCSV(gd));gFit();
    orig=toCSV(fromRows(parseCSV(sr)));points=pr;teams=tr;
    let d=null;try{d=localStorage.getItem(DRAFT)}catch(e){}
    if(d&&d!==orig){shapes=fromRows(parseCSV(d));$('draft').hidden=false}
    else{if(d)try{localStorage.removeItem(DRAFT)}catch(e){};shapes=fromRows(parseCSV(orig))}
  }catch(e){$('list').textContent='자료 파일을 읽지 못했어요: '+e.message}
  renderLists();
  let k0=(window.KAKAO_KEY||'').trim();try{k0=k0||localStorage.getItem('seoulforest-kakao-key')||''}catch(e){}
  if(k0)boot(k0);else $('keybox').classList.add('on');
})();
})();
