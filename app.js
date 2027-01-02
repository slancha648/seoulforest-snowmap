/* 서울숲 정원지도 — 데이터는 구간.csv, 지점.csv, 조.csv 에서 읽습니다. */
(function(){
'use strict';
const HEX={1:'#e8251a',2:'#1240e0',3:'#2f8a4c'};
const col=p=>`var(--p${p})`;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const GIKEY='seoulforest-garden-info-v1',GIF=[['tree','giTree','수목'],['fac','giFac','시설'],['wat','giWat','관수시설'],['etc','giEtc','기타']];
let GI={},GIL={};try{GIL=JSON.parse(localStorage.getItem(GIKEY)||'{}')||{}}catch(e){GIL={}}
const DRAFT='seoulforest-snow-draft-v3';try{localStorage.removeItem('seoulforest-snow-draft-v2')}catch(e){}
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
const toCSV=list=>[HEAD.join(',')].concat(list.map(s=>[s.no,s.kind,s.pri,s.name,s.team,s.memo,s.eq,(s.parts||[s.path]).map(r=>r.map(p=>p[0].toFixed(6)+' '+p[1].toFixed(6)).join(' / ')).join(' // '),s.url].map(cell).join(','))).join('\n')+'\n';
const parsePath=s=>String(s||'').split('/').map(x=>x.trim().split(/\s+/).map(Number)).filter(a=>a.length==2&&a.every(isFinite));

async function load(name){const r=await fetch(encodeURIComponent(name),{cache:'no-cache'});if(!r.ok)throw new Error(name+' 읽기 실패');return parseCSV(await r.text())}

let paths=[],qa=null;
let shapes=[],points=[],teams=[],orig='',cur=0,map=null,editing=false;
let LOCK=localStorage.getItem('sfLock')==='1';   // 잠금: 지도 이동·확대만, 정원·구간은 안 눌림
function setLock(v){LOCK=v;try{localStorage.setItem('sfLock',v?'1':'0')}catch(e){}const b=$('lockBtn');if(b){b.setAttribute('aria-pressed',v);b.textContent=v?'🔒 잠김':'🔓 잠금';b.title=v?'눌러서 풀면 정원·구간을 누를 수 있어요':'켜면 지도 이동·확대만 되고 정원·구간이 눌리지 않아요'}
  if(v){if(typeof penOff==='function')penOff();if(typeof csel!=='undefined'&&csel&&typeof closeC==='function'){keepCur();closeC()}if(editing&&$('editBtn'))$('editBtn').click()}}
let DATA=false,objs=[],hits=[],lpAt=0,tapAt=0,sel=null,draw=null,handles=[];

function fromRows(rows){return rows.map((r,i)=>({id:'s'+i+'_'+Math.random().toString(36).slice(2,7),no:+r['번호']||i+1,kind:['구역','정원'].includes(r['종류'])?r['종류']:'길',pri:[1,2,3].includes(+r['순위'])?+r['순위']:3,name:r['이름']||'',team:r['조']||'',memo:r['설명']||'',eq:r['장비']||'',path:parsePath(r['좌표']),parts:String(r['좌표']||'').includes('//')?String(r['좌표']).split('//').map(parsePath).filter(a=>a.length>=3):null,url:r['카카오맵링크']||''})).filter(s=>s.path.length>=(s.kind==='길'?2:3))}

function saveDraft(){const csv=toCSV(shapes);try{if(csv===orig)localStorage.removeItem(DRAFT);else localStorage.setItem(DRAFT,JSON.stringify({base:orig,csv}))}catch(e){}$('draft').hidden=(csv===orig)}

/* 길이·면적: 카카오 지도 계산을 쓰고, 지도가 없으면 근사 계산 */
function measure(s){
  if(s.parts&&s.parts.length>1)return s.parts.reduce((a,r)=>a+measure({kind:s.kind,path:r}),0);
  if(map){const k=kakao.maps,ll=s.path.map(p=>new k.LatLng(p[0],p[1]));
    if(s.kind==='길')return new k.Polyline({path:ll}).getLength();
    return new k.Polygon({path:ll}).getArea()}
  const R=6371000,rad=x=>x*Math.PI/180,lat0=rad(s.path[0][0]);
  const xy=s.path.map(p=>[R*rad(p[1])*Math.cos(lat0),R*rad(p[0])]);
  if(s.kind==='길'){let d=0;for(let i=1;i<xy.length;i++)d+=Math.hypot(xy[i][0]-xy[i-1][0],xy[i][1]-xy[i-1][1]);return d}
  let a=0;for(let i=0;i<xy.length;i++){const j=(i+1)%xy.length;a+=xy[i][0]*xy[j][1]-xy[j][0]*xy[i][1]}return Math.abs(a)/2}
const fmt=(s,v)=>s.kind==='길'?Math.round(v).toLocaleString('ko-KR')+' m':Math.round(v).toLocaleString('ko-KR')+' ㎡';

function renderLists(){
  const snow=shapes.filter(s=>s.kind!=='정원'),gall=shapes.filter(s=>s.kind==='정원').sort((a,b)=>a.no-b.no),gard=gall.filter(s=>gcat(s)!=='녹지대'),green=gall.filter(s=>gcat(s)==='녹지대');
  const sorted=[...snow].sort((a,b)=>a.no-b.no);
  [1,2,3].forEach(p=>$('c'+p).textContent=snow.filter(s=>s.pri===p).length);
  const nn=v=>Math.round(v).toLocaleString('ko-KR');let gt=0;
  if($('gsecN'))$('gsecN').textContent=gard.length?gard.length+'곳':'';
  const gopen=$('gsec')&&$('gsec').open;   // 접혀 있으면 표는 안 만듦(첫 화면 가볍게)
  if($('gardens')&&gopen)$('gardens').innerHTML=!gard.length?'<p class="empty">정원이 없어요.</p>':'<table><thead><tr><th>번호</th><th class="name">정원</th><th class="name">분류</th><th>면적(㎡)</th><th class="name">코멘트</th></tr></thead><tbody>'+gard.map(s=>{const v=measure(s);gt+=v;return `<tr id="L${s.id}" data-g="${s.id}" style="cursor:pointer"><td>${esc(s.no)}</td><td class="name"><span class="gdot" style="background:${gcol(s)}"></span>${esc(s.name)}<br><small>${esc(s.memo.split(' · ').slice(1).join(' · '))}</small></td><td class="name">${esc(gcat(s))}</td><td>${nn(v)}</td><td class="name">${esc(ctxt(s))}</td></tr>`}).join('')+`<tr class="tot"><td></td><td class="name">합계 ${gard.length}곳</td><td></td><td>${nn(gt)}</td><td></td></tr>`+(green.length?'<tr class="sub"><td></td><td class="name" colspan="4">녹지대 (정원 아님, 합계에서 뺌)</td></tr>'+green.map(s=>`<tr id="L${s.id}" data-g="${s.id}" style="cursor:pointer"><td>${esc(s.no)}</td><td class="name"><span class="gdot" style="background:${gcol(s)}"></span>${esc(s.name)}</td><td class="name">녹지대</td><td>${nn(measure(s))}</td><td class="name">${esc(ctxt(s))}</td></tr>`).join(''):'')+'</tbody></table>';
  if($('gardens')&&gopen){if(window.stackLabel)stackLabel($('gardens'))}
  if($('gardens')&&gopen)$('gardens').querySelectorAll('tr[data-g]').forEach(tr=>tr.addEventListener('click',()=>{const s=shapes.find(x=>x.id===tr.dataset.g);if(!s)return;if(map){const p=s.path.reduce((a,q)=>[a[0]+q[0]/s.path.length,a[1]+q[1]/s.path.length],[0,0]);map.setCenter(new kakao.maps.LatLng(p[0],p[1]))}openC(s);$('kmap').scrollIntoView({block:'start'})}));
  if(DATA&&gall.length){const liveK=new Set(gall.concat(paths).map(ckey));let pr=0;for(const k in cmt)if(!liveK.has(k)){delete cmt[k];pr++}if(pr)try{localStorage.setItem(CKEY,JSON.stringify(cmt))}catch(e){}}
  giCount();
  const titles=['','1순위 진입·중앙축','2순위 시설 연결로','3순위 숲 안쪽 구역'];
  $('list').innerHTML=!snow.length?'<p class="empty">아직 그린 길·구역이 없어요. 지도 아래 지도 편집을 눌러 그려 주세요.</p>':[1,2,3].map(p=>`<div class="pri" style="--c:${col(p)}"><h2 style="font-size:22px">${titles[p]}</h2>`+sorted.filter(s=>s.pri===p).map(s=>`<div class="seg" id="L${s.id}" style="--c:${col(p)}"><div class="n">${esc(s.no)}</div><div><div class="t">${esc(s.name)} · ${esc(s.team)}조</div><div class="d">${esc(s.memo)} · ${s.kind} ${fmt(s,measure(s))}<br>장비: ${esc(s.eq)}</div></div>${s.url?`<a href="${esc(s.url)}" target="_blank" rel="noopener">카카오맵</a>`:''}</div>`).join('')+'</div>').join('');
  const tn=[...new Set(teams.map(t=>t['조']).concat(snow.map(s=>s.team)).filter(Boolean))];
  $('teams').innerHTML=tn.map(k=>{const t=teams.find(x=>x['조']===k)||{};return `<div class="team"><h3>${esc(k)}조</h3><p class="note">${esc(t['담당구역']||'')}</p><ol>${sorted.filter(s=>s.team===k).map(s=>`<li><span style="color:${col(s.pri)};font-weight:800">${esc(s.no)}</span> ${esc(s.name)}</li>`).join('')}</ol><p><b>조장</b> ${esc(t['조장']||'—')}<br><b>조원</b> ${esc(t['조원']||'—')}<br><b>장비</b> ${esc(t['맡은장비']||'—')}</p></div>`}).join('');
  const sum={};let tot={len:0,area:0};
  snow.forEach(s=>{const k=s.team+'|'+s.pri;sum[k]=sum[k]||{len:0,area:0};const v=measure(s);if(s.kind==='길'){sum[k].len+=v;tot.len+=v}else{sum[k].area+=v;tot.area+=v}});
  const n=v=>Math.round(v).toLocaleString('ko-KR');
  let h='<thead><tr><th class="name">조</th><th>순위</th><th>길 길이(m)</th><th>구역 면적(㎡)</th></tr></thead><tbody>';
  tn.forEach(t=>[1,2,3].forEach(p=>{const v=sum[t+'|'+p];if(v)h+=`<tr><td class="name">${esc(t)}조</td><td>${p}순위</td><td>${n(v.len)}</td><td>${n(v.area)}</td></tr>`}));
  tn.forEach(t=>{let l=0,a=0;[1,2,3].forEach(p=>{const v=sum[t+'|'+p];if(v){l+=v.len;a+=v.area}});h+=`<tr class="sub"><td class="name">${esc(t)}조 합계</td><td></td><td>${n(l)}</td><td>${n(a)}</td></tr>`});
  h+=`<tr class="tot"><td class="name">전체</td><td></td><td>${n(tot.len)}</td><td>${n(tot.area)}</td></tr></tbody>`;
  $('sum').innerHTML=h;
}

function jump(s){const el=$('L'+s.id);if(!el)return;document.querySelectorAll('.hi').forEach(x=>x.classList.remove('hi'));el.classList.add('hi');el.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'})}

const ANCH={'위':[.5,1.4],'아래':[.5,-.5],'왼쪽':[1.08,.5],'오른쪽':[-.08,.5]};
function drawMap(){
  if(!map)return;const k=kakao.maps,LL=p=>new k.LatLng(p[0],p[1]);
  objs.forEach(o=>o.setMap(null));objs=[];hits=[];
  for(const s of paths){
    const lay=s.z?'uOn':(s.dk||s.br)?'dOn':'wOn';   // 데크·다리와 이름 확인 구역은 산책로와 따로 켜고 끔
    if(!($(lay)&&$(lay).checked)&&csel!==s)continue;
    const on=csel===s,c=s.z?'#868e96':s.sep?'#868e96':s.dk?'#a5662b':s.br?'#5f3dc4':s.wide?'#0b7285':'#0c8599';
    const eg=geoOf(s);   // 이 기기에서 옮기거나 새로 그린 모양
    const o=new k.Polygon({path:(eg||s.rings).map(r=>r.map(LL)),strokeWeight:eg?3:on?3:(s.sep||s.z?2:1),strokeColor:eg?'#e8251a':on?'#111':c,strokeOpacity:.9,strokeStyle:s.wide||s.sep||s.z?'shortdash':'solid',fillColor:c,fillOpacity:on?.55:(s.sep?.08:s.z?.1:s.wide?.12:.32),zIndex:0});
    o.setMap(map);objs.push(o);hits.push({rings:eg||s.rings,go:()=>openC(s)});k.event.addListener(o,'click',e=>{if(LOCK||Date.now()-tapAt<600)return;if(draw){if(e&&e.latLng)addPt(e.latLng);return}openC(s)});
    if(map.getLevel()<=2||on){const d=document.createElement('div');d.className='plab'+(cmt[ckey(s)]?' has':'');d.textContent=s.z?s.name:s.no+(s.br||s.dk?' '+s.name:'')+(cmt[ckey(s)]?' 💬':'');d.addEventListener('click',()=>{if(LOCK)return;if(draw)return;openC(s)});
      const lo=new k.CustomOverlay({position:LL(s.label),content:d,xAnchor:.5,yAnchor:.5,zIndex:2});lo.setMap(map);objs.push(lo)}
  }
  if(qa&&$('qOn')&&$('qOn').checked&&$('wOn')&&$('wOn').checked)for(const q of qa.issues){
    const o=new k.Circle({center:LL(q.label),radius:5,strokeWeight:2,strokeColor:'#e03131',strokeOpacity:1,fillColor:'#e03131',fillOpacity:.15,zIndex:3});o.setMap(map);objs.push(o);
    if(map.getLevel()<=3){const d=document.createElement('div');d.className='qlab';d.textContent=q.no+' '+q.type;d.title=q.msg;
      d.addEventListener('click',ev=>{ev.stopPropagation();if(LOCK)return;d.classList.toggle('open');d.textContent=d.classList.contains('open')?q.no+' '+q.msg:q.no+' '+q.type});
      const lo=new k.CustomOverlay({position:LL(q.label),content:d,xAnchor:.5,yAnchor:1.6,zIndex:4});lo.setMap(map);objs.push(lo)}
  }
  for(const s of shapes){
    const gd=s.kind==='정원';
    if(cur&&!gd&&s.pri!==cur)continue;
    if(gd&&$('gOn')&&!$('gOn').checked&&!(sel&&sel.id===s.id))continue;
    const eg=gd?geoOf(s):null,on=sel&&sel.id===s.id,c=gd?gcol(s):HEX[s.pri],path=eg?eg.map(r=>r.map(LL)):gd&&s.parts?s.parts.map(r=>r.map(LL)):s.path.map(LL);let o;
    const unsure=gd&&/위치 확인 필요|이름 확인 필요/.test(s.memo);   // 자리·이름이 확실하지 않은 정원은 점선·옅은 색
    if(gd)o=new k.Polygon({path,strokeWeight:eg?4:on?4:(unsure?3:2),strokeColor:eg?'#e8251a':c,strokeOpacity:1,strokeStyle:unsure&&!on?'shortdash':'solid',fillColor:c,fillOpacity:OUTL?0:(on?.65:unsure?.22:.5)});
    else if(s.kind==='길')o=new k.Polyline({path,strokeWeight:on?11:(s.pri==1?8:6),strokeColor:c,strokeOpacity:on?1:.85});
    else o=new k.Polygon({path,strokeWeight:on?4:3,strokeColor:c,strokeOpacity:.9,strokeStyle:on?'solid':'dash',fillColor:c,fillOpacity:on?.3:.15});
    o.setMap(map);objs.push(o);if(s.kind!=='길')hits.push({rings:eg||(gd&&s.parts?s.parts:[s.path]),go:()=>editing?select(s):(s.kind==='정원'?openC(s):jump(s))});k.event.addListener(o,'click',e=>{if(LOCK||Date.now()-tapAt<600)return;if(draw){if(e&&e.latLng)addPt(e.latLng);return}editing?select(s):(s.kind==='정원'?openC(s):jump(s))});
    let la=0,lo=0;
    if(s.kind==='길'){const m=s.path.length>2?s.path[Math.floor(s.path.length/2)]:[(s.path[0][0]+s.path[1][0])/2,(s.path[0][1]+s.path[1][1])/2];la=m[0];lo=m[1]}
    else{s.path.forEach(p=>{la+=p[0];lo+=p[1]});la/=s.path.length;lo/=s.path.length}
    if(gd&&cmt[ckey(s)]&&s!==csel){const cd=document.createElement('div');cd.className='cbadge';cd.textContent='💬';const co=new k.CustomOverlay({position:new k.LatLng(la,lo),content:cd,xAnchor:.5,yAnchor:1.4,zIndex:4});co.setMap(map);objs.push(co)}
    if(gd){if(map.getLevel()>2&&!on)continue;const g=document.createElement('div');g.className='glab';g.textContent=s.name+(unsure?(/이름 확인 필요/.test(s.memo)?' (이름 확인 필요)':' (위치 확인 필요)'):'');g.addEventListener('click',()=>{if(LOCK)return;if(draw)return;editing?select(s):(s.kind==='정원'?openC(s):jump(s))});
      const gl=new k.CustomOverlay({position:new k.LatLng(la,lo),content:g,xAnchor:.5,yAnchor:.5,zIndex:3});gl.setMap(map);objs.push(gl);continue}
    const d=document.createElement('div');d.className='badge';d.style.background=c;d.textContent=s.no;
    d.addEventListener('click',()=>{if(LOCK)return;if(draw)return;editing?select(s):(s.kind==='정원'?openC(s):jump(s))});
    const b=new k.CustomOverlay({position:new k.LatLng(la,lo),content:d,xAnchor:.5,yAnchor:.5,zIndex:3});b.setMap(map);objs.push(b);
  }
  if($('pOn')&&$('pOn').checked)for(const p of points){
    const la=+p['위도'],lo=+p['경도'];if(!isFinite(la)||!isFinite(lo))continue;
    const a=ANCH[p['이름표']]||ANCH['위'];const d=document.createElement('div');d.className='ov';d.textContent=p['지점'];
    const o=new k.CustomOverlay({position:new k.LatLng(la,lo),content:d,xAnchor:a[0],yAnchor:a[1],zIndex:2});o.setMap(map);objs.push(o);
    const dot=document.createElement('div');dot.className='dot';
    const o2=new k.CustomOverlay({position:new k.LatLng(la,lo),content:dot,xAnchor:.5,yAnchor:.5,zIndex:2});o2.setMap(map);objs.push(o2);
  }
  sketchObjs(k);
  if(gmode==='vert')gHandles(k,LL);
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
$('fKind').addEventListener('change',()=>{if(!sel)return;const k=$('fKind').value;if(k!=='길'&&sel.path.length<3){$('fKind').value=sel.kind;$('hint').textContent='구역은 점이 3개 이상 있어야 해요.';return}sel.kind=k;changed()});
$('closeForm').addEventListener('click',()=>select(null));
$('delBtn').addEventListener('click',()=>{if(!sel)return;if($('delBtn').dataset.ok!=='1'){$('delBtn').dataset.ok='1';$('delBtn').textContent='한 번 더 누르면 지워져요';setTimeout(()=>{$('delBtn').dataset.ok='';$('delBtn').textContent='이 도형 지우기'},6000);return}
  shapes=shapes.filter(x=>x!==sel);$('delBtn').dataset.ok='';$('delBtn').textContent='이 도형 지우기';sel=null;$('form').hidden=true;clearHandles();changed()});
$('moveBtn').addEventListener('click',()=>{if(!sel||!map)return;clearHandles();const k=kakao.maps;
  if(sel.parts){$('hint').textContent='여러 조각으로 된 정원은 꼭짓점 옮기기를 쓸 수 없어요. 코멘트로 알려 주세요.';return}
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
  try{localStorage.removeItem(DRAFT)}catch(e){}shapes=fromRows(parseCSV(orig));sel=null;$('form').hidden=true;clearHandles();$('draftDrop').dataset.ok='';$('draftDrop').textContent='저장소 것으로 되돌리기';changed()});

$('editBtn').addEventListener('click',()=>{if(LOCK&&!editing){setLock(false)}editing=!editing;$('editBtn').setAttribute('aria-pressed',editing);$('editor').hidden=!editing;
  if(!editing){endDraw(false);select(null)}else if(!map)$('hint').textContent='지도가 열려야 그릴 수 있어요. 키를 먼저 확인해 주세요.'});
$('filt').addEventListener('click',e=>{const b=e.target.closest('button[data-p]');if(!b)return;cur=+b.dataset.p;document.querySelectorAll('#filt button[data-p]').forEach(x=>x.setAttribute('aria-pressed',x===b));drawMap()});


/* ---------- 정원 색 ---------- */
const QS=new URLSearchParams(location.search),OUTL=QS.has('outline');
const GCOL={'작가정원':'#2b7bd6','참여정원':'#5f9e2f','동행정원':'#e0607a','매력정원':'#f08c1a','기타':'#8a63c2','녹지대':'#7d9a7d'};
const gcat=s=>(s.memo.split(' · ')[0]||'').trim();
const gcol=s=>GCOL[gcat(s)]||'#555';
function raiseVectors(){}
/* ---------- 정원 코멘트 + 스케치 ---------- */
const CKEY='seoulforest-garden-comments-v2';let cmt={};
try{cmt=JSON.parse(localStorage.getItem(CKEY)||'null')||null}catch(e){cmt=null}
if(!cmt){cmt={};try{const o=JSON.parse(localStorage.getItem('seoulforest-garden-comments-v1')||'{}')||{};for(const k in o)if(o[k])cmt[k]={t:String(o[k]),sk:[]}}catch(e){}}
for(const k in cmt){const v=cmt[k];if(typeof v==='string')cmt[k]={t:v,sk:[]};else if(!v||(!v.t&&!(v.sk&&v.sk.length)&&!(v.o&&Object.keys(v.o).length)))delete cmt[k];else{v.t=v.t||'';v.sk=Array.isArray(v.sk)?v.sk:[]}}
/* 반영 끝난 정원: 이 시각 전에 남긴 코멘트·그림은 열 때 자동으로 지움 */
const APPLIED={"1":"2026-12-31T01:45:00Z","2":"2026-12-30T11:41:00Z","3":"2027-01-01T15:07:00Z","5":"2026-12-30T04:19:00Z","6":"2026-12-30T10:57:00Z","7":"2026-12-30T04:19:00Z","8":"2026-12-30T11:41:00Z","9":"2026-12-30T11:41:00Z","10":"2026-12-30T11:41:00Z","11":"2026-12-30T11:41:00Z","12":"2026-12-30T10:44:00Z","13":"2026-12-30T04:19:00Z","14":"2026-12-30T11:50:00Z","15":"2026-12-30T10:57:00Z","16":"2026-12-30T10:57:00Z","17":"2026-12-30T10:57:00Z","18":"2026-12-30T10:44:00Z","19":"2026-12-31T00:45:00Z","20":"2026-12-31T00:45:00Z","21":"2026-12-30T11:58:00Z","22":"2026-12-30T10:44:00Z","23":"2026-12-30T11:50:00Z","24":"2026-12-30T11:50:00Z","25":"2027-01-02T07:41:00Z","26":"2026-12-31T05:40:00Z","27":"2026-12-31T05:40:00Z","28":"2026-12-31T02:30:00Z","29":"2026-12-30T11:15:00Z","30":"2026-12-30T11:41:00Z","31":"2026-12-30T10:57:00Z","32":"2026-12-30T10:44:00Z","33":"2026-12-30T10:44:00Z","34":"2026-12-30T11:15:00Z","35":"2026-12-30T11:58:00Z","36":"2026-12-31T05:25:00Z","37":"2026-12-30T10:44:00Z","38":"2026-12-30T11:58:00Z","39":"2026-12-30T02:04:00Z","40":"2027-01-01T15:07:00Z","42":"2026-12-30T11:58:00Z","43":"2026-12-30T04:19:00Z","44":"2026-12-30T11:58:00Z","45":"2026-12-30T04:19:00Z","46":"2026-12-30T02:04:00Z","47":"2026-12-30T02:04:00Z","48":"2026-12-30T11:15:00Z","49":"2026-12-30T10:28:00Z","50":"2026-12-30T02:04:00Z","51":"2026-12-30T10:57:00Z","52":"2026-12-30T10:28:00Z","53":"2026-12-30T10:57:00Z","54":"2026-12-30T10:44:00Z","55":"2026-12-30T10:57:00Z","56":"2027-01-02T07:41:00Z","58":"2026-12-30T10:28:00Z","59":"2026-12-30T02:04:00Z","60":"2027-01-02T07:41:00Z","61":"2027-01-02T07:41:00Z","63":"2026-12-30T10:57:00Z","64":"2026-12-30T11:50:00Z","65":"2026-12-30T10:57:00Z","66":"2026-12-30T11:50:00Z","67":"2026-12-31T02:30:00Z","B2":"2027-01-01T15:07:00Z","D1":"2027-01-02T00:38:00Z","D2":"2027-01-02T00:38:00Z","B1":"2027-01-01T15:07:00Z","70":"2027-01-01T15:07:00Z","71":"2027-01-01T15:07:00Z","72":"2027-01-02T00:38:00Z","73":"2027-01-02T00:38:00Z","74":"2027-01-01T15:07:00Z","75":"2027-01-01T15:07:00Z","77":"2027-01-02T00:38:00Z","P44":"2027-01-01T15:07:00Z","78":"2027-01-02T00:38:00Z","P74":"2027-01-02T00:38:00Z","P72":"2027-01-02T00:38:00Z","79":"2027-01-02T07:41:00Z","80":"2027-01-02T07:41:00Z","81":"2027-01-02T07:41:00Z"};
let cGone=0;for(const k in cmt){const a=APPLIED[k.split('|')[0]];if(a&&(cmt[k].at||0)<Date.parse(a)){delete cmt[k];cGone++}}
if(cGone)try{localStorage.setItem(CKEY,JSON.stringify(cmt))}catch(e){}
const ckey=s=>s.no+'|'+s.name;let csel=null,csk=[],live=null,stroke=null,cgeo=null;
const geoOf=s=>{if(csel===s&&cgeo)return cgeo;const v=cmt[ckey(s)];return v&&v.g?v.g:null};
const ctxt=s=>{const v=cmt[ckey(s)];if(!v)return'';const ot=optTxt(v.o);return (ot?ot+(v.t?' ':''):'')+v.t+(v.sk.length?(v.t?' ':'')+'(그림 '+v.sk.length+')':'')+(v.g?' (모양 바꿈)':'')};
function cStore(){try{localStorage.setItem(CKEY,JSON.stringify(cmt))}catch(e){}giCount()}
function toast(t){const el=$('toast');el.textContent=t;el.hidden=false;clearTimeout(toast.h);toast.h=setTimeout(()=>el.hidden=true,1800)}
const OPT={k:['이동','변 맞춤','크기','자르기','새로 그림'],m:['도착점','기준선','경계 꼭짓점','삭제 위치'],p:['북쪽 끝','남쪽 끝','동쪽 끝','서쪽 끝','북쪽 변','남쪽 변','동쪽 변','서쪽 변'],a:['점까지 딱','조금(약 5m)','많이(약 20m)','반으로','80%']};
const OTIP={'이동':'모양 그대로 옮김','변 맞춤':'한쪽 변만 길·경계에 붙임','크기':'전체를 줄이거나 키움','자르기':'넘어간 부분만 잘라냄','새로 그림':'그린 모양 그대로 교체','도착점':'정원의 어느 부분이 이 점으로 와야 함','기준선':'이 점이 있는 길에 정원 변을 붙임','경계 꼭짓점':'그린 점들이 곧 새 모양','삭제 위치':'이 점 근처 부분을 잘라냄'};
let copt={};
function optTxt(o){if(!o)return'';const p=[o.k,o.m,(o.m==='도착점'||o.m==='기준선')?o.p:'',o.a].filter(Boolean);return p.length?'['+p.join('/')+']':''}
function chipSync(){for(const g of ['k','m','p','a'])for(const b of document.querySelectorAll('#ch'+g.toUpperCase()+' button'))b.setAttribute('aria-pressed',copt[g]===b.dataset.v?'true':'false');
  $('cPartW').hidden=!(copt.m==='도착점'||copt.m==='기준선');if(document.activeElement!==$('cAmt'))$('cAmt').value=copt.a||''}
for(const g of ['k','m','p','a']){const box=$('ch'+g.toUpperCase());for(const v of OPT[g]){const b=document.createElement('button');b.type='button';b.textContent=v;b.dataset.v=v;if(OTIP[v])b.title=OTIP[v];b.setAttribute('aria-pressed','false');
  b.addEventListener('click',()=>{copt[g]=copt[g]===v?'':v;if(g==='a')$('cAmt').value=copt.a;chipSync()});box.appendChild(b)}}
$('cAmt').addEventListener('input',()=>{copt.a=$('cAmt').value.trim();chipSync()});
$('cAmt').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();saveC()}else if(e.key==='Escape')closeC()});
function curOpt(){const o={};for(const g of ['k','m','p','a'])if(copt[g])o[g]=copt[g];if(!(o.m==='도착점'||o.m==='기준선'))delete o.p;return o}
function keepCur(){if(!csel)return;const k=ckey(csel),t=$('cText').value.trim(),o=curOpt(),ho=Object.keys(o).length>0;if(t||csk.length||ho||cgeo){const old=cmt[k],n={t,sk:csk.map(x=>x.slice())};if(ho)n.o=o;if(cgeo)n.g=cgeo.map(r=>r.map(p=>[+p[0].toFixed(7),+p[1].toFixed(7)]));n.at=(old&&old.t===n.t&&JSON.stringify(old.sk)===JSON.stringify(n.sk)&&JSON.stringify(old.o||{})===JSON.stringify(o)&&JSON.stringify(old.g||null)===JSON.stringify(n.g||null))?(old.at||0):Date.now();cmt[k]=n}else delete cmt[k];cStore()}
// 정원 정보: 모두에게 보이는 것은 정원정보.json, 이 기기에서 고친 것은 GIL(복사해서 보내면 반영)
const giOf=s=>GIL[s.no]||GI[s.no]||{};
function giCount(){if($('cCount'))$('cCount').textContent=(typeof cmt==='object'&&cmt?Object.keys(cmt).length:0)+Object.keys(GIL).length+(window.SFF&&SFF.pendN?SFF.pendN():0)}
function giFill(s){const v=giOf(s);GIF.forEach(([k,id])=>{$(id).value=v[k]||''});const has=GIF.some(([k])=>v[k]);
  $('giSum').textContent=GIL[s.no]?'(이 기기에서 고침, 아직 공유 전)':has?'':'';$('gi').open=has;$('giMsg').textContent=''}
function giSave(){if(!csel)return;const n={};GIF.forEach(([k,id])=>{const t=$(id).value.trim();if(t)n[k]=t});const base=GI[csel.no]||{};
  const same=GIF.every(([k])=>(n[k]||'')===(base[k]||''));if(same)delete GIL[csel.no];else GIL[csel.no]=n;
  try{localStorage.setItem(GIKEY,JSON.stringify(GIL))}catch(e){}giCount();
  $('giSum').textContent=GIL[csel.no]?'(이 기기에서 고침, 아직 공유 전)':'';$('giMsg').textContent=same?'바뀐 내용이 없어요.':'이 기기에 저장했어요. 아래 "모아서 복사"로 보내면 모두에게 보이게 반영해요.';toast(same?'바뀐 내용 없음':'정보를 저장했어요')}
$('giSave').addEventListener('click',giSave);
function openC(s){if(Date.now()-lpAt<900)return;if(csel&&csel!==s)keepCur();penOff();gOff();csel=s;sel=s;const v=cmt[ckey(s)];csk=v?v.sk.map(x=>x.slice()):[];cgeo=v&&v.g?v.g.map(r=>r.map(p=>p.slice())):null;$('cGeoReset').hidden=!cgeo;copt=Object.assign({},v&&v.o||{});
  giFill(s);$('cName').innerHTML=esc(s.no+'. '+s.name)+'<small>'+esc(gcat(s))+' · 면적 '+fmt(s,measure(s))+'</small>';$('cText').value=v?v.t:'';$('cAmt').value='';chipSync();$('cbox').hidden=false;drawMap();
  const r=$('kmap').getBoundingClientRect();if(r.top<0||r.top>innerHeight*.5)$('kmap').scrollIntoView({block:'start'});if(matchMedia('(pointer:fine)').matches)setTimeout(()=>$('cText').focus({preventScroll:true}),30)}
function closeC(){penOff();gOff();copt={};csel=null;sel=null;csk=[];cgeo=null;$('cbox').hidden=true;drawMap();renderLists()}
function saveC(){if(!csel)return;keepCur();const n=csel.name,has=!!cmt[ckey(csel)];$('cMsg').textContent=has?n+' 코멘트를 저장했어요.':n+' 코멘트를 지웠어요.';toast(has?'저장했어요':'지웠어요');closeC()}
$('cSave').addEventListener('click',saveC);
$('cText').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();saveC()}else if(e.key==='Escape')closeC()});
$('cDel').addEventListener('click',()=>{if(!csel)return;$('cText').value='';csk=[];copt={};cgeo=null;saveC()});
$('cClose').addEventListener('click',()=>{keepCur();closeC()});
/* ---- 모양 고치기: ✥ 옮기기(끌기) · ✏️ 모양 새로 그리기(톡톡 꼭짓점) ---- */
let XZ=1,gmode=null,gbase=null,gprev=null,gpts=[],gd0=null,graf=0;
const baseGeo=s=>s.rings?s.rings.map(r=>r.map(p=>p.slice())):s.parts?s.parts.map(r=>r.map(p=>p.slice())):[s.path.map(p=>p.slice())];
function gInfo(){if(gmode==='vert'){$('gInfo').textContent='흰 점을 끌어 꼭짓점을 옮기세요. 변 가운데 작은 점을 끌면 꼭짓점이 늘고, 흰 점을 두 번 톡톡 누르면 지워져요';$('gUndo').hidden=!ghist.length;return}
  $('gInfo').textContent=gmode==='move'?'손가락으로 끌어 옮기세요. 확대·축소는 오른쪽 +/- 버튼':(gpts.length?'꼭짓점 '+gpts.length+'개'+(gpts.length<3?' · 3개 이상 찍어 주세요':' · 다 찍었으면 ✓ 완료'):'지도를 톡톡 눌러 새 모양의 꼭짓점을 차례로 찍으세요 (끌면 지도 이동)');$('gUndo').hidden=gmode==='move'}
