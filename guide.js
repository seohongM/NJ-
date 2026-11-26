import { loadSettings } from './settings.js';
import { SOURCE_TYPES, recommendTypes } from './sources-data.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

(async () => {
  let s;
  try { s = await loadSettings(); $('gLoad').remove(); }
  catch (e) { $('gLoad').textContent = '설정을 불러오지 못했어요. 기본 안내를 보여 줄게요.'; s = await import('./config.js').then(m => ({ cfg: m.default, materials: m.default.TEST_MATERIALS })); }
  const { cfg, materials } = s;
  document.title = cfg.TITLE + ' 안내';
  $('gTitle').textContent = cfg.TITLE + ' 안내';
  $('gTask').replaceChildren(...(materials.task.length ? materials.task : ['(선생님이 문항을 아직 올리지 않았어요)']).map(t => el('p', { textContent: t, className: 'taskbox' })));
  $('gDirection').replaceChildren(...materials.direction.map(t => el('p', { textContent: t })));
  $('gCriteria').replaceChildren(...materials.criteria.map(t => el('li', { textContent: t })));
  $('gPeriods').textContent = cfg.PERIODS;
  $('gMin').textContent = cfg.PERIOD_MIN;
  $('gLeave').textContent = `${cfg.LEAVES_TO_SUBMIT}번째`;
  $('gSel').textContent = cfg.MAX_SELECT_CHARS.toLocaleString();
  $('gPdf').textContent = cfg.MAX_PDF_PAGES;
  $('gScan').textContent = cfg.MAX_SCAN_PAGES;
})();

$('gTypes').replaceChildren(...SOURCE_TYPES.map(t => el('tr', {}, [
  el('td', { textContent: t.name }),
  el('td', { textContent: t.good }),
  el('td', {}, t.where.map(w => w.url ? el('div', {}, [el('a', { href: w.url, target: '_blank', rel: 'noopener', textContent: w.name })]) : el('div', { textContent: w.name }))),
])));

$('gRec').onclick = () => {
  const topic = $('gTopic').value.trim();
  if (!topic) return;
  const rec = recommendTypes(topic);
  $('gRecOut').classList.remove('hidden');
  $('gRecOut').replaceChildren(
    el('p', { textContent: `"${topic}" 탐구에는 이런 자료를 권해요.` }),
    el('ul', {}, rec.map(r => el('li', {}, [el('b', { textContent: r.name }), document.createTextNode(' — ' + r.why)]))),
    el('p', { className: 'small', textContent: '추천은 주제의 낱말을 보고 고른 것이라 참고만 하세요. 여러 종류를 함께 쓰면 더 좋아요.' }),
  );
};
