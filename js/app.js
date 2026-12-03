// 모의 면접 메인: 설정 → 점검 → 면접 → 분석 → 리포트
import { checkStatus, isAI, planQuestions, getFollowUp, evaluate } from './api.js';
import { Interviewer, INTERVIEWERS, koreanVoices, guessVoiceGender, HAS_TTS, unlockTTS } from './avatar.js';
import { SpeechToText } from './stt.js';
import { openMedia, Recorder, VoiceMeter } from './media.js';
import { FaceAnalyzer } from './vision.js';
import { extractText, redact, cleanText } from './materials.js';
import { answerMetrics, mergeMetrics } from './analysis.js';
import { renderReport } from './report.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const sleep = ms => new Promise(r => setTimeout(r, ms));

const S = {
  types: [], typeMeta: null, interview: null, interviewerId: 'f1', voices: [],
  settings: null, material: '', questions: [], items: [],
  stream: null, meter: null, face: null, interviewer: null, stt: new SpeechToText(),
  recorder: null, aborted: false, endAnswer: null, ready: {}
};

function show(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  document.body.classList.toggle('in-interview', view === 'interview');
  window.scrollTo(0, 0);
}
function setCk(id, state, note) {
  const el = $('ck-' + id);
  el.classList.remove('ok', 'fail', 'wait');
  if (state) el.classList.add(state);
  if (note !== undefined) {
    let n = el.querySelector('.note');
    if (!n) { n = document.createElement('span'); n.className = 'note muted small'; el.appendChild(n); }
    n.textContent = note;
  }
}

/* ───────── 앱 내 브라우저 안내 ───────── */
function checkBrowser() {
  const ua = navigator.userAgent;
  const inApp = /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|Whale\/.*Mobile.*inapp/i.test(ua);
  const missing = [];
  if (!HAS_TTS) missing.push('면접관 음성');
  if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) missing.push('음성 인식');
  if (!window.MediaRecorder) missing.push('녹화');
  if (!inApp && !missing.length) return;
  // 카카오톡(안드로이드·iOS)은 외부 브라우저로 바로 열 수 있어요
  if (/KAKAOTALK/i.test(ua)) {
    location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href);
  }
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const bar = document.createElement('div');
  bar.className = 'browser-warn';
  bar.innerHTML = `⚠️ ${inApp ? '앱 안의 브라우저에서는 면접 기능이 제대로 동작하지 않아요.' : '이 브라우저에서는 ' + missing.join(', ') + ' 기능을 쓸 수 없어요.'}
    <b>${isIOS ? 'Safari' : 'Chrome'}</b>으로 열어주세요. (오른쪽 위 메뉴 → '다른 브라우저로 열기')
    <button class="btn small" id="copyUrl">주소 복사</button>`;
  document.body.prepend(bar);
  $('copyUrl').onclick = () => navigator.clipboard?.writeText(location.href).then(() => alert('주소를 복사했어요. Chrome이나 Safari에 붙여넣어 주세요.'));
}