function gOn(m){if(!map||!csel||LOCK)return;penOff();gmode=m;gprev=cgeo;gbase=cgeo?cgeo.map(r=>r.map(p=>p.slice())):baseGeo(csel);gpts=[];ghist=[];gtap=null;if(m==='move'||m==='vert')cgeo=gbase.map(r=>r.map(p=>p.slice()));
  if(m==='vert')viewFit([].concat(...gbase));   // 꼭짓점을 잡기 쉽게: 작게 보일 때만 확대, 이미 확대한 화면은 그대로(축소·돋보기 해제 안 함)
  $('cbox').hidden=true;$('gedit').hidden=false;$('gedit').classList.toggle('tap',m==='shape');$('gbar').hidden=false;gInfo();drawMap();ezSync()}
function gEnd(){setTimeout(ezSync,0);gmode=null;hobjs.forEach(o=>o.setMap(null));hobjs=[];gd0=null;$('gedit').hidden=true;$('gbar').hidden=true;if(csel)$('cbox').hidden=false;$('cGeoReset').hidden=!cgeo;drawMap()}
function gOff(){if(!gmode)return;cgeo=gprev;gEnd()}
let ghist=[],gtap=null,hobjs=[];
function gHit(e){const c=cpt(e);let best=null,bd=26/XZ;const g=cgeo;if(!g)return null;
  g.forEach((ring,r)=>ring.forEach((p,i)=>{const a=llPt(p),d=Math.hypot(a.x-c.x,a.y-c.y);if(d<bd){bd=d;best={r,i,mid:false}}}));
  if(!best)g.forEach((ring,r)=>ring.forEach((p,i)=>{const q=ring[(i+1)%ring.length],a=llPt([(p[0]+q[0])/2,(p[1]+q[1])/2]),d=Math.hypot(a.x-c.x,a.y-c.y);if(d<bd*.8){bd=d;best={r,i,mid:true}}}));
  return best}
