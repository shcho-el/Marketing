/**
 * Apps Script에 Config.gs라는 이름으로 만들고 아래 값을 채워 주세요.
 * (실제 값이 든 Config.gs는 공개 저장소에 올리지 않아요)
 */
var CONFIG = {
  // 종로: 모델 촬영 스케줄러 시트 (지원서 · 선정자 · 캘린더 · 인플루언서 탭)
  JONGNO_SHEET_ID: '종로 시트 ID',
  // 송도: 지원자_목록 시트
  SONGDO_APPLICANT_SHEET_ID: '송도 지원자_목록 시트 ID',
  // 송도: 촬영일정_신청 시트 (응답 · 현황 탭)
  SONGDO_REQUEST_SHEET_ID: '송도 촬영일정_신청 시트 ID',
  // 화면 위 '지점 현황판 열기' 버튼 주소 (비워 두면 버튼이 숨어요)
  JONGNO_URL: '', // 회사 도메인 주소 …/a/macros/medibuilder.com/s/…/exec (사람마다 ?shoot=촬영ID가 붙어요)
  SONGDO_URL: '', // 송도는 편집 키 없는 보기 링크를 넣어 주세요
  // 송도 자체 소싱 리스트 시트 (인스타 DM 섭외 대상) — 지원자 탭 '자체 소싱'에 들어가요
  SONGDO_SOURCING_SHEET_ID: '', // 송도 인플루언서 리스트 시트 ID (비워 두면 안 읽어요)
  SONGDO_SOURCING_TABS: ['자체 소싱', '클로드추천'],
  // 외주 소싱 업체 이름. 송도 인플루언서는 메모에 이 이름이 있으면 '외주 소싱'으로 봐요.
  // (종로 인플루언서는 '업체' 칸이 채워져 있으면 외주 소싱)
  AGENCIES: ['에그글로벌', '수오', '젠에이웍스'],
  // 외주사 소싱 리스트: 업체가 보내준 인플루언서 후보 시트
  //  vendor: 업체 이름 · branch: 종로/송도 · id: 시트 ID
  //  tabs: 읽을 탭 이름 (비우면 첫 번째 탭) · center: 센터 (비우면 '희망 시술'이나 탭 이름으로 정해요)
  VENDOR_SOURCES: [
    // { vendor: '에그글로벌', branch: '송도', id: '시트 ID' },
    // { vendor: '에그글로벌', branch: '종로', id: '시트 ID', tabs: ['체험단_모집리스트'], center: '롱래스팅' },
    // { vendor: '젠에이웍스', branch: '종로', id: '시트 ID', tabs: ['롱래스팅', '바디랩(재활)', '풋케어·발톱', '두피'] },
  ],
  // 머리띠 제목 앞 로고 이미지 주소 (https 주소, 비워 두면 숨어요)
  LOGO_URL: '',
  // AI 영상 제작 탭이 읽는 종로 시트의 탭 이름 (비워 두면 '힉스필드')
  AI_TAB: '힉스필드',
};
