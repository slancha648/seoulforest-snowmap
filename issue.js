/* 서울숲 지도 — 📷 정비 사진 공유(지도 위 사진 버튼)
   휴대폰으로 사진을 찍으면 그 자리에 핀이 서고, 같이 일하는 사람 모두 지도에서 봐요.
   해결한 사람이 '해결했어요'를 누르면 지도에서 사라지고, 누가·언제 해결했는지는 구글 시트에 남아요.
   저장소: 구글 시트(Apps Script 웹 앱, tools/현장문제_구글시트.gs). 웹 앱 주소는 페이지에 넣지 않고
   각 기기에 한 번 넣어 둡니다(공유 링크 끝의 #iss=주소 로 받거나 직접 붙여넣기).
   '시험 모드'는 이 기기 안에만 저장해서 화면을 미리 써 볼 수 있어요. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
if(!$('isBtn'))return;
if(new URLSearchParams(location.search).has('clean')){document.querySelector('.mbtns').hidden=true;return}
const KEY_URL='seoulforest-issue-url',KEY_NAME='seoulforest-issue-name',KEY_DEMO='seoulforest-issue-demo',KEY_DEMO_S='seoulforest-struct-demo';
const SF=()=>window.SF||{};const K=()=>window.kakao&&kakao.maps;
const toast=t=>{if(SF().toast)SF().toast(t);else alert(t)};
const ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){return null}};
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=t=>{if(!t)return '';const d=new Date(t);if(isNaN(d))return String(t);return (d.getMonth()+1)+'/'+d.getDate()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
/* 공유 링크(#iss=웹앱주소)로 들어오면 기기에 저장하고 주소창에서는 지움 */
(function(){const m=location.hash.match(/[#&]iss=([^&]+)/);if(!m)return;const u=decodeURIComponent(m[1]);
  if(u==='demo'||/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)){ls(KEY_URL,u);history.replaceState(null,'',location.pathname+location.search)}})();
const url=()=>ls(KEY_URL)||'';
const demo=()=>url()==='demo';
/* ---- 저장소 ---- */
function dget(){try{return JSON.parse(ls(KEY_DEMO)||'[]')}catch(e){return []}}
function dset(a){try{localStorage.setItem(KEY_DEMO,JSON.stringify(a));return true}catch(e){toast('기기 저장 공간이 모자라요. 시험 기록을 지워 주세요');return false}}
async function api(body){
  if(demo()){const a=dget();
    let S=[];try{S=JSON.parse(ls(KEY_DEMO_S)||'[]')}catch(e){}
    const sset=()=>{try{localStorage.setItem(KEY_DEMO_S,JSON.stringify(S));return true}catch(e){return false}};
    if(!body){return {ok:true,items:a,structs:S.filter(x=>x.state!=='삭제')}}
    if(body.action==='sadd'){const no=Math.max(0,...S.map(x=>x.no))+1;S.push({no,t:new Date().toISOString(),by:body.by,kind:body.kind,shape:body.shape,text:body.text,pts:body.pts,state:''});return sset()?{ok:true,no}:{ok:false,error:'저장 못 함'}}
    if(body.action==='sdel'){const it=S.find(x=>x.no===body.no);if(it){it.state='삭제';it.dby=body.by;sset()}return {ok:true}}
    if(body.action==='add'){const no=Math.max(0,...a.map(x=>x.no))+1;a.push({no,t:new Date().toISOString(),by:body.by,lat:body.lat,lng:body.lng,acc:body.acc,src:body.src,text:body.text,photo:body.photo,state:'미해결',rt:'',rby:'',rmemo:''});return dset(a)?{ok:true,no}:{ok:false,error:'저장 못 함'}}
    if(body.action==='resolve'){const it=a.find(x=>x.no===body.no);if(!it)return {ok:false,error:'번호를 못 찾았어요'};if(it.state==='해결')return {ok:true,already:true,rby:it.rby};Object.assign(it,{state:'해결',rt:new Date().toISOString(),rby:body.by,rmemo:body.memo});dset(a);return {ok:true}}}
  if(!url())throw new Error('공유 주소가 아직 없어요');
  const r=body?await fetch(url(),{method:'POST',body:JSON.stringify(body)}):await fetch(url()+'?all=1&t='+Date.now());  // text/plain이라 사전 요청 없이 감
  const j=await r.json();if(!j.ok)throw new Error(j.error||'실패');return j}
const photoSrc=it=>!it.photo?'':it.photo.startsWith('data:')?it.photo:'https://drive.google.com/thumbnail?id='+encodeURIComponent(it.photo)+'&sz=w1000';
/* ---- 목록·핀 ---- */
let items=[],pins=[];
async function load(quiet){if(!url()){draw();if(window.SFF)SFF.setStructs(null);return}
  try{const j=await api();items=j.items||[];draw();if(window.SFF)SFF.setStructs(j.structs)}catch(e){if(!quiet)toast('정비 사진을 못 불러왔어요: '+e.message)}}const hideNo=new Set();   // 올리는 중(아직 시트 번호 없음) · 완료 눌러 숨긴 것
const isMark=x=>String(x.text||'').startsWith('[지도 표시]');   // 지도 표시 기록 줄은 정비 목록에 안 보임
const open=()=>items.filter(x=>x.state!=='해결'&&!hideNo.has(x.no)&&!isMark(x)).concat(temps);
function draw(){const k=K(),map=SF().map;pins.forEach(o=>o.setMap(null));pins=[];
  $('isCnt').textContent=open().length;$('isSetup').hidden=!!url();$('isMain').hidden=!url();$('isDemoNote').hidden=!demo();
  const ul=$('isList');ul.innerHTML='';
  open().slice().reverse().forEach(it=>{const li=document.createElement('li');li.innerHTML='<span>'+esc(it.no+'. '+(it.text||'(내용 없음)'))+'<br><small>'+esc(it.by+' · '+when(it.t))+'</small></span>';
    const b=document.createElement('button');b.type='button';b.textContent='보기';b.addEventListener('click',()=>{$('isSheet').hidden=true;card(it,true)});li.appendChild(b);ul.appendChild(li)});
  if(!open().length)ul.innerHTML='<li class="fnote">지금 남은 문제가 없어요</li>';
  if(!k||!map)return;
  for(const it of open()){const d=document.createElement('button');d.type='button';d.className='ispin';d.textContent=(it.photo?'📷':'🔧')+it.no;d.title=it.text||'';d.addEventListener('click',e=>{e.stopPropagation();if(it.temp){toast('올리는 중이에요');return}card(it,false)});
    const o=new k.CustomOverlay({position:new k.LatLng(it.lat,it.lng),content:d,xAnchor:.5,yAnchor:1.1,zIndex:12,clickable:true});o.setMap(map);pins.push(o)}}
/* ---- 문제 보기·해결 ---- */
let cur=null;
function card(it,go){cur=it;const k=K(),map=SF().map;if(go&&map){map.setCenter(new k.LatLng(it.lat,it.lng));if(map.getLevel()>2)map.setLevel(2)}
  const src=photoSrc(it);$('isCImg').hidden=!src;if(src){$('isCImg').src=src}
  $('isCTitle').textContent=it.no+'번 정비할 곳';
  $('isCText').textContent=it.text||'(내용 없음)';
  $('isCMeta').textContent='';
  $('isCDone').hidden=it.state==='해결';$('isCMemo').hidden=it.state==='해결';$('isCMemo').value='';
  $('isCRes').textContent=it.state==='해결'?('해결 내용: '+(it.rmemo||'(없음)')):'';
  $('isSheet').hidden=true;$('isCard').hidden=false}
$('isCClose').addEventListener('click',()=>{$('isCard').hidden=true});
/* 빠르게: 누르면 바로 지도에서 빼고(되돌리기 4초), 시트 저장은 뒤에서. 예전엔 시트 저장+목록 다시 읽기를 다 기다린 뒤에야 사라졌음 */
let undoT=null;
$('isCDone').addEventListener('click',()=>{if(!cur)return;const by=myName();if(!by)return;const it=cur,memo=$('isCMemo').value.trim();
  hideNo.add(it.no);$('isCard').hidden=true;draw();
  undo(it.no+'번 완료',()=>{hideNo.delete(it.no);draw()},async()=>{try{const j=await api({action:'resolve',no:it.no,by,memo});if(j.already)toast('이미 '+(j.rby||'다른 분')+'이 완료했어요');await load(true)}catch(e){hideNo.delete(it.no);draw();toast(it.no+'번 완료를 저장 못 했어요: '+e.message)}})});
function undo(msg,back,go){const t=$('isUndo');if(undoT){clearTimeout(undoT.t);undoT.go()}t.hidden=false;$('isUndoMsg').textContent=msg;
  undoT={go,t:setTimeout(()=>{t.hidden=true;undoT=null;go()},4000)};$('isUndoBtn').onclick=()=>{clearTimeout(undoT.t);undoT=null;t.hidden=true;back()}}
/* ---- 이름 ---- */
/* 이름: 이 기기에서 처음 한 번만 받아 저장(그다음부터 칸이 안 보임) */
function myName(){let n=(ls(KEY_NAME)||$('isName').value||'').trim();if(!n&&$('isBox').hidden){n=(prompt('처음 한 번만 이름을 적어 주세요. 누가 올리고 해결했는지 남아요.','')||'').trim();if(!n)return ''}if(!n){$('isNameRow').hidden=false;$('isName').focus();toast('처음 한 번만 이름을 적어 주세요. 누가 올리고 해결했는지 남아요');return ''}ls(KEY_NAME,n);$('isNameRow').hidden=true;return n}
const nameRow=()=>{$('isNameRow').hidden=!!ls(KEY_NAME)};
$('isName').value=ls(KEY_NAME)||'';$('isName').addEventListener('change',()=>ls(KEY_NAME,$('isName').value.trim()));
/* ---- 말로 입력(휴대폰 받아쓰기). 안 되는 브라우저는 키보드의 🎤 버튼을 쓰도록 안내 ---- */
let rec=null,recBtn=null;
function micStop(){if(rec){try{rec.stop()}catch(e){}}}
function mic(btn,ta){btn.addEventListener('click',()=>{
  if(rec&&recBtn===btn){micStop();return}micStop();
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){ta.focus();toast('이 휴대폰은 바로 받아쓰기가 안 돼요. 키보드의 🎤 버튼을 눌러 말해 주세요');return}
  const r=new SR();r.lang='ko-KR';r.interimResults=true;r.continuous=false;const base=ta.value?ta.value.replace(/\s*$/,' '):'';
  r.onresult=e=>{let t='';for(let i=0;i<e.results.length;i++)t+=e.results[i][0].transcript;ta.value=base+t};
  r.onerror=e=>{toast(e.error==='not-allowed'?'마이크 권한이 꺼져 있어요. 브라우저 설정에서 허용해 주세요':'말을 못 알아들었어요. 다시 눌러 주세요')};
  const lab0=btn.textContent.trim()==='■'?'🎤':btn.textContent;r.onend=()=>{btn.setAttribute('aria-pressed','false');btn.textContent=lab0;if(rec===r){rec=null;recBtn=null}};
  rec=r;recBtn=btn;btn.setAttribute('aria-pressed','true');btn.textContent=lab0.length<3?'■':'■ 말하는 중… (끝내기)';try{r.start()}catch(e){rec=null;btn.setAttribute('aria-pressed','false');btn.textContent=lab0}})}
