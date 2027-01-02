/* 서울숲 지도 — 📍 현장: 내 위치로 가서 지도를 눌러 구조물(점·선·구역)을 추가
   흐름: 📍 현장 → 내 위치로 이동 → 지도를 톡톡 눌러 점 찍기(끌면 지도 이동) → ✓ 확인 → 종류·내용(글 또는 🎤) → 저장
   저장: 정비 사진과 같은 구글 시트('구조물' 시트)에 올려 모두에게 보여요. 시트가 아직 구조물을 못 받으면
   이 기기에 잠시 두었다가, 받을 수 있게 되면 저절로 올려요.
   시험용: 주소에 ?gps=위도,경도 를 붙이면 그 자리를 내 위치로 써요(정확도 5m). ?field=1 이면 현장 모드로 열려요. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
if(!$('fBtn'))return;
const QS=new URLSearchParams(location.search);
if(QS.has('clean'))return;
const SF=()=>window.SF||{};const SFI=()=>window.SFI||null;
const K=()=>window.kakao&&kakao.maps;
const toast=t=>{if(SF().toast)SF().toast(t)};
const R6=x=>Math.round(x*1e6)/1e6;
function dist(a,b){const dy=(a[0]-b[0])*111000,dx=(a[1]-b[1])*88200;return Math.hypot(dx,dy)}
function plen(p){let s=0;for(let i=1;i<p.length;i++)s+=dist(p[i-1],p[i]);return s}
function parea(p){if(p.length<3)return 0;let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=(a[1]*88200)*(b[0]*111000)-(b[1]*88200)*(a[0]*111000)}return Math.abs(s)/2}
const when=t=>{if(!t)return '';const d=new Date(t);if(isNaN(d))return String(t);return (d.getMonth()+1)+'/'+d.getDate()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
const SHAPE_NAME={'점':'점','선':'선','면':'구역'};

/* ---- 이 기기에 잠시 둔 구조물(시트가 아직 못 받을 때) ---- */
const KEY_P='seoulforest-struct-pending';
let pend=[];try{pend=JSON.parse(localStorage.getItem(KEY_P)||'[]')||[]}catch(e){pend=[]}
/* 예전 '현장 기록'(이 기기 저장)도 옮겨 옴. 걸은 길은 빼요 */
try{const old=JSON.parse(localStorage.getItem('seoulforest-field-v1')||'[]');if(old.length){old.filter(r=>r.type!=='track').forEach(r=>pend.push({id:r.id,t:new Date(r.t0||Date.now()).toISOString(),by:'',kind:r.kind,shape:r.type,text:r.name||'',pts:r.pts.map(p=>[p[0],p[1]])}));localStorage.removeItem('seoulforest-field-v1')}}catch(e){}
// 지도 수정 요청 점은 반영이 끝나면 저절로 지워요(R31 같은 방식). 이 시각보다 먼저 찍은 '지도 수정 요청'은 반영 완료
const MARK_DONE='2027-01-02T10:50:00Z';{const n=pend.length;pend=pend.filter(x=>!(x.kind==='지도 수정 요청'&&Date.parse(x.t||0)<Date.parse(MARK_DONE)));if(pend.length<n)setTimeout(()=>{try{toast('반영이 끝난 지도 수정 요청 '+(n-pend.length)+'건을 지웠어요')}catch(e){}},1500)}
const savePend=()=>{try{localStorage.setItem(KEY_P,JSON.stringify(pend))}catch(e){}};savePend();
let structs=[],serverOK=false;

/* ---- 내 위치 ---- */
let me=null,watch=null,meDot=null,meCirc=null,follow=false,fake=null;   // 지도는 '◎ 내 위치'를 눌렀을 때만 내 위치로 감
const gq=(QS.get('gps')||'').split(',').map(Number);if(gq.length===2&&gq.every(isFinite))fake=gq;
function showMe(){const k=K(),map=SF().map;if(!k||!map||!me)return;const ll=new k.LatLng(me.lat,me.lng);
  if(!meDot){const d=document.createElement('div');d.className='fme';meDot=new k.CustomOverlay({position:ll,content:d,xAnchor:.5,yAnchor:.5,zIndex:9});meCirc=new k.Circle({center:ll,radius:me.acc,strokeWeight:1,strokeColor:'#1c7ed6',strokeOpacity:.7,fillColor:'#1c7ed6',fillOpacity:.12})}
  meDot.setPosition(ll);meCirc.setPosition(ll);meCirc.setRadius(Math.max(me.acc,1));meDot.setMap(map);meCirc.setMap(map);
  if(follow){follow=false;map.setCenter(ll);if(map.getLevel()>2)map.setLevel(2)}}
