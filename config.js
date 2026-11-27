// ===== 기본 설정 =====
// 구글 시트를 연결하면 대부분의 값은 시트의 '설정' 탭 값이 대신 쓰입니다.
// 이 파일에서 꼭 고칠 것은 APPS_SCRIPT_URL 하나뿐입니다.

export default {
  // 구글 Apps Script 웹 앱 주소. 비워 두면 '시험 모드'(구글 시트 없이 미리 써 보기)로 작동합니다.
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycby6wqxsFQuOWodGEYYl9nygSKA0b1h-JC0PQlH4oMjKhvdPcTcm281PaJGsg3pkHgrJ/exec',

  // ----- 아래는 구글 시트 '설정' 탭이 없을 때 쓰는 기본값 -----
  TITLE: '탐구 수행평가',
  PERIODS: 4,                 // 전체 차시 수
  PERIOD_MIN: 50,             // 차시당 시간(분)
  LEAVES_TO_SUBMIT: 2,        // 차시마다 몇 번째 이탈에 제출할지 (1번째는 경고)
  RESCUE_MIN_MINUTES: 5,      // 구제받은 학생에게 보장할 최소 남은 시간(분)
  MAX_PDF_PAGES: 400,         // 글자 PDF 최대 쪽수
  MAX_SCAN_PAGES: 30,         // 스캔 PDF 최대 쪽수
  MAX_RAW_CHARS: 400000,      // 붙여넣기·텍스트 파일 최대 글자 수
  MAX_SELECT_CHARS: 30000,    // 학생이 고른 부분 최대 글자 수
  USE_ALL_QUESTIONS: true,    // true: 질문 500개 전부, false: '사용' 표시만
  GOOD_TO_ADVANCE: 2,         // 다음 단계로: 좋은 답 횟수
  MAX_Q_PER_STAGE: 6,         // 다음 단계로: 한 단계 최대 질문 수
  REASON_Q: 3,                // 고른 이유 맥락 질문 수

  // ----- 답 상태 판정 기준 (실제 모델로 시험하며 조정) -----
  SHORT_CHARS: 20,            // 공백 뺀 글자 수가 이보다 적으면 '답짧음'
  QUESTION_THRESHOLD: 0.2,    // 답-질문 유사도가 이보다 낮으면 '질문어긋남'
  LINK_THRESHOLD: 0.4,        // 답-자료 유사도가 이보다 낮으면 '자료연결약함'
  TOPIC_THRESHOLD: 0.25,      // 답-주제 유사도가 이보다 낮으면 '주제연결약함'
  RELEVANCE_THRESHOLD: 0.3,   // 자료-주제 유사도가 이보다 낮으면 '관련 적은 자료'

  // ----- 시험 모드에서만 쓰는 값 (구글 시트를 연결하면 쓰이지 않음) -----
  TEST_PERIOD_CODES: { 1: '1111', 2: '2222', 3: '3333', 4: '4444' },
  TEST_TEACHER_CODE: '0000',
  TEST_TEACHER: { id: '0000', name: '교사', code: 'teacher' },   // 시험 모드의 교사용 학번·이름·차시 코드
  TEST_MATERIALS: {
    task: ['(예시) 우리 지역의 문제를 하나 골라 자료를 바탕으로 탐구하고, 해결 방안을 제안하시오.'],
    direction: ['(예시) 스스로 고른 자료에서 핵심을 찾아 근거를 들어 생각을 넓혀 가는 과정을 평가합니다.'],
    criteria: ['(예시) 자료에서 탐구 주제와 관련된 핵심 내용을 정확히 찾아낸다.', '(예시) 자료의 근거를 들어 자기 생각을 뒷받침한다.', '(예시) 자료를 비판적으로 평가하고 다른 관점을 고려한다.'],
  },
};
