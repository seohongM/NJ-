import CONFIG from './config.js';
import { loadSettings, api, ONLINE } from './settings.js';
import { createEngine, parseCSV, STAGES } from './engine.js';
import * as SRC from './source.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const show = id => { document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden')); $(id).classList.remove('hidden'); };
const hhmmss = d => d.toTimeString().slice(0, 8);
let CFG = CONFIG, MATS = CONFIG.TEST_MATERIALS;

// =====================================================================
// 1. 설정과 AI 준비
// =====================================================================
let embedFn = null, judgeFn = null, engine = null, prep = null, tables = {};
const settingsReady = loadSettings().then(s => {
  CFG = s.cfg; MATS = s.materials; tables = s.tables || {};
  document.title = CFG.TITLE; $('title').textContent = CFG.TITLE;
  $('rawMax').textContent = CFG.MAX_RAW_CHARS.toLocaleString();
  $('selMax').textContent = CFG.MAX_SELECT_CHARS.toLocaleString();
  $('hTask').replaceChildren(...(MATS.task.length ? MATS.task : ['(문항 없음)']).map(t => el('p', { textContent: t })));
  $('btnLogin').disabled = false;
}).catch(e => { $('loadStatus').textContent = '설정을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요. (' + e.message + ')'; throw e; });

const aiReady = (async () => {
  await settingsReady;
  const csv = async f => parseCSV(await (await fetch(f)).text());
  const questions = tables.questions || await csv('questions.csv');
  const fragments = tables.fragments || await csv('fragments.csv');
  const reasonQuestions = tables.reasonQuestions || await csv('select_questions.csv');
  if (window.__TEST_EMBED__) embedFn = window.__TEST_EMBED__;        // 모의 시험용
  else {
    const { pipeline } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers');
    const encoder = await pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2');
    embedFn = async t => (await encoder(t, { pooling: 'mean', normalize: true })).data;
  }
  try {
    const res = await fetch('model.json');
    if (res.ok) {
      const clf = await res.json();
      judgeFn = async t => { const v = await embedFn(t); let z = clf.bias; for (let i = 0; i < v.length; i++) z += v[i] * clf.weights[i]; return 1 / (1 + Math.exp(-z)); };
    }
  } catch (e) { judgeFn = null; }
  engine = createEngine({ questions, fragments, reasonQuestions, criteria: MATS.criteria, embed: embedFn, judge: judgeFn, config: CFG });
  if (engine.bankSize === 0) throw new Error('사용할 질문이 없어요. 질문 범위 설정을 확인하세요.');
  $('loadStatus').textContent = '준비 완료' + (ONLINE ? '' : ' · 시험 모드(구글 시트 없이 미리 써 보기)') + (judgeFn ? '' : ' · 근거 판정 모델 없음');
})().catch(e => { $('loadStatus').textContent = 'AI를 불러오지 못했어요: ' + e.message; });

// =====================================================================
// 2. 학생 기록
// =====================================================================
let A = null, monitoring = false, timerId = null, loginPeriod = null;
const LS = id => 'inquiry2:' + id;

function newRecord(id, name) {
  return { v: 2, id, name, phase: 'source', topic: '', source: { type: '', title: '', author: '', year: '' },
    period: null, periodStart: null, periodWarnings: 0, totalWarnings: 0, periodLocked: false, periods: [], rescues: 0,
    raw: null, rawInfo: null, ops: [], selIds: [], tableSummary: '', selection: null,
    log: [], blocked: { copy: 0, paste: 0 }, engine: null, submitted: false, submitId: null, submitReason: '', sent: false, savedAt: 0 };
}
const log = (who, text, meta = '') => A.log.push({ t: new Date().toISOString(), who, text, meta });
const loadLocal = id => { try { return JSON.parse(localStorage.getItem(LS(id)) || 'null'); } catch (e) { return null; } };
function saveLocal() { A.savedAt = Date.now(); try { localStorage.setItem(LS(A.id), JSON.stringify(A)); } catch (e) { try { const { raw, ...rest } = A; localStorage.setItem(LS(A.id), JSON.stringify(rest)); } catch (x) {} } }
// 서버에는 원자료(raw)를 보내지 않음: 고른 부분과 쪽 번호만 저장
function serverJSON() { const { raw, ...rest } = A; return JSON.stringify(rest); }

let saveTimer = null;
function saveProgress(now = false) {
  if (engine && engine.state && A.phase === 'chat') A.engine = engine.state;
  saveLocal();
  if (!ONLINE || A.submitted) return;
  clearTimeout(saveTimer);
  const go = () => api('save', { id: A.id, name: A.name, progress: serverJSON() }).catch(() => {});
  if (now) go(); else saveTimer = setTimeout(go, 400);
}
function flushSave() {
  if (!ONLINE || !A || A.submitted) return;
  clearTimeout(saveTimer);
  const body = JSON.stringify({ action: 'save', id: A.id, name: A.name, progress: serverJSON() });
  if (new Blob([body]).size < 60000) { try { fetch(CONFIG.APPS_SCRIPT_URL, { method: 'POST', body, keepalive: true }); } catch (e) {} }
}
function newer(server, local) {
  if (!server) return local;
  if (!local || local.id !== server.id) return server;
  const pick = (local.savedAt || 0) > (server.savedAt || 0) ? local : server;
  pick.periodWarnings = Math.max(server.periodWarnings || 0, local.periodWarnings || 0);
  pick.totalWarnings = Math.max(server.totalWarnings || 0, local.totalWarnings || 0);
  if (!pick.raw && local.raw && local.rawInfo && pick.rawInfo && local.rawInfo.hash === pick.rawInfo.hash) pick.raw = local.raw;
  return pick;
}

