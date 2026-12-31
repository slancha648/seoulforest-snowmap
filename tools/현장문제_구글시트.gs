/* 서울숲 정원지도 — 현장 문제 공유 (구글 시트 + 드라이브 사진)
   만드는 법(한 번만):
   1) 구글 시트를 새로 만들고, 메뉴 '확장 프로그램 > Apps Script'를 엽니다.
   2) 안의 코드를 모두 지우고 이 파일 내용을 통째로 붙여 넣은 뒤 저장합니다.
   3) '배포 > 새 배포' → 유형 '웹 앱' → 실행 사용자 '나', 액세스 권한 '모든 사용자' → 배포 → 권한 허용.
   4) 나온 웹 앱 주소(https://script.google.com/macros/s/…/exec)를 지도 '📍 현장 > 현장 문제 > 공유 주소 넣기'에 붙여 넣습니다.
   시트 '현장문제'에 한 줄씩 쌓이고, 사진은 드라이브 '서울숲 현장 문제 사진' 폴더에 저장됩니다.
   해결해도 줄은 지우지 않고 상태·해결자·해결 시각만 적으므로 내역이 남습니다.
   📍 현장에서 그린 구조물(점·선·구역)은 같은 시트의 '구조물' 탭에 쌓입니다. */
const SHEET = '현장문제';
const SHEET_ID = '';  // 비워 두면: 시트에서 연 스크립트는 그 시트, 독립 스크립트는 첫 실행 때 시트를 새로 만들어 씁니다
const SHEET_NAME = '서울숲 지도 현장문제';
const SSHEET = '구조물';
const SHEAD = ['번호', '등록시각', '등록자', '종류', '모양', '내용', '좌표', '상태', '지운시각', '지운사람'];
const HEAD = ['번호', '등록시각', '등록자', '위도', '경도', '정확도m', '위치출처', '내용', '사진ID', '상태', '해결시각', '해결자', '해결메모'];

