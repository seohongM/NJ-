// 질문 엔진: 화면(DOM)과 상관없는 계산만 담당합니다.
// 학생 답의 상태를 판정하고, 맥락에 맞는 다음 질문을 고르고, 도움말을 만듭니다.

export const STAGES = ['이해', '연결', '근거', '비판', '적용', '성찰'];

// 문단 종류 단서와 공부 방법
export const TYPE_RULES = [
  { type: '통계', clue: /\d+(\.\d+)?\s*(%|퍼센트|명|개|배|톤|원|년|도)/,
    guide: n => `${n}문단에 수치 자료가 있어. 표로 정리하고 무엇이 늘고 줄었는지 써 보자.` },
  { type: '정의', clue: /(이란|라는 것은|을 말한다|를 말한다|을 뜻한다|를 뜻한다|로 정의)/,
    guide: n => `${n}문단에 핵심 개념의 정의가 있어. 네 말로 바꿔 써 보자.` },
  { type: '인과', clue: /(때문에|따라서|그 결과|원인|로 인해|그래서)/,
    guide: n => `${n}문단은 원인과 결과를 다뤄. 화살표로 관계를 그려 보자.` },
  { type: '관점', clue: /(하지만|그러나|반면|반대로|비판|한계)/,
    guide: n => `${n}문단에 다른 의견이 있어. 두 입장을 나란히 비교해 보자.` },
];

// 도움말 날개: 단계별로 답을 '찾는 방법' (답 자체는 절대 넣지 않음)
export const STAGE_TIPS = {
  이해: ['문단의 첫 문장과 마지막 문장을 먼저 읽어 봐. 중심 내용이 거기 있는 경우가 많아.', '반복되는 낱말에 주목해 봐.', '어려운 문장은 누가, 무엇을, 어떻게로 나눠 읽어 봐.'],
  연결: ['탐구 주제에서 가장 중요한 낱말을 골라, 자료에서 같은 낱말이나 비슷한 말을 찾아봐.', '자료 내용이 주제의 원인, 결과, 사례, 해결책 중 무엇에 해당하는지 생각해 봐.'],
  근거: ['숫자, 조사 결과, 사례, 전문가 말이 나오는 문장을 찾아봐.', "'예를 들어', '실제로', '조사에 따르면' 뒤에 근거가 나오는 경우가 많아.", '주장(~해야 한다)과 근거(~이다, ~했다)를 나눠 표시해 봐.'],
  비판: ['글쓴이가 누구인지, 언제 쓴 글인지 확인해 봐.', "'항상', '모두', '반드시' 같은 말이 정말 맞는지 따져 봐.", '이 글에 나오지 않는 사람이나 입장을 떠올려 봐.'],
  적용: ['자료가 말하는 문제가 우리 학교나 동네에서는 어떻게 나타나는지 떠올려 봐.', '누가, 무엇을, 언제 하면 될지 구체적으로 적어 봐.'],
  성찰: ['정답은 없어. 탐구하면서 네 생각이 어떻게 움직였는지 떠올려 봐.', "'처음에는 ~라고 생각했는데, 지금은 ~' 형식으로 정리해 봐."],
};

export const REASON_TIPS = [
  '고른 문단을 다시 훑어보며, 고를 때 무엇을 기준으로 삼았는지 떠올려 봐.',
  '탐구 주제와 직접 이어지는 문단과, 배경이 되는 문단을 나눠 생각해 봐.',
  '뺀 부분과 고른 부분을 비교하면 네 기준이 더 분명해져.',
];

export const STATE_TIPS = {
  첫질문: '천천히 자료를 다시 읽고 시작해도 괜찮아.',
  양호: '좋아. 이번에는 한 걸음 더 깊이 생각해 보자.',
  답짧음: "답에 '왜냐하면'이나 '예를 들어'를 넣으면 생각이 더 잘 드러나.",
  모름: '전부 알 필요는 없어. 이해되는 문장 하나에서 시작해 봐.',
  자료연결약함: '왼쪽 자료에서 표시된 문단을 다시 읽고, 그 문단의 표현을 하나 넣어 봐.',
  주제연결약함: '네 탐구 주제를 다시 읽어 보고, 주제의 핵심 낱말을 답에 넣어 봐.',
  근거없음: '네 생각을 뒷받침하는 문장이나 숫자를 자료에서 찾아 함께 써 봐.',
  질문어긋남: '질문을 다시 천천히 읽어 봐. 질문이 묻는 것(이유, 관계, 예시 등)에 맞춰 답해 보자.',
};