function onPos(p){me={lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy||99};
  $('fGps').textContent='내 위치 ±'+Math.round(me.acc)+'m'+(me.acc>20?' (흐림)':'');showMe()}
function onErr(e){$('fGps').textContent=e.code===1?'위치 권한이 꺼져 있어요(브라우저 설정에서 허용)':'위치를 못 찾았어요'}
function locOn(){if(watch!==null)return;
  if(fake){watch=setInterval(()=>onPos({coords:{latitude:fake[0],longitude:fake[1],accuracy:5}}),1500);onPos({coords:{latitude:fake[0],longitude:fake[1],accuracy:5}})}
  else if(navigator.geolocation){$('fGps').textContent='내 위치 찾는 중…';watch=navigator.geolocation.watchPosition(onPos,onErr,{enableHighAccuracy:true,maximumAge:2000,timeout:20000})}
  else $('fGps').textContent='이 브라우저는 위치를 지원하지 않아요'}
function locOff(){if(watch===null)return;if(fake)clearInterval(watch);else navigator.geolocation.clearWatch(watch);watch=null;if(meDot){meDot.setMap(null);meCirc.setMap(null)}}

/* ---- 그리기 ---- */
let dpts=[],dobj=[],mode=false,editing=null,dragMove=false;
const pad=$('fpad');
const shape=()=>document.querySelector('input[name="fShape"]:checked').value;
const need=s=>s==='점'?1:s==='선'?2:3;
function addPt(p){if(shape()==='점')dpts=[];dpts.push([R6(p[0]),R6(p[1])]);drawDraft()}
function measureTxt(s,p){return s==='선'?Math.round(plen(p))+'m':s==='면'?Math.round(parea(p))+'㎡':''}
function info(){const s=shape(),n=dpts.length;if(editing&&dragMove){$('fMiniInfo').textContent='지도를 끌면 '+editing.kind+'이(가) 통째로 따라와요. 다 옮겼으면 ✓ 확인';return}
  $('fMiniInfo').textContent=!n?(s==='점'?'지도를 톡 눌러 점을 찍으세요 (끌면 지도 이동)':'지도를 톡톡 눌러 '+SHAPE_NAME[s]+'의 꼭짓점을 찍으세요 (끌면 지도 이동)'):(SHAPE_NAME[s]+' · 점 '+n+'개 '+measureTxt(s,dpts)+(n<need(s)?' · 점을 더 찍어 주세요':' · 다 찍었으면 ✓ 확인'))}
function drawDraft(){const k=K(),map=SF().map;dobj.forEach(o=>o.setMap(null));dobj=[];info();if(!k||!map)return;
  const s=shape(),path=dpts.map(p=>new k.LatLng(p[0],p[1]));
  path.forEach(ll=>{const d=document.createElement('div');d.className='fdot';const o=new k.CustomOverlay({position:ll,content:d,xAnchor:.5,yAnchor:.5,zIndex:8});o.setMap(map);dobj.push(o)});
  if(path.length>=2){const o=s==='면'?new k.Polygon({path,strokeWeight:3,strokeColor:'#e8590c',fillColor:'#e8590c',fillOpacity:.25}):new k.Polyline({path,strokeWeight:4,strokeColor:'#e8590c'});o.setMap(map);dobj.push(o)}}
document.querySelectorAll('input[name="fShape"]').forEach(r=>r.addEventListener('change',()=>{if(shape()==='점'&&dpts.length>1)dpts=dpts.slice(-1);drawDraft()}));
$('fHere').addEventListener('click',()=>{if(!me){locOn();toast('내 위치를 찾는 중이에요. 잠시 뒤 다시 눌러 주세요');return}if(me.acc>30)toast('정확도가 ±'+Math.round(me.acc)+'m라 오차가 클 수 있어요');addPt([me.lat,me.lng])});
$('fMUndo').addEventListener('click',()=>{dpts.pop();drawDraft()});
function drawing(on){pad.hidden=!on;$('fmini').hidden=!on;if(on)info()}
$('fMOk').addEventListener('click',()=>{const s=shape();dragMove=false;$('fDrag').setAttribute('aria-pressed','false');if(dpts.length<need(s)){toast(SHAPE_NAME[s]+'은(는) 점을 '+need(s)+'개 이상 찍어 주세요');return}
  $('fFormInfo').textContent=SHAPE_NAME[s]+(measureTxt(s,dpts)?' · '+measureTxt(s,dpts):'');$('fWho').value=SFI()?SFI().name():'';$('fWho').hidden=!!$('fWho').value;   // 이름은 처음 한 번만
  drawing(false);$('fForm').hidden=false;$('fCard').hidden=true});