function gHandles(k,LL){hobjs.forEach(o=>o.setMap(null));hobjs=[];if(!cgeo)return;
  cgeo.forEach(ring=>ring.forEach((p,i)=>{const q=ring[(i+1)%ring.length];
    const d=document.createElement('div');d.className='vh';const o=new k.CustomOverlay({position:LL(p),content:d,xAnchor:.5,yAnchor:.5,zIndex:9});o.setMap(map);hobjs.push(o);objs.push(o);
    const m=document.createElement('div');m.className='vh mid';const o2=new k.CustomOverlay({position:LL([(p[0]+q[0])/2,(p[1]+q[1])/2]),content:m,xAnchor:.5,yAnchor:.5,zIndex:8});o2.setMap(map);hobjs.push(o2);objs.push(o2)}))}
$('cMove').addEventListener('click',()=>gOn('move'));
$('cVert').addEventListener('click',()=>gOn('vert'));
$('cShape').addEventListener('click',()=>gOn('shape'));
$('cGeoReset').addEventListener('click',()=>{cgeo=null;$('cGeoReset').hidden=true;drawMap();toast('원래 모양으로 돌렸어요. 저장을 눌러야 남아요')});
$('gUndo').addEventListener('click',()=>{if(gmode==='vert'){if(ghist.length)cgeo=JSON.parse(ghist.pop());gInfo();drawMap();return}gpts.pop();cgeo=gpts.length?[gpts.slice()]:null;gInfo();drawMap()});
$('gCancel').addEventListener('click',gOff);
$('gOk').addEventListener('click',()=>{if(gmode==='shape'&&gpts.length<3){toast('꼭짓점을 3개 이상 찍어 주세요');return}
  const m=gmode;if(m==='shape')cgeo=[gpts.slice()];copt.k=m==='move'?'이동':m==='vert'?'변 맞춤':'새로 그림';chipSync();gEnd();toast(m==='move'?'옮긴 자리로 보여요. 저장을 눌러 남기세요':'고친 모양으로 보여요. 저장을 눌러 남기세요')});
