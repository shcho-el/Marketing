/**
 * 모델·인플루언서 통합 현황판 — Google Apps Script 웹앱
 *
 * 종로(모델 촬영 스케줄러 시트)와 송도(지원자_목록 · 촬영일정_신청 시트)를 읽기만 해서
 * 지원자 전체를 한 화면에 보여줘요. 두 시트와 기존 현황판에는 아무것도 쓰지 않아요.
 *
 * 파일: Code.gs(이 파일) · Board.gs(합치는 규칙) · Config.gs(시트 ID) · Index.html(화면)
 * 배포: 배포 > 새 배포 > 웹 앱 > 실행 사용자 "나" > 액세스 권한 "medibuilder.com 내 모든 사용자"
 *
 * ── 수정 규칙 (편집 권한이 있는 누구든) ─────────────────────────────
 *  1. Code.gs · Board.gs · Index.html은 한 묶음이에요. 셋 중 하나만 예전 것으로 바꾸면
 *     대시보드 맨 위에 빨간 안내가 떠요. 받은 최신 파일 세 개를 같이 넣어 주세요.
 *  2. 직접 고쳤다면 세 파일의 버전 글자(APP_VERSION · BOARD_VERSION · app-version)를 똑같이 올려요.
 *  3. Config.gs(시트 · 폴더 ID)는 이 묶음에 없어요. 덮어쓰지 말고, 항목이 빠지면 안내가 떠요.
 *  4. 바꾼 뒤에는 편집기에서 checkSetup을 실행해 보세요. 빠진 게 있으면 실행 로그에 ⚠️로 나와요.
 * ────────────────────────────────────────────────────────────────
 */

var APP_VERSION = '2026-12-30.4';

var TZ = 'Asia/Seoul';
/** 화면 데이터 캐시 (새로고침 버튼은 언제든 바로 다시 읽어요) */
var CACHE_SECONDS = 600;
/** 드라이브 폴더 목록은 자주 바뀌지 않아 더 오래 둬요 (폴더를 훑는 게 가장 느려요) */
var DRIVE_CACHE_SECONDS = 1800;
var CACHE_KEYS = ['board', 'drv_folders', 'drv_winners', 'holidays'];
/** 공휴일: 구글 캘린더의 '대한민국의 휴일' (설날 · 추석 · 대체공휴일 · 임시공휴일까지 들어 있어요) */
var HOLIDAY_CAL = 'ko.south_korea#holiday@group.v.calendar.google.com';

/**
 * 편집기에서 한 번 실행해 드라이브 · 시트 읽기 권한을 허용하는 용도예요.
 * (권한 허용 창이 뜨면 '허용'을 누르면 끝)
 */
function authorize() {
  DriveApp.getRootFolder();
  SpreadsheetApp.openById(CONFIG.JONGNO_SHEET_ID);
  CalendarApp.getCalendarById(CONFIG.HOLIDAY_CAL || HOLIDAY_CAL);
  UrlFetchApp.fetch('https://calendar.google.com/calendar/ical/' + encodeURIComponent(CONFIG.HOLIDAY_CAL || HOLIDAY_CAL) + '/public/basic.ics', { muteHttpExceptions: true });
  return '권한 확인 완료';
}