// =====================================================================
// 3. 시작(학번·이름·차시 코드)
// =====================================================================
$('btnLogin').onclick = async () => {
  const id = $('sid').value.trim(), name = $('sname').value.trim(), code = $('pcode').value.trim();
  if (!id || !name || !code) { $('loginMsg').textContent = '학번, 이름, 차시 코드를 모두 써 주세요.'; return; }
  enterFullscreen();                               // 버튼을 누른 순간에만 전체 화면 가능
  $('btnLogin').disabled = true; $('loginMsg').textContent = '확인 중...';
  try {
    await settingsReady;
    const local = loadLocal(id);
    let res;
    if (ONLINE) res = await api('login', { id, name, code });
    else if (CFG.TEST_TEACHER && id === CFG.TEST_TEACHER.id && name === CFG.TEST_TEACHER.name && code === CFG.TEST_TEACHER.code) res = { ok: true, teacher: true };
    else {
      const hit = Object.entries(CFG.TEST_PERIOD_CODES).find(([, v]) => v === code);
      res = !hit ? { ok: false, error: '차시 코드가 맞지 않아요.' }
        : { ok: true, period: Number(hit[0]), state: local ? (local.submitted ? 'submitted' : 'inProgress') : 'new' };
    }
    if (!res.ok) { $('loginMsg').textContent = res.error; exitFullscreen(); return; }
    if (res.teacher) {                               // 교사: 생기부 점검 화면으로
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      sessionStorage.setItem('teacher', JSON.stringify({ id, name, code }));
      location.href = 'review.html'; return;
    }
    loginPeriod = res.period;
    $('loginMsg').textContent = '';
    if (local && local.submitted && !local.sent) { A = local; showDone(); return; }
    if (res.state === 'submitted') { A = local || newRecord(id, name); A.id = id; A.name = name; showBlocked(); return; }
    if (res.state === 'rescued') { await resume(JSON.parse(res.progress || 'null'), id, name, '시트에서 재응시 허용'); return; }
    if (res.state === 'inProgress') { await resume(newer(JSON.parse(res.progress || 'null'), local), id, name, null); return; }
    A = newRecord(id, name);
    startPeriod(loginPeriod);
    begin();
  } catch (e) {
    $('loginMsg').textContent = '서버에 연결하지 못했어요. 잠시 뒤 다시 눌러 주세요.'; exitFullscreen();
  } finally { $('btnLogin').disabled = false; }
};

function startPeriod(k) {
  A.period = k; A.periodStart = Date.now(); A.periodWarnings = 0; A.periodLocked = false;
  A.periods.push({ period: k, start: new Date().toISOString(), end: null, warnings: 0, endReason: null });
  log('시스템', `${k}차시 시작`);
}
function closePeriod(reason) {
  const r = A.periods[A.periods.length - 1];
  if (r && !r.end) { r.end = new Date().toISOString(); r.endReason = reason; }
}

async function resume(progress, id, name, rescuedBy) {
  const k = loginPeriod;
  if (!progress) {
    A = newRecord(id, name);
    if (rescuedBy) { A.rescues = 1; log('시스템', `구제(${rescuedBy}): 저장된 진행이 없어 처음부터 시작`); }
    startPeriod(k); begin(); return;
  }
  A = progress; A.id = id; A.name = name;
  A.ops ||= []; A.selIds ||= []; A.periods ||= []; A.blocked ||= { copy: 0, paste: 0 };
  if (!A.raw) { const local = loadLocal(id); if (local && local.raw && local.rawInfo && A.rawInfo && local.rawInfo.hash === A.rawInfo.hash) A.raw = local.raw; }
  if (rescuedBy) {
    A.rescues++; A.periodWarnings = 0; A.submitted = false; A.sent = false; A.submitId = null; A.periodLocked = false;
    log('시스템', `구제(${rescuedBy}) · 이번 차시 이탈 경고 초기화 · 하던 대화에 이어서`, 'show');
  }
  if (A.period === k) {
    if (A.periodLocked) { showLocked(`${k}차시는 이미 마쳤어요. 다음 차시에 새 코드로 이어서 해요.`); return; }
    if (rescuedBy) guaranteeTime();
  } else if (!A.period || k > A.period) {
    closePeriod('다음 차시로 넘어감');
    startPeriod(k);
  } else {
    $('loginMsg').textContent = '지난 차시 코드예요. 오늘 차시 코드를 넣어 주세요.'; exitFullscreen(); show('s-login'); A = null; return;
  }
  if (A.periodWarnings > 0) await notice('이어서 하기', `이번 차시에 화면 이탈이 ${A.periodWarnings}회 있었어요. 앞으로 ${CFG.LEAVES_TO_SUBMIT - A.periodWarnings}번 더 벗어나면 자동으로 제출돼요.`);
  begin();
}
function guaranteeTime() {
  if (!A.periodStart) return;
  const keep = Math.max(remaining(), CFG.RESCUE_MIN_MINUTES * 60000);
  A.periodStart = Date.now() - (CFG.PERIOD_MIN * 60000 - keep);
}

// 감시 시작 + 단계별 화면으로
function begin() {
  $('who').textContent = `${A.id} ${A.name}`;
  $('periodInfo').textContent = `${A.period}/${CFG.PERIODS}차시`;
  ['periodInfo', 'timer', 'btnEndToday'].forEach(x => $(x).classList.remove('hidden'));
  document.body.classList.add('locked');
  monitoring = true;
  startTimer();
  saveProgress(true);
  goPhase();
}

async function goPhase() {
  if (A.phase === 'source') return showSource();
  if (A.phase === 'select') {
    if (A.raw) { showSelect(); return; }
    return showSource(true);
  }
  if (A.phase === 'chat') {
    $('loadStatus').textContent = '대화를 불러오는 중...';
    await aiReady;
    const { material, ctx } = selectionMaterial();
    prep = await engine.prepare(A.topic, material, A.engine, ctx);
    startChat();
  }
}

// =====================================================================
// 4. 원자료 넣기
// =====================================================================
let pdfDoc = null, pdfFileName = '';
function showSource(needSame = false) {
  show('s-source');
  $('topic').value = A.topic; setSrcType(A.source.type); $('srcTitle').value = A.source.title;
  $('srcAuthor').value = A.source.author; $('srcYear').value = A.source.year;
  $('resumeNote').classList.toggle('hidden', !needSame);
  if (needSame && A.rawInfo) {
    const r = A.rawInfo;
    $('resumeNote').textContent = `자료 고르기를 이어 하려면 지난번과 같은 자료를 다시 올려 주세요: ${r.fileName || '붙여넣은 글'}${r.from ? ` (${r.from}~${r.to}쪽)` : ''}. 같은 자료면 고른 내용이 그대로 살아나요.`;
    if (r.from) { $('pFrom').value = r.from; $('pTo').value = r.to; }
  }
}
document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === b));
  ['pdf', 'txt', 'paste'].forEach(t => $('tab-' + t).classList.toggle('hidden', t !== b.dataset.tab));
});
$('rawPaste').addEventListener('input', () => { $('rawCount').textContent = $('rawPaste').value.length.toLocaleString(); });

