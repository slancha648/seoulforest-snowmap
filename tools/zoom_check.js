// 확대·축소 검사(R30): app.js의 fitLevel·pinchStep을 그대로 꺼내 시험
const fs=require('fs');const src=fs.readFileSync(__dirname+'/../app.js','utf8');
const pick=n=>{const m=src.match(new RegExp('function '+n+'\\([^]*?\\n(?=function |/\\*)'));if(!m)throw new Error(n+' 없음');return m[0]};
eval(pick('fitLevel')+pick('pinchStep')+';global.F={fitLevel,pinchStep}');
let bad=[];const ok=(c,m)=>{if(!c)bad.push(m)};
// 1) 자동 맞추기는 절대 축소하지 않음: 큰 도형·이미 확대한 화면
for(const [lv,xz,w,h] of [[1,2,900,600],[1,3,200,100],[2,1,800,900],[1,1,440,300],[3,1,50,40],[1,4,10,10]]){const [l2,x2]=F.fitLevel(lv,xz,w,h,440,630);ok(l2<=lv&&(l2<lv||x2>=xz),'맞추기가 축소함 '+[lv,xz,w,h]+'→'+[l2,x2])}
// 2) 두 손가락: 1단계·1배에서 벌리면 돋보기, 오므리면 단계가 올라가 8단계(공원 전체)까지 감
let lv=1,s=1,xz=1;for(let i=0;i<30;i++){const [l,x,re]=F.pinchStep(lv,s,1.2);if(l===lv&&lv<=1){xz=x;s=x}lv=l}ok(xz===4,'벌려도 돋보기가 안 커짐 '+xz);
lv=1;s=4;let r=1;for(let i=0;i<60;i++){r*=.92;const [l,x,re]=F.pinchStep(lv,s,r);if(re){r=1;s=1}lv=l}ok(lv>=8,'오므려도 전체 화면으로 안 돌아감(단계 '+lv+')');
console.log(bad.length?'실패 '+bad.length+'건\n'+bad.join('\n'):'확대·축소 검사 통과(자동 맞추기 축소 없음, 1단계에서 오므리면 '+lv+'단계까지 줄어듦)');process.exit(bad.length?1:0);