/* ───────── 1. 설정 화면 ───────── */
async function initHome() {
  checkBrowser();
  const st = await checkStatus();
  const badge = $('aiBadge');
  if (st.noServer) { badge.textContent = '서버 없음: start.bat 또는 npm start로 실행하세요'; badge.className = 'badge off'; }
  else if (st.ai) { badge.textContent = 'AI 모드 · ' + st.model; badge.className = 'badge on'; }
  else { badge.textContent = '오프라인 모드 (API 키 없음)'; badge.className = 'badge off'; }

  const idx = await fetch('data/interviews/index.json').then(r => r.json());
  S.types = idx.types;
  $('typeCards').innerHTML = S.types.map(t => `
    <button class="card" data-type="${t.id}"><div class="icon">${t.icon}</div><div class="title">${esc(t.name)}</div><div class="desc">${esc(t.summary)}</div></button>`).join('');
  $('typeCards').onclick = e => { const c = e.target.closest('[data-type]'); if (c) selectType(c.dataset.type); };

  $('interviewerCards').innerHTML = INTERVIEWERS.map(iv => `
    <button class="card ${iv.id === S.interviewerId ? 'selected' : ''}" data-iv="${iv.id}"><div class="icon">${iv.gender === 'M' ? '🧑‍💼' : '👩‍💼'}</div><div class="title">${esc(iv.name)}</div><div class="desc">${esc(iv.desc)}</div></button>`).join('');
  $('interviewerCards').onclick = e => {
    const c = e.target.closest('[data-iv]'); if (!c) return;
    S.interviewerId = c.dataset.iv;
    $('interviewerCards').querySelectorAll('.card').forEach(x => x.classList.toggle('selected', x === c));
    autoPickVoice();
  };

  S.voices = await koreanVoices();
  $('voiceSelect').innerHTML = S.voices.length
    ? S.voices.map((v, i) => `<option value="${i}">${esc(v.name)}${v.localService ? '' : ' (온라인)'}</option>`).join('')
    : `<option value="">${HAS_TTS ? '한국어 목소리 없음' : '이 브라우저는 음성 출력 불가'} (자막으로 진행)</option>`;
  autoPickVoice();
  if (!HAS_TTS) $('voiceTest').disabled = true;
  $('voiceTest').onclick = () => {
    if (!HAS_TTS) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance('안녕하세요. 오늘 면접을 진행할 면접관입니다. 편하게 답변해 주세요.');
    u.lang = 'ko-KR'; const v = S.voices[$('voiceSelect').value]; if (v) u.voice = v;
    speechSynthesis.speak(u);
  };

  initMaterials();
  renderHistory();
  $('goCheck').onclick = goCheck;
}

function autoPickVoice() {
  if (!S.voices.length) return;
  const g = INTERVIEWERS.find(i => i.id === S.interviewerId).gender;
  // 자연스러운(Natural/Online) 목소리를 우선
  const score = v => (guessVoiceGender(v) === g ? 10 : 0) + (/natural|online|neural/i.test(v.name) ? 3 : 0) + (/google/i.test(v.name) ? 1 : 0);
  let best = 0;
  S.voices.forEach((v, i) => { if (score(v) > score(S.voices[best])) best = i; });
  $('voiceSelect').value = best;
}

async function selectType(id) {
  const meta = S.types.find(t => t.id === id);
  S.typeMeta = meta;
  S.interview = await fetch('data/interviews/' + meta.file).then(r => r.json());
  $('typeCards').querySelectorAll('.card').forEach(c => c.classList.toggle('selected', c.dataset.type === id));
  $('typeDesc').textContent = S.interview.description;
  const saved = JSON.parse(localStorage.getItem('mi_fields_' + id) || '{}');
  $('dynamicFields').innerHTML = S.interview.fields.map(f => `
    <label>${esc(f.label)}<input type="text" data-field="${f.key}" placeholder="${esc(f.placeholder)}" value="${esc(saved[f.key] || '')}"></label>`).join('');
  const sec = String(S.interview.format?.answerSeconds || 90);
  if ([...$('answerSec').options].some(o => o.value === sec)) $('answerSec').value = sec;
  ['settingsPanel', 'materialPanel', 'startPanel'].forEach(p => $(p).classList.remove('hidden'));
  $('settingsPanel').scrollIntoView({ behavior: 'smooth' });
}