function doGet() {
  var html = HtmlService.createHtmlOutputFromFile('Index').getContent();
  // 파일 묶음 · 설정 점검: 문제가 있으면 맨 위에 빨간 안내를 붙여요 (Index.html이 예전 것이어도 떠요)
  var probs = setupProblems_(html);
  if (probs.length) html = html.replace(/<body[^>]*>/, function (m) {
    return m + '<div style="position:relative;z-index:9999;background:#fde8ec;color:#9f1239;border-bottom:2px solid #e11d48;padding:12px 20px;font:600 14px/1.6 sans-serif">' +
      '⚠️ 대시보드 파일 점검: 일부 화면이 빠지거나 틀리게 나올 수 있어요.<ul style="margin:4px 0 0 18px;padding:0;font-weight:500">' +
      probs.map(function (p) { return '<li>' + String(p).replace(/[<>&]/g, '') + '</li>'; }).join('') + '</ul></div>';
  });
  // 캐시에 데이터가 있으면 페이지에 바로 담아 보내요 (서버를 한 번 더 부르지 않아 빨리 떠요)
  // 최신 캐시가 없으면 직전 데이터(최대 6시간 전)를 먼저 보여 주고, 화면이 뒤에서 새 데이터를 받아 바꿔 끼워요.
  var raw = cacheGetRaw_('board'), stale = false;
  if (!raw) { raw = cacheGetRaw_('board_last'); stale = !!raw; }
  if (raw) html = html.replace('<script>', function () {
    return '<script>window.__BOARD__=' + raw.replace(/</g, '\\u003c') + ';window.__STALE__=' + stale + ';</script>\n<script>';
  });
  return HtmlService.createHtmlOutput(html)
    .setTitle('오블리브 모델 인플루언서 통합 대시보드')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** 화면이 부르는 함수 */
function getData() {
  var hit = cacheGet_('board');
  if (hit) return hit;
  return buildFresh_();
}

/** 시트 · 폴더를 실제로 읽어 화면 데이터를 만들고 캐시에 넣어요 */
function buildFresh_() {

  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var t = {};
  var errors = [];
  COL_WARN_ = [];
  var read = function (key, label, fn) {
    try { t[key] = fn(); } catch (e) { t[key] = []; errors.push(label + ' 읽기 실패: ' + (e && e.message || e)); }
  };

  read('apply', '종로 지원서', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, '지원서'),
      ['수신일시', '센터', '이름', '선정', '숨김', '성별', '나이', '연락처', '첨부 프로필', '필름메이커스', '기타 링크', '메모', '스레드ID', '테스트'], '종로 지원서');
  });
  read('picked', '종로 선정자', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, '선정자'), ['이름', '상태', '지원서ID', '제출 점검', '테스트'], '종로 선정자');
  });
  read('calendar', '종로 캘린더', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, '캘린더'),
      ['지점', '구분', '이름', '센터', '일자', '시간', '일정 상태', '진행 단계', '촬영 영상 링크', '제작 메모', '테스트', '원본ID'], '종로 캘린더');
  });
  read('ai', '종로 AI 영상(힉스필드)', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, CONFIG.AI_TAB || '힉스필드'),
      ['일자', '센터', '영상 제목', '영상 링크', '모델', '작업자', '비고', '숨김', '파일ID']);
  });
  read('inf', '종로 인플루언서', function () {
    return readCols_(tab_(CONFIG.JONGNO_SHEET_ID, '인플루언서'),
      ['인플루언서명', '업체', '인스타', '프로필 링크', '연락처', '센터', '일정 상태', '일자', '시간', '메모', '테스트', '고유ID'], '종로 인플루언서');
  });
  read('sdApplicants', '송도 지원자_목록', function () {
    return readCols_(SpreadsheetApp.openById(CONFIG.SONGDO_APPLICANT_SHEET_ID).getSheets()[0],
      ['지원 항목', '이름', '성별', '나이', '연락처', '촬영 가능 일자', 'SNS', '지원일', '폴더 링크', '지원 메일'], '송도 지원자_목록');
  });
  read('sdStatus', '송도 현황', function () {
    return readCols_(tab_(CONFIG.SONGDO_REQUEST_SHEET_ID, '현황'),
      ['key', '이름', '구분', '지원 항목', '상태', '촬영일', '시간', '메모', '연락처', 'SNS'], '송도 현황');
  });
  read('sdRequests', '송도 촬영일정 신청', function () {
    return readCols_(tab_(CONFIG.SONGDO_REQUEST_SHEET_ID, '응답'),
      ['접수 시각', '지원 항목', '본명', '전화번호', '희망 1순위', '희망 2순위', '희망 3순위'], '송도 응답');
  });
  // 송도 자체 소싱 리스트 (인스타 DM 섭외 대상). 탭마다 따로 읽어요.
  t.sdSourcing = [];
  if (CONFIG.SONGDO_SOURCING_SHEET_ID) {
    (CONFIG.SONGDO_SOURCING_TABS || ['자체 소싱']).forEach(function (name) {
      read('_src', '송도 소싱 리스트 · ' + name, function () {
        return readCols_(tab_(CONFIG.SONGDO_SOURCING_SHEET_ID, name),
          ['인스타 아이디 또는 채널명', '인스타 아이디', '이름', '인스타 팔로워(만)', '유튜브', '인스타그램', '연락처', '비고', 'DM 바로가기', '발송 여부']);
      });
      t.sdSourcing.push({ tab: name, table: t._src });
    });
    delete t._src;
  }

  // 외주사 소싱 리스트: 업체가 보내준 인플루언서 후보 시트 (탭마다 따로 읽어요)
  t.vendors = [];
  (CONFIG.VENDOR_SOURCES || []).forEach(function (v) {
    var tabs = v.tabs && v.tabs.length ? v.tabs : [''];
    tabs.forEach(function (name) {
      var label = v.vendor + ' ' + v.branch + (name ? ' · ' + name : '');
      read('_ven', '외주사 소싱 리스트 · ' + label, function () {
        var ss = SpreadsheetApp.openById(v.id);
        var sh = name ? ss.getSheetByName(name) : ss.getSheets()[0];
        if (!sh) throw new Error('탭을 찾을 수 없어요: ' + name);
        return readCols_(sh, ['URL', '프로필 링크', '계정', '팔로워', '최근 릴스 조회수(중앙값)', '희망 시술', '진행 비용', '희망 원고료',
          '2차 활용 비용(3개월)', '2차 활용 비용(6개월)', '원본 제공 비용', '2차 활용 동의', '2차 활용 가능 기간', '2차 활용 추가 비용',
          '비고', '진행 여부', '진행 취소&미선정 사유', '진행 가능 여부', '병원 선정', '진행 상태', '촬영 가능 일정',
          // 시티애드 양식
          '성함', '연락처', '연락처 (ex.010-0000-0000)', '인스타URL', '인스타그램 URL', '인스타URL (필수기입입니다)', '인스타그램 아이디',
          '인스타그램 팔로워 수 (예시: 1.2만 / 5.6만 형식으로 표기)', '단가', '구분', '광고주 선정', '시술 희망 부위',
          '내원 최종 일자', '내원 가능 일자', '내원 가능한 날짜[예비일자]', '방문 가능한 날짜[예비일자]', '방문 가능한 시간[예비시간]',
          // 셀픽 양식
          '이름(활동명)', '계정 링크', '촬영 일정', '오블리브 컨펌', '업로드 링크', '셀픽 메모', '오블리브 메모']);
      });
      t.vendors.push({ vendor: v.vendor, branch: v.branch, center: v.center || '', tab: name || v.label || '리스트', table: t._ven });
    });
  });
  delete t._ven;

  // 촬영 소스: 센터별 드라이브 폴더 안의 모델 폴더 (한 단계 더 안쪽까지 봐요)
  t.folders = cacheGet_('drv_folders');
  var folderErrs = errors.length;
  if (!t.folders) { t.folders = [];
  (CONFIG.SHOOT_FOLDERS || []).forEach(function (f) {
    read('_fd', '촬영 소스 폴더 · ' + (f.center || f.label || f.id), function () {
      var out = [];
      var walk = function (folder, depth) {
        var it = folder.getFolders();
        while (it.hasNext()) {
          var c = it.next();
          var title = c.getName();
          out.push({ branch: f.branch || '', center: f.center || '', title: title, url: c.getUrl() });
          if (depth < 1 && !/(모델|인플루언서|인플)[\s_]+[가-힣]|^[가-힣]{2,5}\s*님\s*\//.test(title)) walk(c, depth + 1);
        }
      };
      walk(DriveApp.getFolderById(f.id), 0);
      return out;
    });
    t.folders = t.folders.concat(t._fd || []);
  });
  delete t._fd;
  if (errors.length === folderErrs) cachePut_('drv_folders', t.folders, DRIVE_CACHE_SECONDS);
  }

  // 위너소재 레퍼런스: 센터별 폴더(롱래스팅/위너소재/2612 …) 안의 영상 (하위 폴더 네 단계까지: 센터 › 주차 › 5000원 이하 …)
  t.winners = cacheGet_('drv_winners') || [];
  if (CONFIG.WINNER_FOLDER && !t.winners.length) {
    var winErrs = errors.length;
    read('winners', '위너소재 레퍼런스 폴더', function () {
      var out = [];
      var walk = function (folder, group, sub, depth) {
        var files = folder.getFiles();
        while (files.hasNext()) {
          var f = files.next();
          var mime = f.getMimeType();
          if (!/^(video|image)\//.test(mime)) continue;
          out.push({ group: group, sub: sub, name: f.getName(), id: f.getId(), url: f.getUrl(), mime: mime,
            updated: Utilities.formatDate(f.getLastUpdated(), TZ, 'yyyy-MM-dd'), size: f.getSize() });
        }
        if (depth >= 4) return;
        var it = folder.getFolders();
        while (it.hasNext()) {
          var c = it.next();
          walk(c, group || c.getName(), group ? (sub ? sub + ' / ' : '') + c.getName() : '', depth + 1);
        }
      };
      walk(DriveApp.getFolderById(CONFIG.WINNER_FOLDER), '', '', 0);
      return out;
    });
    if (errors.length === winErrs) cachePut_('drv_winners', t.winners, DRIVE_CACHE_SECONDS);
  }

  // 공휴일 (하루에 한 번 정도만 새로 읽어도 충분해요)
  var holidays = cacheGet_('holidays');
  if (!holidays || !holidays.days) {
    var holErrs = errors.length;
    read('_hol', '공휴일 (구글 공휴일 캘린더)', readHolidays_);
    var got = t._hol && !Array.isArray(t._hol) ? t._hol : {};
    delete t._hol;
    if (Object.keys(got).length) {
      holidays = { days: got, from: HOL_FROM_ };
      if (errors.length === holErrs) cachePut_('holidays', holidays, 21600);
    } else {
      // 구글에서 못 읽으면 내장 표로 보여 줘요 (위 오류에 이유가 나와요). 10분 뒤 다시 시도해요.
      holidays = { days: HOLIDAYS_BUILTIN_, from: '내장 표' };
    }
  }

  COL_WARN_.forEach(function (w) { errors.push(w); });

  t.agencies = CONFIG.AGENCIES || [];
  var board = buildBoard_(t, today);
  board.holidays = holidays.days;
  board.holidayFrom = holidays.from;
  board.errors = errors.concat(board.errors);
  board.version = { code: APP_VERSION, board: typeof BOARD_VERSION === 'undefined' ? '' : BOARD_VERSION };
  board.fetchedAt = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  board.links = { jongno: CONFIG.JONGNO_URL || '', songdo: CONFIG.SONGDO_URL || '' };
  board.logo = CONFIG.LOGO_URL || '';
  board.links.winner = CONFIG.WINNER_FOLDER ? 'https://drive.google.com/drive/folders/' + CONFIG.WINNER_FOLDER : '';
  cachePut_('board', board, CACHE_SECONDS);
  cachePut_('board_last', board, 21600); // 직전 데이터: 최신 캐시가 비었을 때 화면을 먼저 띄우는 용도
  return board;
}

/**
 * 공휴일 { '2026-02-17': '설날', '2026-05-25': '대체공휴일(부처님 오신 날)' … } (작년 1월 ~ 내년 12월)
 * 1) 구글이 공개한 '대한민국의 휴일' 파일(ICS)을 바로 읽어요 — 캘린더에 추가하지 않아도 돼요.
 * 2) 안 되면 구글 캘린더(CalendarApp)에서 읽어요.
 */
var HOL_FROM_ = '';
function readHolidays_() {
  var y = +Utilities.formatDate(new Date(), TZ, 'yyyy'), from = (y - 1) + '-01-01', to = (y + 1) + '-12-31';
  var id = CONFIG.HOLIDAY_CAL || HOLIDAY_CAL, why = [];
  try {
    var res = UrlFetchApp.fetch('https://calendar.google.com/calendar/ical/' + encodeURIComponent(id) + '/public/basic.ics', { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) {
      var got = parseHolidayIcs_(res.getContentText('UTF-8'), from, to);
      if (Object.keys(got).length) { HOL_FROM_ = '구글 공휴일 파일'; return got; }
      why.push('공휴일 파일이 비어 있어요');
    } else why.push('공휴일 파일 응답 ' + res.getResponseCode());
  } catch (e) { why.push('공휴일 파일: ' + (e && e.message || e)); }

  var cal = null;
  try { cal = CalendarApp.getCalendarById(id); } catch (e) { why.push('캘린더: ' + (e && e.message || e)); }
  if (!cal) throw new Error(why.concat("구글 캘린더에서도 '대한민국의 휴일'을 찾지 못했어요 (편집기에서 authorize를 실행해 권한을 허용해 주세요)").join(' / '));
  var out = {}, tz = Session.getScriptTimeZone() || TZ;
  HOL_FROM_ = '구글 캘린더';
  cal.getEvents(new Date(y - 1, 0, 1), new Date(y + 2, 0, 1)).forEach(function (e) {
    if (/^\s*(기념일|observance)/i.test(String(e.getDescription() || ''))) return;
    var days = [];
    if (e.isAllDayEvent()) {
      for (var c = new Date(e.getAllDayStartDate()), end = e.getAllDayEndDate(); c < end; c.setDate(c.getDate() + 1)) days.push(Utilities.formatDate(c, tz, 'yyyy-MM-dd'));
    } else days.push(Utilities.formatDate(e.getStartTime(), TZ, 'yyyy-MM-dd'));
    days.forEach(function (k) { addHoliday_(out, k, e.getTitle()); });
  });
  return out;
}

/**
 * 비상용 내장 공휴일 표 (구글에서 못 읽을 때만 써요). 관공서 공휴일 · 대체공휴일 · 선거일 기준.
 * 해가 바뀌면 다음 해를 더해 주세요. 평소에는 구글 공휴일 캘린더가 알아서 반영해요.
 */
var HOLIDAYS_BUILTIN_ = {
  '2026-01-01': '신정', '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
  '2026-03-01': '삼일절', '2026-03-02': '대체공휴일(삼일절)', '2026-05-05': '어린이날',
  '2026-05-24': '부처님 오신 날', '2026-05-25': '대체공휴일(부처님 오신 날)', '2026-06-03': '전국동시지방선거',
  '2026-06-06': '현충일', '2026-08-15': '광복절', '2026-08-17': '대체공휴일(광복절)',
  '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
  '2026-10-03': '개천절', '2026-10-05': '대체공휴일(개천절)', '2026-10-09': '한글날', '2026-12-25': '기독탄신일',
  '2027-01-01': '신정', '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '대체공휴일(설날)',
  '2027-03-01': '삼일절', '2027-05-05': '어린이날', '2027-05-13': '부처님 오신 날', '2027-06-06': '현충일',
  '2027-08-15': '광복절', '2027-08-16': '대체공휴일(광복절)', '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
  '2027-10-03': '개천절', '2027-10-04': '대체공휴일(개천절)', '2027-10-09': '한글날', '2027-10-11': '대체공휴일(한글날)',
  '2027-12-25': '기독탄신일', '2027-12-27': '대체공휴일(기독탄신일)',
};

function addHoliday_(out, k, name) { out[k] = out[k] && out[k].indexOf(name) < 0 ? out[k] + ' · ' + name : (out[k] || name); }

/** ICS 글자에서 공휴일만 꺼내요 (기념일은 빼요). 순수 함수라 편집기 밖에서도 시험할 수 있어요. */
function parseHolidayIcs_(text, from, to) {
  var out = {};
  var lines = String(text).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/); // 접힌 줄 펴기
  var ev = null;
  var val = function (l) { return l.slice(l.indexOf(':') + 1).replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\'); };
  var day = function (v) { var m = String(v).match(/(\d{4})(\d{2})(\d{2})/); return m ? m[1] + '-' + m[2] + '-' + m[3] : ''; };
  lines.forEach(function (l) {
    if (l === 'BEGIN:VEVENT') ev = {};
    else if (l === 'END:VEVENT' && ev) {
      if (ev.start && ev.name && !/^\s*(기념일|observance)/i.test(ev.desc || '')) {
        var s = ev.start, e = ev.end && ev.end > s ? ev.end : '';
        var d = new Date(s + 'T00:00:00Z');
        do {
          var k = d.toISOString().slice(0, 10);
          if (k >= from && k <= to) addHoliday_(out, k, ev.name);
          d.setUTCDate(d.getUTCDate() + 1);
        } while (e && d.toISOString().slice(0, 10) < e);
      }
      ev = null;
    } else if (ev) {
      if (/^DTSTART/.test(l)) ev.start = day(val(l));
      else if (/^DTEND/.test(l)) ev.end = day(val(l));
      else if (/^SUMMARY/.test(l)) ev.name = val(l).trim();
      else if (/^DESCRIPTION/.test(l)) ev.desc = val(l);
    }
  });
  return out;
}

/* ---------- 캐시: 한 칸에 100KB까지라 잘게 나눠 넣어요 ---------- */
var CHUNK_ = 25000; // 한글은 글자당 3바이트라 넉넉하게
function cachePut_(key, obj, seconds) {
  try {
    var json = JSON.stringify(obj), parts = {}, n = Math.ceil(json.length / CHUNK_) || 1;
    key = APP_VERSION + ':' + key; // 버전이 바뀌면 예전 캐시는 쓰지 않아요
    for (var i = 0; i < n; i++) parts[key + '_' + i] = json.slice(i * CHUNK_, (i + 1) * CHUNK_);
    parts[key + '_n'] = String(n);
    CacheService.getScriptCache().putAll(parts, seconds);
  } catch (e) { /* 캐시에 못 넣으면 다음에 다시 읽어요 */ }
}
function cacheGetRaw_(key) {
  try {
    var cache = CacheService.getScriptCache();
    key = APP_VERSION + ':' + key;
    var n = +cache.get(key + '_n');
    if (!n) return null;
    var keys = [];
    for (var i = 0; i < n; i++) keys.push(key + '_' + i);
    var got = cache.getAll(keys), json = '';
    for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; json += got[keys[j]]; }
    return json;
  } catch (e) { return null; }
}
function cacheGet_(key) {
  var raw = cacheGetRaw_(key);
  try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function cacheClear_() {
  var cache = CacheService.getScriptCache();
  CACHE_KEYS.forEach(function (k) { cache.remove(APP_VERSION + ':' + k + '_n'); });
}

/**
 * (선택) 미리 읽어 두기: 편집기에서 installWarmup을 한 번 실행하면 10분마다 뒤에서 데이터를 새로 만들어 둬요.
 * 그러면 누가 열든 기다리지 않고 바로 떠요. 끄려면 removeWarmup을 실행해요.
 */
function warmCache() {
  buildFresh_(); // 다 읽은 뒤에 캐시를 바꿔 끼워서, 그 사이에 여는 사람도 기다리지 않아요
}
function installWarmup() {
  removeWarmup();
  ScriptApp.newTrigger('warmCache').timeBased().everyMinutes(10).create();
  warmCache();
  return '10분마다 미리 읽어 두기를 켰어요';
}
function removeWarmup() {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'warmCache') ScriptApp.deleteTrigger(tr); });
  return '미리 읽어 두기를 껐어요';
}

