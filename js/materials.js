// 학생 자료 읽기: PDF, Word(docx), 텍스트
let pdfjs = null;

async function readPdf(file) {
  if (!pdfjs) {
    pdfjs = await import('../vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    let line = '', lastY = null;
    const lines = [];
    for (const it of tc.items) {
      const y = it.transform ? Math.round(it.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) { lines.push(line.trim()); line = ''; }
      line += it.str + (it.hasEOL ? '\n' : '');
      lastY = y;
    }
    lines.push(line.trim());
    pages.push(lines.filter(Boolean).join('\n'));
  }
  const text = pages.join('\n\n');
  if (text.replace(/\s/g, '').length < 20) throw new Error('글자를 읽지 못했어요. 스캔한 PDF는 글자 정보가 없어서 읽을 수 없어요.');
  return text;
}

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('스크립트를 불러오지 못했어요.'));
    document.head.appendChild(s);
  });
}

async function readDocx(file) {
  if (!window.mammoth) await loadScript(new URL('../vendor/mammoth.browser.min.js', import.meta.url).href);
  const r = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return r.value;
}

export async function extractText(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'pdf') return readPdf(file);
  if (ext === 'docx') return readDocx(file);
  if (['txt', 'md', 'csv'].includes(ext)) return file.text();
  if (['hwp', 'hwpx'].includes(ext)) throw new Error('한글(HWP) 파일은 [파일 → PDF로 저장하기] 후 올려주세요.');
  if (['jpg', 'jpeg', 'png', 'heic'].includes(ext)) throw new Error('사진 파일은 글자를 읽을 수 없어요. PDF나 텍스트로 올려주세요.');
  throw new Error('지원하지 않는 형식이에요. (PDF, docx, txt)');
}

// 개인정보 가리기
export function maskPrivate(text) {
  return text
    .replace(/\b\d{6}\s?-\s?[1-4]\d{6}\b/g, '******-*******')
    .replace(/\b01[016789]\s?-?\s?\d{3,4}\s?-?\s?\d{4}\b/g, '010-****-****')
    .replace(/\b0\d{1,2}-\d{3,4}-\d{4}\b/g, '0**-****-****')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(이메일)');
}

export function cleanText(text) {
  return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