$('fBack').addEventListener('click',()=>{if(SFI())SFI().micStop();$('fForm').hidden=true;drawing(true)});
$('fCancel').addEventListener('click',()=>{if(SFI())SFI().micStop();$('fForm').hidden=true;dpts=[];$('fText').value='';if(editing){editing=null;dragMove=false;$('fDrag').hidden=true;render()}drawing(true);drawDraft()});
setTimeout(()=>{if(SFI())SFI().mic($('fMic'),$('fText'))},0);
$('fSave').addEventListener('click',async()=>{const who=$('fWho').value.trim();if(!who){$('fWho').hidden=false;toast('처음 한 번만 이름을 적어 주세요. 누가 추가했는지 남아요');$('fWho').focus();return}
  if(SFI()){SFI().setName(who);SFI().micStop()}
  const it={kind:$('fKind').value,shape:shape(),text:$('fText').value.trim(),pts:dpts.slice(),by:who};
  $('fSave').disabled=true;
  if(editing){const old=editing;if(old.mine){pend=pend.filter(x=>x.id!==old.id);savePend()}else{const api=SFI();try{await api.api({action:'sdel',no:old.no,by:who})}catch(e){toast('예전 모양을 못 지웠어요: '+e.message);$('fSave').disabled=false;return}}}
  const ok=await upload(it);$('fSave').disabled=false;if(editing){editing=null;dragMove=false;$('fDrag').hidden=true;$('fDrag').setAttribute('aria-pressed','false')}
  toast(ok?'저장했어요. 모두의 지도에 보여요':'이 기기에 저장했어요. 공유 시트가 준비되면 저절로 올라가요');
  dpts=[];$('fText').value='';$('fForm').hidden=true;drawing(true);drawDraft();render()});
/* 시트에 올림. 못 올리면 이 기기에 둠 */
async function upload(it){const api=SFI();
  if(api&&api.url()&&serverOK){try{const j=await api.api(Object.assign({action:'sadd'},it));if(j&&j.ok){await api.reload();return true}}catch(e){}}
  const p=Object.assign({id:Date.now(),t:new Date().toISOString()},it);pend.push(p);savePend();mirror(p);return false}
/* 시트 스크립트가 지도 표시를 아직 못 받는 동안: 정비 시트에 '[지도 표시] …' 한 줄로 남기고 바로 닫아 둠(지도·목록에는 안 보임). 그래야 수정 요청이 이 휴대폰에만 갇히지 않음 */
async function mirror(p){const api=SFI();if(!api||!api.url()||api.demo()||p.m)return;const f=q=>q[0].toFixed(6)+','+q[1].toFixed(6);
  try{const j=await api.api({action:'add',by:p.by||api.name()||'?',lat:p.pts[0][0],lng:p.pts[0][1],src:'지도 표시',text:'[지도 표시] '+p.kind+(p.text?': '+p.text:'')+' ['+(p.shape||'점')+'] '+p.pts.map(f).join(' '),photo:''});
    if(j&&j.ok){await api.api({action:'resolve',no:j.no,by:p.by||api.name()||'?',memo:'지도 표시 기록'});p.m=1;savePend()}}catch(e){}}
async function flush(){const api=SFI();if(!api||!api.url()||!serverOK||!pend.length)return;const left=[];
  for(const it of pend){try{const j=await api.api({action:'sadd',by:it.by||api.name()||'?',kind:it.kind,shape:it.shape,text:it.text,pts:it.pts});if(!j.ok)left.push(it)}catch(e){left.push(it)}}
  const n=pend.length-left.length;pend=left;savePend();if(n){toast('이 기기에 있던 지도 표시 '+n+'건을 공유 시트에 올렸어요');api.reload()}}