const ge=$('gedit');
ge.addEventListener('pointerdown',e=>{if(!map)return;e.preventDefault();try{ge.setPointerCapture(e.pointerId)}catch(_){}gd0={x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY,ll:ptLL(e),moved:false,geo:(cgeo||gbase).map(r=>r.map(p=>p.slice()))};
  if(gmode==='vert'){gd0.hit=gHit(e);if(gd0.hit){ghist.push(JSON.stringify(cgeo));if(ghist.length>40)ghist.shift()}}});
ge.addEventListener('pointermove',e=>{if(!gd0)return;if(!gd0.moved&&Math.hypot(e.clientX-gd0.x0,e.clientY-gd0.y0)<6)return;gd0.moved=true;
  if(gmode==='move'){const q=ptLL(e),dla=q[0]-gd0.ll[0],dln=q[1]-gd0.ll[1];cgeo=gd0.geo.map(r=>r.map(p=>[p[0]+dla,p[1]+dln]));if(!graf)graf=requestAnimationFrame(()=>{graf=0;drawMap()})}
  else if(gmode==='vert'&&gd0.hit){const q=ptLL(e);const g=cgeo;const h=gd0.hit;if(h.mid&&!h.done){g[h.r].splice(h.i+1,0,q);h.i=h.i+1;h.mid=false;h.done=true}else g[h.r][h.i]=q;if(!graf)graf=requestAnimationFrame(()=>{graf=0;drawMap()})}
  else{panPx((e.clientX-gd0.x)/XZ,(e.clientY-gd0.y)/XZ);gd0.x=e.clientX;gd0.y=e.clientY}});