function initMaterials() {
  const drop = $('dropZone'), input = $('fileInput');
  const orig = $('materialText'), masked = $('maskedText');
  let dirty = false;          // 삭제본을 직접 고쳤는지
  let timer = null;

  const counts = () => {
    $('materialCount').textContent = orig.value.length.toLocaleString() + '자';
    $('maskedCount').textContent = masked.value.length.toLocaleString() + '자';
  };
  const regenerate = () => {
    const words = $('maskWords').value.split(/[,，\n]/);
    const r = redact(orig.value, { words, school: $('maskSchool').checked });
    masked.value = r.text;
    dirty = false;
    $('staleNote').classList.add('hidden');
    const chips = Object.entries(r.counts).map(([k, v]) => `<span class="chip">${esc(k)} ${v}</span>`).join('');
    $('redactSummary').innerHTML = !orig.value.trim() ? '자료를 올리면 자동으로 개인정보를 찾아 가려요.'
      : chips ? '자동으로 가린 항목: ' + chips + (r.names.length ? ` <span>(이름: ${r.names.map(esc).join(', ')})</span>` : '')
      : '자동으로 찾은 개인정보가 없어요. 남은 이름이 있는지 꼭 확인해 주세요.';
    counts();
  };
  // 원본이나 설정이 바뀌면: 삭제본을 손대지 않았으면 자동으로 다시 만들고, 손댔으면 알림만
  const onSourceChange = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (dirty && masked.value.trim()) { $('staleNote').classList.remove('hidden'); counts(); }
      else regenerate();
    }, 250);
  };
  const forceRegen = () => {
    if (dirty && !confirm('직접 고친 내용이 사라져요. 원본에서 다시 만들까요?')) return;
    regenerate();
  };
  orig.oninput = onSourceChange;
  $('maskWords').oninput = onSourceChange;
  $('maskSchool').onchange = onSourceChange;
  masked.oninput = () => { dirty = true; counts(); };
  $('regenMasked').onclick = forceRegen;
  $('regenMasked2').onclick = () => { dirty = false; regenerate(); };

  // 드래그로 선택한 부분 가리기 (버튼을 눌러도 선택이 풀리지 않게)
  $('maskSelection').onpointerdown = e => e.preventDefault();
  $('maskSelection').onclick = () => {
    const a = masked.selectionStart, b = masked.selectionEnd;
    if (a === b) return alert('가릴 부분을 아래 칸에서 드래그로 먼저 선택해 주세요.');
    masked.setRangeText('[삭제]', a, b, 'end');
    masked.focus();
    dirty = true;
    counts();
  };

  const handle = async files => {
    for (const file of files) {
      const li = document.createElement('li');
      li.textContent = `⏳ ${file.name} 읽는 중…`;
      $('fileList').appendChild(li);
      try {
        const text = cleanText(await extractText(file));
        orig.value = (orig.value ? orig.value + '\n\n' : '') + `[${file.name}]\n` + text;
        li.textContent = `✅ ${file.name} (${text.length.toLocaleString()}자)`;
      } catch (e) {
        li.className = 'err';
        li.textContent = `⚠️ ${file.name}: ${e.message}`;
      }
      onSourceChange();
    }
  };
  input.onchange = () => { handle([...input.files]); input.value = ''; };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); handle([...e.dataTransfer.files]); };

  // 면접 준비로 넘어갈 때 쓸 내용: 항상 '개인정보 삭제된 내용'
  S.getMaterial = () => {
    if (!orig.value.trim()) return '';
    clearTimeout(timer);
    if (!dirty) regenerate();
    else if (!$('staleNote').classList.contains('hidden') &&
      !confirm('원본이 바뀐 뒤 개인정보 삭제본을 다시 만들지 않았어요.\n지금 아래 칸의 내용 그대로 사용할까요?')) return null;
    return masked.value;
  };
}

function renderHistory() {
  const list = JSON.parse(localStorage.getItem('mi_history') || '[]');
  if (!list.length) return;
  $('historyList').innerHTML = list.map(h => `<li><span>${esc(h.date)} · ${esc(h.type)}${h.target ? ' · ' + esc(h.target) : ''}</span><span class="score">${h.score}점 (${esc(h.grade)})</span></li>`).join('');
}

function collectSettings() {
  const fields = {};
  document.querySelectorAll('[data-field]').forEach(i => { fields[i.dataset.field] = i.value.trim(); });
  localStorage.setItem('mi_fields_' + S.interview.id, JSON.stringify(fields));
  return {
    typeId: S.interview.id, fields,
    count: Number($('qCount').value), answerSec: Number($('answerSec').value), mode: $('mode').value,
    useFollowUp: $('useFollowUp').checked, autoNext: $('autoNext').checked, showLive: $('showLive').checked,
    interviewerId: S.interviewerId
  };
}

