/**
 * 통합 현황판 — 시트 표를 한 사람당 한 줄로 합치는 규칙 (Apps Script API를 쓰지 않는 순수 함수)
 *
 * 입력 t: 각 탭을 [머리줄, 행, 행, …] 2차원 배열(표시값)로 받은 것
 *   종로: apply(지원서) · picked(선정자) · calendar(캘린더) · inf(인플루언서)
 *   송도: sdApplicants(지원자_목록) · sdStatus(현황) · sdRequests(응답)
 * today: 'yyyy-MM-dd'
 */

/** 통합 상태 (순서대로 진행) */
/** 파일 버전: Code.gs의 APP_VERSION · Index.html의 app-version과 같아야 해요 (README '수정 규칙') */
var BOARD_VERSION = '2026-12-30.1';

var STATUSES = ['검토 대기', '연락 중', '일정 조율', '일정 확정', '촬영 완료', '보류', '제외'];
var STATUS_RANK = { '검토 대기': 0, '제외': 1, '보류': 2, '연락 중': 3, '일정 조율': 4, '일정 확정': 5, '촬영 완료': 6 };

/* ---------- 공통 ---------- */

function toObjects_(table) {
  if (!table || table.length < 2) return [];
  var header = table[0].map(function (h) { return String(h || '').trim(); });
  return table.slice(1).map(function (r) {
    var o = {};
    header.forEach(function (h, i) { if (h) o[h] = String(r[i] == null ? '' : r[i]).trim(); });
    return o;
  }).filter(function (o) { return Object.keys(o).some(function (k) { return o[k]; }); });
}

function isTrue_(v) { return String(v).toUpperCase() === 'TRUE'; }
function digits_(v) { return String(v || '').replace(/\D/g, ''); }
/** 괄호 속 나이·지점 표기와 공백을 빼고 비교용 이름으로 */
function normName_(n) { return String(n || '').replace(/\(.*?\)/g, '').replace(/\s+/g, ''); }
/** 종로 시트의 '도수'는 화면에서 '재활'로 보여요 */
function centerName_(v) { v = String(v || '').trim(); return v === '도수' ? '재활' : v; }

function ymd_(v) {
  var m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(String(v || ''));
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}

function hm_(v) {
  var s = String(v || '');
  var m = /(\d{1,2}):(\d{2})/.exec(s);
  if (!m) return '';
  var h = Number(m[1]);
  if (/오후|PM/i.test(s) && h < 12) h += 12;
  if (/오전|AM/i.test(s) && h === 12) h = 0;
  return ('0' + h).slice(-2) + ':' + m[2];
}

function ageOf_(v) { var n = parseInt(String(v || ''), 10); return isNaN(n) ? '' : n; }