ge.addEventListener('pointerup',e=>{if(gd0&&!gd0.moved&&gmode==='shape'){gpts.push(ptLL(e));cgeo=[gpts.slice()];gInfo();drawMap()}
  else if(gd0&&gmode==='vert'){const h=gd0.hit;if(h&&!gd0.moved){ghist.pop();if(!h.mid){const now=Date.now();if(gtap&&gtap.r===h.r&&gtap.i===h.i&&now-gtap.t<450){if(cgeo[h.r].length>3){ghist.push(JSON.stringify(cgeo));cgeo[h.r].splice(h.i,1);toast('꼭짓점을 지웠어요')}else toast('꼭짓점은 3개 이상 있어야 해요');gtap=null}else gtap={r:h.r,i:h.i,t:now}}}gInfo();drawMap()}
  gd0=null});
ge.addEventListener('pointercancel',()=>{gd0=null});
ge.addEventListener('wheel',e=>{if(!map)return;e.preventDefault();e.deltaY>0?zOut():zIn()},{passive:false});
ge.addEventListener('sfpinch',()=>{if(gd0&&gd0.moved&&(gmode==='move'||gmode==='vert'))cgeo=gd0.geo;gd0=null;drawMap()});
/* ⛶ 크게 보기: 지도를 화면 가득 */
$('fsBtn').addEventListener('click',()=>{const w=document.querySelector('.mwrap');const on=!w.classList.contains('full');w.classList.toggle('full',on);$('fsBtn').textContent=on?'✕':'⛶';$('fsBtn').setAttribute('aria-label',on?'크게 보기 끝':'지도 크게 보기');document.body.style.overflow=on?'hidden':'';if(map){const c=map.getCenter();setTimeout(()=>{map.relayout();map.setCenter(c)},50)}});
/* 펜: 지도 위에 손으로 그리기 */
function penOn(){if(!map||!csel)return;setTimeout(ezSync,0);$('pen').hidden=false;$('penHint').hidden=false;$('cPen').setAttribute('aria-pressed','true');$('cPen').textContent='🖊 그리기 끝';$('cUndo').hidden=false;map.setDraggable(false)}
function penOff(){if($('pen').hidden)return;setTimeout(ezSync,0);$('pen').hidden=true;$('penHint').hidden=true;$('cPen').setAttribute('aria-pressed','false');$('cPen').textContent='🖊 메모';$('cUndo').hidden=true;stroke=null;if(live){live.setMap(null);live=null}if(map)map.setDraggable(true)}
$('cPen').addEventListener('click',()=>{if(LOCK)return;$('pen').hidden?penOn():penOff()});
$('cUndo').addEventListener('click',()=>{if(csk.length){csk.pop();drawMap()}});
let lastTap=null;
function cpt(e){const el=$('kmap'),r=el.getBoundingClientRect(),W=el.offsetWidth,H=el.offsetHeight;return {x:W/2+(e.clientX-(r.left+r.width/2))/XZ,y:H/2+(e.clientY-(r.top+r.height/2))/XZ}}
function ptLL(e){const c=cpt(e);const q=map.getProjection().coordsFromContainerPoint(new kakao.maps.Point(c.x,c.y));return [q.getLat(),q.getLng()]}
/* 화면 맞추기 규칙(R30): 자동으로 맞출 때 절대 축소하지 않고 돋보기도 풀지 않는다. lv 지금 단계, xz 돋보기, w·h 도형이 지금 보이는 크기(px), aw·ah 쓸 수 있는 크기 */
function fitLevel(lv,xz,w,h,aw,ah){while(lv>1&&w*2<=aw&&h*2<=ah){lv--;w*=2;h*=2}if(lv<=1&&w<aw*.5&&h<ah*.5)xz=Math.max(xz,Math.min(2,xz*Math.min(aw/w,ah/h)));return [lv,Math.round(xz*10)/10]}
function viewFit(pts){if(!map||!pts.length)return;const el=$('kmap'),W=el.offsetWidth,H=el.offsetHeight,P=pts.map(llPt);
  const xs=P.map(p=>p.x),ys=P.map(p=>p.y),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  const [lv,xz]=fitLevel(map.getLevel(),XZ,Math.max(8,(x1-x0)*XZ),Math.max(8,(y1-y0)*XZ),W-60,H-170);
  const vw=W/XZ/2,vh=H/XZ/2,cx=(x0+x1)/2,cy=(y0+y1)/2,seen=x0>=W/2-vw&&x1<=W/2+vw&&y0>=H/2-vh&&y1<=H/2+vh;
  if(!seen||lv!==map.getLevel()||xz!==XZ)map.setCenter(map.getProjection().coordsFromContainerPoint(new kakao.maps.Point(cx,cy)));
  if(lv!==map.getLevel())map.setLevel(lv,{animate:{duration:280}});if(xz!==XZ)setXZ(xz)}