mic($('isMic'),$('isText'));
/* ---- 사진 찍어 올리기 ---- */
let draft=null,dpin=null;
/* 📷 사진: 누르면 바로 카메라. 공유 주소가 없으면 목록 창에서 먼저 설정 */
function shoot(){if(!url()){$('isSheet').hidden=false;draw();toast('처음 한 번만 공유 주소를 넣어 주세요');return}$('isFile').value='';$('isFile').click()}
$('isBtn').addEventListener('click',shoot);
$('isRetake').addEventListener('click',shoot);
$('isListBtn').addEventListener('click',()=>{const h=$('isSheet').hidden;$('isSheet').hidden=!h;if(h){$('isCard').hidden=true;draw();load(true)}});
$('isSClose').addEventListener('click',()=>{$('isSheet').hidden=true});
$('isFile').addEventListener('change',async()=>{const f=$('isFile').files[0];if(!f)return;
  const keepText=draft?$('isText').value:keepTxt;keepTxt='';const fix=draft&&draft.fix?draft:null;draft={text:'',photo:'',lat:null,lng:null,acc:null,src:''};$('isText').value=keepText;$('isName').value=ls(KEY_NAME)||'';nameRow();$('isSheet').hidden=true;$('isCard').hidden=true;$('isBoxTitle').textContent=fix?'🔧 정비할 곳 등록':'📷 정비할 곳 올리기';$('isLoc').textContent='위치 찾는 중…';$('isPrev').hidden=true;$('isBox').hidden=false;$('isSend').disabled=true;
  const [gps,img,pos]=await Promise.all([exifGps(f).catch(()=>null),shrink(f).catch(()=>null),fix?null:here().catch(()=>null)]);
  if(!img){toast('사진을 못 읽었어요');if(fix){draft=fix;$('isSend').disabled=false;return}$('isBox').hidden=true;draft=null;return}
  draft.photo=img;$('isPrev').src=img;$('isPrev').hidden=false;$('isRetake').hidden=false;$('isAddPhoto').hidden=true;
  if(fix){draft.fix=true;setLoc(fix.lat,fix.lng,null,fix.src)}else if(pos&&pos.acc<=60)setLoc(pos.lat,pos.lng,pos.acc,'지금 위치');
  else if(gps)setLoc(gps[0],gps[1],null,'사진 GPS');
  else if(pos)setLoc(pos.lat,pos.lng,pos.acc,'지금 위치(흐림)');
  else{const c=SF().map&&SF().map.getCenter();if(c)setLoc(c.getLat(),c.getLng(),null,'지도 가운데');$('isLoc').textContent+=' · 위치를 못 찾았어요. 위치 고치기로 정해 주세요'}
  $('isSend').disabled=false});
