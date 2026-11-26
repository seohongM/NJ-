// 원자료 처리: PDF(글자/스캔), 텍스트 파일, 붙여넣기 → 정리된 문단 목록
// 모든 처리는 학생 기기 안에서 합니다. 서버로 원자료를 보내지 않습니다.

const base = new URL('./lib/', import.meta.url).href;
let pdfjs = null, ocrWorker = null;

async function loadPdfjs() {
  if (!pdfjs) {
    pdfjs = await import(base + 'pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdfjs/pdf.worker.min.mjs';
  }
  return pdfjs;
}

export async function openPdf(file) {
  const lib = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  return lib.getDocument({ data, cMapUrl: base + 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: base + 'pdfjs/standard_fonts/' }).promise;
}

// ---------- 공통 정리 도구 ----------
const PAGE_NO = /^[\s\-–—·(\[]*(\d{1,4}|[ivxlcIVXLC]{1,6})([\s]*[/|]\s*\d{1,4})?[\s\-–—·)\]]*$/;
const SENT_END = /([.?!。…]|다\.?|요\.?|[)"”’」』])\s*$/;
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const norm = s => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

function joinLine(prev, next) {
  if (/[A-Za-z]-$/.test(prev) && /^[a-z]/.test(next)) return prev.slice(0, -1) + next;
  return prev + ' ' + next;
}

// 줄 목록 → 문단 목록 (줄 간격, 문장 끝, 줄 길이, 들여쓰기로 문단 경계 추정)
function linesToParas(lines, loose = false) {
  const lens = lines.map(l => l.text.length).filter(n => n > 8);
  const L = median(lens) || 40;
  const gaps = [];
  for (let i = 1; i < lines.length; i++) if (lines[i].y != null && lines[i - 1].y != null) gaps.push(Math.abs(lines[i - 1].y - lines[i].y));
  const G = median(gaps.filter(g => g > 0)) || 0;
  const minX = Math.min(...lines.map(l => l.x ?? 0));
  const paras = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i], prev = lines[i - 1];
    let brk = !cur;
    if (cur && prev) {
      const gap = ln.y != null && prev.y != null ? Math.abs(prev.y - ln.y) : 0;
      const ended = SENT_END.test(prev.text);
      if (G && gap > G * 1.6) brk = true;
      else if (ended && prev.text.length < L * (loose ? 0.95 : 0.8)) brk = true;
      else if (ended && ln.x != null && ln.h && ln.x > minX + ln.h * 1.2) brk = true;
    }
    if (brk) { if (cur) paras.push(cur); cur = { page: ln.page ?? null, text: ln.text }; }
    else cur.text = joinLine(cur.text, ln.text);
  }
  if (cur) paras.push(cur);
  return paras.map(p => ({ ...p, text: p.text.replace(/\s+/g, ' ').trim() })).filter(p => p.text.length >= 2);
}

// 너무 긴 문단은 문장 경계에서 나눔 (고르기 쉽게)
function splitLong(paras, max = 600) {
  const out = [];
  for (const p of paras) {
    if (p.text.length <= max) { out.push(p); continue; }
    const sents = p.text.split(/(?<=[.?!。])\s+/);
    let cur = '';
    for (const s of sents) {
      if (cur && (cur + ' ' + s).length > max * 0.6) { out.push({ ...p, text: cur }); cur = s; }
      else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) out.push({ ...p, text: cur });
  }
  return out;
}