/* ───────── 2. 점검 화면 ───────── */
async function goCheck() {
  if (!S.interview) return alert('면접 유형을 먼저 골라주세요.');
  S.settings = collectSettings();
  const mat = S.getMaterial();
  if (mat === null) return;
  S.material = cleanText(mat).slice(0, 15000);
  show('check');
  S.ready = {};
  $('startInterview').disabled = true;
  ['cam', 'mic', 'stt', 'face', 'avatar', 'questions'].forEach(k => setCk(k, 'wait', ''));
  setCk('stt', null, S.stt.supported ? '' : '이 브라우저는 음성 인식을 지원하지 않아요 (크롬 권장)');

  // 카메라·마이크
  try {
    if (!S.stream) S.stream = await openMedia();
    $('checkVideo').srcObject = S.stream;
    setCk('cam', 'ok', ''); setCk('mic', 'ok', '');
    S.ready.media = true;
    if (!S.meter) S.meter = new VoiceMeter(S.stream);
    const loop = () => { if (S.meter) $('micLevel').style.width = Math.round(S.meter.level * 100) + '%'; S.levelRaf = requestAnimationFrame(loop); };
    cancelAnimationFrame(S.levelRaf); loop();
  } catch (e) {
    setCk('cam', 'fail', '카메라·마이크 권한을 허용해 주세요 (' + e.name + ')');
    setCk('mic', 'fail', '');
  }

  // 얼굴 분석 (실패해도 면접은 진행)
  if (S.stream && !S.face) {
    S.face = new FaceAnalyzer($('checkVideo'));
    S.face.init().then(() => {
      setCk('face', 'ok', '');
      const guide = () => {
        if (!$('view-check').classList.contains('active')) return;
        const l = S.face.latest;
        $('faceGuide').textContent = !l ? '분석 준비 중…' : !l.face ? '얼굴이 보이지 않아요' : '얼굴 인식 중 ✓';
        setTimeout(guide, 300);
      };
      guide();
    }).catch(e => { console.warn(e); S.face = null; $('faceGuide').textContent = '얼굴 분석 없이 진행'; setCk('face', 'fail', '불러오지 못했어요 (인터넷 연결 확인, 시선 분석 없이 진행)'); });
  } else if (S.face) { S.face.setVideo($('checkVideo')); setCk('face', 'ok', ''); }

  // 면접관
  const info = INTERVIEWERS.find(i => i.id === S.settings.interviewerId);
  if (!S.interviewer) S.interviewer = new Interviewer($('avatarHost'), $('avatarFallback'));
  S.interviewer.setVoice(S.voices[$('voiceSelect').value] || null);
  const avatarJob = (S.loadedAvatar === info.id ? Promise.resolve(S.interviewer.mode3d) :
    S.interviewer.load(info, p => { $('avatarProgress').textContent = p + '%'; })).then(ok => {
      S.loadedAvatar = info.id;
      $('avatarProgress').textContent = '';
      setCk('avatar', 'ok', ok ? info.name : '3D를 불러오지 못해 2D 면접관으로 진행해요');
      S.ready.avatar = true;
    });

  // 질문 만들기
  $('questionStatus').textContent = isAI() ? 'AI가 질문을 만드는 중…' : '질문 은행에서 고르는 중…';
  const qJob = planQuestions(S.interview, S.settings, S.material).then(({ questions, ai }) => {
    S.questions = questions;
    const fromMat = questions.filter(q => q.source === 'material').length;
    $('questionStatus').textContent = '';
    setCk('questions', 'ok', `${questions.length}개 (${ai ? 'AI 생성' : '질문 은행'}${fromMat ? `, 자료 기반 ${fromMat}개` : ''})`);
    const cat = id => S.interview.categories.find(c => c.id === id)?.name || id;
    $('questionPreviewList').innerHTML = questions.map(q => `<li>${esc(q.text)} <small>[${esc(cat(q.category))}${q.source === 'material' ? ' · 자료' : ''}]</small></li>`).join('');
    $('questionPreview').classList.remove('hidden');
    S.ready.questions = true;
  });

  await Promise.allSettled([avatarJob, qJob]);
  $('startInterview').disabled = !(S.ready.media && S.ready.avatar && S.ready.questions);
}

$('sttTest').onclick = async () => {
  $('sttTestOut').textContent = '"안녕하세요, 잘 부탁드립니다"라고 말해보세요… (4초)';
  const r = await S.stt.test(4);
  $('sttTestOut').textContent = r.ok ? `인식 결과: "${r.text}"` : (r.error || '인식된 말이 없어요. 마이크를 확인해 주세요.');
  setCk('stt', r.ok ? 'ok' : 'fail');
};
$('backHome').onclick = () => show('home');
$('startInterview').onclick = () => { unlockTTS(); runInterview(); };

/* ───────── 3. 면접 진행 ───────── */
function stageStatus(text, cls = '') { const el = $('stageStatus'); el.textContent = text; el.className = 'status ' + cls; }

async function say(text) {
  if (S.aborted) return;
  stageStatus('면접관이 말하는 중…');
  await S.interviewer.speak(text);
}