function setLoc(lat,lng,acc,src){draft.lat=lat;draft.lng=lng;draft.acc=acc;draft.src=src;
  $('isLoc').textContent='· '+src+(acc?' ±'+Math.round(acc)+'m':'');const k=K(),map=SF().map;if(!k||!map)return;
  const ll=new k.LatLng(lat,lng);if(!dpin){const d=document.createElement('div');d.className='ispin new';d.textContent=draft.photo?'📷 여기':'🔧 여기';dpin=new k.CustomOverlay({position:ll,content:d,xAnchor:.5,yAnchor:1.1,zIndex:13})}
  dpin.getContent().textContent=draft.photo?'📷 여기':'🔧 여기';dpin.setPosition(ll);dpin.setMap(map)}   // 지도는 옮기지 않음(내 위치로 자동 이동 금지)
$('isCenter').addEventListener('click',()=>{const c=SF().map&&SF().map.getCenter();if(!c||!draft)return;setLoc(c.getLat(),c.getLng(),null,'지도에서 고름');$('isCross').hidden=true;$('isCenter').hidden=true});
/* 꾹 누른 자리로 정비할 곳 등록: 사진 없이 글·말로, 사진은 나중에 넣어도 됨 */
function startAt(lat,lng){if(!url()){$('isSheet').hidden=false;draw();toast('처음 한 번만 공유 주소를 넣어 주세요');return}
  draft={text:'',photo:'',lat:null,lng:null,acc:null,src:'',fix:true};$('isText').value=keepTxt||'';keepTxt='';$('isName').value=ls(KEY_NAME)||'';nameRow();$('isSheet').hidden=true;$('isCard').hidden=true;
  $('isBoxTitle').textContent='🔧 정비할 곳 등록';$('isPrev').hidden=true;$('isRetake').hidden=true;$('isAddPhoto').hidden=false;$('isBox').hidden=false;$('isSend').disabled=false;setLoc(lat,lng,null,'꾹 누른 자리')}