export const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
export const splitParagraphs = t => t.split(/\n\s*\n/).map(p => p.replace(/\s+/g, ' ').trim()).filter(p => p.length >= 20);
export const splitSentences = p => p.split(/(?<=[.?!])\s+/).filter(s => s.length >= 10);

// 따옴표·줄바꿈이 들어간 CSV도 읽는 간단한 해석기 (첫 줄 = 열 이름)
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell); if (row.some(x => x !== '')) rows.push(row);
  const head = rows.shift().map(h => h.trim());
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

// 받침에 맞게 조사 고치기: "주제"와 → "주제"와 / "실천"과
function lastHangul(word) {
  const m = word.replace(/[^가-힣]+$/, '');
  const c = m.charCodeAt(m.length - 1);
  return c >= 0xAC00 && c <= 0xD7A3 ? (c - 0xAC00) % 28 : -1;
}
const PAIRS = [['와', '과'], ['를', '을'], ['가', '이'], ['는', '은'], ['로', '으로']];
export function fixJosa(text, word) {
  if (!word) return text;
  const jong = lastHangul(word);
  if (jong < 0) return text;
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`"${esc}"(와|과|를|을|가|이|는|은|로|으로)(?=[\\s.,?!']|$)`, 'g');
  return text.replace(re, (all, j) => {
    const pair = PAIRS.find(p => p.includes(j));
    let pickJ = jong === 0 ? pair[0] : pair[1];
    if (pair[0] === '로' && jong === 8) pickJ = '로';
    return `"${word}"${pickJ}`;
  });
}

function firstSentence(t, max = 40) {
  const s = t.trim().split(/(?<=[.?!])\s+/)[0] || t.trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}

