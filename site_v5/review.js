// 생기부(세특) 점검 화면: 왼쪽 결과지, 오른쪽 세특 문장. 같은 색·연결선으로 근거를 보여 주고, 고친 내용은 시트에 저장
import CONFIG from './config.js';
import { api, ONLINE } from './settings.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
const bytes = t => [...String(t || '')].reduce((a, c) => a + (c.codePointAt(0) < 128 ? 1 : 3), 0);
const PALETTE = ['#f6c445', '#5fb6e8', '#7ccf8a', '#f28c8c', '#b39ddb', '#f7a76c', '#6fd3c7', '#e48fc4', '#a3c45a', '#8fa8e8'];

const T = JSON.parse(sessionStorage.getItem('teacher') || 'null');
if (!T) location.href = 'index.html';
$('rvMode').textContent = ONLINE ? '구글 시트 연결' : '시험 모드(예시 자료)';
$('rvLogout').onclick = () => { sessionStorage.removeItem('teacher'); location.href = 'index.html'; };

let students = [], cur = null, sents = [], colorOf = new Map(), active = null, editing = -1, dirty = false;
let sample = null;
const toast = m => { $('toast').textContent = m; $('toast').classList.remove('hidden'); setTimeout(() => $('toast').classList.add('hidden'), 2200); };

// ----- 서버 / 시험 모드 -----
async function call(action, data = {}) {
  if (ONLINE) return api(action, { ...data, teacher: T });
  sample ||= await (await fetch('review-sample.json')).json();
  const saved = JSON.parse(localStorage.getItem('review-sample-saved') || '{}');
  if (action === 'tlist') return { ok: true, students: sample.students.map(s => ({ ...s, hasFinal: !!saved[s.id], confirmed: saved[s.id]?.confirm || false })) };
  if (action === 'tget') {
    const d = structuredClone(sample.detail[data.id]);
    if (saved[data.id]) { d.row['확정 세특'] = saved[data.id].text; d.row['선생님 확정'] = saved[data.id].confirm ? 'TRUE' : 'FALSE'; d.sentences = saved[data.id].sentences; }
    return { ok: true, ...d };
  }
  if (action === 'tsave') { saved[data.id] = { text: data.text, sentences: data.sentences, confirm: data.confirm }; localStorage.setItem('review-sample-saved', JSON.stringify(saved)); return { ok: true }; }
}

// ----- 학생 목록 -----
async function loadList() {
  const r = await call('tlist');
  if (!r.ok) { $('rvStatus').textContent = r.error || '불러오지 못했어요'; return; }
  students = r.students;
  $('rvStatus').textContent = `학생 ${students.length}명 · 세특 초안 ${students.filter(s => s.hasDraft).length}명 · 확정 ${students.filter(s => s.confirmed).length}명`;
  renderList();
}
function renderList() {
  const q = $('rvSearch').value.trim();
  $('rvStudents').replaceChildren(...students.filter(s => !q || s.id.includes(q)).map(s => el('li', {
    className: (cur && cur.id === s.id ? 'on ' : '') + (s.confirmed ? 'done' : ''),
    onclick: () => openStudent(s.id),
  }, [el('b', { textContent: s.id }), el('span', { className: 'small', textContent: ` ${s.score ? s.score + '점' : ''} ${s.confirmed ? '· 확정' : s.hasFinal ? '· 수정함' : s.hasDraft ? '· 초안' : '· 세특 없음'}` })])));
}
$('rvSearch').oninput = renderList;