$('isAddPhoto').addEventListener('click',()=>{$('isFile').value='';$('isFile').click()});
let keepTxt='';
/* 지도를 톡 누르면 닫기(위치 고치기 중엔 안 닫음). 적던 글은 다음에 열 때 그대로 */
function tapClose(){if(!$('isBox').hidden){if(!$('isCross').hidden)return false;keepTxt=$('isText').value.trim();if(keepTxt)toast('적던 내용은 다음에 열면 그대로 있어요');closeBox();return true}if(!$('isCard').hidden){$('isCard').hidden=true;return true}return false}
function closeBox(){$('isBox').hidden=true;draft=null;$('isRetake').hidden=false;$('isAddPhoto').hidden=true;if(dpin)dpin.setMap(null);$('isCross').hidden=true;$('isCenter').hidden=true;micStop()}
$('isCancel').addEventListener('click',closeBox);
$('isMove').addEventListener('click',()=>{const on=$('isCross').hidden;$('isCross').hidden=!on;$('isCenter').hidden=!on;if(on)toast('지도를 끌어 십자를 그 자리에 맞추고 \'십자 자리로 정하기\'를 누르세요')});
$('isSend').addEventListener('click',async()=>{if(!draft)return;const by=myName();if(!by)return;
  if(draft.lat==null){toast('위치를 정해 주세요');return}
  micStop();draft.text=$('isText').value.trim();if(!draft.text&&!draft.photo){toast('무엇을 해야 하는지 적거나 🎤 말로 입력해 주세요');return}if(!draft.text&&!confirm('내용 없이 사진만 올릴까요?'))return;
  const d=draft,tmp={no:'…',t:new Date().toISOString(),by,lat:d.lat,lng:d.lng,text:d.text,photo:d.photo,state:'미해결',temp:true};temps.push(tmp);closeBox();draw();toast('올렸어요');   // 바로 지도에 보임
  try{const j=await api({action:'add',by,lat:d.lat,lng:d.lng,acc:d.acc,src:d.src,text:d.text,photo:d.photo});if(!j.ok)throw new Error(j.error||'저장 실패');tmp.no=j.no;await load(true)}
  catch(e){keepTxt=d.text;toast('시트에 못 올렸어요: '+e.message+' · 적던 글은 다시 열면 있어요')}finally{temps=temps.filter(x=>x!==tmp);draw()}});