/* 두 손가락 한 번의 움직임(R30): 1단계에선 돋보기로 키우고, 돋보기 1배에서 더 오므리면 카카오 단계를 올려 전체 화면까지 돌아간다 */
function pinchStep(lv,s,r){if(lv<=1){const t=s*r;if(t>=1)return [1,Math.min(4,t),false];if(t<.75)return [2,1,true];return [1,1,false]}
  if(r<.74)return [Math.min(14,lv+1),1,true];if(r>1.35)return [lv-1,1,true];return [lv,1,false]}
function panPx(dx,dy){const el=$('kmap');const q=map.getProjection().coordsFromContainerPoint(new kakao.maps.Point(el.offsetWidth/2-dx,el.offsetHeight/2-dy));map.setCenter(q)}   // 부드러운 panBy는 연속 호출 때 거리가 씹혀서 바로 옮김
function llPt(p){const q=map.getProjection().containerPointFromCoords(new kakao.maps.LatLng(p[0],p[1]));return {x:q.x,y:q.y}}
const penEl=$('pen');
penEl.addEventListener('pointerdown',e=>{if(!map)return;e.preventDefault();try{penEl.setPointerCapture(e.pointerId)}catch(_){}stroke={pts:[ptLL(e)],x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY};
  live=new kakao.maps.Polyline({path:[],strokeWeight:4,strokeColor:'#e8251a',strokeOpacity:1});live.setMap(map)});
penEl.addEventListener('pointermove',e=>{if(!stroke)return;if(Math.hypot(e.clientX-stroke.x,e.clientY-stroke.y)<3)return;stroke.x=e.clientX;stroke.y=e.clientY;stroke.pts.push(ptLL(e));live.setPath(stroke.pts.map(p=>new kakao.maps.LatLng(p[0],p[1])))});
let stroke0=null;function endStroke(){if(!stroke)return;const pts=stroke.pts;stroke0={x:stroke.x0,y:stroke.y0};stroke=null;if(live){live.setMap(null);live=null}if(pts.length>=2){csk.push(simplify(pts,1.2));drawMap()}else if(pts.length===1){const t=Date.now(),q=stroke0;if(lastTap&&t-lastTap.t<450&&Math.hypot(q.x-lastTap.x,q.y-lastTap.y)<8){lastTap=null;return}lastTap={t,x:q.x,y:q.y};csk.push(pts);drawMap()}}
penEl.addEventListener('pointerup',endStroke);penEl.addEventListener('dblclick',e=>e.preventDefault());penEl.addEventListener('pointercancel',endStroke);
penEl.addEventListener('wheel',e=>{if(!map)return;e.preventDefault();e.deltaY>0?zOut():zIn()},{passive:false});
function simplify(pts,tol){if(pts.length<3)return pts;const la0=pts[0][0]*Math.PI/180,X=p=>[p[1]*88200*Math.cos(la0)/Math.cos(37.545*Math.PI/180),p[0]*111000];const xy=pts.map(X);const keep=new Array(pts.length).fill(false);keep[0]=keep[pts.length-1]=true;
  (function dp(i,j){let m=-1,d=0;const[a,b]=[xy[i],xy[j]];const L=Math.hypot(b[0]-a[0],b[1]-a[1])||1e-9;for(let k=i+1;k<j;k++){const t=Math.abs((b[0]-a[0])*(a[1]-xy[k][1])-(a[0]-xy[k][0])*(b[1]-a[1]))/L;if(t>d){d=t;m=k}}if(d>tol){keep[m]=true;dp(i,m);dp(m,j)}})(0,pts.length-1);
  return pts.filter((_,i)=>keep[i])}
function sketchObjs(k){/* 저장된 그림 + 지금 열린 정원의 그림 */
  const draw1=(sk,cur)=>sk.forEach(line=>{const path=line.map(p=>new k.LatLng(p[0],p[1]));let o;
    if(line.length===1){const d=document.createElement('div');d.className='cdot';o=new k.CustomOverlay({position:path[0],content:d,xAnchor:.5,yAnchor:.5,zIndex:5})}
    else o=new k.Polyline({path,strokeWeight:cur?4:3,strokeColor:'#e8251a',strokeOpacity:cur?1:.8,strokeStyle:cur?'solid':'shortdash'});o.setMap(map);objs.push(o)});
  if(!csel)for(const key in cmt)draw1(cmt[key].sk||[],false)
  if(csel)draw1(csk,true)}
$('cCopy').addEventListener('click',async()=>{keepCur();const g=shapes.filter(s=>s.kind==='정원');const by=new Map(g.map(s=>[ckey(s),s]));
  const keys=Object.keys(cmt).sort((a,b)=>(parseFloat(a)||0)-(parseFloat(b)||0));
  const ik=Object.keys(GIL).sort((a,b)=>(parseFloat(a)||0)-(parseFloat(b)||0));
  const pt=window.SFF&&SFF.pendText?SFF.pendText():'';
  if(!keys.length&&!ik.length&&!pt){$('cMsg').textContent='아직 남긴 코멘트나 정원 정보가 없어요. 지도에서 정원을 눌러 주세요.';return}
  const f=p=>p[0].toFixed(6)+','+p[1].toFixed(6);const lines=[];
  keys.forEach(k=>{const v=cmt[k];const ot=optTxt(v.o);lines.push(k.replace('|','. ')+': '+([ot,v.t].filter(Boolean).join(' ')||(v.g?'(모양 바꿈)':'(그림만)')));(v.sk||[]).forEach((l,i)=>lines.push('   그림'+(i+1)+': '+l.map(f).join(' ')));(v.g||[]).forEach((r,i)=>lines.push('   새 모양'+(v.g.length>1?i+1:'')+': '+r.map(f).join(' ')))});
  let txt=keys.length?'서울숲 정원 코멘트 ('+keys.length+'곳)\n'+lines.join('\n'):'';
  if(ik.length){const nm=new Map(g.map(s=>[String(s.no),s.name]));const il=[];ik.forEach(k=>{const v=GIL[k];il.push(k+'. '+(nm.get(String(k))||''));GIF.forEach(([f2,,lb])=>{if(v[f2])il.push('   '+lb+': '+v[f2].replace(/\n/g,' / '))})});
    txt+=(txt?'\n\n':'')+'서울숲 정원 정보 ('+ik.length+'곳)\n'+il.join('\n')}
  if(pt)txt+=(txt?'\n\n':'')+pt;
  try{await navigator.clipboard.writeText(txt);$('cMsg').textContent=(keys.length+ik.length+(window.SFF?SFF.pendN():0))+'건을 복사했어요. 대화창에 붙여 넣어 주세요.';$('cArea').hidden=true;toast('복사했어요. 대화창에 붙여 넣어 주세요')}
  catch(e){$('cArea').value=txt;$('cArea').hidden=false;$('cArea').select();$('cMsg').textContent='아래 칸을 전체 선택해서 복사해 주세요.'}});