// 글자 인식 결과의 낱글자 띄어쓰기 바로잡기: "탄 소 중 립이란" → "탄소중립이란", "1.5 도" → "1.5도"
export function fixOcrSpacing(t) {
  return t.split('\n').map(line => {
    const tok = line.split(/ +/);
    const out = [];
    let run = [];
    const one = w => /^[가-힣]$/.test(w);
    const flush = next => {
      if (run.length >= 2) { out.push(run.join('') + (next ?? '')); run = []; return true; }
      out.push(...run); run = []; return false;
    };
    for (let i = 0; i < tok.length; i++) {
      const w = tok[i];
      if (one(w) && !run.length && out.length && /\d$/.test(out[out.length - 1]) && /^(도|년|월|일|명|개|배|톤|원|세|시|분|층|위|차)$/.test(w)) { out[out.length - 1] += w; continue; }
      if (one(w)) { run.push(w); continue; }
      if (run.length >= 2 && /^[가-힣]/.test(w)) { flush(w); continue; }
      flush();
      if (out.length && /\d$/.test(out[out.length - 1]) && /^(도|년|월|일|명|개|배|톤|원|%|퍼센트|세|시|분|층|위|차)/.test(w)) out[out.length - 1] += w;
      else out.push(w);
    }
    flush();
    return out.join(' ');
  }).join('\n');
}

// 여러 쪽에 반복되는 머리말·꼬리말 찾기
function repeatedLines(pagesLines) {
  const count = new Map();
  for (const lines of pagesLines) {
    const edge = new Set([...lines.slice(0, 2), ...lines.slice(-2)].map(l => norm(l.text)).filter(t => t.length > 0 && t.length < 60));
    for (const t of edge) count.set(t, (count.get(t) || 0) + 1);
  }
  const need = Math.max(3, Math.ceil(pagesLines.length * 0.3));
  return new Set([...count].filter(([, n]) => n >= need).map(([t]) => t));
}

// ---------- 글자 PDF ----------
async function pageLines(page, pageNo) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items = tc.items.filter(it => it.str && it.str.trim()).map(it => ({
    s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.hypot(it.transform[2], it.transform[3]) || 10,
  }));
  if (!items.length) return [];
  // 2단 편집 감지: 가운데를 가로지르는 글자 조각이 거의 없고, 양쪽에 글이 고르게 있으면 2단
  const mid = vp.width / 2;
  const cross = items.filter(it => it.x < mid - 5 && it.x + it.w > mid + 5).length;
  const left = items.filter(it => it.x + it.w <= mid + 5).length, right = items.filter(it => it.x >= mid - 5).length;
  const twoCol = items.length > 20 && cross < items.length * 0.05 && left > items.length * 0.25 && right > items.length * 0.25;
  const groups = twoCol ? [items.filter(it => it.x < mid), items.filter(it => it.x >= mid)] : [items];
  const out = [];
  for (const g of groups) {
    g.sort((a, b) => b.y - a.y || a.x - b.x);
    let line = null;
    for (const it of g) {
      if (line && Math.abs(line.y - it.y) <= Math.max(2, it.h * 0.5)) {
        const gapX = it.x - line.end;
        line.text += (gapX > it.h * 0.25 && !line.text.endsWith(' ') ? ' ' : '') + it.s;
        line.end = it.x + it.w;
      } else {
        if (line) out.push(line);
        line = { text: it.s, x: it.x, y: it.y, h: it.h, end: it.x + it.w, page: pageNo };
      }
    }
    if (line) out.push(line);
  }
  return out.map(l => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() })).filter(l => l.text);
}

// 몇 쪽을 훑어 글자가 거의 없으면 스캔 PDF로 봄
export async function isScanned(doc, from, to) {
  let chars = 0, n = 0;
  for (let p = from; p <= Math.min(to, from + 2); p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    chars += tc.items.reduce((a, it) => a + (it.str ? it.str.trim().length : 0), 0); n++;
  }
  return chars / Math.max(1, n) < 30;
}

export async function pdfTextParas(doc, from, to, onProgress) {
  const pages = [];
  for (let p = from; p <= to; p++) {
    pages.push(await pageLines(await doc.getPage(p), p));
    onProgress && onProgress(p - from + 1, to - from + 1);
  }
  const rep = repeatedLines(pages);
  const paras = [];
  for (const lines of pages) {
    const clean = lines.filter(l => !PAGE_NO.test(l.text) && !rep.has(norm(l.text)));
    paras.push(...linesToParas(clean));
  }
  return splitLong(mergeAcrossPages(paras));
}