let temps=[];
function here(){return new Promise((ok,no)=>{const q=new URLSearchParams(location.search).get('gps');
  if(q){const a=q.split(',').map(Number);if(a.length===2&&a.every(isFinite))return ok({lat:a[0],lng:a[1],acc:5})}
  if(!navigator.geolocation)return no(new Error('위치 지원 안 함'));
  // 예전: 정밀 GPS를 최대 15초 기다린 뒤에야 올리기가 눌렸음 → 최근 위치(2분 안)나 빠른 위치를 먼저 쓰고, 정밀 위치는 3초까지만 기다림
  let best=null,done=false;const P=p=>({lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy||99});
  const fin=()=>{if(done)return;done=true;best?ok(best):no(new Error('위치 못 찾음'))};
  const take=p=>{const v=P(p);if(!best||v.acc<best.acc)best=v;if(best.acc<=30)fin()};
  navigator.geolocation.getCurrentPosition(take,()=>{},{enableHighAccuracy:false,maximumAge:120000,timeout:2500});
  navigator.geolocation.getCurrentPosition(take,()=>{},{enableHighAccuracy:true,maximumAge:10000,timeout:3000});
  setTimeout(fin,3200)})}
/* 사진 줄이기: 긴 변 1024px JPEG (보통 90~180KB, 올리는 시간 줄임) */
function shrink(f){return new Promise((ok,no)=>{const u=URL.createObjectURL(f);const im=new Image();im.onload=()=>{const s=Math.min(1,1024/Math.max(im.naturalWidth,im.naturalHeight));
  const c=document.createElement('canvas');c.width=Math.round(im.naturalWidth*s);c.height=Math.round(im.naturalHeight*s);c.getContext('2d').drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);ok(c.toDataURL('image/jpeg',.7))};
  im.onerror=()=>{URL.revokeObjectURL(u);no(new Error('사진 못 읽음'))};im.src=u})}
/* 사진 속 GPS(EXIF) 읽기: 위치 권한이 꺼져 있을 때 대신 씀 */
async function exifGps(f){const b=new DataView(await f.slice(0,262144).arrayBuffer());if(b.getUint16(0)!==0xFFD8)return null;let o=2;
  while(o<b.byteLength-4){const m=b.getUint16(o),len=b.getUint16(o+2);if(m===0xFFE1&&b.getUint32(o+4)===0x45786966){return tiff(b,o+10)}o+=2+len}return null}