function safeUrl_(v) { var u = String(v || '').trim(); return /^https:\/\//.test(u) ? u : ''; }
/** 칸 안의 링크를 모두 꺼내요 (줄바꿈 · 쉼표로 여러 개 들어 있어요) */
function urls_(v) { return String(v || '').match(/https:\/\/[^\s,]+/g) || []; }

function row_(o) {
  return {
    id: o.id, branch: o.branch, kind: o.kind, center: o.center || '', name: o.name || '',
    gender: o.gender || '', age: o.age === undefined ? '' : o.age, phone: o.phone || '',
    status: o.status, raw: o.raw || '', date: o.date || '', time: o.time || '',
    memo: o.memo || '', applied: o.applied || '', stage: o.stage || '', avail: o.avail || '',
    link: safeUrl_(o.link), sns: safeUrl_(o.sns), source: o.source || '',
    profile: safeUrl_(o.profile), profileN: o.profileN || 0, etc: safeUrl_(o.etc),
    channel: o.channel || '자체 지원', agency: o.agency || '', shoot: o.shoot || '', dm: safeUrl_(o.dm),
    prospect: !!o.prospect, followers: o.followers === undefined ? '' : o.followers,
    fee: o.fee || '', views: o.views || '', second: o.second || '', src: o.src || '',
  };
}

/**
 * 소싱 경로
 *  자체 지원: 공고를 보고 직접 지원한 모델 (지원 메일·지원서·신청서)
 *  자체 소싱: 우리가 직접 찾아 섭외한 모델·인플루언서
 *  외주 소싱: 업체(에이전시)를 통해 섭외한 인플루언서
 */
var CHANNELS = ['자체 지원', '자체 소싱', '외주 소싱'];
var AGENCIES_ = [];

/** 글 안에 등록된 업체 이름이 있으면 그 이름 */
function agencyIn_(text) {
  var s = String(text || '');
  for (var i = 0; i < AGENCIES_.length; i++) if (AGENCIES_[i] && s.indexOf(AGENCIES_[i]) >= 0) return AGENCIES_[i];
  return '';
}

/** 같은 사람이 같은 항목에 두 번 지원했으면 더 진행된 한 줄만 남겨요 */
function dedupe_(rows) {
  var byKey = {};
  var out = [];
  rows.forEach(function (r) {
    var k = [r.branch, r.kind, normName_(r.name), r.center, digits_(r.phone)].join('|');
    var prev = byKey[k];
    if (!prev) { byKey[k] = r; out.push(r); return; }
    if (STATUS_RANK[r.status] > STATUS_RANK[prev.status]) {
      out[out.indexOf(prev)] = r; byKey[k] = r;
      if (!r.memo && prev.memo) r.memo = prev.memo;
    } else if (!prev.memo && r.memo) prev.memo = r.memo;
  });
  return out;
}

/* ---------- 종로 ---------- */

/** 종로 현황판의 촬영 바로가기 값 (캘린더 원본ID의 '|' 앞부분, 예: S1b60f990e3) */
function shootId_(c) {
  var v = String(c && c['원본ID'] || '').split('|')[0].trim();
  return /^[A-Za-z0-9_-]+$/.test(v) ? v : '';
}

var JONGNO_PICK = {
  '': '검토 대기', '검토': '검토 대기',
  '폼 발송': '연락 중', '선정': '연락 중',
  '예비': '보류', '보류': '보류',
  '미선정': '제외', '거절': '제외', '기촬영': '제외',
};

var JONGNO_INF = {
  '검토': '검토 대기', '컨택 전': '검토 대기', '컨택 중': '연락 중', '일정 조율중': '일정 조율', '일정 조율 중': '일정 조율',
  '촬영 확정': '일정 확정', '촬영 완료': '촬영 완료', '거절': '제외', '취소': '제외',
};

/** 캘린더의 '촬영 확정'은 촬영일이 지나면 촬영 완료로 봐요 */
var ORPHAN_ = '원본 없음';

function shootStatus_(calStatus, date, today) {
  if (calStatus === ORPHAN_) return date && date < today ? '촬영 완료' : '일정 확정';
  if (calStatus === '취소' || calStatus === '거절') return '제외';
  if (calStatus === '촬영 완료') return '촬영 완료';
  if (calStatus === '촬영 확정') return date && date < today ? '촬영 완료' : '일정 확정';
  return '일정 조율';
}

function buildJongno_(t, today) {
  var cal = toObjects_(t.calendar).filter(function (r) {
    return (r['지점'] || '종로') === '종로' && r['이름'] && !/\(송도\)/.test(r['이름']) && !isTrue_(r['테스트']);
  });
  // '원본 없음' = 종로 현황판에서 원본 일정은 사라졌지만 입력한 내용 때문에 남은 줄.
  // 촬영 영상 링크나 진행 단계가 있으면 실제 촬영으로 보고, 같은 사람·같은 날짜의 다른 줄이 있으면 빼요.
  var live = cal.filter(function (r) { return r['일정 상태'] !== ORPHAN_; });
  cal = live.concat(cal.filter(function (r) {
    if (r['일정 상태'] !== ORPHAN_ || !(r['촬영 영상 링크'] || r['진행 단계'])) return false;
    return !live.some(function (x) { return normName_(x['이름']) === normName_(r['이름']) && ymd_(x['일자']) === ymd_(r['일자']); });
  }));
  var calActors = cal.filter(function (r) { return r['구분'] !== '인플루언서'; });
  var calById = {};
  cal.forEach(function (r) { calById[String(r['원본ID'] || '').split('|')[0]] = r; });
  var usedCal = [];

  var findCal = function (name, center) {
    var n = normName_(name);
    var hits = calActors.filter(function (r) { return usedCal.indexOf(r) < 0 && normName_(r['이름']) === n; });
    var same = hits.filter(function (r) { return centerName_(r['센터']) === center; });
    var pick = same.length ? same : [];
    if (!pick.length) return null;
    // 같은 센터 촬영이 여럿이면 가장 늦은 날짜
    pick.sort(function (a, b) { return ymd_(b['일자']).localeCompare(ymd_(a['일자'])); });
    usedCal.push(pick[0]);
    return pick[0];
  };

  var picked = {};
  toObjects_(t.picked).forEach(function (p) { if (p['지원서ID'] && !isTrue_(p['테스트'])) picked[p['지원서ID']] = p; });

  var rows = toObjects_(t.apply).filter(function (a) {
    return a['이름'] && !isTrue_(a['테스트']) && !isTrue_(a['숨김']);
  }).map(function (a, i) {
    var pick = a['선정'] || '';
    var status = JONGNO_PICK.hasOwnProperty(pick) ? JONGNO_PICK[pick] : '검토 대기';
    var p = picked[a['스레드ID']];
    if (pick === '선정' && p && (p['상태'] === '확정' || p['상태'] === '신청완료')) status = '일정 조율';
    if (pick === '선정' && p && p['상태']) pick = '선정 · 신청서 ' + p['상태'];
    // 연락 중은 선정자 탭 '제출 점검'이 '마감 전' · '발송 전'인 사람만 (선정자 줄이 아직 없으면 발송 전).
    //  '누락: 미제출'(마감까지 신청서를 안 낸 사람)은 보류, 신청서를 낸 사람(완료 · 서류 누락)은 일정 조율.
    if (status === '연락 중') {
      var check = String((p && p['제출 점검']) || '').trim() || '발송 전';
      if (/^누락\s*:\s*미제출/.test(check)) status = '보류';
      else if (check !== '마감 전' && check !== '발송 전') status = '일정 조율';
      pick = (a['선정'] || '') + ' · ' + check;
    }
    // 메모에 '취소'가 있으면 종로 촬영이 취소된 사람: 보류로 두고 종로 촬영 일정은 붙이지 않아요.
    var cancelled = /취소/.test(a['메모'] || '') && status !== '제외';
    if (cancelled) { status = '보류'; pick = '종로 촬영 취소'; }
    return {
      cancelled: cancelled,
      id: 'J' + (a['스레드ID'] || i), branch: '종로', kind: '모델', center: centerName_(a['센터']),
      name: a['이름'], gender: a['성별'], age: ageOf_(a['나이']), phone: a['연락처'],
      status: status, raw: pick || '미검토', memo: a['메모'], applied: ymd_(a['수신일시']),
      // 첨부 프로필(드라이브 파일 · 슬라이드), 기타 링크(인스타 · 유튜브 · 대용량 첨부 …), 필름메이커스
      profile: urls_(a['첨부 프로필'])[0], profileN: urls_(a['첨부 프로필']).length,
      sns: urls_(a['기타 링크']).filter(function (u) { return /instagram\.com/.test(u); })[0],
      link: urls_(a['필름메이커스'])[0] || urls_(a['기타 링크']).filter(function (u) { return /youtu/.test(u); })[0],
      etc: urls_(a['기타 링크']).filter(function (u) { return !/instagram\.com|youtu/.test(u); })[0],
      source: '지원서', channel: '자체 지원',
    };
  });
  rows = dedupe_(rows);

  // 취소된 사람의 종로 촬영 줄은 아무 데도 쓰지 않아요 (캘린더·지원서 없음 줄로도 안 나오게).
  var cancelledNames = rows.filter(function (r) { return r.cancelled; }).map(function (r) { return normName_(r.name); });
  calActors.forEach(function (c) { if (cancelledNames.indexOf(normName_(c['이름'])) >= 0) usedCal.push(c); });

  rows.forEach(function (r) {
    if (r.status === '제외' || r.cancelled) return;
    var c = findCal(r.name, r.center);
    if (!c) return;
    r.date = ymd_(c['일자']); r.time = hm_(c['시간']); r.stage = c['진행 단계']; r.shoot = shootId_(c);
    r.status = shootStatus_(c['일정 상태'], r.date, today);
    r.raw = c['일정 상태'] + (r.raw && r.raw !== '미검토' ? ' · ' + r.raw : '');
  });

  // 지원한 센터와 다른 센터로 촬영이 잡힌 지원자 (예: 두피 지원 → 발톱 촬영)
  // 같은 이름의 지원서가 있으면 그 사람의 촬영으로 이어요.
  //  - 아직 촬영이 없는 지원서(제외 아님)가 있으면 그 줄에 붙이고 센터를 촬영 센터로 바꿔요.
  //  - 이미 다른 촬영이 있거나 기촬영·미선정 같은 지원서뿐이면, 같은 사람의 촬영 줄을 하나 더 만들어요.
  var applicants = rows.slice();
  var leftover = calActors.filter(function (c) { return usedCal.indexOf(c) < 0; })
    .sort(function (a, b) { return ymd_(a['일자']).localeCompare(ymd_(b['일자'])); });
  leftover.forEach(function (c) {
    var n = normName_(c['이름']);
    var cands = applicants.filter(function (r) { return normName_(r.name) === n; })
      .sort(function (a, b) { return STATUS_RANK[b.status] - STATUS_RANK[a.status]; });
    if (!cands.length) return;
    usedCal.push(c);
    var date = ymd_(c['일자']), center = centerName_(c['센터']);
    var free = cands.filter(function (r) { return r.status !== '제외' && !r.date; })[0];
    var base = free || cands[0];
    var note = base.center && base.center !== center ? '지원 센터 ' + base.center : '';
    var target = free || {
      id: base.id + '-' + (shootId_(c) || date), branch: '종로', kind: '모델', name: base.name, gender: base.gender, age: base.age,
      phone: base.phone, memo: base.memo, applied: base.applied, link: base.link, channel: '자체 지원',
      source: '지원서 · 추가 촬영', raw: '',
    };
    target.center = center;
    target.date = date; target.time = hm_(c['시간']); target.stage = c['진행 단계']; target.shoot = shootId_(c);
    target.status = shootStatus_(c['일정 상태'], date, today);
    target.raw = [c['일정 상태'], note, target.raw && target.raw !== '미검토' ? target.raw : ''].filter(String).join(' · ');
    if (!free) rows.push(target);
  });

  // 지원서 없이 촬영 슬롯에만 있는 모델
  calActors.filter(function (c) { return usedCal.indexOf(c) < 0; }).forEach(function (c) {
    var date = ymd_(c['일자']);
    rows.push({
      id: 'JC' + (c['원본ID'] || c['이름'] + date), branch: '종로', kind: '모델', center: centerName_(c['센터']),
      name: c['이름'], status: shootStatus_(c['일정 상태'], date, today), raw: c['일정 상태'],
      date: date, time: hm_(c['시간']), stage: c['진행 단계'], memo: c['제작 메모'], source: '촬영 슬롯 (지원서 없음)',
      channel: '자체 지원', shoot: shootId_(c),
    });
  });

  toObjects_(t.inf).filter(function (r) { return r['인플루언서명'] && !isTrue_(r['테스트']); }).forEach(function (r) {
    var st = r['일정 상태'] || (r['일자'] ? '일정 조율중' : '컨택 전');
    var date = ymd_(r['일자']);
    var status = JONGNO_INF[st] || '검토 대기';
    if (status === '일정 확정' && date && date < today) status = '촬영 완료';
    var c = calById[r['고유ID']];
    rows.push({
      id: 'JI' + (r['고유ID'] || r['인플루언서명']), branch: '종로', kind: '인플루언서', center: centerName_(r['센터']),
      name: r['인플루언서명'], phone: r['연락처'], status: status, raw: st, date: date, time: hm_(r['시간']),
      memo: r['메모'], stage: c ? c['진행 단계'] : '', shoot: c ? shootId_(c) : '',
      sns: igHandle_(r['인스타']) ? 'https://www.instagram.com/' + igHandle_(r['인스타']) + '/' : safeUrl_(fixUrl_(r['인스타']) || r['인스타']),
      link: r['프로필 링크'], source: '인플루언서 탭',
      channel: r['업체'] ? '외주 소싱' : '자체 소싱', agency: r['업체'],
    });
  });

  return rows.map(row_);
}

/* ---------- 송도 ---------- */

var SONGDO_STATUS = {
  '검토 대기': '검토 대기', '연락 중': '연락 중', '희망 일정': '일정 조율', '일정 확정': '일정 확정',
  '촬영 완료': '촬영 완료', '보류': '보류', '미선정': '제외',
};

function buildSongdo_(t, today) {
  var saved = {};
  toObjects_(t.sdStatus).forEach(function (s) { if (s.key) saved[s.key] = s; });
  var reqs = toObjects_(t.sdRequests).filter(function (q) { return q['본명']; });
  var usedReq = [];
  var findReq = function (phone, name, type) {
    var p = digits_(phone);
    var cand = reqs.filter(function (q) { return usedReq.indexOf(q) < 0; });
    var hit = (p && cand.filter(function (q) { return digits_(q['전화번호']) === p && (!q['지원 항목'] || String(type).indexOf(q['지원 항목']) >= 0); })[0]) ||
      (p && cand.filter(function (q) { return digits_(q['전화번호']) === p; })[0]) ||
      cand.filter(function (q) { return normName_(q['본명']) === normName_(name); })[0];
    if (hit) usedReq.push(hit);
    return hit || null;
  };

  var build = function (key, base, s) {
    s = s || {};
    var raw = s['상태'] || '검토 대기';
    var status = SONGDO_STATUS[raw] || '검토 대기';
    var date = ymd_(s['촬영일']), time = hm_(s['시간']);
    var type = s['지원 항목'] || base.type || '재활';
    var q = findReq(base.phone || s['연락처'], base.name || s['이름'], type);
    var hope = q ? [q['희망 1순위'], q['희망 2순위'], q['희망 3순위']].filter(String) : [];
    if (q && (status === '검토 대기' || status === '연락 중' || status === '일정 조율')) {
      status = '일정 조율'; raw = '신청서 제출';
      if (!date && hope[0]) { date = ymd_(hope[0]); time = hm_(hope[0]); }
    }
    var isInf = s['구분'] === '인플루언서';
    var agency = isInf ? agencyIn_(s['메모']) : '';
    return {
      channel: isInf ? (agency ? '외주 소싱' : '자체 소싱') : '자체 지원', agency: agency,
      id: 'S' + key, branch: '송도', kind: isInf ? '인플루언서' : '모델', center: type,
      name: base.name || s['이름'], gender: base.gender, age: ageOf_(base.age), phone: base.phone || s['연락처'],
      status: status, raw: raw, date: date, time: time, memo: (agency && String(s['메모']).trim() === agency) ? '' : (s['메모'] || ''), applied: base.applied,
      avail: [base.avail, hope.length ? '신청서 희망: ' + hope.join(' / ') : ''].filter(String).join(' · '),
      link: base.folder, sns: base.sns || s['SNS'], source: base.source,
    };
  };

  var rows = [];
  var seen = {};
  toObjects_(t.sdApplicants).filter(function (a) { return a['이름']; }).forEach(function (a) {
    var m = /#all\/([0-9a-zA-Z]+)/.exec(a['지원 메일'] || '');
    var key = m ? m[1] : a['이름'];
    seen[key] = true;
    rows.push(build(key, {
      name: a['이름'], gender: a['성별'], age: a['나이'], phone: a['연락처'], type: a['지원 항목'],
      applied: ymd_(a['지원일']), avail: a['촬영 가능 일자'] === '[미기재]' ? '' : a['촬영 가능 일자'],
      folder: a['폴더 링크'], sns: a['SNS'], source: '지원자 목록',
    }, saved[key]));
  });

  // 현황 탭에만 있는 사람 (직접 입력한 인플루언서, 다른 메일로 다른 항목에 지원한 경우 등)
  var applicants = rows.slice();
  Object.keys(saved).filter(function (k) { return !seen[k]; }).forEach(function (k) {
    var s = saved[k];
    var same = applicants.filter(function (r) { return normName_(r.name) === normName_(s['이름']); })[0] || {};
    rows.push(build(k, {
      name: s['이름'], phone: s['연락처'] || same.phone, gender: same.gender, age: same.age,
      folder: same.link, sns: s['SNS'] || same.sns, source: /^manual/.test(k) ? '현황판 직접 입력' : '지원 메일',
    }, s));
  });

  // 지원 기록 없이 신청서만 낸 사람
  reqs.filter(function (q) { return usedReq.indexOf(q) < 0; }).forEach(function (q) {
    var hope = [q['희망 1순위'], q['희망 2순위'], q['희망 3순위']].filter(String);
    rows.push({
      id: 'SQ' + digits_(q['전화번호']), branch: '송도', kind: '모델', center: q['지원 항목'] || '재활',
      name: q['본명'], phone: q['전화번호'], status: '일정 조율', raw: '신청서 제출',
      date: ymd_(hope[0]), time: hm_(hope[0]), applied: ymd_(q['접수 시각']),
      avail: hope.length ? '신청서 희망: ' + hope.join(' / ') : '', source: '촬영일정 신청서',
    });
  });

  return dedupe_(rows.map(row_).concat(buildSongdoSourcing_(t, rows)));
}

/** 인스타 아이디만 꺼내요 (@ 빼고). 아이디 모양이 아니면 '' */
function igHandle_(v) {
  v = String(v || '').trim();
  var m = /(?:instagram\.com|ig\.me\/m)\/@?([A-Za-z0-9._]+)/.exec(v);
  if (m) return m[1];
  v = v.replace(/^@/, '');
  return /^[A-Za-z0-9._]{2,30}$/.test(v) ? v : '';
}
/** 'youtube.com/…'처럼 https 없이 적힌 주소에 https를 붙여요 */
function fixUrl_(v) {
  v = String(v || '').trim();
  if (/^https:\/\//.test(v)) return v;
  return /^(www\.)?(youtube\.com|youtu\.be|instagram\.com)\//.test(v) ? 'https://' + v : '';
}

/**
 * 송도 자체 소싱 리스트 (인스타 DM으로 섭외하는 사람들)
 * 발송 여부 TRUE → 연락 중(DM 발송), FALSE → 검토 대기(DM 전).
 * 이미 송도 현황·지원자에 있는 사람(같은 인스타 아이디나 같은 이름의 인플루언서)은 빼요.
 */
function buildSongdoSourcing_(t, songdoRows) {
  var known = songdoRows.map(function (r) { return [r.sns, r.memo, r.name].join(' ').toLowerCase(); }).join(' ');
  var infNames = songdoRows.filter(function (r) { return r.kind === '인플루언서'; }).map(function (r) { return normName_(r.name); });
  var seen = {};
  var out = [];
  (t.sdSourcing || []).forEach(function (src) {
    toObjects_(src.table).forEach(function (r) {
      var handleCol = r['인스타 아이디 또는 채널명'] || r['인스타 아이디'] || '';
      var ig = igHandle_(r['인스타그램']) || igHandle_(r['DM 바로가기']) || igHandle_(handleCol);
      var name = r['이름'] || handleCol.trim() || ig;
      if (!name) return;
      var key = (ig || normName_(name)).toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      if (ig && known.indexOf(ig.toLowerCase()) >= 0) return;
      if (r['이름'] && infNames.indexOf(normName_(r['이름'])) >= 0) return;
      var sent = isTrue_(r['발송 여부']);
      var contact = String(r['연락처'] || '').trim();
      out.push(row_({
        id: 'SP' + key, branch: '송도', kind: '인플루언서', center: '', name: name,
        phone: contact === 'DM' ? '' : contact,
        status: sent ? '연락 중' : '검토 대기', raw: sent ? 'DM 발송' : 'DM 전',
        memo: r['비고'],
        avail: [ig ? '@' + ig : '', contact === 'DM' ? '연락은 DM으로' : ''].filter(String).join(' · '),
        sns: ig ? 'https://www.instagram.com/' + ig + '/' : fixUrl_(r['인스타그램']),
        link: fixUrl_(r['유튜브']), dm: r['DM 바로가기'],
        source: src.tab, channel: '자체 소싱', prospect: true,
        followers: isNaN(parseFloat(r['인스타 팔로워(만)'])) ? '' : parseFloat(r['인스타 팔로워(만)']),
      }));
    });
  });
  return out;
}

/* ---------- 합치기 ---------- */

function buildBoard_(t, today) {
  AGENCIES_ = (t.agencies || []).map(function (a) { return String(a).trim(); }).filter(String);
  var rows = [];
  var errors = [];
  [['종로', buildJongno_], ['송도', buildSongdo_]].forEach(function (p) {
    try { rows = rows.concat(p[1](t, today)); } catch (e) { errors.push(p[0] + ': ' + (e && e.message || e)); }
  });
  try { rows = buildVendors_(t, rows, today); } catch (e) { errors.push('외주사 소싱 리스트: ' + (e && e.message || e)); }
  try { attachShootFolders_(rows, t.folders || []); } catch (e) { errors.push('촬영 소스 폴더: ' + (e && e.message || e)); }
  var ai = [];
  try { ai = buildAi_(t); } catch (e) { errors.push('AI 영상: ' + (e && e.message || e)); }
  var winners = [];
  try { winners = buildWinners_(t.winners || [], rows); } catch (e) { errors.push('위너소재 레퍼런스: ' + (e && e.message || e)); }
  return { rows: rows, ai: ai, winners: winners, errors: errors, statuses: STATUSES, channels: CHANNELS, today: today };
}

/* ---------- 위너소재 레퍼런스 (드라이브 폴더의 영상) ---------- */
/**
 * files: [{ group: '롱래스팅/위너소재/2612', sub: '12월 1주차 슈퍼 위너소재', name: '롱래스팅.대형센터.양체린인플.김승연.261202.v2(송도).mp4',
 *           id, url, mime, updated: 'yyyy-MM-dd', size }]
 * 파일 이름에서 모델 · 날짜 · 버전 · 지점을 읽고, 현황판에 같은 이름이 있으면 그 사람과 이어 줘요.
 */
function buildWinners_(files, rows) {
  var people = {};
  rows.forEach(function (r) {
    var k = normName_(r.name);
    (people[k] = people[k] || []).push(r);
  });
  // 같은 이름이면 현황판에 올라간 사람(후보 아님)을 먼저
  Object.keys(people).forEach(function (k) { people[k].sort(function (a, b) { return (a.prospect ? 1 : 0) - (b.prospect ? 1 : 0); }); });
  return files.filter(function (f) { return f && f.id && /^https:\/\//.test(f.url || ''); }).map(function (f) {
    var g = String(f.group || '').split('/').map(function (x) { return x.trim(); });
    var center = g[0] || '기타';
    var label = g.slice(1).join(' · ');
    var base = String(f.name || '').replace(/\.(mp4|mov|m4v|webm|avi|jpe?g|png|gif)$/i, '');
    var mm = /(?:^|[^가-힣])([가-힣]{2,4})\s?(모델|인플루언서|인플)/.exec(base);
    var model = mm ? mm[1] : '';
    var d8 = /(?:^|[^\d])(20\d{2})(\d{2})(\d{2})(?!\d)/.exec(base), d6 = /(?:^|[^\d])(\d{2})(\d{2})(\d{2})(?!\d)/.exec(base);
    var date = d8 ? d8[1] + '-' + d8[2] + '-' + d8[3] : d6 && +d6[2] >= 1 && +d6[2] <= 12 && +d6[3] >= 1 && +d6[3] <= 31 ? '20' + d6[1] + '-' + d6[2] + '-' + d6[3] : '';
    var v = /\.v(\d+)/i.exec(base);
    var br = /송도/.test(base) && /종로/.test(base) ? '' : /송도/.test(base) ? '송도' : /종로/.test(base) ? '종로' : '';
    var who = model && (people[model] || []).filter(function (r) { return !br || r.branch === br; });
    return {
      id: f.id, name: base, center: center, label: label, sub: f.sub || '', url: f.url, mime: f.mime || '',
      date: date, updated: f.updated || '', version: v ? 'v' + v[1] : '', branch: br,
      model: model, modelKind: mm ? (mm[2] === '모델' ? '모델' : '인플루언서') : '', person: who && who.length ? who[0].id : '',
      planned: /예정/.test(f.group || ''), size: f.size || 0,
    };
  }).sort(function (a, b) { return String(b.date || b.updated).localeCompare(String(a.date || a.updated)); });
}

/* ---------- AI 영상 제작 (종로 시트 '힉스필드' 탭) ---------- */
/**
 * AI로 만든 영상 목록. 촬영 캘린더·지원자와는 따로 보여줘요.
 * 모델 칸이 'AI'면 AI 모델로 만든 영상, 사람 이름이면 그 모델 영상을 AI로 변형한 영상이에요.
 */
function buildAi_(t) {
  return toObjects_(t.ai || []).filter(function (r) {
    return r['영상 제목'] && !isTrue_(r['숨김']);
  }).map(function (r, i) {
    var model = String(r['모델'] || '').trim();
    return {
      id: 'AI' + (r['파일ID'] || i), date: ymd_(r['일자']), center: centerName_(r['센터']),
      title: String(r['영상 제목']).trim(), link: safeUrl_(r['영상 링크']), model: model,
      aiModel: /^ai$/i.test(model), worker: String(r['작업자'] || '').trim(), note: r['비고'] || '',
    };
  }).sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
}

/* ---------- 외주사 소싱 리스트 (업체가 보내준 인플루언서 후보) ---------- */
/**
 * t.vendors: [{ vendor: '에그글로벌', branch: '송도', center: '', tab: '시트 탭 이름', table: [[머리줄], …] }]
 * 업체 시트마다 칸 이름이 달라서, 있는 칸만 골라 써요.
 *  - 이미 현황판(종로 인플루언서 탭 · 송도 현황)에 올라간 사람(같은 인스타 아이디)은 후보에서 빼고,
 *    현황판 쪽 줄에 업체 이름·비용만 붙여요. 그 사람은 기존 프로세스대로 진행돼요.
 *  - 나머지는 후보(prospect)로 '외주사 소싱 리스트' 탭에만 보여요.
 */
function vendorCenter_(v) {
  v = String(v || '');
  if (/발톱|풋케어/.test(v)) return '발톱';
  if (/두피|헤어/.test(v)) return '두피';
  if (/롱래|눈썹|반영구/.test(v)) return '롱래스팅';
  if (/재활|충격파|도수|바디/.test(v)) return '재활';
  return '';
}
/** '6.3만' → 6.3, '3,624' → 0.36 (만 명 단위) */
function followers10k_(v) {
  v = String(v || '').replace(/,/g, '').trim();
  var m = /([\d.]+)\s*만/.exec(v);
  if (m) return parseFloat(m[1]);
  var n = parseFloat(v);
  return isNaN(n) ? '' : Math.round(n / 100) / 100;
}
function money_(v) {
  v = String(v || '').trim();
  return /^₩?\s*[\d,]+$/.test(v) ? '₩' + v.replace(/[₩\s]/g, '') : v;
}
/** 비고의 '12/3 11:00 예약 완' 같은 촬영 예약 */
function bookedAt_(text, today) {
  var m = /(\d{1,2})\s*\/\s*(\d{1,2})\s*(\d{1,2}:\d{2})?[^\n]*?(예약|확정)/.exec(String(text || ''));
  if (!m) return null;
  return { date: String(today).slice(0, 4) + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2), time: m[3] ? hm_(m[3]) : '' };
}

/** '12월 3일(목) 오후 3시', '12월 16일 (수) 오후 2시 30분' 같은 내원 일자 */
function visitAt_(text, today) {
  var s = String(text || '');
  var m = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(s);
  if (!m) return null;
  var t = /(오전|오후)?\s*(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분|반)?/.exec(s.slice(m.index + m[0].length));
  var time = '';
  if (t) {
    var h = +t[2];
    if (t[1] === '오후' && h < 12) h += 12;
    time = ('0' + h).slice(-2) + ':' + (/반/.test(t[0]) ? '30' : ('0' + (t[3] || 0)).slice(-2));
  }
  return { date: String(today).slice(0, 4) + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2), time: time, visit: true };
}
/** 셀픽 '촬영 일정' (날짜 선택: 2026. 12. 20 · 2026-12-20 · 12/20) */
function shootDay_(v, today) {
  var s = String(v || '').trim();
  if (!s) return null;
  var d = ymd_(s);
  if (!d) { var m = /^(\d{1,2})\s*[\/.]\s*(\d{1,2})/.exec(s); if (m) d = String(today).slice(0, 4) + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2); }
  return d ? { date: d, time: hm_(s) } : null;
}
/** 업체 시트마다 다른 '가능 일정' 열을 한 줄로 */
function availText_(r) {
  var v = r['촬영 가능 일정'] || r['내원 가능 일자'] || r['내원 가능한 날짜[예비일자]'] ||
    [r['방문 가능한 날짜[예비일자]'], r['방문 가능한 시간[예비시간]']].filter(Boolean).join(' ');
  return v ? '가능 일정: ' + String(v).replace(/\s*\n\s*/g, ' ') : '';
}