/* 지도 눌러 찍기: 짧게 누르면 점, 끌면 지도 이동 */
let pd=null;
function padLL(e){const map=SF().map,c=SF().cpt(e);const q=map.getProjection().coordsFromContainerPoint(new kakao.maps.Point(c.x,c.y));return [q.getLat(),q.getLng()]}
pad.addEventListener('pointerdown',e=>{e.preventDefault();try{pad.setPointerCapture(e.pointerId)}catch(_){}pd={x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY,moved:false}});
pad.addEventListener('pointermove',e=>{if(!pd)return;const dx=e.clientX-pd.x,dy=e.clientY-pd.y;if(!pd.moved&&Math.hypot(e.clientX-pd.x0,e.clientY-pd.y0)<8)return;pd.moved=true;follow=false;
  if(dragMove&&dpts.length){const a=padLL({clientX:pd.x,clientY:pd.y}),b=padLL(e);dpts=dpts.map(p=>[R6(p[0]+b[0]-a[0]),R6(p[1]+b[1]-a[1])]);drawDraft()}else SF().panPx(dx/(SF().xz||1),dy/(SF().xz||1));pd.x=e.clientX;pd.y=e.clientY});
pad.addEventListener('pointerup',e=>{if(pd&&!pd.moved&&SF().map&&!dragMove)addPt(padLL(e));pd=null});
pad.addEventListener('pointercancel',()=>{pd=null});
pad.addEventListener('wheel',e=>{const map=SF().map;if(!map)return;e.preventDefault();map.setLevel(map.getLevel()+(e.deltaY>0?1:-1),{animate:true})},{passive:false});

/* ---- 저장된 구조물: 지도 표시·보기·지우기 ---- */
let robj=[],cur=null;
function all(){return structs.map(x=>Object.assign({},x,{mine:false})).concat(pend.map(x=>Object.assign({},x,{mine:true}))).filter(x=>!editing||(editing.mine?x.id!==editing.id:x.no!==editing.no))}
function render(){const k=K(),map=SF().map;robj.forEach(o=>o.setMap(null));robj=[];if(!k||!map)return;
  for(const r of all()){if(!r.pts||!r.pts.length)continue;const path=r.pts.map(p=>new k.LatLng(p[0],p[1]));let o=null;
    if(r.shape==='선')o=new k.Polyline({path,strokeWeight:4,strokeColor:'#e8590c',strokeOpacity:.9,strokeStyle:r.mine?'shortdash':'solid'});
    else if(r.shape==='면')o=new k.Polygon({path,strokeWeight:2,strokeColor:'#e8590c',strokeStyle:r.mine?'shortdash':'solid',fillColor:'#e8590c',fillOpacity:.18});
    if(o){o.setMap(map);robj.push(o)}
    const d=document.createElement('div');d.className='fpt'+(r.mine?' mine':'');d.textContent=(r.kind==='지도 수정 요청'?'📝':r.kind)+(r.text?' · '+r.text:'');d.addEventListener('click',e=>{e.stopPropagation();card(r)});
    const c=r.shape==='점'?path[0]:path[Math.floor(path.length/2)];
    const l=new k.CustomOverlay({position:c,content:d,xAnchor:.5,yAnchor:r.shape==='점'?1.3:.5,zIndex:8,clickable:true});l.setMap(map);robj.push(l);
    if(r.shape==='점'){const dd=document.createElement('div');dd.className='fdot';const p=new k.CustomOverlay({position:path[0],content:dd,xAnchor:.5,yAnchor:.5,zIndex:8});p.setMap(map);robj.push(p)}}}
function card(r){cur=r;$('fCTitle').textContent=r.kind+' ('+SHAPE_NAME[r.shape]+')'+(r.no?' '+r.no+'번':'');$('fCText').textContent=r.text||'(내용 없음)';
  $('fCMeta').textContent=(r.by?'추가한 사람 '+r.by+' · ':'')+when(r.t)+(measureTxt(r.shape,r.pts)?' · '+measureTxt(r.shape,r.pts):'')+(r.mine?' · 아직 이 기기에만 있어요':'');
  $('fCard').hidden=false}