function tiff(b,t){const le=b.getUint16(t)===0x4949;const u16=p=>b.getUint16(p,le),u32=p=>b.getUint32(p,le);
  const ifd=p=>{const n=u16(p),m={};for(let i=0;i<n;i++){const e=p+2+i*12;m[u16(e)]={type:u16(e+2),cnt:u32(e+4),off:e+8}}return m};
  const z=ifd(t+u32(t+4));if(!z[0x8825])return null;const g=ifd(t+u32(z[0x8825].off));
  const rat=e=>{const p=t+u32(e.off);const v=[];for(let i=0;i<3;i++)v.push(u32(p+i*8)/(u32(p+i*8+4)||1));return v[0]+v[1]/60+v[2]/3600};
  if(!g[2]||!g[4])return null;let lat=rat(g[2]),lng=rat(g[4]);
  if(g[1]&&String.fromCharCode(b.getUint8(g[1].off))==='S')lat=-lat;if(g[3]&&String.fromCharCode(b.getUint8(g[3].off))==='W')lng=-lng;
  return (lat&&lng)?[lat,lng]:null}
/* ---- 해결 내역 ---- */
$('isHistBtn').addEventListener('click',async()=>{await load(true);const done=items.filter(x=>x.state==='해결'&&!isMark(x)).sort((a,b)=>String(b.rt).localeCompare(String(a.rt)));
  $('isHist').innerHTML=done.length?'<table><thead><tr><th>번호</th><th>할 일</th><th>해결 내용</th></tr></thead><tbody>'+done.map(it=>'<tr><td>'+esc(it.no)+'</td><td>'+esc(it.text)+'</td><td>'+esc(it.rmemo||'-')+'<br><small>'+esc((it.rby||'')+' '+when(it.rt))+'</small></td></tr>').join('')+'</tbody></table>':'<p class="fnote">아직 해결한 문제가 없어요</p>';
  $('isHist').hidden=!$('isHist').hidden});
$('isRefresh').addEventListener('click',()=>load(false).then(()=>toast('새로 불러왔어요')));
/* ---- 처음 설정 ---- */
$('isUrlSave').addEventListener('click',()=>{const u=$('isUrl').value.trim();
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)){toast('https://script.google.com/macros/s/…/exec 모양의 웹 앱 주소를 붙여 넣어 주세요');return}
  ls(KEY_URL,u);$('isUrl').value='';load(false);toast('공유 주소를 넣었어요. 이제 📷 사진을 쓸 수 있어요')});
$('isDemo').addEventListener('click',()=>{ls(KEY_URL,'demo');load(false);toast('시험 모드예요. 이 기기에만 저장돼요')});
$('isReset').addEventListener('click',()=>{if(!confirm('이 기기에 넣어 둔 공유 주소를 지울까요?'+(demo()?' (시험 기록도 지워요)':'')))return;if(demo())ls(KEY_DEMO,null);ls(KEY_URL,null);items=[];draw()});
$('isShare').addEventListener('click',async()=>{if(!url()||demo()){toast('공유 주소를 넣은 뒤에 쓸 수 있어요');return}
  const link=location.origin+location.pathname+'#iss='+encodeURIComponent(url());
  try{await navigator.clipboard.writeText(link);toast('같이 쓸 분께 보낼 링크를 복사했어요. 이 링크로 한 번 열면 그 기기에 저장돼요')}catch(e){prompt('이 링크를 복사해서 보내 주세요',link)}});
/* 지도가 뜨면 핀을 그리고, 1분마다 새로 불러옴 */
let tries=0;const iv=setInterval(()=>{if(SF().map){clearInterval(iv);load(true)}else if(++tries>60)clearInterval(iv)},500);
setInterval(()=>{if(url()&&document.visibilityState==='visible')load(true)},60000);
window.SFI={api,url,demo,mic,micStop,startAt,tapClose,name:()=>ls(KEY_NAME)||'',setName:n=>ls(KEY_NAME,n),reload:()=>load(true)};
draw();
})();
