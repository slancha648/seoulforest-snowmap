// 정원 톡 누르기 판정 검사: app.js의 inRings/hitAt을 그대로 꺼내 각 정원 안쪽 점을 누르면 그 정원이 열리는지 확인
const fs=require('fs');const src=fs.readFileSync(__dirname+'/../app.js','utf8');
const pick=n=>{const m=src.match(new RegExp('function '+n+'\\([^]*?\\n'));if(!m)throw new Error(n+' 없음');return m[0]};
eval(pick('inRings')+pick('ringArea')+'let hits=[];'+pick('hitAt')+';global.T={inRings,hitAt,setHits:h=>{hits=h}}');
const pts=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
T.setHits(pts.map(p=>({rings:p.rings,no:p.no})));
let bad=pts.filter(p=>{const h=T.hitAt(p.q);return !h||h.no!==p.no});
console.log('정원',pts.length,'곳 중 톡 누르기 판정 틀림',bad.length,'곳',bad.map(b=>b.no).join(','));process.exit(bad.length?1:0);