function startClock() {
  const t0 = performance.now();
  clearInterval(S.clock);
  S.clock = setInterval(() => {
    const s = Math.floor((performance.now() - t0) / 1000);
    $('timer').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }, 500);
}

function listenAnswer(qText) {
  return new Promise(resolve => {
    const st = S.settings;
    const limit = st.answerSec * 1000;
    const vMark = S.face ? S.face.mark() : 0;
    let prefix = '', ended = false, repeating = false;
    const live = $('liveTranscript');
    live.textContent = '';
    S.interviewer.listen();
    S.meter.startSegment();
    const onText = t => { if (st.showLive) live.textContent = (prefix + ' ' + t).trim(); };
    S.stt.start(onText);
    $('doneAnswer').disabled = false;
    $('repeatQ').disabled = false;
    const t0 = performance.now();

    const end = async reason => {
      if (ended) return;
      ended = true;
      clearInterval(tick);
      S.endAnswer = null; S.repeat = null;
      $('doneAnswer').disabled = true; $('repeatQ').disabled = true;
      $('answerBar').style.width = '0';
      stageStatus('답변 정리 중…');
      const voice = S.meter.endSegment();
      const text = (prefix + ' ' + await S.stt.stop()).trim();
      const vis = S.face ? S.face.summarize(vMark) : null;
      live.textContent = '';
      if (reason === 'timeout') await say(st.mode === 'pressure' ? '시간이 다 됐습니다.' : '네, 시간 관계상 여기까지 듣겠습니다.');
      resolve({ text, metrics: answerMetrics(text, voice, vis) });
    };
    S.endAnswer = end;

    S.repeat = async () => {
      if (repeating || ended) return;
      repeating = true;
      prefix = (prefix + ' ' + await S.stt.stop()).trim();
      await S.interviewer.speak(qText);
      if (!ended) S.stt.start(onText);
      repeating = false;
    };

    const tick = setInterval(() => {
      if (repeating) return;
      const el = performance.now() - t0;
      const left = Math.max(0, Math.ceil((limit - el) / 1000));
      $('answerBar').style.width = Math.min(100, el / limit * 100) + '%';
      stageStatus(`🎙️ 답변해 주세요 · 남은 시간 ${left}초`, 'listen');
      if (el >= limit) end('timeout');
      else if (st.autoNext && S.meter.hasSpoken() && S.meter.silenceMs() > 6000) end('silence');
    }, 250);
  });
}

async function runInterview() {
  const st = S.settings;
  S.aborted = false;
  S.items = [];
  show('interview');
  $('avatarSlotStage').appendChild($('avatarHost'));
  $('selfVideo').srcObject = S.stream;
  S.face?.setVideo($('selfVideo'));
  S.interviewer.onSubtitle = t => { $('subtitle').textContent = t; };
  await S.interviewer.resumeAudio();
  S.interviewer.setMood(st.mode === 'pressure' ? 'neutral' : 'happy');

  // 시선 기준 맞추기
  if (S.face) {
    stageStatus('카메라 렌즈를 3초 동안 바라봐 주세요 (시선 기준 맞추기)');
    $('subtitle').textContent = '📷 카메라 렌즈를 바라봐 주세요';
    await S.face.calibrate(3000);
    $('subtitle').textContent = '';
  }

  S.recorder = new Recorder(S.stream);
  S.recorder.start();
  S.face?.startRecording();
  $('recDot').classList.add('on');
  startClock();

  const typeName = S.typeMeta.short;
  const pressure = st.mode === 'pressure';
  await say(pressure
    ? '지금부터 면접을 시작하겠습니다. 질문에 간결하게 답변해 주시기 바랍니다.'
    : `안녕하세요. 지금부터 ${typeName} 면접을 시작하겠습니다. 긴장하지 마시고 편하게 답변해 주세요.`);

  const acks = pressure ? ['네.', '알겠습니다. 다음 질문입니다.', '네, 다음으로 넘어가겠습니다.']
    : ['네, 잘 들었습니다.', '네, 감사합니다.', '네, 알겠습니다. 다음 질문 드리겠습니다.', '좋습니다.'];
  const catName = id => S.interview.categories.find(c => c.id === id)?.name || '';

  for (let i = 0; i < S.questions.length && !S.aborted; i++) {
    const q = S.questions[i];
    $('qProgress').textContent = `질문 ${i + 1} / ${S.questions.length}`;
    $('qCategory').textContent = catName(q.category);
    const item = {
      question: q.text, category: q.category, categoryName: catName(q.category), intent: q.intent,
      points: q.points, basis: q.basis, bankId: q.bankId, startMs: S.recorder.now()
    };
    if (i > 0) await say(pick(acks));
    await say(q.text);
    if (S.aborted) break;
    const a1 = await listenAnswer(q.text);
    item.answer = a1.text;
    let metrics = a1.metrics;

    if (st.useFollowUp && q.category !== 'closing' && !S.aborted) {
      stageStatus('면접관이 답변을 듣고 생각 중…');
      const fu = await getFollowUp({ interview: S.interview, question: q, answer: a1.text, mode: st.mode, material: S.material });
      if (fu && !S.aborted) {
        item.followUp = fu;
        await say(fu);
        const a2 = await listenAnswer(fu);
        item.followUpAnswer = a2.text;
        metrics = mergeMetrics(metrics, a2.metrics);
      }
    }
    item.metrics = metrics;
    item.endMs = S.recorder.now();
    S.items.push(item);
  }
  if (!S.aborted) await say('네, 이것으로 면접을 마치겠습니다. 수고하셨습니다.');
  await finishInterview();
}

