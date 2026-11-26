// 설정 불러오기: config.js 기본값 위에 구글 시트 '설정'·'교사 자료' 탭 값을 덮어씀
import CONFIG from './config.js';

const MAP = {
  '수행평가 제목': ['TITLE', 's'],
  '전체 차시 수': ['PERIODS', 'n'],
  '차시당 시간(분)': ['PERIOD_MIN', 'n'],
  '몇 번째 이탈에 제출': ['LEAVES_TO_SUBMIT', 'n'],
  '구제 시 최소 보장 시간(분)': ['RESCUE_MIN_MINUTES', 'n'],
  '글자 PDF 최대 쪽수': ['MAX_PDF_PAGES', 'n'],
  '스캔 PDF 최대 쪽수': ['MAX_SCAN_PAGES', 'n'],
  '붙여넣기·텍스트 최대 글자 수': ['MAX_RAW_CHARS', 'n'],
  '고른 부분 최대 글자 수': ['MAX_SELECT_CHARS', 'n'],
  '질문 범위': ['USE_ALL_QUESTIONS', 'all'],
  '단계 전환: 좋은 답 횟수': ['GOOD_TO_ADVANCE', 'n'],
  '단계 전환: 최대 질문 수': ['MAX_Q_PER_STAGE', 'n'],
  '고른 이유 질문 수': ['REASON_Q', 'n'],
};

export const ONLINE = !!CONFIG.APPS_SCRIPT_URL;

export async function api(action, data = {}) {
  if (!ONLINE) throw new Error('offline');
  const res = await fetch(CONFIG.APPS_SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action, ...data }) });
  return res.json();
}

export async function loadSettings() {
  const cfg = { ...CONFIG };
  let materials = CONFIG.TEST_MATERIALS, tables = {};
  if (ONLINE) {
    const r = await api('config');
    if (!r.ok) throw new Error(r.error || '설정을 불러오지 못했어요');
    for (const [k, v] of Object.entries(r.settings || {})) {
      const m = MAP[k]; if (!m || v === '' || v === null) continue;
      cfg[m[0]] = m[1] === 'n' ? Number(v) : m[1] === 'all' ? String(v).trim() !== '사용만' : String(v);
    }
    materials = r.materials || { task: [], direction: [], criteria: [] };
    tables = { questions: r.questions, reasonQuestions: r.reasonQuestions, fragments: r.fragments };
  }
  return { cfg, materials, tables };
}
