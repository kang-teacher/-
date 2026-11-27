// 말하기 수치 계산과, API 키가 없을 때 쓰는 기본 평가

const FILLER_RE = /^(음+|어+|엄+|아+|으+|그+|저기|저|약간|뭐랄까|뭐지|막|이제|그러니까|그니까|좀|뭐)$/;

export function countSyllables(text) {
  const hangul = (text.match(/[가-힣]/g) || []).length;
  const latinWords = (text.match(/[A-Za-z]+/g) || []).length * 2;
  const digits = (text.match(/\d/g) || []).length;
  return hangul + latinWords + digits;
}

export function countFillers(text) {
  return text.split(/\s+/).map(w => w.replace(/[.,!?~…]/g, '')).filter(w => FILLER_RE.test(w)).length;
}

// 한 답변의 수치 정리 (voice: VoiceMeter 결과, vision: FaceAnalyzer 요약)
export function answerMetrics(text, voice, vision) {
  const syl = countSyllables(text);
  const span = voice?.speakingSpanSec || 0;
  return {
    durationSec: voice?.durationSec ?? null,
    latencySec: voice?.latencySec ?? null,
    longestPauseSec: voice?.longestPauseSec ?? null,
    longPauses: voice?.longPauses ?? null,
    chars: text.replace(/\s/g, '').length,
    spm: span > 3 && syl > 5 ? Math.round(syl / (span / 60)) : null,
    fillers: countFillers(text),
    eyeContact: vision?.eyeContact ?? null,
    facePresent: vision?.facePresent ?? null,
    smile: vision?.smile ?? null,
    headMotion: vision?.headMotion ?? null,
    blinkPerMin: vision?.blinkPerMin ?? null
  };
}

// 본 질문 + 꼬리질문 답변 수치 합치기
export function mergeMetrics(a, b) {
  if (!b) return a;
  const w = (x, y, wa, wb) => (x == null ? y : y == null ? x : Math.round((x * wa + y * wb) / (wa + wb)));
  const da = a.durationSec || 1, db = b.durationSec || 1;
  return {
    durationSec: +((a.durationSec || 0) + (b.durationSec || 0)).toFixed(1),
    latencySec: a.latencySec,
    longestPauseSec: Math.max(a.longestPauseSec || 0, b.longestPauseSec || 0),
    longPauses: (a.longPauses || 0) + (b.longPauses || 0),
    chars: (a.chars || 0) + (b.chars || 0),
    spm: w(a.spm, b.spm, da, db),
    fillers: (a.fillers || 0) + (b.fillers || 0),
    eyeContact: w(a.eyeContact, b.eyeContact, da, db),
    facePresent: w(a.facePresent, b.facePresent, da, db),
    smile: w(a.smile, b.smile, da, db),
    headMotion: a.headMotion == null ? b.headMotion : b.headMotion == null ? a.headMotion : +((a.headMotion * da + b.headMotion * db) / (da + db)).toFixed(1),
    blinkPerMin: w(a.blinkPerMin, b.blinkPerMin, da, db)
  };
}

// 수치별 판정 (리포트 색상용)
export function judge(key, v) {
  if (v == null) return 'none';
  switch (key) {
    case 'spm': return v >= 260 && v <= 360 ? 'good' : (v >= 220 && v <= 400 ? 'warn' : 'bad');
    case 'fillers': return v <= 3 ? 'good' : v <= 6 ? 'warn' : 'bad';
    case 'latencySec': return v <= 3 ? 'good' : v <= 6 ? 'warn' : 'bad';
    case 'longestPauseSec': return v <= 3 ? 'good' : v <= 6 ? 'warn' : 'bad';
    case 'eyeContact': return v >= 60 ? 'good' : v >= 40 ? 'warn' : 'bad';
    case 'smile': return v >= 10 ? 'good' : v >= 3 ? 'warn' : 'bad';
    case 'headMotion': return v <= 12 ? 'good' : v <= 22 ? 'warn' : 'bad';
    case 'facePresent': return v >= 90 ? 'good' : v >= 70 ? 'warn' : 'bad';
    default: return 'none';
  }
}

const clamp = (x, a = 0, b = 100) => Math.max(a, Math.min(b, Math.round(x)));

function contentScore(text) {
  const n = text.replace(/\s/g, '').length;
  let s = n < 20 ? 15 : n < 80 ? 40 : n < 160 ? 60 : n < 600 ? 75 : 68;
  if (/예를 들|경험|때|당시|직접|실제로/.test(text)) s += 7;
  if (/결과|배웠|느꼈|깨달|성장|덕분/.test(text)) s += 6;
  if (/첫째|먼저|두 가지|세 가지|결론|그래서|때문에|따라서/.test(text)) s += 5;
  return clamp(s);
}