// ----- 학생 한 명 열기 -----
async function openStudent(id) {
  if (dirty && !confirm('저장하지 않은 수정이 있어요. 버리고 다른 학생을 열까요?')) return;
  $('rvStatus').textContent = `${id} 불러오는 중...`;
  const r = await call('tget', { id });
  if (!r.ok) { $('rvStatus').textContent = r.error; return; }
  cur = r; cur.id = id; dirty = false; editing = -1; active = null;
  const row = r.row || {};
  // 저장된 세특 근거가 있으면 그것을, 없으면 초안을 문장으로 나눠 씀(근거 없음)
  sents = r.sentences.length ? r.sentences.map(s => ({ ...s, src: [...s.src] }))
    : splitSentences(row['확정 세특'] || row['세특 초안'] || '').map((t, i) => ({ n: i + 1, text: t, src: [], quote: '', mark: '' }));
  $('rvEmpty').classList.add('hidden'); $('rvBody').classList.remove('hidden');
  $('rvId').textContent = id;
  $('rvScore').textContent = row['총점'] ? `총점 ${row['총점']}점 · ${row['인정 개수 요약'] || ''} · 자료 단: ${row['세특 자료 단'] || '-'}` : '채점 결과 없음';
  $('rvCheck').textContent = row['세특 확인할 것'] ? '확인할 것: ' + row['세특 확인할 것'] : '';
  $('rvWhich').textContent = row['확정 세특'] ? '(선생님이 고친 글)' : row['세특 초안'] ? '(AI 초안)' : '';
  $('rvSource').textContent = `(${r.source})`;
  $('rvConfirm').checked = row['선생님 확정'] === 'TRUE';
  $('rvEvid').replaceChildren(el('tr', {}, ['평가 영역', '요소', '판정', '근거 문장'].map(h => el('th', { textContent: h }))),
    ...r.evidence.map(e => el('tr', { className: e['판정'] === '인정' ? '' : 'warnrow' }, [e['평가 영역'], e['요소'], e['판정'], e['근거 문장(학생 글 그대로)']].map(t => el('td', { textContent: t || '' })))));
  assignColors();
  render();
  renderList();
  $('rvStatus').textContent = `${id} · 결과지 ${r.segs.length}칸 · 세특 ${sents.length}문장`;
}
function splitSentences(t) { return String(t).split(/(?<=[.?!다함음임됨봄냄줌짐룸][.]?)\s+(?=\S)/).map(s => s.trim()).filter(Boolean); }

function assignColors() {
  colorOf = new Map();
  let k = 0;
  for (const s of sents) for (const id of s.src) if (!colorOf.has(id)) colorOf.set(id, PALETTE[k++ % PALETTE.length]);
}