// 자료 종류: 드롭다운 대신 버튼 (드롭다운 목록이 '다른 창'으로 잡히는 것을 막기 위함)
let srcTypeValue = '';
function setSrcType(v) {
  srcTypeValue = v || '';
  document.querySelectorAll('#srcType .chip').forEach(c => c.classList.toggle('on', c.dataset.v === srcTypeValue));
}
document.querySelectorAll('#srcType .chip').forEach(c => c.onclick = () => { setSrcType(c.dataset.v); $('srcType').classList.remove('bad'); });
function readSourceFields() {
  A.topic = $('topic').value.trim();
  A.source = { type: srcTypeValue, title: $('srcTitle').value.trim(), author: $('srcAuthor').value.trim(), year: $('srcYear').value.trim() };
  $('topic').classList.toggle('bad', !A.topic);
  $('srcType').classList.toggle('bad', !A.source.type);
  const miss = !A.topic ? '탐구 주제를 먼저 써 주세요.' : !A.source.type ? '자료 종류를 골라 주세요. (위쪽 출처 칸의 버튼)' : '';
  if (miss) { $('srcMsg').textContent = miss; toast(miss); (!A.topic ? $('topic') : $('srcType')).scrollIntoView({ behavior: 'smooth', block: 'center' }); return false; }
  $('srcMsg').textContent = ''; return true;
}
function progress(on, done = 0, total = 1, text = '') {
  $('progressBox').classList.toggle('hidden', !on);
  $('prog').max = total; $('prog').value = done; $('progText').textContent = text;
}

// 파일 고르는 창이 열려 있는 동안은 이탈 감시를 잠시 멈춤
let pickingFile = false, pickTimer = null;
document.querySelectorAll('.filein').forEach(inp => {
  inp.addEventListener('click', () => { pickingFile = true; clearTimeout(pickTimer); pickTimer = setTimeout(() => { pickingFile = false; }, 120000); });
  const done = () => setTimeout(() => { pickingFile = false; }, 1000);
  inp.addEventListener('change', done); inp.addEventListener('cancel', done);
});
window.addEventListener('focus', () => { if (pickingFile) setTimeout(() => { pickingFile = false; }, 1000); });

$('pdfFile').addEventListener('change', async () => {
  const f = $('pdfFile').files[0]; if (!f) return;
  $('srcMsg').textContent = 'PDF를 여는 중...';
  try {
    pdfDoc = await SRC.openPdf(f); pdfFileName = f.name;
    $('pdfInfo').classList.remove('hidden');
    $('pdfMeta').textContent = `${f.name} · 전체 ${pdfDoc.numPages}쪽`;
    $('pFrom').max = $('pTo').max = pdfDoc.numPages;
    if (!A.rawInfo || !A.rawInfo.from) { $('pFrom').value = 1; $('pTo').value = Math.min(pdfDoc.numPages, CFG.MAX_PDF_PAGES); }
    $('pdfLimit').textContent = `글자가 있는 PDF는 한 번에 최대 ${CFG.MAX_PDF_PAGES}쪽, 스캔한 PDF는 최대 ${CFG.MAX_SCAN_PAGES}쪽까지 불러올 수 있어요. 필요한 범위만 고르세요.`;
    $('srcMsg').textContent = '';
  } catch (e) { $('srcMsg').textContent = 'PDF를 열지 못했어요. 다른 파일을 골라 주세요.'; }
});

$('btnPdfLoad').onclick = async () => {
  if (!readSourceFields() || !pdfDoc) return;
  const from = Number($('pFrom').value), to = Number($('pTo').value);
  if (!(from >= 1 && to >= from && to <= pdfDoc.numPages)) { $('srcMsg').textContent = '쪽 범위를 다시 확인해 주세요.'; return; }
  $('btnPdfLoad').disabled = true;
  try {
    const scanned = await SRC.isScanned(pdfDoc, from, to);
    const limit = scanned ? CFG.MAX_SCAN_PAGES : CFG.MAX_PDF_PAGES;
    if (to - from + 1 > limit) { $('srcMsg').textContent = `${scanned ? '스캔한 PDF는' : '이 PDF는'} 한 번에 ${limit}쪽까지 불러올 수 있어요. 범위를 줄여 주세요.`; return; }
    progress(true, 0, to - from + 1, scanned ? '스캔한 PDF라 글자를 읽는 중이에요 (쪽마다 몇 초씩 걸려요)' : '글자를 뽑는 중...');
    const onP = (d, t) => progress(true, d, t, `${scanned ? '글자 읽는 중' : '글자 뽑는 중'} ${d}/${t}쪽`);
    const paras = scanned ? await SRC.ocrParas(pdfDoc, from, to, onP) : await SRC.pdfTextParas(pdfDoc, from, to, onP);
    progress(false);
    if (!paras.length) { $('srcMsg').textContent = '이 범위에서 글자를 찾지 못했어요. 다른 쪽이나 다른 자료를 골라 주세요.'; return; }
    loadedRaw(paras, { method: scanned ? 'ocr' : 'pdf', from, to, totalPages: to - from + 1, fileName: pdfFileName });
    if (scanned) toast('스캔한 PDF는 글자가 틀릴 수 있어요. [고치기]로 바로잡아 주세요.');
  } catch (e) { progress(false); $('srcMsg').textContent = '불러오는 중 문제가 생겼어요: ' + e.message; }
  finally { $('btnPdfLoad').disabled = false; }
};

