// 자료 종류 안내와 추천 (선생님이 자유롭게 고칠 수 있음)

export const SOURCE_TYPES = [
  { name: '논문', good: '연구 결과, 조사·실험 자료가 필요한 탐구. 원인과 영향을 따지는 탐구',
    where: [{ name: 'RISS (학술연구정보서비스)', url: 'https://www.riss.kr' }, { name: 'KCI (한국학술지인용색인)', url: 'https://www.kci.go.kr' },
      { name: 'DBpia', url: 'https://www.dbpia.co.kr' }, { name: 'ScienceON (과학기술 논문)', url: 'https://scienceon.kisti.re.kr' }] },
  { name: '교과서', good: '개념과 원리를 정확히 이해해야 하는 탐구. 탐구의 기초를 다질 때',
    where: [{ name: '학교에서 쓰는 교과서' }, { name: '에듀넷·티-클리어', url: 'https://www.edunet.net' }] },
  { name: '책', good: '깊이 있는 설명, 역사와 배경, 한 주제를 넓게 이해해야 하는 탐구',
    where: [{ name: '학교 도서관' }, { name: '국립중앙도서관', url: 'https://www.nl.go.kr' }, { name: '국회도서관', url: 'https://www.nanet.go.kr' }] },
  { name: '기사', good: '최근 사례, 사건, 정책, 찬반 논란을 다루는 탐구',
    where: [{ name: '빅카인즈 (뉴스 검색)', url: 'https://www.bigkinds.or.kr' }, { name: '신문사·방송사 누리집' }] },
  { name: '통계 자료', good: '변화, 비율, 현황처럼 숫자로 보여 줘야 하는 탐구',
    where: [{ name: 'KOSIS 국가통계포털', url: 'https://kosis.kr' }, { name: 'e-나라지표', url: 'https://www.index.go.kr' }] },
];

const RULES = [
  { re: /(변화|증가|감소|비율|현황|추이|통계|얼마나|정도|수치|조사)/, types: [['통계 자료', '숫자로 변화나 정도를 보여 줄 수 있어요'], ['논문', '조사 결과와 해석을 함께 볼 수 있어요']] },
  { re: /(개념|의미|정의|이론|원리|란\b|무엇인가|특징)/, types: [['교과서', '개념을 정확하고 쉽게 설명해 줘요'], ['책', '개념을 깊고 넓게 다뤄요']] },
  { re: /(원인|영향|효과|관계|요인|때문)/, types: [['논문', '원인과 영향을 연구로 확인할 수 있어요'], ['통계 자료', '관계를 숫자로 확인할 수 있어요']] },
  { re: /(최근|사례|사건|정책|논란|찬반|문제|갈등|제도)/, types: [['기사', '최근 사례와 여러 의견을 볼 수 있어요'], ['논문', '정책과 문제를 깊이 분석해요']] },
  { re: /(역사|변천|과정|유래|발전)/, types: [['책', '흐름과 배경을 자세히 다뤄요'], ['교과서', '핵심 흐름을 정리해 줘요']] },
  { re: /(해결|방안|대책|개선|제안)/, types: [['논문', '해결 방안과 그 효과를 연구한 자료가 있어요'], ['기사', '실제로 시도된 사례를 볼 수 있어요']] },
];

export function recommendTypes(topic) {
  const out = new Map();
  for (const r of RULES) if (r.re.test(topic)) for (const [n, why] of r.types) if (!out.has(n)) out.set(n, why);
  if (!out.size) {
    out.set('교과서', '기초 개념을 먼저 다지기 좋아요');
    out.set('기사', '실제 사례를 찾기 좋아요');
    out.set('논문', '깊이 있는 근거를 찾기 좋아요');
  }
  return [...out].slice(0, 3).map(([name, why]) => ({ name, why }));
}
