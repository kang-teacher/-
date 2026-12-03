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

// 개인정보 자동 삭제
// 원본은 그대로 두고, 가린 결과와 항목별 개수를 돌려줘요.
const SIDO = '(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청북|충청남|충북|충남|전라북|전라남|전북|전남|경상북|경상남|경북|경남|제주)[가-힣]*';

export function redact(text, { words = [], school = true } = {}) {
  const counts = {};
  const names = new Set();
  let t = text;
  const rep = (re, label, fn) => {
    t = t.replace(re, (...m) => {
      counts[label] = (counts[label] || 0) + 1;
      return fn ? fn(...m) : `[${label}]`;
    });
  };

  // 1) 이름: "성명: 홍길동" 처럼 항목 이름 뒤에 오는 이름을 찾고, 같은 이름은 문서 전체에서 가려요
  const NAME_LABEL = /(성\s*명|이\s*름|학생\s*명|학\s*생|보\s*호\s*자|부\s*모|아버지|어머니|담\s*임(?:\s*교사)?|지도\s*교사|작\s*성\s*자|추\s*천\s*인)\s*[:：]?\s*([가-힣]{2,4})(?=$|[\s,)(\]|/·]|님|\s*\()/gm;
  const NOT_NAME = /^(교사|선생|학생|없음|해당|확인|미기재|기재|남자|여자|성별|학년|반|번호|사항|내용|활동|이름|성명)$/;
  for (const m of text.matchAll(NAME_LABEL)) if (!NOT_NAME.test(m[2])) names.add(m[2]);
  words.map(w => w.trim()).filter(w => w.length >= 2).forEach(w => names.add(w));

  // 2) 번호류
  rep(/\b\d{6}\s?-\s?[1-4]\d{6}\b/g, '주민번호');
  rep(/\b\d{6}\s?-\s?[1-4]\*{6}/g, '주민번호');
  rep(/(?:\+82[\s-]?)?\b01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}\b/g, '전화번호');
  rep(/\b0(?:2|[3-6][1-5]|70)[\s)-]+\d{3,4}[\s.-]\d{4}\b/g, '전화번호');
  rep(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '이메일');
  rep(/(생년\s*월\s*일|생\s*일|출생)(\s*[:：]?\s*)((?:19|20)?\d{2}\s?[.\-/년]\s?\d{1,2}\s?[.\-/월]\s?\d{1,2}(?:\s?일)?)/g, '생년월일', (m, a, b) => `${a}${b}[생년월일]`);
  rep(/(학\s*번|수험\s*번호|학적\s*번호|접수\s*번호|사원\s*번호)(\s*[:：]?\s*)([A-Za-z0-9-]{4,})/g, '고유번호', (m, a, b) => `${a}${b}[고유번호]`);

  // 3) 주소: 도로명·지번·아파트 동호수
  rep(new RegExp(`(?:${SIDO}(?:특별시|광역시|특별자치시|특별자치도|도)?\\s+)?[가-힣]+(?:시|군|구)\\s+(?:[가-힣]+(?:구|읍|면)\\s+)?[가-힣0-9]+(?:로|길)\\s?\\d+(?:-\\d+)?(?:[^\\n]{0,25}?\\d+\\s?호)?`, 'g'), '주소');
  rep(new RegExp(`(?:${SIDO}(?:특별시|광역시|특별자치시|특별자치도|도)?\\s+)?[가-힣]+(?:시|군|구)\\s+(?:[가-힣]+(?:읍|면)\\s+)?[가-힣0-9]+(?:동|리|가)\\s+\\d+(?:-\\d+)?(?:\\s?번지)?`, 'g'), '주소');
  rep(/\b\d{1,4}\s?동\s?\d{1,4}\s?호\b/g, '주소');

  // 4) 출신 학교
  if (school) rep(/[가-힣]{1,15}(?:여자)?(?:초등학교|중학교|고등학교)/g, '학교');

  // 5) 이름(찾은 이름 + 직접 입력한 단어)
  [...names].sort((a, b) => b.length - a.length).forEach(n => {
    const re = new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    rep(re, '이름');
  });

  return { text: t, counts, names: [...names] };
}

// 이전 버전과의 호환용
export function maskPrivate(text) { return redact(text).text; }

export function cleanText(text) {
  return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
