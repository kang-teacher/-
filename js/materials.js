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

// 글자 사이에 띄어쓰기가 들어간 표기("담 당 자", "대 현 고 등 학 교")도 찾을 수 있게 만들어요.
const spaced = w => [...w].join('\\s*');
const SURNAME = '김이박최정강조윤장임한오서신권황안송류유홍전고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경사태봉';
const looksLikeName = n =>
  n.length >= 2 && n.length <= 4 && SURNAME.includes(n[0]) &&
  !/(선생|교사|학생|님$|선배|친구|학년|학교|사항|없음|해당|확인|기재|성별|번호|내용|활동|이름|성명|담임|보호자|과$|으로$|에서$|에게$|하고$)/.test(n);

// 항목명 뒤에 바로 이름이 오는 경우 (콜론 없어도 됨)
const STRONG_LABELS = ['성명', '이름', '학생명', '학생성명', '보호자', '보호자성명', '부모', '아버지', '어머니', '부', '모',
  '담임', '담임교사', '담임성명', '지도교사', '담당자', '담당교사', '담당', '작성자', '추천인', '확인자', '상담교사', '교장', '교감', '부장'];
// 콜론이 있을 때만 이름으로 보는 항목 ("학생: 홍길동")
const WEAK_LABELS = ['학생', '교사', '선생님', '지원자', '본인'];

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
  const END = '(?=$|[\\s,.)(\\]|/·:]|님)';

  // 1) 이름 찾기 → 문서 전체에서 같은 이름을 가려요
  const strong = new RegExp(`(?:${STRONG_LABELS.map(spaced).sort((a, b) => b.length - a.length).join('|')})[ \\t]*[:：]?[ \\t]*([가-힣](?:[ \\t]?[가-힣]){1,3})${END}`, 'gm');
  const weak = new RegExp(`(?:${WEAK_LABELS.map(spaced).join('|')})[ \\t]*[:：][ \\t]*([가-힣](?:[ \\t]?[가-힣]){1,3})${END}`, 'gm');
  for (const re of [strong, weak]) {
    for (const m of text.matchAll(re)) {
      const n = m[1].replace(/\s/g, '');
      if (looksLikeName(n)) names.add(n);
    }
  }
  // 표 형태: "1 6 19 허일형" 처럼 숫자 칸 뒤에 이름이 오는 줄
  for (const m of text.matchAll(/^[ \t]*(?:\d+[ \t]+){2,}([가-힣]{2,4})[ \t]*$/gm)) {
    if (looksLikeName(m[1])) names.add(m[1]);
  }
  words.map(w => w.trim()).filter(w => w.length >= 2).forEach(w => names.add(w));

  // 2) 번호류
  rep(/\b\d{6}[ \t]*-[ \t]*[\d*●○xX]{7}/g, '주민번호');          // 뒷자리가 *로 가려진 경우도
  rep(/(주\s*민\s*(?:등\s*록)?\s*번\s*호)([ \t]*[:：]?[ \t]*)\d{6}/g, '주민번호', (m, a, b) => `${a}${b}[주민번호]`);
  rep(/(?:\+82[\s-]?)?\b01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}\b/g, '전화번호');
  rep(/\(?\b0(?:2|[3-6][1-5]|70)\)?[\s)-]+\d{3,4}[\s.-]\d{4}\b/g, '전화번호');
  rep(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '이메일');
  rep(/(생년\s*월\s*일|생\s*일|출생)(\s*[:：]?\s*)((?:19|20)?\d{2}\s?[.\-/년]\s?\d{1,2}\s?[.\-/월]\s?\d{1,2}(?:\s?일)?)/g, '생년월일', (m, a, b) => `${a}${b}[생년월일]`);
  rep(/(학\s*번|수험\s*번호|학적\s*번호|접수\s*번호|사원\s*번호)(\s*[:：]?\s*)([A-Za-z0-9-]{4,})/g, '고유번호', (m, a, b) => `${a}${b}[고유번호]`);

  // 3) 주소: 도로명·지번 + 뒤에 붙은 (동, 아파트) 괄호, 아파트 이름, 동호수
  const AFTER = '(?:[ \\t]*\\([^)\\n]{0,40}\\))?';
  rep(new RegExp(`(?:${SIDO}(?:특별시|광역시|특별자치시|특별자치도|도)?\\s+)?[가-힣]+(?:시|군|구)\\s+(?:[가-힣]+(?:구|읍|면)\\s+)?[가-힣0-9]+(?:로|길)\\s?\\d+(?:-\\d+)?(?:[^\\n]{0,25}?\\d+\\s?호)?${AFTER}`, 'g'), '주소');
  rep(new RegExp(`(?:${SIDO}(?:특별시|광역시|특별자치시|특별자치도|도)?\\s+)?[가-힣]+(?:시|군|구)\\s+(?:[가-힣]+(?:읍|면)\\s+)?[가-힣0-9]+(?:동|리|가)\\s+\\d+(?:-\\d+)?(?:\\s?번지)?${AFTER}`, 'g'), '주소');
  rep(/(\[주소\])[ \t]*\([^)\n]{0,40}\)/g, '주소', (m, a) => a);
  rep(/[가-힣A-Za-z0-9]{2,20}(?:아파트|빌라|맨션|오피스텔|타운|하이츠|캐슬|자이|푸르지오|래미안|힐스테이트|e편한세상|아이파크)(?:[ \t]*\d{1,4}[ \t]*동)?(?:[ \t]*\d{1,4}[ \t]*호)?/g, '주소');
  rep(/\b\d{1,4}\s?동\s?\d{1,4}\s?호\b/g, '주소');
  rep(/(주\s*소|거\s*주\s*지|주\s*거\s*지)([ \t]*[:：][ \t]*)(?=\S)(?!\[)([^\n]{4,60})/g, '주소', (m, a, b) => `${a}${b}[주소]`);

  // 4) 출신 학교 (붙여 쓴 것, 한 글자씩 띄어 쓴 것 모두)
  if (school) {
    rep(/[가-힣]{1,15}(?:여자)?(?:초등학교|중학교|고등학교)/g, '학교');
    rep(/(?:[가-힣][ \t]){1,12}(?:여[ \t]자[ \t])?(?:초[ \t]등|중|고[ \t]등)[ \t]학[ \t]교/g, '학교');
    rep(/(소속|학교명|학교|담당부서|출신교)([ \t]*[:：]?[ \t]*)([가-힣]{2,10}(?:고|중|초|여고|여중|공고|상고|정보고|마이스터고))(?=$|[\s,.)])/gm, '학교', (m, a, b) => `${a}${b}[학교]`);
  }

  // 5) 이름(찾은 이름 + 직접 입력한 단어), 띄어 쓴 이름("김 난 희")도 함께
  [...names].sort((a, b) => b.length - a.length).forEach(n => {
    const esc = [...n].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[ \\t]?');
    rep(new RegExp(esc, 'g'), '이름');
  });

  return { text: t, counts, names: [...names] };
}

// 이전 버전과의 호환용
export function maskPrivate(text) { return redact(text).text; }

export function cleanText(text) {
  return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