$('doneAnswer').onclick = () => S.endAnswer?.('done');
$('repeatQ').onclick = () => S.repeat?.();
$('quitInterview').onclick = () => {
  if (!confirm('면접을 끝낼까요? 지금까지 답변한 내용으로 리포트를 만들어요.')) return;
  S.aborted = true;
  S.interviewer.stop();
  S.endAnswer?.('abort');
};
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && $('view-interview').classList.contains('active') && !$('doneAnswer').disabled) {
    e.preventDefault();
    S.endAnswer?.('done');
  }
});

/* ───────── 4. 분석 · 리포트 ───────── */
async function finishInterview() {
  clearInterval(S.clock);
  $('recDot').classList.remove('on');
  S.interviewer.stop();
  const blob = await S.recorder.stop();
  S.face?.stopRecording();
  show('analyzing');

  if (!S.items.length) {
    alert('답변한 질문이 없어서 리포트를 만들 수 없어요.');
    S.leaving = true;
    location.reload();
    return;
  }
  const overall = S.face ? (S.face.summarize(0) || {}) : {};
  const timeline = S.face ? S.face.timeline(120) : [];
  const totalMs = S.recorder.now();

  // 카메라 끄기
  S.stream.getTracks().forEach(t => t.stop());
  S.meter?.close(); S.face?.destroy();

  $('analyzeStatus').textContent = isAI() ? 'AI가 답변 내용을 평가하고 있어요… (30초 정도 걸릴 수 있어요)' : '기본 기준으로 평가하고 있어요…';
  const lite = { id: S.interview.id, name: S.interview.name, criteria: S.interview.criteria };
  const result = await evaluate(lite, S.settings, S.items, overall);
  const videoUrl = blob.size ? URL.createObjectURL(blob) : null;

  renderReport($('reportRoot'), {
    interview: S.interview, settings: S.settings, items: S.items, result, overall,
    videoUrl, timeline, totalMs, ai: !result.offline
  }, {
    print: () => window.print(),
    download: () => {
      const a = document.createElement('a');
      a.href = videoUrl;
      a.download = `모의면접_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.webm`;
      a.click();
    },
    again: () => { if (confirm('처음 화면으로 돌아가요. 녹화 영상이 필요하면 먼저 저장해 주세요.')) { S.leaving = true; location.reload(); } }
  });

  const hist = JSON.parse(localStorage.getItem('mi_history') || '[]');
  hist.unshift({
    date: new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    type: S.typeMeta.short, target: S.settings.fields.target || '', score: result.overall?.score ?? 0, grade: result.overall?.grade || '-'
  });
  localStorage.setItem('mi_history', JSON.stringify(hist.slice(0, 20)));
  show('report');
}

window.addEventListener('beforeunload', e => {
  if (!S.leaving && ($('view-interview').classList.contains('active') || $('view-report').classList.contains('active'))) { e.preventDefault(); e.returnValue = ''; }
});

initHome().catch(e => { console.error(e); alert('초기화 오류: ' + e.message); });