$('fCClose').addEventListener('click',()=>{$('fCard').hidden=true});
$('fCEdit').addEventListener('click',()=>{if(!cur)return;const r=cur;setMode(true,true);editing=r;dpts=r.pts.map(p=>p.slice());
  document.querySelectorAll('input[name="fShape"]').forEach(x=>{x.checked=x.value===r.shape});$('fDrag').hidden=false;dragMove=true;$('fDrag').setAttribute('aria-pressed','true');
  $('fKind').value=r.kind;$('fText').value=r.text||'';$('fCard').hidden=true;drawDraft();render();toast('끌어서 옮기거나, ✥를 끄고 ↶·톡톡으로 꼭짓점을 고치세요')});
$('fDrag').addEventListener('click',()=>{dragMove=!dragMove;$('fDrag').setAttribute('aria-pressed',dragMove?'true':'false');info()});
$('fCDel').addEventListener('click',async()=>{if(!cur)return;if(!confirm(cur.kind+'을(를) 지울까요?'+(cur.mine?'':' 모두의 지도에서 지워져요.')))return;
  if(cur.mine){pend=pend.filter(x=>x.id!==cur.id);savePend()}
  else{const api=SFI();const by=(api&&api.name())||(prompt('이름을 적어 주세요')||'').trim();if(!by)return;try{await api.api({action:'sdel',no:cur.no,by});await api.reload()}catch(e){toast('못 지웠어요: '+e.message);return}}
  $('fCard').hidden=true;render();toast('지웠어요')});
/* issue.js가 시트를 읽을 때마다 넘겨 줌. structs가 없으면 아직 구조물을 못 받는 예전 시트 */
$('fGo').addEventListener('click',()=>{follow=true;if(!me){locOn();toast('내 위치를 찾는 중이에요');return}showMe()});
/* 이 기기에만 있는 지도 표시(시트가 아직 못 받음)를 '모아서 복사'에 넣어 반영 요청이 빠지지 않게 */
function pendText(){if(!pend.length)return '';const f=p=>p[0].toFixed(6)+','+p[1].toFixed(6);return '서울숲 지도에 표시 ('+pend.length+'건, 이 기기에만 있음)\n'+pend.map((x,i)=>(i+1)+'. '+(x.kind||'')+(x.text?': '+x.text:'')+' ['+(x.shape||'점')+'] '+(x.pts||[]).map(f).join(' ')).join('\n')}
window.SFF={pendText,pendN:()=>pend.length,setStructs(a){serverOK=Array.isArray(a);structs=serverOK?a:[];render();flush();if(!serverOK)pend.filter(x=>!x.m).forEach(mirror)},
  // 지도를 꾹 누른 자리에서 시작: asPoint면 점 하나로 바로 적는 칸, 아니면 그 점부터 이어 그리기
  startAt(ll,asPoint){setMode(true,false,true);document.querySelectorAll('input[name="fShape"]').forEach(x=>{x.checked=x.value===(asPoint?'점':'구역')});dpts=[[R6(ll[0]),R6(ll[1])]];drawDraft();
    if(asPoint)$('fMOk').click();else toast('이어서 지도를 톡톡 눌러 꼭짓점을 찍고 ✓ 확인')}};
pad.addEventListener('sfpinch',()=>{pd=null});

/* ---- 현장 모드 켜고 끄기 ---- */
function setMode(on,keep,noLoc){mode=on;if(!keep){editing=null;dragMove=false;$('fDrag').hidden=true;$('fDrag').setAttribute('aria-pressed','false')}$('fBtn').setAttribute('aria-pressed',on?'true':'false');drawing(on);$('fForm').hidden=true;
  if(on){if(!noLoc){locOn();toast('지도를 톡 눌러 점을 찍으세요. 내 위치로 가려면 ◎ 내 위치')}['isBox','isCard','isSheet','fCard'].forEach(i=>{if($(i))$(i).hidden=true})}
  else{locOff();dpts=[];if(SFI())SFI().micStop()}drawDraft();if(SF().ezSync)SF().ezSync()}
$('fBtn').addEventListener('click',()=>setMode(!mode));
$('fMEnd').addEventListener('click',()=>{if(dpts.length&&!confirm('찍은 점을 버리고 끝낼까요?'))return;setMode(false)});
let tries=0;const iv=setInterval(()=>{if(SF().map){clearInterval(iv);render();if(QS.has('field'))setMode(true)}else if(++tries>60)clearInterval(iv)},500);
})();
