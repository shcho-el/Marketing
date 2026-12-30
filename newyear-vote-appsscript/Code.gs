/** 오블리브 오피스 신년회 날짜 투표 (구글 시트에 연결된 Apps Script) */
const SHEET = '투표';
const DAYS = ['14', '21'];
const END = Date.parse('2027-01-05T00:00:00+09:00'); // 1월 4일 밤 11시 59분까지
const HEAD = ['닉네임', '14일', '21일', '양 색깔', '처음 투표', '마지막 수정', '기기 번호(수정 금지)'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('오블리브 오피스 신년회 투표')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** 현재 투표 현황. 기기 번호는 본인 확인에만 쓰고 밖으로 내보내지 않는다. */
function getState(token) {
  return state_(rows_(sheet_()), token);
}

/** 투표하거나 날짜를 바꾼다. 닉네임은 처음 등록한 값으로 고정된다. */
function vote(token, nick, days, wool) {
  if (!/^[\w-]{20,64}$/.test(String(token))) return { error: '페이지를 새로고침한 뒤 다시 투표해 주세요.' };
  days = DAYS.filter(d => Array.isArray(days) && days.indexOf(d) >= 0);
  if (!days.length) return { error: '날짜를 하나 이상 골라 주세요.' };
  wool = Math.min(5, Math.max(0, Math.floor(Number(wool)) || 0));

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { error: '투표가 몰렸어요. 잠시 후 다시 눌러 주세요.' };
  try {
    if (Date.now() >= END) return { error: '투표가 마감됐어요.' };
    const sh = sheet_(), rows = rows_(sh), now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
    const picks = DAYS.map(d => days.indexOf(d) >= 0 ? 'O' : '');
    const i = rows.findIndex(r => r[6] === token);
    if (i >= 0) {
      const r = rows[i];
      rows[i] = [r[0], picks[0], picks[1], String(wool), r[4], now, r[6]];
      sh.getRange(i + 2, 1, 1, HEAD.length).setValues([rows[i]]);
    } else {
      nick = String(nick || '').trim().replace(/\s+/g, ' ');
      if (!nick) return { error: '닉네임을 적어 주세요.' };
      if (nick.length > 8) return { error: '닉네임은 8자까지 쓸 수 있어요.' };
      if (/^[=+\-@']/.test(nick)) return { error: '닉네임은 글자나 숫자로 시작해 주세요.' };
      if (rows.some(r => r[0].toLowerCase() === nick.toLowerCase())) return { error: '이미 등록된 닉네임이에요. 다른 이름으로 적어 주세요.' };
      const row = [nick, picks[0], picks[1], String(wool), now, now, token];
      sh.getRange(rows.length + 2, 1, 1, HEAD.length).setNumberFormat('@').setValues([row]);
      rows.push(row);
    }
    SpreadsheetApp.flush();
    return state_(rows, token);
  } finally {
    lock.releaseLock();
  }
}

function state_(rows, token) {
  return {
    now: Date.now(),
    votes: rows.filter(r => r[0]).map(r => ({
      nick: r[0], days: DAYS.filter((d, i) => r[i + 1]), wool: Number(r[3]) || 0, me: !!token && r[6] === token
    }))
  };
}

function rows_(sh) {
  const n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, HEAD.length).getDisplayValues() : [];
}

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (sh) return sh;
  try {
    sh = ss.insertSheet(SHEET);
  } catch (e) { // 동시에 처음 열렸을 때
    return ss.getSheetByName(SHEET);
  }
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}