// ----- 그리기 -----
function render() {
  const used = new Map();                     // 조각 → 그 조각을 쓴 문장 번호들
  sents.forEach((s, i) => s.src.forEach(id => { (used.get(id) || used.set(id, []).get(id)).push(i + 1); }));
  $('rvSegs').replaceChildren(...cur.segs.map(g => {
    const c = colorOf.get(g.id);
    const box = el('div', { className: 'seg' + (c ? ' linked' : '') + (editing >= 0 ? ' pickable' : ''), id: 'seg-' + g.id, title: editing >= 0 ? '누르면 고치는 문장의 근거로 넣거나 뺍니다' : '' }, [
      el('div', { className: 'seghead' }, [
        el('span', { className: 'segid', textContent: g.id, style: c ? `background:${c}` : '' }),
        el('span', { className: 'seglabel', textContent: g.label || '' }),
        used.get(g.id) ? el('span', { className: 'segused small', textContent: `→ 문장 ${used.get(g.id).join(', ')}` }) : null,
      ]),
      el('div', { className: 'segtext', textContent: g.text }),
    ]);
    if (c) box.style.borderLeftColor = c;
    box.onclick = () => {
      if (editing >= 0) { toggleSrc(editing, g.id); return; }
      const idx = sents.findIndex(s => s.src.includes(g.id));
      if (idx >= 0) setActive(idx, true);
    };
    box.onmouseenter = () => { if (editing < 0) highlightSeg(g.id); };
    box.onmouseleave = () => { if (editing < 0) setActive(active, false); };
    return box;
  }));
  $('rvSents').replaceChildren(...sents.map((s, i) => {
    const colors = s.src.map(id => colorOf.get(id)).filter(Boolean);
    const card = el('div', { className: 'sent' + (colors.length ? '' : ' nolink') + (i === editing ? ' editing' : ''), id: 'sent-' + i });
    card.style.borderLeftColor = colors[0] || '#cbd2d9';
    const dots = el('span', { className: 'dots' }, colors.map(c => el('i', { style: `background:${c}` })));
    const head = el('div', { className: 'senthead' }, [
      el('span', { className: 'sentno', textContent: i + 1 }), dots,
      el('span', { className: 'small', textContent: s.src.length ? `근거: ${s.src.join(', ')}` : '근거 없음' }),
      s.mark ? el('span', { className: 'mark', textContent: s.mark }) : null,
      el('span', { className: 'spacer' }),
      el('button', { className: 'linkbtn', textContent: i === editing ? '완료' : '고치기', onclick: e => { e.stopPropagation(); i === editing ? endEdit() : startEdit(i); } }),
      el('button', { className: 'linkbtn', textContent: '삭제', onclick: e => { e.stopPropagation(); if (confirm(`${i + 1}번 문장을 지울까요?`)) { sents.splice(i, 1); editing = -1; changed(); } } }),
    ]);
    let body;
    if (i === editing) {
      body = el('textarea', { className: 'senttext', value: s.text, rows: 3 });
      body.oninput = () => { s.text = body.value; updateTotals(); dirty = true; };
      body.onclick = e => e.stopPropagation();
    } else body = el('div', { className: 'senttext', textContent: s.text });
    const quote = s.quote ? el('div', { className: 'quote small', textContent: `근거 구절: "${s.quote}"` }) : null;
    card.append(head, body, ...(quote ? [quote] : []), ...(i === editing ? [el('div', { className: 'small hintline', textContent: '왼쪽 결과지 칸을 누르면 이 문장의 근거로 넣거나 뺄 수 있어요.' })] : []));
    card.onclick = () => { if (editing < 0) setActive(i === active ? null : i, true); };
    card.onmouseenter = () => { if (editing < 0) setActive(i, false, true); };
    card.onmouseleave = () => { if (editing < 0) setActive(active, false); };
    return card;
  }));
  updateTotals();
  requestAnimationFrame(drawLines);
}
function updateTotals() {
  const text = sents.map(s => s.text.trim()).filter(Boolean).join(' ');
  const b = bytes(text);
  $('rvBytes').textContent = b.toLocaleString();
  $('rvBytes').parentElement.classList.toggle('over', b > 1500);
  $('rvFull').textContent = text;
}

