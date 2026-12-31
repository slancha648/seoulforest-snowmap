/* 서울숲 정원지도 — 현장 기록: 내 위치(GPS), 걸은 길, 구조물 점·선·면
   기록은 이 기기(localStorage)에 저장되고, '현장 기록 모아서 복사'로 보내면 지도에 반영합니다.
   시험용: 주소에 ?gps=위도,경도 를 붙이면 그 자리를 내 위치로 씁니다(정확도 5m). */
(function(){
'use strict';
const $=id=>document.getElementById(id);
if(!$('fBtn'))return;
if(new URLSearchParams(location.search).has('clean')){$('fBtn').hidden=true;return}
const KEY='seoulforest-field-v1';
let recs=[];try{recs=JSON.parse(localStorage.getItem(KEY)||'[]')||[]}catch(e){recs=[]}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(recs))}catch(e){}};
const QS=new URLSearchParams(location.search);
const SF=()=>window.SF||{};
const K=()=>window.kakao&&kakao.maps;
const toast=t=>{if(SF().toast)SF().toast(t)};
const R2=x=>Math.round(x*1e6)/1e6;
function dist(a,b){const dy=(a[0]-b[0])*111000,dx=(a[1]-b[1])*88200;return Math.hypot(dx,dy)}
function plen(p){let s=0;for(let i=1;i<p.length;i++)s+=dist(p[i-1],p[i]);return s}
function parea(p){if(p.length<3)return 0;let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=(a[1]*88200)*(b[0]*111000)-(b[1]*88200)*(a[0]*111000)}return Math.abs(s)/2}
const hm=t=>{const d=new Date(t);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
const md=t=>{const d=new Date(t);return (d.getMonth()+1)+'-'+d.getDate()};

/* ---- 내 위치 ---- */
let me=null,watch=null,meDot=null,meCirc=null,fake=null;
const gq=(QS.get('gps')||'').split(',').map(Number);if(gq.length===2&&gq.every(isFinite))fake=gq;
function showMe(){const k=K(),map=SF().map;if(!k||!map||!me)return;const ll=new k.LatLng(me.lat,me.lng);
  if(!meDot){const d=document.createElement('div');d.className='fme';meDot=new k.CustomOverlay({position:ll,content:d,xAnchor:.5,yAnchor:.5,zIndex:9});meCirc=new k.Circle({center:ll,radius:me.acc,strokeWeight:1,strokeColor:'#1c7ed6',strokeOpacity:.7,fillColor:'#1c7ed6',fillOpacity:.12})}
  meDot.setPosition(ll);meCirc.setPosition(ll);meCirc.setRadius(Math.max(me.acc,1));meDot.setMap(map);meCirc.setMap(map);
  if($('fFollow').checked)map.panTo(ll)}
function onPos(p){me={lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy||99,t:p.timestamp||Date.now()};
  $('fGps').textContent='정확도 ±'+Math.round(me.acc)+'m'+(me.acc>20?' (흐림, 트인 곳에서 잠시 기다려 주세요)':'');showMe();
  if(trk&&me.acc<=25){const q=[R2(me.lat),R2(me.lng),Math.round(me.acc)];const last=trk.pts[trk.pts.length-1];if(!last||dist(last,q)>=2){trk.pts.push(q);drawLive();trkInfo()}}}
function onErr(e){$('fGps').textContent=e.code===1?'위치 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트 위치를 허용해 주세요.':'위치를 못 찾았어요('+(e.message||e.code)+')'}
function locOn(){if(watch!==null)return;
  if(fake){watch=setInterval(()=>onPos({coords:{latitude:fake[0],longitude:fake[1],accuracy:5},timestamp:Date.now()}),1500);onPos({coords:{latitude:fake[0],longitude:fake[1],accuracy:5}})}
  else if(navigator.geolocation){$('fGps').textContent='위치 찾는 중…';watch=navigator.geolocation.watchPosition(onPos,onErr,{enableHighAccuracy:true,maximumAge:2000,timeout:20000})}
  else{$('fGps').textContent='이 브라우저는 위치를 지원하지 않아요';return}
  $('fLoc').textContent='내 위치 끄기'}
function locOff(){if(watch===null)return;if(fake)clearInterval(watch);else navigator.geolocation.clearWatch(watch);watch=null;$('fLoc').textContent='내 위치 켜기';$('fGps').textContent='위치 꺼짐';if(meDot){meDot.setMap(null);meCirc.setMap(null)}}
$('fLoc').addEventListener('click',()=>watch===null?locOn():locOff());

/* ---- 걸은 길 ---- */
let trk=null,trkLine=null;
function trkInfo(){$('fTrkInfo').textContent=trk?('기록 중 · '+Math.round(plen(trk.pts))+'m · 점 '+trk.pts.length+'개'):''}
function drawLive(){const k=K(),map=SF().map;if(!k||!map)return;const path=(trk?trk.pts:[]).map(p=>new k.LatLng(p[0],p[1]));
  if(!trkLine){trkLine=new k.Polyline({path,strokeWeight:5,strokeColor:'#2b8a3e',strokeOpacity:.95})}trkLine.setPath(path);trkLine.setMap(map)}
$('fTrk').addEventListener('click',()=>{
  if(!trk){locOn();trk={t0:Date.now(),pts:[]};if(typeof me!=='undefined'&&me&&me.acc<=25)trk.pts.push([R2(me.lat),R2(me.lng),Math.round(me.acc)]);$('fTrk').textContent='기록 멈춤';$('fTrk').setAttribute('aria-pressed','true');trkInfo();toast('걸은 길 기록을 시작했어요');return}
  const t=trk;trk=null;$('fTrk').textContent='기록 시작';$('fTrk').setAttribute('aria-pressed','false');if(trkLine)trkLine.setMap(null);trkInfo();
  if(t.pts.length<2){toast('움직인 거리가 짧아 저장하지 않았어요');return}
  const pts=SF().simplify?SF().simplify(t.pts.map(p=>[p[0],p[1]]),1.0):t.pts;
  recs.push({id:Date.now(),type:'track',kind:'걸은 길',name:$('fName').value.trim(),pts,t0:t.t0,t1:Date.now(),acc:Math.round(t.pts.reduce((s,p)=>s+(p[2]||0),0)/t.pts.length)});save();render();toast('걸은 길을 저장했어요')});

/* ---- 구조물 그리기 ---- */
let dpts=[],dobj=[];
const shape=()=>document.querySelector('input[name="fShape"]:checked').value;
function addPt(p,acc){if(shape()==='점')dpts=[];dpts.push([R2(p[0]),R2(p[1])].concat(acc?[Math.round(acc)]:[]));drawDraft()}
function drawDraft(){const k=K(),map=SF().map;dobj.forEach(o=>o.setMap(null));dobj=[];
  const s=shape();$('fDraft').textContent=dpts.length?('찍은 점 '+dpts.length+'개'+(s==='선'?' · '+Math.round(plen(dpts))+'m':s==='면'?' · '+Math.round(parea(dpts))+'㎡':'')+(s!=='점'&&dpts.length<(s==='선'?2:3)?' (점을 더 찍어 주세요)':'')):'';
  miniInfo();if(!k||!map)return;const path=dpts.map(p=>new k.LatLng(p[0],p[1]));
  path.forEach(ll=>{const d=document.createElement('div');d.className='fdot';const o=new k.CustomOverlay({position:ll,content:d,xAnchor:.5,yAnchor:.5,zIndex:8});o.setMap(map);dobj.push(o)});
  if(path.length>=2){const o=s==='면'?new k.Polygon({path,strokeWeight:3,strokeColor:'#e8590c',fillColor:'#e8590c',fillOpacity:.25}):new k.Polyline({path,strokeWeight:4,strokeColor:'#e8590c'});o.setMap(map);dobj.push(o)}}
document.querySelectorAll('input[name="fShape"]').forEach(r=>r.addEventListener('change',()=>{if(shape()==='점'&&dpts.length>1)dpts=dpts.slice(-1);drawDraft()}));
$('fHere').addEventListener('click',()=>{if(!me){locOn();toast('위치를 찾는 중이에요. 잠시 뒤 다시 눌러 주세요');return}if(me.acc>30)toast('정확도가 ±'+Math.round(me.acc)+'m라 오차가 클 수 있어요');addPt([me.lat,me.lng],me.acc)});
$('fUndo').addEventListener('click',()=>{dpts.pop();drawDraft()});
$('fSave').addEventListener('click',()=>{const s=shape(),need=s==='점'?1:s==='선'?2:3;if(dpts.length<need){toast(s+'은(는) 점을 '+need+'개 이상 찍어 주세요');return}
  recs.push({id:Date.now(),type:s,kind:$('fKind').value,name:$('fName').value.trim(),pts:dpts.slice(),t0:Date.now()});save();dpts=[];drawDraft();$('fName').value='';render();toast('저장했어요')});

/* 지도 눌러 찍기: 짧게 누르면 점, 끌면 지도 이동 */
const pad=$('fpad');let pd=null;
function tapOn(on){pad.hidden=!on;$('fTap').setAttribute('aria-pressed',on?'true':'false');$('fTap').textContent=on?'찍기 끝':'지도 눌러 찍기';
  $('fmini').hidden=!on;if(on){$('fbox').hidden=true;$('fFollow').checked=false}else if($('fBtn').getAttribute('aria-pressed')==='true')$('fbox').hidden=false;miniInfo()}
function miniInfo(){if($('fmini').hidden)return;const s=shape();$('fMiniInfo').textContent=$('fKind').value+' '+s+' · '+(dpts.length?('점 '+dpts.length+'개'+(s==='선'?' '+Math.round(plen(dpts))+'m':s==='면'?' '+Math.round(parea(dpts))+'㎡':'')):'지도를 눌러 점을 찍으세요 (끌면 지도 이동)')}
$('fMUndo').addEventListener('click',()=>{dpts.pop();drawDraft()});
$('fMSave').addEventListener('click',()=>{$('fSave').click();if(!dpts.length)tapOn(false)});
$('fMEnd').addEventListener('click',()=>tapOn(false));
$('fTap').addEventListener('click',()=>tapOn(pad.hidden));
function padLL(e){const map=SF().map,r=$('kmap').getBoundingClientRect();const q=map.getProjection().coordsFromContainerPoint(new kakao.maps.Point(e.clientX-r.left,e.clientY-r.top));return [q.getLat(),q.getLng()]}
pad.addEventListener('pointerdown',e=>{e.preventDefault();try{pad.setPointerCapture(e.pointerId)}catch(_){}pd={x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY,moved:false}});
pad.addEventListener('pointermove',e=>{if(!pd)return;const dx=e.clientX-pd.x,dy=e.clientY-pd.y;if(!pd.moved&&Math.hypot(e.clientX-pd.x0,e.clientY-pd.y0)<8)return;pd.moved=true;SF().map.panBy(-dx,-dy);pd.x=e.clientX;pd.y=e.clientY});
pad.addEventListener('pointerup',e=>{if(pd&&!pd.moved&&SF().map)addPt(padLL(e));pd=null});
pad.addEventListener('pointercancel',()=>{pd=null});
pad.addEventListener('wheel',e=>{const map=SF().map;if(!map)return;e.preventDefault();map.setLevel(map.getLevel()+(e.deltaY>0?1:-1),{animate:true})},{passive:false});

/* ---- 기록 목록·지도 표시 ---- */
let robj=[];
function desc(r){if(r.type==='track')return '걸은 길 '+md(r.t0)+' '+hm(r.t0)+'~'+hm(r.t1)+' · '+Math.round(plen(r.pts))+'m';
  return r.kind+(r.name?' '+r.name:'')+' · '+r.type+(r.type==='선'?' '+Math.round(plen(r.pts))+'m':r.type==='면'?' '+Math.round(parea(r.pts))+'㎡':'')}
function drawRecs(){const k=K(),map=SF().map;robj.forEach(o=>o.setMap(null));robj=[];if(!k||!map||$('fbox').hidden&&!recs.length)return;
  for(const r of recs){const path=r.pts.map(p=>new k.LatLng(p[0],p[1]));let o;
    if(r.type==='track')o=new k.Polyline({path,strokeWeight:4,strokeColor:'#2b8a3e',strokeOpacity:.8,strokeStyle:'shortdash'});
    else if(r.type==='선')o=new k.Polyline({path,strokeWeight:4,strokeColor:'#e8590c',strokeOpacity:.9});
    else if(r.type==='면')o=new k.Polygon({path,strokeWeight:2,strokeColor:'#e8590c',fillColor:'#e8590c',fillOpacity:.2});
    if(o){o.setMap(map);robj.push(o)}
    if(r.type!=='track'){const d=document.createElement('div');d.className='fpt';d.textContent=r.kind+(r.name?' '+r.name:'');const c=r.type==='점'?path[0]:path[Math.floor(path.length/2)];
      const l=new k.CustomOverlay({position:c,content:d,xAnchor:.5,yAnchor:r.type==='점'?1.3:.5,zIndex:8});l.setMap(map);robj.push(l);
      if(r.type==='점'){const dd=document.createElement('div');dd.className='fdot';const p=new k.CustomOverlay({position:path[0],content:dd,xAnchor:.5,yAnchor:.5,zIndex:8});p.setMap(map);robj.push(p)}}}}
function render(){$('fCnt').textContent=recs.length;const ul=$('fList');ul.innerHTML='';
  recs.slice().reverse().forEach(r=>{const li=document.createElement('li');const sp=document.createElement('span');sp.textContent=desc(r);
    const go=document.createElement('button');go.type='button';go.textContent='보기';go.addEventListener('click',()=>{const k=K(),map=SF().map;if(!map)return;const p=r.pts[Math.floor(r.pts.length/2)];$('fFollow').checked=false;map.setCenter(new k.LatLng(p[0],p[1]))});
    const del=document.createElement('button');del.type='button';del.textContent='지우기';del.addEventListener('click',()=>{if(!confirm('이 기록을 지울까요?'))return;recs=recs.filter(x=>x.id!==r.id);save();render()});
    li.append(sp,go,del);ul.appendChild(li)});
  drawRecs()}
const fmt=p=>p[0].toFixed(6)+','+p[1].toFixed(6);
$('fCopy').addEventListener('click',async()=>{if(!recs.length){toast('아직 기록이 없어요');return}
  const L=['서울숲 현장 기록 ('+recs.length+'건)'];recs.forEach((r,i)=>{
    const acc=r.type==='track'?(r.acc?' 평균 ±'+r.acc+'m':''):(r.pts[0][2]?' 내 위치 ±'+r.pts[0][2]+'m':'');
    L.push((i+1)+'. ['+(r.type==='track'?'걸은 길':r.kind+' '+r.type)+'] '+(r.name||'')+(r.type==='track'?' '+md(r.t0)+' '+hm(r.t0)+'~'+hm(r.t1)+' '+Math.round(plen(r.pts))+'m':'')+acc);
    L.push('   '+r.pts.map(fmt).join(' '))});
  const txt=L.join('\n');
  try{await navigator.clipboard.writeText(txt);$('fArea').hidden=true;toast('복사했어요. 대화창에 붙여 넣어 주세요')}
  catch(e){$('fArea').value=txt;$('fArea').hidden=false;$('fArea').select();toast('아래 칸을 전체 선택해서 복사해 주세요')}});

/* ---- 열고 닫기 ---- */
function open_(on){$('fbox').hidden=!on;$('fBtn').setAttribute('aria-pressed',on?'true':'false');if(!on){tapOn(false)}render();drawDraft()}
$('fBtn').addEventListener('click',()=>open_($('fbox').hidden));
$('fClose').addEventListener('click',()=>open_(false));
$('fFollow').addEventListener('change',()=>{if($('fFollow').checked)showMe()});
/* 지도가 늦게 뜨면 그 뒤에 기록을 그림 */
let tries=0;const iv=setInterval(()=>{if(SF().map){clearInterval(iv);render()}else if(++tries>60)clearInterval(iv)},500);
if(QS.has('field'))setTimeout(()=>open_(true),800);
})();