function buildVendors_(t, rows, today) {
  var out = rows.slice();
  var seen = {};
  (t.vendors || []).forEach(function (src) {
    toObjects_(src.table).forEach(function (r, i) {
      // 업체마다 열 이름이 달라요 (에그 · 젠: URL/계정, 시티애드: 성함/인스타URL/단가/광고주 선정)
      var url = r['URL'] || r['프로필 링크'] || r['계정 링크'] || r['인스타URL'] || r['인스타그램 URL'] || r['인스타URL (필수기입입니다)'] || '';
      var ig = igHandle_(url) || igHandle_(r['인스타그램 아이디']);
      var acct = String(r['계정'] || r['성함'] || r['이름(활동명)'] || '').trim();
      if (!ig && !acct) return;
      var center = src.center || vendorCenter_(r['희망 시술']) || vendorCenter_(r['시술 희망 부위']) || vendorCenter_(src.tab);
      // 셀픽: '오블리브 컨펌' 칸 (완료 · 승인 → 선정, 반려 · 불가 → 진행 안 함)
      var confirm = String(r['오블리브 컨펌'] || '').trim();
      var picked = isTrue_(r['병원 선정']) || isTrue_(r['광고주 선정']) || /완료|승인|확정|선정|^ok$|^o$/i.test(confirm);
      var upload = safeUrl_(String(r['업로드 링크'] || '').trim());
      var phone = r['연락처'] || r['연락처 (ex.010-0000-0000)'] || '';
      var key = [src.vendor, src.branch, center, (ig || acct).toLowerCase()].join('|');
      if (seen[key]) return;
      seen[key] = true;

      var fee = money_(r['진행 비용'] || r['희망 원고료'] || r['단가']);
      var second = [
        r['2차 활용 비용(3개월)'] ? '3개월 ' + money_(r['2차 활용 비용(3개월)']) : '',
        r['2차 활용 비용(6개월)'] ? '6개월 ' + money_(r['2차 활용 비용(6개월)']) : '',
        r['원본 제공 비용'] ? '원본 ' + money_(r['원본 제공 비용']) : '',
        r['2차 활용 동의'] ? '2차 활용 ' + r['2차 활용 동의'] : '',
        r['2차 활용 가능 기간'] ? r['2차 활용 가능 기간'] : '',
        r['2차 활용 추가 비용'] ? '추가 ' + money_(r['2차 활용 추가 비용']) : '',
      ].filter(String).join(' · ');
      var followers = followers10k_(r['팔로워'] || r['인스타그램 팔로워 수 (예시: 1.2만 / 5.6만 형식으로 표기)']);
      var views = String(r['최근 릴스 조회수(중앙값)'] || '').replace(/^약\s*/, '');

      // 이미 현황판에 올라간 사람이면 그 줄에 업체 정보만 붙여요
      var hit = ig && out.filter(function (x) {
        return !x.prospect && (!src.branch || x.branch === src.branch) && x.kind === '인플루언서' &&
          [x.sns, x.memo, x.link].join(' ').toLowerCase().indexOf(ig.toLowerCase()) >= 0;
      })[0];
      // 인스타로 못 찾으면 같은 지점 · 같은 이름 (선정됐거나 같은 센터일 때만)
      if (!hit && r['성함']) hit = out.filter(function (x) {
        return !x.prospect && x.branch === src.branch && normName_(x.name) === normName_(r['성함']) &&
          (picked || x.center === center);
      })[0];
      if (hit) {
        if (!hit.agency) hit.agency = src.vendor;
        if (hit.kind === '인플루언서') hit.channel = '외주 소싱';
        if (!hit.fee) hit.fee = fee;
        if (!hit.second) hit.second = second;
        if (hit.followers === '') hit.followers = followers;
        if (!hit.views) hit.views = views;
        return;
      }

      var check = String(r['진행 가능 여부'] || '').trim();
      var go = String(r['진행 여부'] || '').trim();
      var prog = String(r['진행 상태'] || '').trim();
      var kindNote = /업데이트/.test(r['구분'] || '') ? '' : r['구분'];
      var memo = [kindNote, r['비고'], r['진행 취소&미선정 사유'], r['셀픽 메모'],
        r['오블리브 메모'] ? '오블리브 메모: ' + r['오블리브 메모'] : ''].filter(Boolean).join(' · ');
      var status = '검토 대기', raw = check || prog || '업체 후보', date = '', time = '';
      var booked = bookedAt_(r['비고'], today) || (picked ? visitAt_(r['내원 최종 일자'], today) : null) || shootDay_(r['촬영 일정'], today);
      if (/불가|거절|취소|미선정|반려|^x$/i.test(check + ' ' + go + ' ' + confirm + ' ' + prog)) { status = '제외'; raw = confirm || go || check || prog; }
      else if (/업로드|편집|촬영 완료/.test(prog) || upload) { status = '촬영 완료'; raw = prog || '업로드 완료'; }
      else if (/일정 확정/.test(prog) || booked) {
        status = '일정 확정'; raw = prog || (booked && booked.visit ? '내원 일자 확정' : '예약 완료');
        if (booked) { date = booked.date; time = booked.time; if (date < today) status = '촬영 완료'; }
      }
      else if (picked || /진행|확정|선정|^o$/i.test(go) || /섭외 확정/.test(prog)) { status = '일정 조율'; raw = (confirm ? '오블리브 컨펌: ' + confirm : '') || prog || go || (isTrue_(r['광고주 선정']) ? '광고주 선정' : '병원 선정'); }
      else if (check === '가능') { raw = '업체 확인: 진행 가능'; }

      out.push(row_({
        id: 'V' + key.replace(/[^0-9A-Za-z가-힣._|-]/g, ''), branch: src.branch, kind: '인플루언서', center: center,
        name: acct || '@' + ig, status: status, raw: raw, date: date, time: time,
        memo: memo, phone: phone, link: upload,
        avail: [ig && acct ? '@' + ig : '', availText_(r)].filter(String).join(' · '),
        sns: ig ? 'https://www.instagram.com/' + ig + '/' : safeUrl_(url),
        source: src.vendor + ' · ' + src.tab, channel: '외주 소싱', agency: src.vendor, prospect: true,
        followers: followers, fee: fee, views: views, second: second,
      }));
    });
  });
  return out;
}