function setup_() {
  const p = PropertiesService.getScriptProperties();
  let ss = null;
  const sid = SHEET_ID || p.getProperty('SHEET');
  if (sid) { try { ss = SpreadsheetApp.openById(sid); } catch (e) { ss = null; } }
  if (!ss) { try { ss = SpreadsheetApp.getActive(); } catch (e) { ss = null; } }
  if (!ss) { ss = SpreadsheetApp.create(SHEET_NAME); p.setProperty('SHEET', ss.getId()); }  // 시트가 없으면 스스로 만들어요
  let sh = ss.getSheetByName(SHEET);
  if (!sh) sh = ss.insertSheet(SHEET);
  if (sh.getLastRow() === 0) { sh.appendRow(HEAD); sh.setFrozenRows(1); }
  let fid = p.getProperty('FOLDER');
  if (fid) { try { DriveApp.getFolderById(fid); } catch (e) { fid = null; } }
  if (!fid) { fid = DriveApp.createFolder('서울숲 현장 문제 사진').getId(); p.setProperty('FOLDER', fid); }
  let st = ss.getSheetByName(SSHEET);
  if (!st) st = ss.insertSheet(SSHEET);
  if (st.getLastRow() === 0) { st.appendRow(SHEAD); st.setFrozenRows(1); }
  return { sh: sh, st: st, folder: DriveApp.getFolderById(fid) };
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function txt_(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').slice(0, n || 500); }
function cell_(s) { s = txt_(s); return /^[=+\-@]/.test(s) ? "'" + s : s; }  // 시트 수식으로 읽히지 않게
function iso_(d) { return d instanceof Date ? d.toISOString() : (d ? String(d) : ''); }
function list_(sh, all) {
  const v = sh.getDataRange().getValues(); const items = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i]; if (!r[0]) continue;
    const it = { no: r[0], t: iso_(r[1]), by: String(r[2]), lat: Number(r[3]), lng: Number(r[4]), acc: Number(r[5]) || null, src: String(r[6]),
      text: String(r[7]), photo: String(r[8]), state: String(r[9] || '미해결'), rt: iso_(r[10]), rby: String(r[11] || ''), rmemo: String(r[12] || '') };
    if (all || it.state !== '해결') items.push(it);
  }
  return items;
}
function slist_(st) {
  const v = st.getDataRange().getValues(); const out = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i]; if (!r[0] || r[7] === '삭제') continue;
    let pts = []; try { pts = JSON.parse(r[6]); } catch (e) { continue; }
    out.push({ no: r[0], t: iso_(r[1]), by: String(r[2]), kind: String(r[3]), shape: String(r[4]), text: String(r[5]), pts: pts });
  }
  return out;
}
function inPark_(lat, lng) { return isFinite(lat) && isFinite(lng) && Math.abs(lat - 37.544) <= 0.02 && Math.abs(lng - 127.04) <= 0.03; }
function doGet(e) {
  try { const s = setup_(); return out_({ ok: true, items: list_(s.sh, e && e.parameter && e.parameter.all === '1'), structs: slist_(s.st) }); }
  catch (err) { return out_({ ok: false, error: String(err) }); }
}
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const s = setup_(); const d = JSON.parse(e.postData.contents);
    if (d.action === 'add') {
      const lat = Number(d.lat), lng = Number(d.lng);
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat - 37.544) > 0.02 || Math.abs(lng - 127.04) > 0.03) return out_({ ok: false, error: '서울숲 밖 위치예요' });
      const no = Math.max(0, ...s.sh.getRange(1, 1, s.sh.getLastRow(), 1).getValues().slice(1).map(r => Number(r[0]) || 0)) + 1;
      let pid = '';
      if (d.photo) {
        const bytes = Utilities.base64Decode(String(d.photo).replace(/^data:image\/\w+;base64,/, ''));
        if (bytes.length > 6 * 1024 * 1024) return out_({ ok: false, error: '사진이 너무 커요' });
        const f = s.folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', '현장문제_' + no + '.jpg'));
        try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (er) {}
        pid = f.getId();
      }
      s.sh.appendRow([no, new Date(), cell_(txt_(d.by, 30)), lat, lng, Math.round(Number(d.acc) || 0) || '', cell_(txt_(d.src, 20)), cell_(txt_(d.text, 500)), pid, '미해결', '', '', '']);
      return out_({ ok: true, no: no });
    }
    if (d.action === 'resolve') {
      const v = s.sh.getDataRange().getValues();
      for (let i = 1; i < v.length; i++) if (Number(v[i][0]) === Number(d.no)) {
        if (v[i][9] === '해결') return out_({ ok: true, already: true, rby: v[i][11] });
        s.sh.getRange(i + 1, 10, 1, 4).setValues([['해결', new Date(), cell_(txt_(d.by, 30)), cell_(txt_(d.memo, 300))]]);
        return out_({ ok: true });
      }
      return out_({ ok: false, error: '번호를 못 찾았어요' });
    }
    if (d.action === 'sadd') {  // 📍 현장에서 그린 구조물(점·선·구역)
      const shape = ['점', '선', '면'].indexOf(d.shape) >= 0 ? d.shape : '';
      const pts = Array.isArray(d.pts) ? d.pts.slice(0, 300).map(p => [Math.round(Number(p[0]) * 1e6) / 1e6, Math.round(Number(p[1]) * 1e6) / 1e6]) : [];
      if (!shape || pts.length < ({ '점': 1, '선': 2, '면': 3 })[shape] || !pts.every(p => inPark_(p[0], p[1]))) return out_({ ok: false, error: '모양이나 위치가 맞지 않아요' });
      const no = Math.max(0, ...s.st.getRange(1, 1, s.st.getLastRow(), 1).getValues().slice(1).map(r => Number(r[0]) || 0)) + 1;
      s.st.appendRow([no, new Date(), cell_(txt_(d.by, 30)), cell_(txt_(d.kind, 20)), shape, cell_(txt_(d.text, 300)), JSON.stringify(pts), '', '', '']);
      return out_({ ok: true, no: no });
    }
    if (d.action === 'sdel') {  // 지워도 줄은 남기고 상태만 '삭제'
      const v = s.st.getDataRange().getValues();
      for (let i = 1; i < v.length; i++) if (Number(v[i][0]) === Number(d.no)) {
        s.st.getRange(i + 1, 8, 1, 3).setValues([['삭제', new Date(), cell_(txt_(d.by, 30))]]);
        return out_({ ok: true });
      }
      return out_({ ok: false, error: '번호를 못 찾았어요' });
    }
    return out_({ ok: false, error: '알 수 없는 요청' });
  } catch (err) { return out_({ ok: false, error: String(err) }); }
  finally { try { lock.releaseLock(); } catch (e2) {} }
}