/* ---------- 파일 묶음 · 설정 점검 ---------- */
var CONFIG_KEYS_ = {
  JONGNO_SHEET_ID: '종로 시트(지원서 · 캘린더 · 인플루언서)', SONGDO_APPLICANT_SHEET_ID: '송도 지원자_목록',
  SONGDO_REQUEST_SHEET_ID: '송도 현황 · 촬영일정 신청', SONGDO_SOURCING_SHEET_ID: '송도 자체 소싱 리스트',
  VENDOR_SOURCES: '외주사 소싱 리스트', SHOOT_FOLDERS: '촬영 소스 폴더', WINNER_FOLDER: '위너소재 레퍼런스 폴더',
  JONGNO_URL: '종로 현황판 링크', SONGDO_URL: '송도 현황판 링크',
};
function setupProblems_(indexHtml) {
  var out = [];
  var m = String(indexHtml || '').match(/name="app-version" content="([^"]+)"/);
  var iv = m ? m[1] : '';
  var bv = typeof BOARD_VERSION === 'undefined' ? '' : BOARD_VERSION;
  if (iv !== APP_VERSION) out.push('Index.html 버전(' + (iv || '예전 파일') + ')이 Code.gs(' + APP_VERSION + ')와 달라요. 같은 묶음의 Index.html로 바꿔 주세요.');
  if (bv !== APP_VERSION) out.push('Board.gs 버전(' + (bv || '예전 파일') + ')이 Code.gs(' + APP_VERSION + ')와 달라요. 같은 묶음의 Board.gs로 바꿔 주세요.');
  if (typeof CONFIG === 'undefined') { out.push('Config.gs가 없어요. 시트 · 폴더 ID가 든 Config.gs를 넣어 주세요.'); return out; }
  Object.keys(CONFIG_KEYS_).forEach(function (k) {
    var v = CONFIG[k];
    var empty = v == null || v === '' || (Array.isArray(v) && !v.length) || /여기에|YOUR_|xxxx|시트 ID|폴더 ID/i.test(JSON.stringify(v));
    if (empty) out.push('Config.gs에 ' + k + '(' + CONFIG_KEYS_[k] + ')가 비어 있어서 그 부분이 화면에서 빠져요.');
  });
  return out;
}