/* ---------- 촬영 소스 폴더 (센터별 드라이브 폴더 안의 모델 폴더) ---------- */
/**
 * folders: [{ branch: '종로', center: '발톱', title: '(모델_김동연)_26.12.09', url }]
 *  center가 비어 있으면 폴더 이름(눈썹 · 두피케어 …)으로 정하고, 그래도 없으면 센터를 따지지 않아요.
 * 폴더 이름에서 '모델' 뒤 이름과 YY.MM.DD 날짜를 꺼내, 같은 이름 · 같은 센터인 사람에게 링크를 붙여요.
 * 촬영일과 폴더 날짜가 둘 다 있으면 같은 날짜만 붙여요. 여러 개면 촬영일과 같은 것, 없으면 가장 최근 것.
 */
function parseShootFolder_(title) {
  var t = String(title || '');
  // 송도: '이새롬님/발톱인플/261203' (이름님/센터/YYMMDD)
  var s = /^\s*([가-힣]{2,5})\s*님\s*\/\s*([^/]*)\/\s*(\d{2})(\d{2})(\d{2})\b/.exec(t);
  if (s) return { name: s[1], date: '20' + s[3] + '-' + s[4] + '-' + s[5] };
  // 종로: '(모델_김동연)_26.12.09', '인플루언서 유진님 …'
  var m = /(?:모델|인플루언서|인플)[\s_]+([가-힣]{2,5}?)(?:\s*님)?(?=[)\s_]|$)/.exec(t);
  if (!m) return null;
  var d = /(\d{2})\.(\d{1,2})\.(\d{1,2})/.exec(t);
  return { name: m[1], date: d ? '20' + d[1] + '-' + ('0' + d[2]).slice(-2) + '-' + ('0' + d[3]).slice(-2) : '' };
}

function attachShootFolders_(rows, folders) {
  var list = [];
  folders.forEach(function (f) {
    var p = parseShootFolder_(f.title);
    if (p && /^https:\/\//.test(f.url || '')) list.push({ name: p.name, date: p.date, branch: f.branch || '', center: f.center || vendorCenter_(f.title), url: f.url });
  });
  if (!list.length) return;
  rows.forEach(function (r) {
    if (r.prospect || r.src) return;
    var nm = normName_(r.name);
    var centers = String(r.center || '').split('+');
    var hits = list.filter(function (f) {
      return f.name === nm && (!f.branch || f.branch === r.branch) && (!f.center || centers.indexOf(f.center) >= 0) && !(r.date && f.date && r.date !== f.date);
    });
    if (!hits.length) return;
    hits.sort(function (a, b) { return (b.date === r.date) - (a.date === r.date) || String(b.date).localeCompare(String(a.date)); });
    r.src = hits[0].url;
  });
}