// ----- 강조와 연결선 -----
let hoverIdx = null;
function setActive(i, sticky, hover = false) {
  if (sticky) active = i;
  hoverIdx = hover ? i : null;
  const show = hover ? i : active;
  document.querySelectorAll('.sent').forEach((e, k) => e.classList.toggle('on', k === show));
  const ids = show !== null && show !== undefined && sents[show] ? sents[show].src : [];
  document.querySelectorAll('.seg').forEach(e => e.classList.toggle('on', ids.includes(e.id.slice(4))));
  if (sticky && ids.length) { const first = $('seg-' + ids[0]); first && first.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  drawLines();
}
function highlightSeg(id) {
  document.querySelectorAll('.seg').forEach(e => e.classList.toggle('on', e.id === 'seg-' + id));
  document.querySelectorAll('.sent').forEach((e, k) => e.classList.toggle('on', sents[k].src.includes(id)));
  drawLines(id);
}
function drawLines(segFocus = null) {
  const svg = $('rvLines'), grid = $('rvGrid');
  if (!cur) return;
  const gr = grid.getBoundingClientRect();
  svg.setAttribute('width', gr.width); svg.setAttribute('height', gr.height);
  const L = $('rvLeft').getBoundingClientRect(), R = $('rvRight').getBoundingClientRect();
  const focus = hoverIdx ?? active;
  const paths = [];
  sents.forEach((s, i) => s.src.forEach(id => {
    const se = $('seg-' + id), st = $('sent-' + i);
    if (!se || !st) return;
    const a = se.getBoundingClientRect(), b = st.getBoundingClientRect();
    const y1 = Math.min(Math.max(a.top + a.height / 2, L.top + 40), L.bottom - 8), y2 = Math.min(Math.max(b.top + Math.min(b.height / 2, 24), R.top + 40), R.bottom - 8);
    const x1 = L.right - gr.left - 4, x2 = R.left - gr.left + 4;
    const on = segFocus ? id === segFocus : focus === i;
    const dim = (segFocus || focus !== null && focus !== undefined) && !on;
    const mx = (x1 + x2) / 2;
    paths.push(`<path d="M${x1} ${y1 - gr.top} C${mx} ${y1 - gr.top} ${mx} ${y2 - gr.top} ${x2} ${y2 - gr.top}" stroke="${colorOf.get(id)}" stroke-width="${on ? 3.5 : 1.5}" fill="none" opacity="${dim ? 0.15 : on ? 1 : 0.55}"/>`);
  }));
  svg.innerHTML = paths.join('');
}
['scroll', 'resize'].forEach(ev => window.addEventListener(ev, () => drawLines(), true));

// ----- 고치기 -----
function startEdit(i) { editing = i; active = i; render(); const ta = document.querySelector('.sent.editing textarea'); ta && ta.focus(); }
function endEdit() { editing = -1; changed(); }
function toggleSrc(i, id) {
  const s = sents[i];
  s.src = s.src.includes(id) ? s.src.filter(x => x !== id) : [...s.src, id];
  const g = cur.segs.find(x => x.id === id);
  if (!s.quote && g) s.quote = '';
  assignColors(); dirty = true; render();
}
function changed() { dirty = true; assignColors(); render(); }
$('rvAdd').onclick = () => { sents.push({ n: sents.length + 1, text: '', src: [], quote: '', mark: '' }); startEdit(sents.length - 1); dirty = true; };
$('rvRevert').onclick = () => {
  const d = cur.row && cur.row['세특 초안'];
  if (!d) { toast('되돌릴 초안이 없어요.'); return; }
  if (!confirm('AI 초안으로 되돌릴까요? 지금 화면의 수정은 없어져요. (저장해야 시트에 반영돼요)')) return;
  sents = splitSentences(d).map((t, i) => ({ n: i + 1, text: t, src: [], quote: '', mark: '' }));
  editing = -1; changed();
};
$('rvSave').onclick = async () => {
  const clean = sents.filter(s => s.text.trim());
  const text = clean.map(s => s.text.trim()).join(' ');
  if (bytes(text) > 1500 && !confirm('1500바이트를 넘었어요. 그래도 저장할까요?')) return;
  $('rvSave').disabled = true; $('rvMsg').textContent = '저장 중...';
  try {
    const r = await call('tsave', { id: cur.id, text, confirm: $('rvConfirm').checked, sentences: clean.map(s => ({ text: s.text.trim(), src: s.src, quote: s.quote, mark: s.mark })) });
    if (!r.ok) throw new Error(r.error);
    dirty = false; editing = -1;
    $('rvMsg').textContent = '';
    toast(ONLINE ? '시트의 "확정 세특"과 "세특 근거"에 저장했어요.' : '시험 모드: 이 브라우저에 저장했어요.');
    const s = students.find(x => x.id === cur.id); if (s) { s.hasFinal = true; s.confirmed = $('rvConfirm').checked; }
    cur.row = { ...(cur.row || {}), '확정 세특': text };
    $('rvWhich').textContent = '(선생님이 고친 글)';
    render(); renderList();
  } catch (e) { $('rvMsg').textContent = '저장하지 못했어요: ' + e.message; }
  finally { $('rvSave').disabled = false; }
};
window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

loadList().catch(e => { $('rvStatus').textContent = '불러오지 못했어요: ' + e.message; });