if($('gOn'))$('gOn').addEventListener('change',()=>drawMap());
['wOn','dOn','uOn'].forEach(i=>{if($(i))$(i).addEventListener('change',()=>drawMap())});
if($('qOn'))$('qOn').addEventListener('change',()=>drawMap());
if($('pOn'))$('pOn').addEventListener('change',()=>drawMap());
/* 첫 화면 시간 재기: 주소에 ?perf=1 을 붙이면 제목에 표시 */
const PF={};function perf(k){PF[k]=Math.round(performance.now());if(!QS.has('perf'))return;const r=performance.getEntriesByType('resource');const kb=Math.round(r.reduce((a,x)=>a+(x.transferSize||0),0)/1024);document.title='지도 '+(PF.map||'-')+'ms · 자료 '+(PF.data||'-')+'ms · 요청 '+r.length+' · '+kb+'KB'}
function boot(key){
  const sc=document.createElement('script');
  sc.src='https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey='+encodeURIComponent(key);
  sc.onload=()=>kakao.maps.load(()=>{
    $('keybox').classList.remove('on');
    const CLEAN=QS.has('clean');   // 산책로 추출용 캡처: 정원·산책로·검사 표시와 지도 버튼을 모두 숨김
    if(CLEAN)['gOn','wOn','dOn','uOn','qOn','pOn'].forEach(i=>{if($(i))$(i).checked=false});
    if(QS.has('qa')&&!CLEAN){['qLab','qNote'].forEach(i=>{if($(i))$(i).hidden=false});if($('qOn'))$('qOn').checked=true}   // 자동 검사 표시는 ?qa=1 주소로 열 때만(관리자용)
    const cq=(QS.get('c')||'').split(',').map(Number),lq=+QS.get('lv');
    map=new kakao.maps.Map($('kmap'),{center:new kakao.maps.LatLng(cq.length==2&&cq.every(isFinite)?cq[0]:37.5450,cq.length==2&&cq.every(isFinite)?cq[1]:127.0390),level:lq>0?lq:3});
    if(!CLEAN){map.addControl(new kakao.maps.ZoomControl(),kakao.maps.ControlPosition.RIGHT);
    map.addControl(new kakao.maps.MapTypeControl(),kakao.maps.ControlPosition.TOPRIGHT)}
    kakao.maps.event.addListener(map,'click',e=>{if(LOCK||Date.now()-tapAt<600)return;if(draw)addPt(e.latLng)});
    kakao.maps.event.addListener(map,'zoom_changed',()=>{if(map.getLevel()>1&&XZ>1)setXZ(1);xzUI();if(!draw)drawMap()});xzUI();drawMap();renderLists();perf('map');
  });
  sc.onerror=()=>{$('keybox').classList.add('on');$('keymsg').textContent='지도를 불러오지 못했어요. 키, 등록한 도메인, 카카오맵 사용 설정(ON)을 확인하세요.'};
  document.head.appendChild(sc);
}
$('keygo').addEventListener('click',()=>{const v=$('keyin').value.trim();if(!v)return;try{localStorage.setItem('seoulforest-kakao-key',v)}catch(e){}boot(v)});

(async()=>{
  let k0=(window.KAKAO_KEY||'').trim();try{k0=k0||localStorage.getItem('seoulforest-kakao-key')||''}catch(e){}
  if(k0)boot(k0);else $('keybox').classList.add('on');   // 지도는 자료를 기다리지 않고 바로 불러옴
  const J=n=>fetch(encodeURIComponent(n),{cache:'no-cache'}).then(r=>{if(!r.ok)throw new Error(n);return r.json()});
  const PJ=J('산책로.json').catch(()=>null),ZJ=J('확인구역.json').catch(()=>null),GJ=J('정원정보.json').catch(()=>({})),QJ=QS.has('qa')?J('산책로_검사.json').catch(()=>null):Promise.resolve(null);
  try{
    const [sr,pr,tr]=await Promise.all([fetch(encodeURIComponent('구간.csv'),{cache:'no-cache'}).then(r=>r.text()),load('지점.csv'),load('조.csv')]);
    orig=toCSV(fromRows(parseCSV(sr)));points=pr;teams=tr;
    let d=null;try{d=JSON.parse(localStorage.getItem(DRAFT)||'null')}catch(e){d=null}
    if(d&&d.base===orig&&d.csv&&d.csv!==orig){shapes=fromRows(parseCSV(d.csv));$('draft').hidden=false;if($('adv'))$('adv').open=true}
    else{try{localStorage.removeItem(DRAFT)}catch(e){};shapes=fromRows(parseCSV(orig))}
  }catch(e){$('list').textContent='자료 파일을 읽지 못했어요: '+e.message}
  try{const pj=await PJ;
    paths=pj.segments.map(p=>{const w=p.kind==='넓은 면',sp=p.kind==='떨어진 포장면',br=p.kind==='다리',dk=p.kind==='데크'||p.kind==='데크길',nm=dk?(p.name||p.kind):br?(p.name||'다리'):sp?'떨어진 포장면(산책로 아님)':w?(p.surface==='무대'?'넓은 면(무대)':'넓은 면(광장·운동장)'):'산책로';return {id:'path_'+p.id,no:p.id,name:nm,kind:'산책로',wide:w,sep:sp,br:br,dk:dk,memo:nm+' · '+(w||sp||br||dk?'면적 약 '+p.area_m2+'㎡':'폭 약 '+p.width_m+'m'),path:p.rings[0],rings:p.rings,label:p.label}})}catch(e){paths=[]}
  try{const zj=await ZJ;   // 업무구분도에만 있고 이름이 불분명한 칸
    paths=paths.concat(zj.zones.map(z=>({id:'zone_'+z.id,no:z.id,name:z.name,kind:'산책로',z:true,memo:'이름 확인 필요 구역 · 면적 약 '+z.area_m2+'㎡',path:z.rings[0],rings:z.rings,label:z.label})))}catch(e){}
  try{GI=(await GJ)||{}}catch(e){GI={}}giCount();
  try{qa=await QJ;if($('qCnt'))$('qCnt').textContent=qa.issues.length}catch(e){qa=null}
  DATA=true;renderLists();if(map)drawMap();perf('data');
})();
if(cGone&&$('cMsg'))$('cMsg').textContent='반영이 끝난 정원 '+cGone+'곳의 코멘트·그림은 지웠어요.';
if($('gsec'))$('gsec').addEventListener('toggle',()=>{if($('gsec').open)renderLists()});
if($('lockBtn')){$('lockBtn').addEventListener('click',()=>setLock(!LOCK));setLock(LOCK)}
/* ---- 돋보기 확대: 카카오는 1단계까지만 확대되므로 그 뒤는 지도 화면 자체를 키워서 보여 줌(손을 떼도 유지) ---- */
function setXZ(v){XZ=Math.max(1,Math.min(4,v));const el=$('kmap');el.style.transform=XZ>1?'scale('+XZ+')':'';el.style.setProperty('--ix',String(1/XZ));if(map)map.setDraggable(XZ<=1);xzUI()}
function xzUI(){const lv=map?map.getLevel():9;$('xzBox').hidden=!(lv<=1||XZ>1);$('xzLab').textContent=XZ>1?'×'+(Math.round(XZ*10)/10):'더 크게';$('xzOut').hidden=XZ<=1}
$('xzIn').addEventListener('click',()=>setXZ(XZ<1.5?1.5:XZ<2?2:XZ<3?3:4));
$('xzOut').addEventListener('click',()=>setXZ(XZ>3?3:XZ>2?2:XZ>1.5?1.5:1));
(function(){const w=document.querySelector('.mwrap');let pz=null,pn=null;
  const own=t=>t.closest&&t.closest('#gedit,#pen,#fpad,button,#cbox,#gbar,#fmini,#fForm,#fCard,#isBox,#isCard,#isSheet,.sheet');
  const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
  w.addEventListener('touchstart',e=>{if(!map)return;if(e.touches.length===2&&(map.getLevel()<=1||XZ>1)&&!own(e.target)){pz={d:dist(e.touches),s:XZ};$('kmap').classList.add('pinching');e.stopPropagation();e.preventDefault()}},{capture:true,passive:false});
  w.addEventListener('touchmove',e=>{if(!pz)return;e.stopPropagation();e.preventDefault();if(e.touches.length<2)return;const d=dist(e.touches),[lv,xz,re]=pinchStep(map.getLevel(),pz.s,d/pz.d);
    if(lv!==map.getLevel()){if(XZ!==1)setXZ(1);map.setLevel(lv,{animate:{duration:220}})}else if(lv<=1)setXZ(xz);if(re)pz={d,s:1}},{capture:true,passive:false});   // 예전엔 1단계에서 오므려도 돋보기만 1배로 멈춰 지도가 안 줄었음
  w.addEventListener('touchend',e=>{if(!pz)return;e.stopPropagation();if(e.touches.length===0){$('kmap').classList.remove('pinching');if(map.getLevel()<=1)setXZ(XZ<1.1?1:XZ);pz=null}},{capture:true,passive:false});
  // 키운 상태에서 한 손가락으로 끌면 손가락만큼만 움직이게 직접 이동
  w.addEventListener('pointerdown',e=>{if(XZ>1&&!own(e.target)&&!pz)pn={x:e.clientX,y:e.clientY,id:e.pointerId}},true);
  w.addEventListener('pointermove',e=>{if(!pn||pz||e.pointerId!==pn.id)return;panPx((e.clientX-pn.x)/XZ,(e.clientY-pn.y)/XZ);pn.x=e.clientX;pn.y=e.clientY},true);
  ['pointerup','pointercancel'].forEach(t=>w.addEventListener(t,()=>{pn=null},true));
})();
/* ---- 확대·축소 한 단계: 카카오 단계 → 1단계 뒤엔 돋보기 ---- */
const ANI={animate:{duration:280}};   // 단계 바꿀 때 부드럽게(예전엔 한 번에 뚝 바뀜)
function zIn(){if(!map)return;const lv=map.getLevel();if(lv>1)map.setLevel(lv-1,ANI);else setXZ(XZ<1.5?1.5:XZ<2?2:XZ<3?3:4)}
function zOut(){if(!map)return;if(XZ>1)setXZ(XZ>3?3:XZ>2?2:XZ>1.5?1.5:1);else map.setLevel(map.getLevel()+1,ANI)}
function ezSync(){const on=['gedit','pen','fpad'].some(i=>$(i)&&!$(i).hidden);$('ezBox').hidden=!on}
$('ezIn').addEventListener('click',zIn);$('ezOut').addEventListener('click',zOut);
/* 고치기·그리기 판(#gedit·#pen·#fpad) 위 두 손가락 벌리기/오므리기 = 확대/축소 */
['gedit','pen','fpad'].forEach(id=>{const el=$(id);if(!el)return;const pts=new Map();let pz=null;
  const d=()=>{const a=[...pts.values()];return Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)};
  el.addEventListener('pointerdown',e=>{pts.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pts.size===2){pz={d0:d()};el.dispatchEvent(new Event('sfpinch'));e.stopImmediatePropagation()}},true);
  el.addEventListener('pointermove',e=>{if(!pts.has(e.pointerId))return;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});if(!pz)return;e.stopImmediatePropagation();if(pts.size<2)return;const r=d()/pz.d0;
    if(r>1.35){zIn();pz.d0=d()}else if(r<0.74){zOut();pz.d0=d()}},true);
  const up=e=>{pts.delete(e.pointerId);if(pz){e.stopImmediatePropagation();if(pts.size===0)pz=null}};
  el.addEventListener('pointerup',up,true);el.addEventListener('pointercancel',up,true);
  el.style.touchAction='none'});