$('txtFile').addEventListener('change', async () => {
  const f = $('txtFile').files[0]; if (!f || !readSourceFields()) return;
  const t = await SRC.readTextFile(f);
  if (t.length > CFG.MAX_RAW_CHARS) { $('srcMsg').textContent = `자료가 너무 길어요(${t.length.toLocaleString()}자). 최대 ${CFG.MAX_RAW_CHARS.toLocaleString()}자까지예요. 필요한 부분만 남긴 파일을 올려 주세요.`; return; }
  const paras = SRC.textToParas(t);
  if (!paras.length) { $('srcMsg').textContent = '파일에서 글을 찾지 못했어요.'; return; }
  loadedRaw(paras, { method: 'txt', fileName: f.name });
});

$('btnPasteLoad').onclick = () => {
  if (!readSourceFields()) return;
  const t = $('rawPaste').value;
  if (t.length > CFG.MAX_RAW_CHARS) { $('srcMsg').textContent = `자료가 너무 길어요(${t.length.toLocaleString()}자). 최대 ${CFG.MAX_RAW_CHARS.toLocaleString()}자까지예요. 필요한 부분만 남겨 주세요.`; return; }
  const paras = SRC.textToParas(t);
  if (!paras.length) { $('srcMsg').textContent = '붙여넣은 글이 없어요.'; return; }
  loadedRaw(paras, { method: 'paste', fileName: '' });
};

async function loadedRaw(paras, info) {
  const hash = SRC.fingerprint(paras);
  if (A.rawInfo && A.phase === 'select' && A.rawInfo.hash !== hash && (A.selIds.length || A.ops.length)) {
    const ok = await confirmBox('지난번과 다른 자료예요', '이 자료로 처음부터 다시 고를까요? 지난번에 고른 내용은 없어져요.', '새로 고르기');
    if (!ok) return;
    A.ops = []; A.selIds = [];
  } else if (!A.rawInfo || A.rawInfo.hash !== hash) { A.ops = []; A.selIds = []; }
  A.raw = { paras };
  A.rawInfo = { hash, count: paras.length, ...info };
  A.phase = 'select';
  const desc = info.method === 'paste' ? '붙여넣은 글' : info.method === 'txt' ? `텍스트 파일 ${info.fileName}` : `${info.method === 'ocr' ? '스캔 PDF' : 'PDF'} ${info.fileName} ${info.from}~${info.to}쪽`;
  log('시스템', `원자료 불러옴: ${desc} · 문단 ${paras.length}개 · 자료 종류 ${A.source.type}`);
  if (info.method === 'paste') log('시스템', `원자료 칸에 붙여넣음(${$('rawPaste').value.length.toLocaleString()}자)`);
  saveProgress();
  showSelect();
}

// =====================================================================
// 5. 핵심 고르기
// =====================================================================
let work = [], page = 0;
const PER_PAGE = 40;

