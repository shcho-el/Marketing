/**
 * 모델·인플루언서 통합 현황판 — Google Apps Script 웹앱
 *
 * 종로(모델 촬영 스케줄러 시트)와 송도(지원자_목록 · 촬영일정_신청 시트)를 읽기만 해서
 * 지원자 전체를 한 화면에 보여줘요. 두 시트와 기존 현황판에는 아무것도 쓰지 않아요.
 *
 * 파일: Code.gs(이 파일) · Board.gs(합치는 규칙) · Config.gs(시트 ID) · Index.html(화면)
 * 배포: 배포 > 새 배포 > 웹 앱 > 실행 사용자 "나" > 액세스 권한 "medibuilder.com 내 모든 사용자"
 */

var TZ = 'Asia/Seoul';
var CACHE_SECONDS = 60;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('모델·인플루언서 통합 현황')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** 화면이 부르는 함수 */
function getData() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('board');
  if (hit) return JSON.parse(hit);

  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var t = {};
  var errors = [];
  var read = function (key, label, fn) {
    try { t[key] = fn(); } catch (e) { t[key] = []; errors.push(label + ' 읽기 실패: ' + (e && e.message || e)); }
  };

  read('apply', '종로 지원서', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, '지원서'),
      ['수신일시', '센터', '이름', '선정', '숨김', '성별', '나이', '연락처', '필름메이커스', '메모', '스레드ID', '테스트']);
  });
  read('picked', '종로 선정자', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, '선정자'), ['이름', '상태', '지원서ID', '테스트']);
  });
  read('calendar', '종로 캘린더', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, '캘린더'),
      ['지점', '구분', '이름', '센터', '일자', '시간', '일정 상태', '진행 단계', '제작 메모', '테스트', '원본ID']);
  });
  read('inf', '종로 인플루언서', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, '인플루언서'),
      ['인플루언서명', '업체', '인스타', '프로필 링크', '연락처', '센터', '일정 상태', '일자', '시간', '메모', '테스트', '고유ID']);
  });
  read('sdApplicants', '송도 지원자_목록', function () {
    return readCols_(SpreadsheetApp.openById(CONFIG.SONGDO_APPLICANT_SHEET_ID).getSheets()[0],
      ['지원 항목', '이름', '성별', '나이', '연락처', '촬영 가능 일자', 'SNS', '지원일', '폴더 링크', '지원 메일']);
  });
  read('sdStatus', '송도 현황', function () {
    return readCols_(tab_(CONFIG.SONGDO_REQUEST_SHEET_ID, '현황'),
      ['key', '이름', '구분', '지원 항목', '상태', '촬영일', '시간', '메모', '연락처', 'SNS']);
  });
  read('sdRequests', '송도 촬영일정 신청', function () {
    return readCols_(tab_(CONFIG.SONGDO_REQUEST_SHEET_ID, '응답'),
      ['접수 시각', '지원 항목', '본명', '전화번호', '희망 1순위', '희망 2순위', '희망 3순위']);
  });

  t.agencies = CONFIG.AGENCIES || [];
  var board = buildBoard_(t, today);
  board.errors = errors.concat(board.errors);
  board.fetchedAt = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  board.links = { jongno: CONFIG.JONGNO_URL || '', songdo: CONFIG.SONGDO_URL || '' };
  board.logo = CONFIG.LOGO_URL || '';
  try { cache.put('board', JSON.stringify(board), CACHE_SECONDS); } catch (e) { /* 크면 캐시 생략 */ }
  return board;
}

/** 새로고침 버튼: 캐시를 지우고 다시 읽어요 */
function refreshData() {
  CacheService.getScriptCache().remove('board');
  return getData();
}

function tab_(id, name) {
  var sh = SpreadsheetApp.openById(id).getSheetByName(name);
  if (!sh) throw new Error("'" + name + "' 탭이 없어요");
  return sh;
}

/**
 * 필요한 열만 표시값으로 읽어 [머리줄, 행…]으로 돌려줘요.
 * 메일 원문처럼 긴 열은 건너뛰도록, 붙어 있는 열끼리 묶어서 읽어요. 없는 열은 빈 칸이에요.
 */
function readCols_(sh, names) {
  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return [names];
  var header = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  var cols = names.map(function (n) { return header.indexOf(n) + 1; });
  var want = cols.filter(function (c) { return c > 0; }).sort(function (a, b) { return a - b; });
  var colData = {};
  var nRows = lastRow - 1;
  if (nRows > 0) {
    for (var i = 0; i < want.length;) {
      var start = want[i], end = start;
      while (i + 1 < want.length && want[i + 1] <= end + 1) { i++; end = want[i]; }
      i++;
      var vals = sh.getRange(2, start, nRows, end - start + 1).getDisplayValues();
      for (var c = start; c <= end; c++) colData[c] = vals.map(function (r) { return r[c - start]; });
    }
  }
  var out = [names];
  for (var r = 0; r < nRows; r++) {
    out.push(cols.map(function (c) { return c > 0 ? colData[c][r] : ''; }));
  }
  return out;
}
