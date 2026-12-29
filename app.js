/* 서울숲 제설 지도 — 데이터는 구간.csv, 지점.csv, 조.csv 에서 읽습니다. */
(function(){
'use strict';
const HEX={1:'#e8251a',2:'#1240e0',3:'#2f8a4c'};
const col=p=>`var(--p${p})`;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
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
const toCSV=list=>[HEAD.join(',')].concat(list.map(s=>[s.no,s.kind,s.pri,s.name,s.team,s.memo,s.eq,s.path.map(p=>p[0].toFixed(6)+' '+p[1].toFixed(6)).join(' / '),s.url].map(cell).join(','))).join('\n')+'\n';
const parsePath=s=>String(s||'').split('/').map(x=>x.trim().split(/\s+/).map(Number)).filter(a=>a.length==2&&a.every(isFinite));

async function load(name){const r=await fetch(encodeURIComponent(name)+'?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw new Error(name+' 읽기 실패');return parseCSV(await r.text())}

let shapes=[],points=[],teams=[],orig='',cur=0,map=null,editing=false;
let objs=[],sel=null,draw=null,handles=[];

function fromRows(rows){return rows.map((r,i)=>({id:'s'+i+'_'+Math.random().toString(36).slice(2,7),no:+r['번호']||i+1,kind:['구역','정원'].includes(r['종류'])?r['종류']:'길',pri:[1,2,3].includes(+r['순위'])?+r['순위']:3,name:r['이름']||'',team:r['조']||'',memo:r['설명']||'',eq:r['장비']||'',path:parsePath(r['좌표']),url:r['카카오맵링크']||''})).filter(s=>s.path.length>=(s.kind==='길'?2:3))}

function saveDraft(){const csv=toCSV(shapes);try{if(csv===orig)localStorage.removeItem(DRAFT);else localStorage.setItem(DRAFT,JSON.stringify({base:orig,csv}))}catch(e){}$('draft').hidden=(csv===orig)}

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
  const snow=shapes.filter(s=>s.kind!=='정원'),gard=shapes.filter(s=>s.kind==='정원').sort((a,b)=>a.no-b.no);
  const sorted=[...snow].sort((a,b)=>a.no-b.no);
  [1,2,3].forEach(p=>$('c'+p).textContent=snow.filter(s=>s.pri===p).length);
  const nn=v=>Math.round(v).toLocaleString('ko-KR');let gt=0;
  if($('gardens'))$('gardens').innerHTML=!gard.length?'<p class="empty">정원이 없어요.</p>':'<table><thead><tr><th>번호</th><th class="name">정원</th><th class="name">분류</th><th>면적(㎡)</th><th class="name">코멘트</th></tr></thead><tbody>'+gard.map(s=>{const v=measure(s);gt+=v;return `<tr id="L${s.id}" data-g="${s.id}" style="cursor:pointer"><td>${esc(s.no)}</td><td class="name"><span class="gdot" style="background:${gcol(s)}"></span>${esc(s.name)}<br><small>${esc(s.memo.split(' · ').slice(1).join(' · '))}</small></td><td class="name">${esc(gcat(s))}</td><td>${nn(v)}</td><td class="name">${esc(cmt[ckey(s)]||'')}</td></tr>`}).join('')+`<tr class="tot"><td></td><td class="name">합계 ${gard.length}곳</td><td></td><td>${nn(gt)}</td><td></td></tr></tbody></table>`;
  if($('gardens'))$('gardens').querySelectorAll('tr[data-g]').forEach(tr=>tr.addEventListener('click',()=>{const s=shapes.find(x=>x.id===tr.dataset.g);if(!s)return;if(map){const p=s.path.reduce((a,q)=>[a[0]+q[0]/s.path.length,a[1]+q[1]/s.path.length],[0,0]);map.setCenter(new kakao.maps.LatLng(p[0],p[1]))}openC(s);$('kmap').scrollIntoView({block:'start'})}));
  $('cCount').textContent=Object.keys(cmt).length;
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
  objs.forEach(o=>o.setMap(null));objs=[];
  for(const s of shapes){
    const gd=s.kind==='정원';
    if(cur&&!gd&&s.pri!==cur)continue;
    if(gd&&$('gOn')&&!$('gOn').checked&&!(sel&&sel.id===s.id))continue;
    const on=sel&&sel.id===s.id,c=gd?gcol(s):HEX[s.pri],path=s.path.map(LL);let o;
    if(gd)o=new k.Polygon({path,strokeWeight:on?4:2,strokeColor:c,strokeOpacity:1,fillColor:c,fillOpacity:OUTL?0:(on?.65:.5)});
    else if(s.kind==='길')o=new k.Polyline({path,strokeWeight:on?11:(s.pri==1?8:6),strokeColor:c,strokeOpacity:on?1:.85});
    else o=new k.Polygon({path,strokeWeight:on?4:3,strokeColor:c,strokeOpacity:.9,strokeStyle:on?'solid':'dash',fillColor:c,fillOpacity:on?.3:.15});
    o.setMap(map);objs.push(o);k.event.addListener(o,'click',e=>{if(draw){if(e&&e.latLng)addPt(e.latLng);return}editing?select(s):(s.kind==='정원'?openC(s):jump(s))});
    let la=0,lo=0;
    if(s.kind==='길'){const m=s.path.length>2?s.path[Math.floor(s.path.length/2)]:[(s.path[0][0]+s.path[1][0])/2,(s.path[0][1]+s.path[1][1])/2];la=m[0];lo=m[1]}
    else{s.path.forEach(p=>{la+=p[0];lo+=p[1]});la/=s.path.length;lo/=s.path.length}
    if(gd&&cmt[ckey(s)]){const cd=document.createElement('div');cd.className='cdot';const co=new k.CustomOverlay({position:new k.LatLng(la,lo),content:cd,xAnchor:.5,yAnchor:1.6,zIndex:4});co.setMap(map);objs.push(co)}
    if(gd){if(map.getLevel()>2&&!on)continue;const g=document.createElement('div');g.className='glab';g.textContent=s.name;g.addEventListener('click',()=>{if(draw)return;editing?select(s):(s.kind==='정원'?openC(s):jump(s))});
      const gl=new k.CustomOverlay({position:new k.LatLng(la,lo),content:g,xAnchor:.5,yAnchor:.5,zIndex:3});gl.setMap(map);objs.push(gl);continue}
    const d=document.createElement('div');d.className='badge';d.style.background=c;d.textContent=s.no;
    d.addEventListener('click',()=>{if(draw)return;editing?select(s):(s.kind==='정원'?openC(s):jump(s))});
    const b=new k.CustomOverlay({position:new k.LatLng(la,lo),content:d,xAnchor:.5,yAnchor:.5,zIndex:3});b.setMap(map);objs.push(b);
  }
  if($('pOn')&&$('pOn').checked)for(const p of points){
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
$('fKind').addEventListener('change',()=>{if(!sel)return;const k=$('fKind').value;if(k!=='길'&&sel.path.length<3){$('fKind').value=sel.kind;$('hint').textContent='구역은 점이 3개 이상 있어야 해요.';return}sel.kind=k;changed()});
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
  try{localStorage.removeItem(DRAFT)}catch(e){}shapes=fromRows(parseCSV(orig));sel=null;$('form').hidden=true;clearHandles();$('draftDrop').dataset.ok='';$('draftDrop').textContent='저장소 것으로 되돌리기';changed()});

$('editBtn').addEventListener('click',()=>{editing=!editing;$('editBtn').setAttribute('aria-pressed',editing);$('editor').hidden=!editing;
  if(!editing){endDraw(false);select(null)}else if(!map)$('hint').textContent='지도가 열려야 그릴 수 있어요. 키를 먼저 확인해 주세요.'});
$('filt').addEventListener('click',e=>{const b=e.target.closest('button[data-p]');if(!b)return;cur=+b.dataset.p;document.querySelectorAll('#filt button[data-p]').forEach(x=>x.setAttribute('aria-pressed',x===b));drawMap()});


/* ---------- 정원 색 ---------- */
const QS=new URLSearchParams(location.search),OUTL=QS.has('outline');
const GCOL={'작가정원':'#2b7bd6','참여정원':'#5f9e2f','동행정원':'#e0607a','매력정원':'#f08c1a','기타':'#8a63c2'};
const gcat=s=>(s.memo.split(' · ')[0]||'').trim();
const gcol=s=>GCOL[gcat(s)]||'#555';
function raiseVectors(){}
/* ---------- 정원 코멘트 ---------- */
const CKEY='seoulforest-garden-comments-v1';let cmt={};try{cmt=JSON.parse(localStorage.getItem(CKEY)||'{}')||{}}catch(e){cmt={}}
const ckey=s=>s.no+'|'+s.name;let csel=null;
function cSave(){try{localStorage.setItem(CKEY,JSON.stringify(cmt))}catch(e){}$('cCount').textContent=Object.keys(cmt).length}
function openC(s){csel=s;sel=s;$('cName').innerHTML=esc(s.no+'. '+s.name)+'<small>'+esc(s.memo)+' · 면적 '+fmt(s,measure(s))+'</small>';$('cText').value=cmt[ckey(s)]||'';$('cbox').hidden=false;drawMap();$('cbox').scrollIntoView({block:'nearest'});setTimeout(()=>$('cText').focus(),50)}
$('cSave').addEventListener('click',()=>{if(!csel)return;const v=$('cText').value.trim();if(v)cmt[ckey(csel)]=v;else delete cmt[ckey(csel)];cSave();$('cMsg').textContent=v?csel.name+' 코멘트를 저장했어요.':csel.name+' 코멘트를 지웠어요.';$('cbox').hidden=true;csel=null;sel=null;drawMap();renderLists()});
$('cText').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('cSave').click()}});
$('cDel').addEventListener('click',()=>{if(!csel)return;delete cmt[ckey(csel)];cSave();$('cMsg').textContent=csel.name+' 코멘트를 지웠어요.';$('cbox').hidden=true;csel=null;sel=null;drawMap();renderLists()});
$('cClose').addEventListener('click',()=>{$('cbox').hidden=true;csel=null;sel=null;drawMap()});
$('cCopy').addEventListener('click',async()=>{const g=shapes.filter(s=>s.kind==='정원');const lines=g.filter(s=>cmt[ckey(s)]).sort((a,b)=>a.no-b.no).map(s=>s.no+'. '+s.name+': '+cmt[ckey(s)]);
  const known=new Set(g.map(ckey));Object.keys(cmt).filter(k=>!known.has(k)).forEach(k=>lines.push(k.replace('|','. ')+': '+cmt[k]));
  if(!lines.length){$('cMsg').textContent='아직 남긴 코멘트가 없어요. 지도에서 정원을 눌러 주세요.';return}
  const txt='서울숲 정원 코멘트 ('+lines.length+'곳)\n'+lines.join('\n');
  try{await navigator.clipboard.writeText(txt);$('cMsg').textContent=lines.length+'곳 코멘트를 복사했어요. 대화창에 붙여 넣어 주세요.';$('cArea').hidden=true}
  catch(e){$('cArea').value=txt;$('cArea').hidden=false;$('cArea').select();$('cMsg').textContent='아래 칸을 길게 눌러 복사해 주세요.'}});