/**
 * 편집기에서 실행하는 전체 점검: 파일 버전, Config.gs, 시트 · 탭 · 열, 드라이브 폴더, 공휴일 캘린더, 미리 읽기.
 * 실행 로그에 ✅ / ⚠️ 로 나와요. 아무것도 바꾸지 않아요.
 */
function checkSetup() {
  var lines = [], ok = function (s) { lines.push('✅ ' + s); }, bad = function (s) { lines.push('⚠️ ' + s); };
  var probs = setupProblems_(HtmlService.createHtmlOutputFromFile('Index').getContent());
  if (probs.length) probs.forEach(bad); else ok('파일 묶음 버전 ' + APP_VERSION + ' · Config.gs 항목 모두 있음');
  CacheService.getScriptCache().remove(APP_VERSION + ':board_n');
  var b;
  try { b = buildFresh_(); } catch (e) { bad('데이터를 만드는 중 오류: ' + (e && e.message || e)); }
  if (b) {
    if (b.errors.length) b.errors.forEach(bad); else ok('시트 · 탭 · 열 · 폴더를 모두 읽었어요');
    if (b.holidayFrom === '내장 표') bad('공휴일을 구글에서 못 읽어 내장 표로 보여 주는 중이에요 (위 오류를 확인해 주세요)');
    else ok('공휴일: ' + b.holidayFrom + '에서 읽음');
    ok('지원자 ' + b.rows.length + '줄 · 위너소재 ' + (b.winners || []).length + '개 · 공휴일 ' + Object.keys(b.holidays || {}).length + '일');
  }
  var warm = ScriptApp.getProjectTriggers().some(function (tr) { return tr.getHandlerFunction() === 'warmCache'; });
  if (warm) ok('미리 읽어 두기 켜짐'); else lines.push('ℹ️ 미리 읽어 두기 꺼짐 (켜려면 installWarmup 실행)');
  var text = lines.join('\n');
  Logger.log(text);
  return text;
}