function deliveryScore(m) {
  let s = 85;
  if (judge('spm', m.spm) === 'warn') s -= 8; if (judge('spm', m.spm) === 'bad') s -= 16;
  if (m.fillers > 3) s -= Math.min(20, (m.fillers - 3) * 4);
  if (m.latencySec > 3) s -= m.latencySec > 6 ? 14 : 7;
  if (m.longestPauseSec > 4) s -= 8;
  if (!m.chars) s = 20;
  return clamp(s);
}

function nonverbalScore(m) {
  if (m.eyeContact == null) return 60;
  let s = 30 + m.eyeContact * 0.55;
  if (m.smile >= 10) s += 8;
  if (judge('headMotion', m.headMotion) === 'good') s += 7;
  if (judge('headMotion', m.headMotion) === 'bad') s -= 8;
  return clamp(s);
}

const grade = s => s >= 90 ? 'A' : s >= 80 ? 'B' : s >= 70 ? 'C' : s >= 60 ? 'D' : 'E';

// API 키가 없을 때의 기본 평가 (AI 평가와 같은 모양으로 반환)
export function offlineEvaluate(interview, items, overall) {
  const qs = items.map((it, i) => {
    const text = [it.answer, it.followUpAnswer].filter(Boolean).join(' ');
    const m = it.metrics;
    const c = contentScore(text), d = deliveryScore(m), n = nonverbalScore(m);
    const score = clamp(c * 0.6 + d * 0.25 + n * 0.15);
    const improve = [];
    if (m.chars < 80) improve.push('답변이 짧아요. 경험 사례를 하나 넣어 1분 정도로 말해보세요.');
    if (!/예를 들|경험|때|당시|직접/.test(text)) improve.push('구체적인 경험(언제, 무엇을, 어떻게)을 넣어보세요.');
    if (m.fillers > 3) improve.push(`'음, 어' 같은 습관어가 ${m.fillers}회 나왔어요.`);
    if (m.latencySec > 4) improve.push('첫마디까지 시간이 걸렸어요. "네, 저는 ~라고 생각합니다"로 바로 시작해보세요.');
    return {
      index: i + 1, score,
      good: c >= 70 ? '분량이 충분하고 내용 전개가 갖춰져 있어요.' : (d >= 75 ? '말하는 속도와 흐름이 안정적이었어요.' : '끝까지 답변을 마친 점이 좋아요.'),
      improve: improve.join(' ') || '좋아요. 결론을 첫 문장에 두면 더 분명해져요.',
      betterAnswer: (it.points?.length ? `핵심: ${it.points.join(', ')}. ` : '') + '결론 → 경험 사례 → 배운 점 → 지원처와 연결 순서로 말해보세요.'
    };
  });
  const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const total = clamp(avg(qs.map(q => q.score)));
  const all = items.map(it => it.metrics);
  const dAvg = clamp(avg(all.map(deliveryScore)));
  const nAvg = clamp(avg(all.map(nonverbalScore)));
  const criteria = (interview.criteria || []).map(c => {
    const s = /communication|attitude/.test(c.id) ? clamp((dAvg + nAvg + total) / 3) : clamp(total + (Math.random() * 6 - 3));
    return { id: c.id, name: c.name, score: s, comment: /communication|attitude/.test(c.id) ? '말하기·시선 수치를 함께 반영했어요.' : '답변 분량과 사례 포함 여부로 추정한 점수예요.' };
  });
  const fill = all.reduce((a, m) => a + (m.fillers || 0), 0);
  const spmList = all.map(m => m.spm).filter(Boolean);
  const spm = spmList.length ? Math.round(avg(spmList)) : null;
  return {
    offline: true,
    overall: { score: total, grade: grade(total), summary: `기본 평가 기준으로 ${total}점이에요. (API 키를 연결하면 답변 내용까지 AI가 자세히 평가해요.)` },
    criteria,
    questions: qs,
    delivery: spm == null
      ? `습관어 총 ${fill}회. 말한 내용이 충분히 인식되지 않아 말 속도는 계산하지 못했어요.`
      : `평균 말 속도 ${spm}음절/분, 습관어 총 ${fill}회. ${spm > 360 ? '조금 빠르니 문장 사이에 쉼을 넣어보세요.' : spm < 260 ? '조금 느려요. 자신 있게 이어 말해보세요.' : '속도는 적당해요.'}`,
    nonverbal: overall.eyeContact == null
      ? '얼굴 분석 데이터가 없어 시선·표정은 평가하지 못했어요. 녹화 영상으로 직접 확인해 보세요.'
      : `카메라 응시 ${overall.eyeContact}%, 미소 ${overall.smile ?? '-'}%. ${overall.eyeContact < 60 ? '답할 때 화면 속 면접관보다 카메라 렌즈를 보는 연습을 해보세요.' : '시선 처리가 안정적이에요.'}`,
    nextSteps: ['모든 답변을 "결론 먼저"로 시작하기', '경험 질문은 상황-행동-결과 순서로 1분 안에 말하기', '녹화 영상을 보고 시선이 흔들린 구간 확인하기']
  };
}