if($('gOn'))$('gOn').addEventListener('change',()=>drawMap());
if($('pOn'))$('pOn').addEventListener('change',()=>drawMap());
function boot(key){
  const sc=document.createElement('script');
  sc.src='https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey='+encodeURIComponent(key);
  sc.onload=()=>kakao.maps.load(()=>{
    $('keybox').classList.remove('on');
    const cq=(QS.get('c')||'').split(',').map(Number),lq=+QS.get('lv');
    map=new kakao.maps.Map($('kmap'),{center:new kakao.maps.LatLng(cq.length==2&&cq.every(isFinite)?cq[0]:37.5450,cq.length==2&&cq.every(isFinite)?cq[1]:127.0390),level:lq>0?lq:3});
    map.addControl(new kakao.maps.ZoomControl(),kakao.maps.ControlPosition.RIGHT);
    map.addControl(new kakao.maps.MapTypeControl(),kakao.maps.ControlPosition.TOPRIGHT);
    kakao.maps.event.addListener(map,'click',e=>{if(draw)addPt(e.latLng)});
    kakao.maps.event.addListener(map,'zoom_changed',()=>{if(!draw)drawMap()});drawMap();renderLists();
  });
  sc.onerror=()=>{$('keybox').classList.add('on');$('keymsg').textContent='지도를 불러오지 못했어요. 키, 등록한 도메인, 카카오맵 사용 설정(ON)을 확인하세요.'};
  document.head.appendChild(sc);
}
$('keygo').addEventListener('click',()=>{const v=$('keyin').value.trim();if(!v)return;try{localStorage.setItem('seoulforest-kakao-key',v)}catch(e){}boot(v)});

(async()=>{
  try{
    const [sr,pr,tr]=await Promise.all([fetch(encodeURIComponent('구간.csv')+'?t='+Date.now(),{cache:'no-store'}).then(r=>r.text()),load('지점.csv'),load('조.csv')]);
    orig=toCSV(fromRows(parseCSV(sr)));points=pr;teams=tr;
    let d=null;try{d=JSON.parse(localStorage.getItem(DRAFT)||'null')}catch(e){d=null}
    if(d&&d.base===orig&&d.csv&&d.csv!==orig){shapes=fromRows(parseCSV(d.csv));$('draft').hidden=false;if($('adv'))$('adv').open=true}
    else{try{localStorage.removeItem(DRAFT)}catch(e){};shapes=fromRows(parseCSV(orig))}
  }catch(e){$('list').textContent='자료 파일을 읽지 못했어요: '+e.message}
  renderLists();
  let k0=(window.KAKAO_KEY||'').trim();try{k0=k0||localStorage.getItem('seoulforest-kakao-key')||''}catch(e){}
  if(k0)boot(k0);else $('keybox').classList.add('on');
})();
})();