function applyOps() {
  let w = A.raw.paras.map((p, i) => ({ id: String(i), page: p.page, text: p.text }));
  for (const op of A.ops) {
    const i = w.findIndex(x => x.id === op.id); if (i < 0) continue;
    if (op.t === 'merge' && i + 1 < w.length) { w[i] = { ...w[i], text: w[i].text + ' ' + w[i + 1].text }; w.splice(i + 1, 1); }
    if (op.t === 'edit') {
      const parts = op.text.split(/\n\s*\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
      w.splice(i, 1, ...parts.map((s, k) => ({ id: parts.length === 1 ? w[i].id : `${w[i].id}.${k}`, page: w[i].page, text: s })));
    }
  }
  work = w;
  const ids = new Set(work.map(x => x.id));
  A.selIds = A.selIds.filter(s => ids.has(s));
}
function selChars() {
  const sel = new Set(A.selIds);
  return work.reduce((a, x) => a + (sel.has(x.id) ? x.text.length : 0), 0) + (A.tableSummary || '').length;
}
function showSelect() {
  show('s-select');
  applyOps();
  $('tableSum').value = A.tableSummary || '';
  page = 0; renderSel();
}
function renderSel() {
  const sel = new Set(A.selIds);
  const view = $('onlySel').checked ? work.filter(x => sel.has(x.id)) : work;
  const pages = Math.max(1, Math.ceil(view.length / PER_PAGE));
  page = Math.min(page, pages - 1);
  $('pgInfo').textContent = ` ${page + 1} / ${pages} `;
  $('selList').replaceChildren(...view.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map(x => {
    const cb = el('input', { type: 'checkbox', checked: sel.has(x.id) });
    cb.onchange = () => { toggleSel(x.id, cb.checked); };
    const tools = el('div', { className: 'tools' }, [
      el('button', { textContent: '고치기', onclick: () => openEdit(x) }),
      el('button', { textContent: '다음과 합치기', onclick: () => mergeNext(x) }),
    ]);
    const body = el('div', {}, [el('span', { className: 'ptag', textContent: x.page ? `${x.page}쪽` : `${work.indexOf(x) + 1}` }), document.createTextNode(x.text), tools]);
    return el('li', { className: sel.has(x.id) ? 'on' : '' }, [cb, body]);
  }));
  updateCount();
}
function updateCount() {
  const c = selChars();
  $('selChars').textContent = c.toLocaleString();
  const over = c > CFG.MAX_SELECT_CHARS;
  $('selChars').parentElement.classList.toggle('over', over);
  $('selInfo').textContent = `문단 ${A.selIds.length}개 고름 · 전체 ${work.length}문단` + (over ? ' · 한도를 넘었어요. 덜 중요한 문단을 빼 주세요.' : '');
  $('btnSelDone').disabled = over || A.selIds.length === 0;
}
function toggleSel(id, on) {
  A.selIds = A.selIds.filter(s => s !== id);
  if (on) A.selIds.push(id);
  const order = new Map(work.map((x, i) => [x.id, i]));
  A.selIds.sort((a, b) => order.get(a) - order.get(b));
  renderSel(); saveProgress();
}
$('onlySel').onchange = () => { page = 0; renderSel(); };
$('pgPrev').onclick = () => { if (page > 0) { page--; renderSel(); } };
$('pgNext').onclick = () => { page++; renderSel(); };
$('tableSum').addEventListener('input', () => { A.tableSummary = $('tableSum').value; updateCount(); saveProgress(); });

let editing = null;
function openEdit(x) { editing = x; $('editText').value = x.text; $('editModal').classList.remove('hidden'); $('editText').focus(); }
$('btnEditCancel').onclick = () => { $('editModal').classList.add('hidden'); editing = null; };
$('btnEditSave').onclick = () => {
  if (!editing) return;
  const text = $('editText').value;
  const wasSel = A.selIds.includes(editing.id);
  A.ops.push({ t: 'edit', id: editing.id, text });
  applyOps();
  if (wasSel) {                                   // 나눈 문단은 모두 고른 상태로
    const parts = work.filter(w => w.id === editing.id || w.id.startsWith(editing.id + '.')).map(w => w.id);
    A.selIds = [...new Set([...A.selIds.filter(s => s !== editing.id), ...parts])];
  }
  log('시스템', `문단 고침(${editing.page ? editing.page + '쪽' : '붙여넣은 글'})`);
  $('editModal').classList.add('hidden'); editing = null;
  renderSel(); saveProgress();
};
function mergeNext(x) {
  const i = work.findIndex(w => w.id === x.id);
  if (i < 0 || i + 1 >= work.length) return;
  const nextId = work[i + 1].id, sel = A.selIds.includes(x.id) || A.selIds.includes(nextId);
  A.ops.push({ t: 'merge', id: x.id });
  A.selIds = A.selIds.filter(s => s !== nextId);
  if (sel && !A.selIds.includes(x.id)) A.selIds.push(x.id);
  applyOps(); renderSel(); saveProgress();
}
$('btnReSource').onclick = async () => {
  const ok = await confirmBox('원자료 다시 넣기', '지금까지 고른 내용이 없어지고 원자료를 새로 넣어요. 그래도 할까요?', '다시 넣기');
  if (!ok) return;
  A.raw = null; A.rawInfo = null; A.ops = []; A.selIds = []; A.tableSummary = ''; A.phase = 'source';
  log('시스템', '원자료를 다시 넣기로 함'); saveProgress(); showSource();
};

// 고른 부분 → 대화용 자료 (짧은 문단은 다음 문단에 붙여 20자 이상으로)
function compressPages(pages) {
  const u = [...new Set(pages.filter(Boolean))].sort((a, b) => a - b), out = [];
  for (let i = 0; i < u.length; i++) { let j = i; while (j + 1 < u.length && u[j + 1] === u[j] + 1) j++; out.push(i === j ? `${u[i]}` : `${u[i]}~${u[j]}`); i = j; }
  return out.join(', ');
}
function buildSelection() {
  const sel = new Set(A.selIds);
  const chosen = work.filter(x => sel.has(x.id));
  const paras = [];
  let carry = null;
  for (const x of chosen) {
    const t = carry ? carry.text + ' ' + x.text : x.text;
    const pg = carry ? carry.page : x.page;
    if (t.length < 20) { carry = { text: t, page: pg }; continue; }
    paras.push({ page: pg, text: t }); carry = null;
  }
  if (carry) { if (paras.length) paras[paras.length - 1].text += ' ' + carry.text; else paras.push(carry); }
  const ts = (A.tableSummary || '').trim();
  if (ts) paras.push({ page: null, text: '[표·그래프 요약] ' + ts });
  const idx = chosen.map(x => work.indexOf(x));
  let runs = 0; idx.forEach((v, i) => { if (i === 0 || v !== idx[i - 1] + 1) runs++; });
  const chars = selChars();
  const byPage = A.rawInfo.method === 'pdf' || A.rawInfo.method === 'ocr';
  const uniqPages = new Set(chosen.map(x => x.page)).size;
  return {
    paras, chars,
    rangeText: byPage ? `${compressPages(chosen.map(x => x.page))}쪽` : `${chosen.length}문단`,
    ctx: {
      range: byPage ? `전체 ${A.rawInfo.totalPages}쪽 중 ${uniqPages}쪽` : `전체 ${work.length}문단 중 ${chosen.length}문단`,
      full: chars >= CFG.MAX_SELECT_CHARS * 0.9, small: chars < Math.max(1500, CFG.MAX_SELECT_CHARS * 0.1),
      scattered: runs >= 3, selCount: chosen.length, sourceType: A.source.type, tableSummary: ts.length >= 10,
      removedSome: chosen.length < work.length,
    },
  };
}
function selectionMaterial() {
  const s = A.selection;
  return { material: s.paras.map(p => p.text).join('\n\n'), ctx: s.ctx };
}

$('btnSelDone').onclick = async () => {
  $('btnSelDone').disabled = true; $('selMsg').textContent = '고른 자료를 읽는 중...';
  try {
    await aiReady;
    const s = buildSelection();
    const pr = await engine.prepare(A.topic, s.paras.map(p => p.text).join('\n\n'), null, s.ctx);
    if (pr.error) { $('selMsg').textContent = pr.error; return; }
    if (pr.lowRelevance) {
      const keep = await confirmBox('주제와 관련이 적어 보여요', '고른 부분이 탐구 주제와 관련이 적어 보여요. 다시 골라 볼까요?', '이대로 진행', '다시 고르기');
      log('시스템', `관련 적은 자료 알림을 받음(유사도 ${pr.relevance.toFixed(2)}) → ${keep ? '이대로 진행' : '다시 고르기'}`);
      if (!keep) { $('selMsg').textContent = ''; return; }
    }
    prep = pr;
    A.selection = s;
    log('시스템', `자료 고르기 완료: ${s.rangeText} · 문단 ${A.selIds.length}개 · ${s.chars.toLocaleString()}자${s.ctx.tableSummary ? ' · 표 요약 포함' : ''}`);
    A.raw = null;                                  // 원자료는 더 이상 보관하지 않음
    A.phase = 'chat';
    saveProgress(true);
    startChat();
  } finally { $('selMsg').textContent = ''; updateCount(); }
};

// =====================================================================
// 6. 대화
// =====================================================================
async function startChat() {
  show('s-chat');
  $('loadStatus').textContent = '준비 완료' + (ONLINE ? '' : ' · 시험 모드');
  const pages = A.selection.paras.map(p => p.page);
  $('paraList').replaceChildren(...prep.paras.map((p, i) => el('li', { id: 'paraList-' + (i + 1) }, [
    pages[i] ? el('span', { className: 'ptag', textContent: `${pages[i]}쪽 ` }) : '', document.createTextNode(p)])));
  $('hGuides').replaceChildren(...(prep.guides.length ? prep.guides.map(g => g.text) : ['따로 안내할 문단을 찾지 못했어요.']).map(t => el('li', { textContent: t })));
  $('chatLog').replaceChildren();
  for (const m of A.log) if (m.who !== '시스템' || m.meta === 'show') bubble(m.who, m.text);
  const q = engine.state.finished ? null : await engine.firstQuestion();
  const lastAI = [...A.log].reverse().find(m => m.who === 'AI');
  if (q && (!lastAI || lastAI.text !== q.text)) askQuestion(q, null);
  else if (q) updateHelp(q, null);
  if (engine.state.finished) $('answer').disabled = true;
  saveProgress();
  $('answer').focus();
}
function bubble(who, text) {
  const cls = who === 'AI' ? 'ai' : who === '학생' ? 'me' : 'sys';
  const d = el('div', { className: 'bubble ' + cls });
  if (cls !== 'sys') d.append(el('span', { className: 'meta', textContent: who === 'AI' ? 'AI' : '나' }));
  d.append(document.createTextNode(text));
  $('chatLog').append(d); $('chatLog').scrollTop = $('chatLog').scrollHeight;
}
function askQuestion(q, lastState) { log('AI', q.text, `${q.stage}·${q.state}·질문${q.id}`); bubble('AI', q.text); updateHelp(q, lastState); }
function updateHelp(q, lastState) {
  const h = engine.help(q, lastState);
  const names = ['자료 고르기', ...STAGES];
  $('stageBar').replaceChildren(...names.map((s, i) => el('span', { textContent: `${i}. ${s}`, className: i < h.stageNo ? 'done' : i === h.stageNo ? 'now' : '' })));
  $('hStage').textContent = h.stageNo === 0 ? "0단계 '자료 고르기': 고른 이유를 생각해 보는 단계" : `${h.stageNo}단계 '${h.stage}' (전체 6단계)`;
  $('hIntent').textContent = h.intent || '자료를 바탕으로 생각을 넓히는 질문이야.';
  $('hPara').textContent = `${h.para}문단 보기`; $('hPara').onclick = () => highlight(h.para);
  $('hMethodBox').classList.toggle('hidden', !h.method); $('hMethod').textContent = h.method || '';
  $('hTips').replaceChildren(...h.tips.map(t => el('li', { textContent: t })));
  $('hState').textContent = h.stateTip;
  $('hCritBox').classList.toggle('hidden', !h.criteria.length);
  $('hCrit').replaceChildren(...h.criteria.map((c, i) => el('li', { textContent: c, className: i === h.crit ? 'rel' : '', title: i === h.crit ? '이 질문과 가장 관련 있는 평가 기준' : '' })));
  highlight(h.para, false);
}
function highlight(n, scroll = true) {
  document.querySelectorAll('#paraList li').forEach(li => li.classList.remove('hl'));
  const li = $('paraList-' + n);
  if (li) { li.classList.add('hl'); if (scroll) li.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}
$('btnWing').onclick = () => {
  const closed = $('wingBody').classList.toggle('hidden');
  document.querySelector('.chatgrid').classList.toggle('wingclosed', closed);
  $('btnWing').textContent = closed ? '도움말 펼치기' : '도움말 접기';
};

let busy = false;
$('btnSend').onclick = sendAnswer;
$('answer').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) sendAnswer(); });
async function sendAnswer() {
  const text = $('answer').value.trim();
  if (!text || busy || A.submitted || !monitoring) return;
  busy = true; $('btnSend').disabled = true;
  try {
    log('학생', text); bubble('학생', text); $('answer').value = '';
    const r = await engine.answer(text);
    A.log[A.log.length - 1].meta = `판정: ${r.state}`;
    if (r.para) highlight(r.para, false);
    if (r.finished) {
      const m = '여섯 단계를 모두 마쳤어. 수고했어! 위의 [제출하기]를 눌러 제출해 줘.';
      log('AI', m, '마침'); bubble('AI', m); $('answer').disabled = true;
    } else {
      if (r.stageChanged) { const m = `이제 '${r.next.stage}' 단계로 넘어갈게.`; log('시스템', m, 'show'); bubble('시스템', m); }
      askQuestion(r.next, r.state);
    }
    saveProgress();
  } finally { busy = false; $('btnSend').disabled = false; if (!$('answer').disabled) $('answer').focus(); }
}