/* ---- 지도를 꾹 누르면 그 자리 메뉴: 정비할 곳 등록 · 지도에 표시 · 선·구역 그리기 ---- */

/* ---- 톡 누르기로 정원·길 열기: 카카오 도형 클릭에만 맡기지 않고 직접 판정(휴대폰 터치·돋보기 확대·겹친 판에서도 같은 결과) ---- */
function inRings(q,rings){let c=false;for(const r of rings){for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>q[1])!==(b[1]>q[1])&&q[0]<(b[0]-a[0])*(q[1]-a[1])/(b[1]-a[1])+a[0])c=!c}}return c}
function ringArea(rings){let t=0;for(const r of rings){let a=0;for(let i=0,j=r.length-1;i<r.length;j=i++)a+=(r[j][1]*r[i][0]-r[i][1]*r[j][0]);t+=Math.abs(a)}return t}
function hitAt(q){let best=null,ba=1e9;for(const h of hits){if(!h.rings||!h.rings.length||!inRings(q,h.rings))continue;const a=ringArea(h.rings);if(a<ba){ba=a;best=h}}return best}
(function(){const w=document.querySelector('.mwrap');let d=null,n=0;
  const skip=t=>t.closest&&t.closest('#gedit,#pen,#fpad,button,input,textarea,select,#cbox,#gbar,#fmini,#fForm,#fCard,#isBox,#isCard,#isSheet,.sheet,#lpMenu,#xzBox,#ezBox,.glab,.plab,.ov,.dot,.qlab,.ispin,.fpt,.fme,.fdot,.vtx,.cdot,.badge,.cbadge');
  w.addEventListener('pointerdown',e=>{n++;d=(n===1&&!skip(e.target))?{x:e.clientX,y:e.clientY,t:Date.now()}:null},true);
  w.addEventListener('pointermove',e=>{if(d&&Math.hypot(e.clientX-d.x,e.clientY-d.y)>10)d=null},true);
  w.addEventListener('pointercancel',()=>{n=Math.max(0,n-1);d=null},true);
  w.addEventListener('pointerup',e=>{n=Math.max(0,n-1);const g=d;d=null;if(!g||!map||Date.now()-g.t>550||Date.now()-lpAt<900)return;
    if(!$('lpMenu').hidden){lpHide();return}
    if(window.SFI&&SFI.tapClose&&SFI.tapClose()){tapAt=Date.now();return}   // 정비 창·정비 카드는 지도를 톡 누르면 닫힘
    const q=ptLL(e);if(draw){if(!LOCK)addPt(new kakao.maps.LatLng(q[0],q[1]));tapAt=Date.now();return}
    if(LOCK)return;const h=hitAt(q);if(h){tapAt=Date.now();h.go()}else if(csel){keepCur();closeC();tapAt=Date.now()}},true);   // 빈 곳을 누르면 정원 창도 닫힘(적던 코멘트는 남음)
})();
(function(){const w=document.querySelector('.mwrap');let t=null,st=null,ll=null;
  const own=x=>x.closest&&x.closest('#gedit,#pen,#fpad,button,#cbox,#gbar,#fmini,#fForm,#fCard,#isBox,#isCard,#isSheet,.sheet,#lpMenu,#xzBox,#ezBox');
  const stop=()=>{clearTimeout(t);t=null};
  w.addEventListener('pointerdown',e=>{if(!map||own(e.target)||e.button>0){stop();return}if(t){stop();return}st={x:e.clientX,y:e.clientY};ll=ptLL(e);
    t=setTimeout(()=>{t=null;lpAt=Date.now();if(navigator.vibrate)navigator.vibrate(30);lpShow(st,ll)},600)},true);
  w.addEventListener('pointermove',e=>{if(t&&st&&Math.hypot(e.clientX-st.x,e.clientY-st.y)>10)stop()},true);
  ['pointerup','pointercancel'].forEach(k=>w.addEventListener(k,stop,true));
  w.addEventListener('contextmenu',e=>{if(!own(e.target))e.preventDefault()});
  function lpShow(p,q){const m=$('lpMenu'),r=w.getBoundingClientRect();m.hidden=false;m.dataset.ll=JSON.stringify(q);
    m.style.left=Math.min(Math.max(8,p.x-r.left-90),r.width-196)+'px';m.style.top=Math.min(Math.max(8,p.y-r.top+12),r.height-170)+'px';
    if(lpMark)lpMark.setMap(null);const dv=document.createElement('div');dv.className='lpdot';lpMark=new kakao.maps.CustomOverlay({position:new kakao.maps.LatLng(q[0],q[1]),content:dv,xAnchor:.5,yAnchor:.5,zIndex:9});lpMark.setMap(map)}
})();
let lpMark=null;
function lpHide(){$('lpMenu').hidden=true;if(lpMark){lpMark.setMap(null);lpMark=null}}
$('lpIssue').addEventListener('click',()=>{const q=JSON.parse($('lpMenu').dataset.ll);lpHide();closeC();window.SFI&&SFI.startAt(q[0],q[1])});   // 정비는 잠금 중에도 됨(📷 사진과 같음)
$('lpPoint').addEventListener('click',()=>{const q=JSON.parse($('lpMenu').dataset.ll);lpHide();if(LOCK){toast('🔓 잠금을 풀어야 추가할 수 있어요');return}closeC();window.SFF&&SFF.startAt(q,true)});
$('lpDraw').addEventListener('click',()=>{const q=JSON.parse($('lpMenu').dataset.ll);lpHide();if(LOCK){toast('🔓 잠금을 풀어야 추가할 수 있어요');return}closeC();window.SFF&&SFF.startAt(q,false)});
$('lpClose').addEventListener('click',lpHide);
window.SF={ezSync:()=>ezSync(),panPx:(a,b)=>panPx(a,b),get map(){return map},toast,simplify,get locked(){return LOCK},cpt:e=>cpt(e),get xz(){return XZ}};
})();