// 쪽이 넘어가며 끊긴 문단 잇기 (앞 문단이 문장 끝으로 끝나지 않으면)
function mergeAcrossPages(paras) {
  const out = [];
  for (const p of paras) {
    const last = out[out.length - 1];
    if (last && last.page !== p.page && !SENT_END.test(last.text) && !/^[\d가-힣]{1,3}[.)]/.test(p.text)) last.text = joinLine(last.text, p.text);
    else out.push({ ...p });
  }
  return out;
}

// ---------- 스캔 PDF 글자 읽기 ----------
export async function ocrParas(doc, from, to, onProgress) {
  if (!ocrWorker) {
    const mod = await import(base + 'tesseract/tesseract.esm.min.js');
    const createWorker = (mod.default || mod).createWorker;
    ocrWorker = await createWorker('kor', 1, {
      workerPath: base + 'tesseract/worker.min.js',
      corePath: base + 'tesseract/core/',
      langPath: base + 'tesseract/lang',
      gzip: true,
    });
  }
  const paras = [];
  for (let p = from; p <= to; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    const { data } = await ocrWorker.recognize(canvas);
    paras.push(...textToParas(fixOcrSpacing(data.text || ''), p, { ocr: true }));
    onProgress && onProgress(p - from + 1, to - from + 1);
  }
  return mergeAcrossPages(paras);
}

// ---------- 텍스트(붙여넣기·텍스트 파일) ----------
export function textToParas(text, page = null, opt = {}) {
  text = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  const raw = text.split('\n');
  const nonEmpty = raw.filter(l => l.trim());
  const blocks = text.split(/\n\s*\n/).filter(b => b.trim());
  // 짧고 반복되는 줄(머리말 등)과 쪽 번호 줄 지우기
  const cnt = new Map();
  for (const l of nonEmpty) { const t = norm(l); if (t.length < 40) cnt.set(t, (cnt.get(t) || 0) + 1); }
  const drop = l => PAGE_NO.test(l.trim()) || (norm(l).length < 40 && (cnt.get(norm(l)) || 0) >= 3);
  // 줄마다 끊긴 글(PDF에서 복사한 글)인지: 줄은 많은데 빈 줄로 나뉜 덩어리가 적음
  const hardWrapped = opt.ocr || (nonEmpty.length > 8 && blocks.length < nonEmpty.length / 4);
  let paras;
  if (hardWrapped) {
    const lines = [];
    let gapBefore = false;
    for (const l of raw) {
      if (!l.trim()) { gapBefore = true; continue; }
      if (drop(l)) continue;
      const indent = /^\s{2,}|^　/.test(l);
      lines.push({ text: l.trim(), y: null, x: indent ? 10 : 0, h: indent ? 5 : 0, page, gap: gapBefore && !opt.ocr });
      gapBefore = false;
    }
    // 빈 줄은 무조건 문단 경계
    const chunks = [];
    for (const ln of lines) { if (ln.gap || !chunks.length) chunks.push([]); chunks[chunks.length - 1].push(ln); }
    paras = chunks.flatMap(c => linesToParas(c, true));
  } else {
    paras = blocks.map(b => ({ page, text: b.split('\n').filter(l => !drop(l)).map(s => s.trim()).join(' ').replace(/\s+/g, ' ').trim() }));
  }
  return splitLong(paras.filter(p => p.text.length >= 2));
}

export async function readTextFile(file) {
  const buf = await file.arrayBuffer();
  let t = new TextDecoder('utf-8').decode(buf);
  if ((t.match(/�/g) || []).length > 5) {
    try { t = new TextDecoder('euc-kr').decode(buf); } catch (e) {}
  }
  return t;
}

// 같은 원자료인지 확인용 지문
export function fingerprint(paras) {
  let h = 2166136261;
  const s = paras.map(p => p.text).join('\n');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16) + '-' + paras.length;
}