// =====================================================================
// 7. 차시 시간과 차시 마치기
// =====================================================================
const remaining = () => CFG.PERIOD_MIN * 60000 - (Date.now() - A.periodStart);
function startTimer() {
  clearInterval(timerId);
  const tick = () => {
    if (!A || !monitoring) return;
    const ms = Math.max(0, remaining()), m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60;
    $('timer').textContent = `남은 시간 ${m}:${String(s).padStart(2, '0')}`;
    $('timer').classList.toggle('low', ms < 5 * 60000);
    if (ms <= 0) {
      if (A.period >= CFG.PERIODS) submit('마지막 차시 시간 종료');
      else lockPeriod('시간 종료');
    }
  };
  tick(); timerId = setInterval(tick, 1000);
}
$('btnEndToday').onclick = async () => {
  if (!monitoring) return;
  if (A.period >= CFG.PERIODS) {
    if (await confirmBox('마지막 차시예요', '오늘이 마지막 차시라서, 마치면 바로 제출돼요. 제출할까요?', '제출하기')) submit('마지막 차시에 학생이 마침');
  } else if (await confirmBox(`${A.period}차시를 마칠까요?`, '지금까지 한 내용은 저장되고, 다음 차시에 새 차시 코드로 이어서 할 수 있어요.', '오늘은 여기까지')) lockPeriod('학생이 마침');
};
function lockPeriod(reason) {
  monitoring = false; clearInterval(timerId);
  A.periodLocked = true;
  closePeriod(reason);
  log('시스템', `${A.period}차시 마침: ${reason}`);
  saveProgress(true);
  exitFullscreen();
  showLocked(`${A.period}차시를 마쳤어요 (${reason}). 이번 차시 화면 이탈 ${A.periodWarnings}회, 지금까지 모두 ${A.totalWarnings}회.`);
}
function showLocked(msg) {
  monitoring = false; clearInterval(timerId);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  document.body.classList.remove('locked');
  ['timer', 'btnEndToday'].forEach(x => $(x).classList.add('hidden'));
  $('lockMsg').textContent = msg;
  show('s-locked');
}
$('btnReopen').onclick = async () => {
  const code = $('tcode2').value.trim(); if (!code) return;
  enterFullscreen();
  $('reopenMsg').textContent = '확인 중...';
  try {
    if (ONLINE) { const r = await api('rescue', { id: A.id, code }); if (!r.ok) { $('reopenMsg').textContent = r.error; exitFullscreen(); return; } }
    else if (code !== CFG.TEST_TEACHER_CODE) { $('reopenMsg').textContent = '코드가 맞지 않아요.'; exitFullscreen(); return; }
    A.rescues++; A.periodLocked = false; A.periodWarnings = 0;
    const r = A.periods[A.periods.length - 1]; if (r) { r.end = null; r.endReason = null; }
    guaranteeTime();
    log('시스템', `선생님이 ${A.period}차시를 다시 열어 줌`, 'show');
    $('reopenMsg').textContent = ''; $('tcode2').value = '';
    begin();
  } catch (e) { $('reopenMsg').textContent = '서버에 연결하지 못했어요.'; }
};