export function createEngine({ questions, fragments, reasonQuestions = [], criteria = [], embed, judge, config, rng = Math.random }) {
  const cfg = config;
  const useAll = cfg.USE_ALL_QUESTIONS;
  const bank = questions
    .filter(q => useAll || q['검토'] === '사용')
    .map(q => ({ id: Number(q['번호']), text: q['질문'], stage: q['탐구단계'], ptype: q['문단종류'],
      state: q['학생상태'], d: Number(q['난이도']) || 2, intent: q['의도'] || '' }));
  const openers = {}, closers = {};
  for (const f of fragments) {
    const [kind, cond] = [f['종류'], (f['붙는 조건'] || '').split(':').pop().trim()];
    const s = f['문장'] === '(없음)' ? '' : f['문장'];
    const box = kind === '여는 말' ? openers : closers;
    (box[cond] ||= []).push(s);
  }
  const pick = arr => arr[Math.floor(rng() * arr.length)];
  const rbank = reasonQuestions.map(q => ({ id: Number(q['번호']), text: q['질문'], ctx: q['맥락'], state: q['학생상태'], intent: q['의도'] || '' }));
  const crits = criteria.filter(c => c && c.trim());
  let critVecs = [];
  const qVecCache = new Map();
  const clean = t => t.replace(/\{[a-z범위]+\}/g, '').replace(/""/g, '');
  async function critScore(text) {
    if (!critVecs.length) return 0;
    if (!qVecCache.has(text)) qVecCache.set(text, await embed(clean(text)));
    const v = qVecCache.get(text);
    return Math.max(...critVecs.map(c => dot(c, v)));
  }
  async function relatedCrit(text) {
    if (!critVecs.length) return -1;
    const v = await embed(text);
    const sims = critVecs.map(c => dot(c, v));
    return sims.indexOf(Math.max(...sims));
  }

  // 저장되는 상태 (임베딩은 저장하지 않고 다시 계산)
  let S = null;
  let paraVecs = [], topicVec = null;

  async function prepare(topic, material, saved = null, selCtx = null) {
    const paras = splitParagraphs(material);
    if (!topic.trim()) return { error: '탐구 주제를 먼저 써 줘.' };
    if (paras.length === 0) return { error: '자료가 너무 짧아. 문단 사이에 빈 줄을 넣어 붙여넣어 줄래?' };
    paraVecs = [];
    for (const p of paras) paraVecs.push(await embed(p));
    topicVec = await embed(topic);
    const sims = paraVecs.map(v => dot(v, topicVec));
    const relevance = Math.max(...sims);
    const coreIdx = sims.indexOf(relevance);
    let coreSent = paras[coreIdx], best = -1;
    for (const s of splitSentences(paras[coreIdx])) {
      const v = dot(await embed(s), topicVec);
      if (v > best) { best = v; coreSent = s; }
    }
    // 문단 종류별로, 그 종류 중 주제와 가장 가까운 문단
    const typePara = {}, guides = [];
    for (const r of TYPE_RULES) {
      const idx = paras.map((p, i) => r.clue.test(p) ? i : -1).filter(i => i >= 0);
      if (idx.length) {
        typePara[r.type] = idx.reduce((a, b) => sims[b] > sims[a] ? b : a);
        idx.forEach(i => guides.push({ para: i + 1, type: r.type, text: r.guide(i + 1) }));
      }
    }
    guides.sort((a, b) => a.para - b.para);
    if (crits.length && !critVecs.length) for (const c of crits) critVecs.push(await embed(c));
    // 주제와 가장 먼 문단 (고른 이유 질문용)
    const minSim = Math.min(...sims);
    const farIdx = minSim < cfg.RELEVANCE_THRESHOLD && paras.length > 1 ? sims.indexOf(minSim) : -1;
    S = saved || { topic, material, coreIdx, coreSent, typePara, farIdx, sel: selCtx, stageIdx: 0, goodCount: 0,
      qInStage: 0, goodStreak: 0, asked: [], lastAnswer: '', current: null, finished: false,
      phase: selCtx && rbank.length ? 'reason' : 'main',
      reason: { asked: [], ctxUsed: [], count: 0, followed: false } };
    return { paras, coreIdx, relevance, guides: guides.slice(0, 8), lowRelevance: relevance < cfg.RELEVANCE_THRESHOLD };
  }

  function targetDifficulty(state) {
    if (['모름', '답짧음', '질문어긋남'].includes(state)) return 1;
    if (state === '첫질문') return S.stageIdx === 0 ? 1 : 2;
    if (state === '양호') return Math.min(3, 1 + S.goodStreak);
    return 2;
  }

  async function choose(state) {
    const stage = STAGES[S.stageIdx];
    const okType = q => q.ptype === '공통' || S.typePara[q.ptype] !== undefined;
    const fresh = q => !S.asked.includes(q.id);
    // '그 ~'로 시작하는 질문은 바로 앞 질문을 이어받는 질문이라, 앞 질문과 단계·문단 종류가 같을 때만 씀
    const prev = S.current;
    const fits = q => !/^그 /.test(q.text) || (prev && prev.stage === q.stage && prev.ptype === q.ptype && prev.state === q.state);
    const tries = [
      q => q.stage === stage && q.state === state && fresh(q) && fits(q),
      q => q.state === state && fresh(q) && fits(q),
      q => q.stage === stage && fresh(q) && fits(q),
      q => q.stage === stage && q.state === state,
    ];
    for (const t of tries) {
      const cand = bank.filter(q => okType(q) && t(q));
      if (!cand.length) continue;
      const td = targetDifficulty(state);
      const gap = Math.min(...cand.map(q => Math.abs(q.d - td)));
      let best = cand.filter(q => Math.abs(q.d - td) === gap);
      if (critVecs.length && best.length > 3) {     // 평가 기준과 뜻이 가까운 질문 우선 (상위 3개 중 하나)
        const pool = best.length > 24 ? best.sort(() => rng() - 0.5).slice(0, 24) : best;
        const scored = [];
        for (const q of pool) scored.push([q, await critScore(q.text)]);
        scored.sort((a, b) => b[1] - a[1]);
        best = scored.slice(0, 3).map(x => x[0]);
      }
      return pick(best);
    }
    return null;
  }

  function fill(q) {
    const k = S.typePara[q.ptype];
    const a = S.lastAnswer ? firstSentence(S.lastAnswer) : '네 답';
    let t = q.text
      .replaceAll('{n}', S.coreIdx + 1)
      .replaceAll('{k}', k !== undefined ? k + 1 : S.coreIdx + 1)
      .replaceAll('{s}', S.coreSent)
      .replaceAll('{t}', S.topic)
      .replaceAll('{a}', a);
    for (const w of [S.topic, S.coreSent, a]) t = fixJosa(t, w);
    // 문단 종류 질문인데 문단 번호가 없으면 앞에 붙여 줌
    if (q.ptype !== '공통' && !q.text.includes('{k}') && k !== undefined) t = `[${k + 1}문단] ` + t;
    return t;
  }

  function compose(q, state) {
    let body = fill(q);
    const hasLead = /^[^?]{0,25}[.!]\s/.test(body);
    const op = hasLead || (state === '첫질문' && S.stageIdx === 0 && S.asked.length <= 1) ? '' : pick(openers[state] || ['']);
    let cl = pick(closers[q.stage] || ['']);
    const keys = ['문단 번호', '왜냐하면', '따옴표', '문장으로', '나는', '핵심어', '자료 내용', '자료의 표현'];
    if (cl && keys.some(kw => cl.includes(kw) && body.includes(kw))) cl = '';
    return [op, body, cl].filter(Boolean).join(' ');
  }

  async function makeQuestion(state) {
    const q = await choose(state);
    if (!q) return { id: 0, stage: STAGES[S.stageIdx], state, text: '지금까지의 생각을 자료와 연결해서 한 번 더 정리해 볼래?', intent: '', para: S.coreIdx + 1, ptype: '공통' };
    S.asked.push(q.id);
    S.qInStage++;
    const para = q.ptype !== '공통' && S.typePara[q.ptype] !== undefined ? S.typePara[q.ptype] + 1 : S.coreIdx + 1;
    const text = compose(q, state);
    S.current = { id: q.id, stage: q.stage, state, ptype: q.ptype, text, intent: q.intent, para, crit: await relatedCrit(text) };
    return S.current;
  }

  // ----- 0단계: 자료 고르기 (고른 이유 묻기) -----
  const CTX_TYPE = { 수치있음: '통계', 정의있음: '정의', 인과있음: '인과', 관점있음: '관점' };
  function applicableContexts() {
    const c = S.sel || {}, tp = S.typePara;
    const list = [];
    if (S.farIdx >= 0) list.push('먼문단');
    if (c.full) list.push('꽉참');
    if (c.small) list.push('적음');
    list.push(tp['관점'] !== undefined ? '관점있음' : '한쪽입장');
    list.push(tp['통계'] !== undefined ? '수치있음' : '수치없음');
    if (['논문', '교과서', '책', '기사', '통계자료'].includes(c.sourceType)) list.push(c.sourceType);
    if (c.scattered) list.push('흩어짐'); else if (c.selCount > 1) list.push('모임');
    if (c.tableSummary) list.push('표요약');
    if (tp['정의'] !== undefined) list.push('정의있음');
    if (tp['인과'] !== undefined) list.push('인과있음');
    if (c.removedSome) list.push('뺀부분');
    return list;
  }
  function fillReason(q) {
    const c = S.sel || {};
    const type = CTX_TYPE[q.ctx];
    const k = type && S.typePara[type] !== undefined ? S.typePara[type] + 1 : S.coreIdx + 1;
    const a = S.lastAnswer ? firstSentence(S.lastAnswer) : '네 답';
    let t = q.text.replaceAll('{범위}', c.range || '자료 일부').replaceAll('{t}', S.topic)
      .replaceAll('{x}', S.farIdx >= 0 ? S.farIdx + 1 : S.coreIdx + 1).replaceAll('{k}', k).replaceAll('{a}', a);
    for (const w of [S.topic, a]) t = fixJosa(t, w);
    return { text: t, para: q.ctx === '먼문단' && S.farIdx >= 0 ? S.farIdx + 1 : k };
  }
  async function reasonQuestion(state) {
    const R = S.reason;
    let q;
    if (state) {                                    // 답 상태에 따른 후속 질문
      const cand = rbank.filter(x => x.state === state && !R.asked.includes(x.id));
      q = cand.length ? pick(cand) : null;
      R.followed = true;
    }
    if (!q) {                                       // 맥락 질문
      let ctx = '시작';
      if (R.count > 0) {
        const avail = applicableContexts().filter(x => !R.ctxUsed.includes(x)).slice(0, 3);
        ctx = avail.length ? pick(avail) : '시작';
      }
      const cand = rbank.filter(x => x.ctx === ctx && x.state === '맥락' && !R.asked.includes(x.id));
      q = cand.length ? pick(cand) : rbank.find(x => x.state === '맥락' && !R.asked.includes(x.id));
      R.ctxUsed.push(ctx); R.count++; R.followed = false;
    }
    R.asked.push(q.id);
    const f = fillReason(q);
    const op = state ? pick(openers[state] || ['']) : '';
    const text = [/^[^?]{0,25}[.!]\s/.test(f.text) ? '' : op, f.text].filter(Boolean).join(' ');
    S.current = { id: 'R' + q.id, stage: '자료 고르기', state: state || '맥락', ptype: '공통', text, intent: q.intent, para: f.para, crit: await relatedCrit(text) };
    return S.current;
  }

  async function firstQuestion() {
    if (S.current) return S.current;
    return S.phase === 'reason' ? reasonQuestion(null) : makeQuestion('첫질문');
  }

  async function judgeState(answer, questionText) {
    const a = answer.trim(), len = a.replace(/\s/g, '').length;
    if (/(모르겠|몰라|모름|잘 모르|모르는데|글쎄)/.test(a) && len < 40) return { state: '모름', para: null };
    if (len < cfg.SHORT_CHARS) return { state: '답짧음', para: null };
    const av = await embed(a);
    const sims = paraVecs.map(v => dot(v, av));
    const best = Math.max(...sims), para = sims.indexOf(best) + 1;
    if (dot(av, await embed(questionText)) < cfg.QUESTION_THRESHOLD) return { state: '질문어긋남', para };
    if (best < cfg.LINK_THRESHOLD) return { state: '자료연결약함', para: S.coreIdx + 1 };
    const p = judge && S.phase !== 'reason' ? await judge(a) : null;
    if (p !== null && p < 0.5) return { state: '근거없음', para };
    if (dot(av, topicVec) < cfg.TOPIC_THRESHOLD) return { state: '주제연결약함', para };
    return { state: '양호', para };
  }

  async function answer(text) {
    const asked = S.current;
    const { state, para } = await judgeState(text, asked.text);
    S.lastAnswer = text;
    if (S.phase === 'reason') {
      const R = S.reason;
      const needFollow = state !== '양호' && !R.followed;
      if (needFollow) return { state, para, next: await reasonQuestion(state), finished: false };
      if (R.count < cfg.REASON_Q) return { state, para, next: await reasonQuestion(null), finished: false };
      S.phase = 'main';
      return { state, para, stageChanged: true, next: await makeQuestion('첫질문'), finished: false };
    }
    if (state === '양호') { S.goodCount++; S.goodStreak++; } else S.goodStreak = 0;
    let stageChanged = false;
    if (S.goodCount >= cfg.GOOD_TO_ADVANCE || S.qInStage >= cfg.MAX_Q_PER_STAGE) {
      S.stageIdx++; S.goodCount = 0; S.qInStage = 0; stageChanged = true;
    }
    if (S.stageIdx >= STAGES.length) { S.finished = true; S.current = null; return { state, para, finished: true }; }
    const next = await makeQuestion(stageChanged ? '첫질문' : state);
    return { state, para, stageChanged, next, finished: false };
  }

  function help(q, lastState) {
    const tips = q.stage === '자료 고르기' ? REASON_TIPS : [...(STAGE_TIPS[q.stage] || [])];
    const typeRule = TYPE_RULES.find(r => r.type === q.ptype);
    return {
      stage: q.stage,
      stageNo: STAGES.indexOf(q.stage) + 1,
      criteria: crits,
      crit: q.crit ?? -1,
      intent: q.intent.split('·')[0].trim(),
      para: q.para,
      method: typeRule ? typeRule.guide(q.para) : null,
      tips,
      stateTip: STATE_TIPS[lastState || q.state] || '',
    };
  }

  return {
    prepare, firstQuestion, answer, help,
    get state() { return S; },
    get bankSize() { return bank.length; },
  };
}