/** 새로고침 버튼: 캐시를 지우고 다시 읽어요 */
function refreshData() {
  cacheClear_();
  return buildFresh_();
}

function tab_(id, name) {
  var sh = SpreadsheetApp.openById(id).getSheetByName(name);
  if (!sh) throw new Error("'" + name + "' 탭이 없어요");
  return sh;
}

/**
 * 필요한 열만 표시값으로 읽어 [머리줄, 행…]으로 돌려줘요.
 * 메일 원문처럼 긴 열은 건너뛰도록, 붙어 있는 열끼리 묶어서 읽어요. 없는 열은 빈 칸이에요.
 * 머리줄은 위 5줄 중 찾는 열 이름이 가장 많이 있는 줄이에요 (1행이 비어 있는 시트도 있어서).
 */
var COL_WARN_ = [];
function readCols_(sh, names, label) {
  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return [names];
  var top = sh.getRange(1, 1, Math.min(5, lastRow), lastCol).getDisplayValues();
  var headRow = 0, best = -1;
  top.forEach(function (row, i) {
    var n = row.filter(function (h) { return names.indexOf(String(h).trim()) >= 0; }).length;
    if (n > best) { best = n; headRow = i; }
  });
  var header = top[headRow].map(function (h) { return String(h).trim(); });
  var cols = names.map(function (n) { return header.indexOf(n) + 1; });
  // 꼭 있어야 하는 표(label을 준 표)에서 열 이름이 바뀌었거나 지워졌으면 알려 줘요 (조용히 빈칸이 되지 않게)
  if (label) {
    var miss = names.filter(function (n, i) { return !cols[i]; });
    if (miss.length) COL_WARN_.push(label + ': 열을 찾지 못했어요 → ' + miss.join(', ') + ' (열 이름이 바뀌었는지 확인해 주세요)');
  }
  var want = cols.filter(function (c) { return c > 0; }).sort(function (a, b) { return a - b; });
  var colData = {};
  var first = headRow + 2;
  var nRows = lastRow - first + 1;
  if (nRows > 0) {
    for (var i = 0; i < want.length;) {
      var start = want[i], end = start;
      while (i + 1 < want.length && want[i + 1] <= end + 1) { i++; end = want[i]; }
      i++;
      var vals = sh.getRange(first, start, nRows, end - start + 1).getDisplayValues();
      for (var c = start; c <= end; c++) colData[c] = vals.map(function (r) { return r[c - start]; });
    }
  }
  var out = [names];
  for (var r = 0; r < nRows; r++) {
    out.push(cols.map(function (c) { return c > 0 ? colData[c][r] : ''; }));
  }
  return out;
}