// =====================================================================
// 8. 복사·붙여넣기 막기 (원자료 붙여넣기 칸만 예외)
// =====================================================================
const pasteAllowed = t => t && t.id === 'rawPaste' && A && A.phase === 'source';
let toastTimer = null;
function toast(m) { $('toast').textContent = m; $('toast').classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 2200); }
function blockedTry(kind) { if (A && monitoring) { A.blocked[kind]++; log('시스템', `${kind === 'copy' ? '복사' : '붙여넣기'} 시도가 막힘`); saveLocal(); } }
['copy', 'cut'].forEach(ev => document.addEventListener(ev, e => {
  if (!A) return;
  e.preventDefault(); toast('복사는 할 수 없어요.'); blockedTry('copy');
}));
document.addEventListener('paste', e => {
  if (!A || pasteAllowed(e.target)) return;
  e.preventDefault(); toast('붙여넣기는 할 수 없어요. (원자료 붙여넣기 칸에서만 가능)'); blockedTry('paste');
});
document.addEventListener('beforeinput', e => {
  if (A && ['insertFromPaste', 'insertFromPasteAsQuotation', 'insertFromDrop', 'insertFromYank'].includes(e.inputType) && !pasteAllowed(e.target)) {
    e.preventDefault(); toast('붙여넣기는 할 수 없어요.'); blockedTry('paste');
  }
});
['drop', 'dragstart'].forEach(ev => document.addEventListener(ev, e => { if (A && !pasteAllowed(e.target) && !(e.target.type === 'file')) e.preventDefault(); }));
document.addEventListener('contextmenu', e => { if (A && !pasteAllowed(e.target)) e.preventDefault(); });
document.addEventListener('keydown', e => {
  if (!A) return;
  const k = (e.key || '').toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (pasteAllowed(e.target) && mod && ['v', 'a'].includes(k)) return;
  if ((mod && ['c', 'x', 'v', 'a', 'p', 's', 'u'].includes(k)) || k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(k))) {
    if (mod && k === 'a' && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    e.preventDefault();
    if (['c', 'x'].includes(k)) { toast('복사는 할 수 없어요.'); blockedTry('copy'); }
    if (k === 'v') { toast('붙여넣기는 할 수 없어요.'); blockedTry('paste'); }
  }
});

// =====================================================================
// 9. 화면 이탈 감시 (차시마다 새로 셈, 누적도 기록)
// =====================================================================
let lastLeave = 0;
function onLeave(kind) {
  if (!monitoring || !A || A.submitted || pickingFile) return;
  const t = Date.now();
  if (t - lastLeave < 2000) return;
  lastLeave = t;
  A.periodWarnings++; A.totalWarnings++;
  const r = A.periods[A.periods.length - 1]; if (r) r.warnings = (r.warnings || 0) + 1;   // 구제로 초기화돼도 차시별 기록은 그대로
  const m = `화면 이탈 감지: ${kind} (${A.period}차시 ${A.periodWarnings}회 · 누적 ${A.totalWarnings}회)`;
  log('시스템', m, 'show');
  if (!$('s-chat').classList.contains('hidden')) bubble('시스템', m);
  if (A.periodWarnings >= CFG.LEAVES_TO_SUBMIT) { submit(`${A.period}차시 화면 이탈 ${A.periodWarnings}회`); return; }
  saveProgress();
  $('warnTitle').textContent = '화면을 벗어났어요';
  $('warnText').textContent = `${kind}이(가) 감지되었어요. (이번 차시 ${A.periodWarnings}회) 이번 차시에 ${CFG.LEAVES_TO_SUBMIT - A.periodWarnings}번 더 벗어나면 자동으로 제출돼요.`;
  $('warnModal').classList.remove('hidden');
  $('btnBack').onclick = async () => { $('warnModal').classList.add('hidden'); await enterFullscreen(); };
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) onLeave('탭 전환 또는 창 최소화');
  else if (A && A.submitted && !A.sent) sendSubmission();
});
window.addEventListener('blur', () => onLeave('다른 창 선택'));
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) onLeave('전체 화면 해제'); });
window.addEventListener('pagehide', () => {
  onLeave('페이지 닫기 또는 새로고침');
  if (A) { if (engine && engine.state && A.phase === 'chat') A.engine = engine.state; saveLocal(); flushSave(); trySendOnExit(); }
});

async function enterFullscreen() { try { if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen(); } catch (e) {} }
function exitFullscreen() { const m = monitoring; monitoring = false; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); setTimeout(() => { monitoring = m && !A?.submitted && !A?.periodLocked ? m : false; }, 300); }

// =====================================================================
// 10. 제출
// =====================================================================
$('btnSubmitAll').onclick = async () => { if (await confirmBox('제출할까요?', '제출하면 다시 들어올 수 없어요.', '제출하기')) submit('학생 제출'); };
function transcript() {
  return A.log.map(m => `[${hhmmss(new Date(m.t))}] ${m.who}${m.meta && m.meta !== 'show' ? ' (' + m.meta + ')' : ''}: ${m.text}`).join('\n');
}
function payload() {
  const st = engine && engine.state;
  const src = A.source || {};
  return {
    id: A.id, name: A.name, submitId: A.submitId, reason: A.submitReason,
    periodsUsed: A.periods.length, totalWarnings: A.totalWarnings,
    periodWarningsText: A.periods.map(p => `${p.period}차시 ${p.warnings}회`).join(', '),
    rescues: A.rescues,
    stage: !st || A.phase !== 'chat' ? (A.phase === 'select' ? '자료 고르기 중' : '원자료 넣기 중') : st.finished ? '6단계 모두 마침' : st.phase === 'reason' ? '0단계(자료 고르기)' : `${st.stageIdx + 1}단계(${STAGES[st.stageIdx]})`,
    questions: A.log.filter(m => m.who === 'AI').length, answers: A.log.filter(m => m.who === '학생').length,
    blockedCopy: A.blocked.copy, blockedPaste: A.blocked.paste,
    topic: A.topic, sourceType: src.type, source: [src.title, src.author, src.year].filter(Boolean).join(' / '),
    selectedRange: A.selection ? A.selection.rangeText : '',
    material: A.selection ? A.selection.paras.map(p => (p.page ? `(${p.page}쪽) ` : '') + p.text).join('\n\n') : '',
    transcript: transcript(), progress: serverJSON(),
  };
}
function submit(reason) {
  if (!A || A.submitted) return;
  monitoring = false; clearInterval(timerId);
  closePeriod(reason);
  A.submitted = true; A.submitReason = reason;
  A.submitId = A.submitId || `${A.id}-${Date.now()}`;
  if (engine && engine.state && A.phase === 'chat') A.engine = engine.state;
  log('시스템', `제출: ${reason} · 사용한 차시 ${A.periods.length}개 · 누적 이탈 ${A.totalWarnings}회`);
  saveLocal();
  ['warnModal', 'confirmModal', 'editModal'].forEach(x => $(x).classList.add('hidden'));
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  showDone();
}
function showDone() {
  document.body.classList.remove('locked');
  ['timer', 'btnEndToday'].forEach(x => $(x).classList.add('hidden'));
  $('who').textContent = `${A.id} ${A.name}`;
  $('doneMsg').textContent = `${A.id} ${A.name} · 제출 사유: ${A.submitReason} · 누적 화면 이탈 ${A.totalWarnings}회`;
  show('s-done');
  if (!document.hidden) sendSubmission(); else trySendOnExit();
}
async function sendSubmission() {
  if (A.sent) return;
  $('doneNet').textContent = '제출물을 보내는 중...'; $('btnRetrySend').classList.add('hidden');
  try {
    if (ONLINE) { const r = await api('submit', payload()); if (!r.ok) throw new Error(r.error || '실패'); $('doneNet').textContent = '선생님께 제출이 완료되었어요.'; }
    else {
      const a = el('a', { href: URL.createObjectURL(new Blob([transcript()], { type: 'text/plain;charset=utf-8' })), download: `${A.id}_${A.name}_대화기록.txt` });
      a.click(); $('doneNet').textContent = '시험 모드: 대화 기록 파일을 내려받았어요.';
    }
    A.sent = true; saveLocal();
  } catch (e) {
    $('doneNet').textContent = '제출물을 보내지 못했어요. [다시 보내기]를 누르거나 선생님께 알려 주세요.';
    $('btnRetrySend').classList.remove('hidden');
  }
}
$('btnRetrySend').onclick = sendSubmission;
function trySendOnExit() {
  if (!ONLINE || !A || !A.submitted || A.sent) return;
  const body = JSON.stringify({ action: 'submit', ...payload() });
  if (new Blob([body]).size < 60000) { try { fetch(CONFIG.APPS_SCRIPT_URL, { method: 'POST', body, keepalive: true }); } catch (e) {} }
}

// =====================================================================
// 11. 재응시 차단과 구제
// =====================================================================
function showBlocked() { exitFullscreen(); $('who').textContent = `${A.id} ${A.name}`; show('s-blocked'); }
$('btnRescue').onclick = async () => {
  const code = $('tcode').value.trim(); if (!code) return;
  enterFullscreen();
  $('rescueMsg').textContent = '확인 중...';
  try {
    let progress = null;
    if (ONLINE) { const r = await api('rescue', { id: A.id, code }); if (!r.ok) { $('rescueMsg').textContent = r.error; exitFullscreen(); return; } progress = JSON.parse(r.progress || 'null'); }
    else { if (code !== CFG.TEST_TEACHER_CODE) { $('rescueMsg').textContent = '코드가 맞지 않아요.'; exitFullscreen(); return; } progress = loadLocal(A.id); }
    $('rescueMsg').textContent = ''; $('tcode').value = '';
    await resume(progress, A.id, A.name, '교사 코드');
  } catch (e) { $('rescueMsg').textContent = '서버에 연결하지 못했어요.'; }
};

// =====================================================================
// 12. 알림 창 도우미
// =====================================================================
function confirmBox(title, text, okLabel = '확인', cancelLabel = '취소') {
  return new Promise(res => {
    $('confirmTitle').textContent = title; $('confirmText').textContent = text;
    $('btnConfirm').textContent = okLabel; $('btnCancel').textContent = cancelLabel;
    $('confirmModal').classList.remove('hidden');
    $('btnConfirm').onclick = () => { $('confirmModal').classList.add('hidden'); res(true); };
    $('btnCancel').onclick = () => { $('confirmModal').classList.add('hidden'); res(false); };
  });
}
function notice(title, text) {
  return new Promise(res => {
    $('warnTitle').textContent = title; $('warnText').textContent = text;
    $('warnModal').classList.remove('hidden');
    $('btnBack').onclick = async () => { $('warnModal').classList.add('hidden'); await enterFullscreen(); res(); };
  });
}
