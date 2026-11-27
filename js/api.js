// 서버 API 호출. API 키가 없거나 실패하면 오프라인 방식으로 대신해요.
import { offlineEvaluate } from './analysis.js';

let status = { ai: false };

export async function checkStatus() {
  try {
    const r = await fetch('/api/status');
    status = await r.json();
  } catch { status = { ai: false, noServer: true }; }
  return status;
}
export const isAI = () => status.ai;

async function post(name, body) {
  const r = await fetch('/api/' + name, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// 자료에서 질문거리가 될 만한 문장을 골라요 (오프라인용)
function materialQuestions(material, n) {
  if (!material || n <= 0) return [];
  const keys = /(활동|동아리|탐구|보고서|프로젝트|봉사|자격증|실습|대회|수상|발표|캠프|독서|연구|실험|리더|회장|부장|멘토|공모전|취득|인턴|아르바이트)/;
  const sents = material.split(/[\n.!?。]+/).map(s => s.trim()).filter(s => s.length >= 12 && s.length <= 90 && keys.test(s));
  const forms = [
    s => `자료에 "${s}"라고 되어 있는데, 이 경험을 구체적으로 설명해 주세요.`,
    s => `"${s}" 부분에서 본인이 맡은 역할과 배운 점은 무엇인가요?`,
    s => `"${s}"라는 내용이 있네요. 그 과정에서 가장 어려웠던 점은 무엇이었나요?`
  ];
  return shuffle([...new Set(sents)]).slice(0, n).map((s, i) => ({
    text: forms[i % forms.length](s.length > 45 ? s.slice(0, 45) + '…' : s),
    category: 'record', source: 'material', intent: '자료 내용의 실제 경험 확인', basis: s, points: ['본인의 역할', '구체적 과정', '배운 점']
  }));
}

function offlinePlan(interview, settings, material) {
  const count = Number(settings.count) || 7;
  const byCat = {};
  interview.questions.forEach(q => (byCat[q.category] ||= []).push(q));
  const pickOne = cat => shuffle(byCat[cat] || [])[0];
  const intro = pickOne('intro'), closing = pickOne('closing');
  const middleCats = interview.categories.filter(c => c.id !== 'intro' && c.id !== 'closing').map(c => c.id);
  const fromMat = materialQuestions(material, Math.floor((count - 2) / 2));
  const middle = [];
  const pools = Object.fromEntries(middleCats.map(c => [c, shuffle(byCat[c] || [])]));
  let k = 0;
  while (middle.length < count - 2 - fromMat.length && k < 200) {
    const c = middleCats[k % middleCats.length];
    const q = pools[c].shift();
    if (q) middle.push(q);
    k++;
  }
  const toItem = q => q && ({ text: q.text, category: q.category, source: 'bank', bankId: q.id, intent: q.intent, points: q.points, basis: '' });
  const mixed = [];
  middle.forEach((q, i) => { mixed.push(toItem(q)); if (fromMat[i]) mixed.push(fromMat[i]); });
  fromMat.slice(middle.length).forEach(q => mixed.push(q));
  return [toItem(intro), ...mixed, toItem(closing)].filter(Boolean).slice(0, count);
}

export async function planQuestions(interview, settings, material) {
  if (status.ai) {
    try {
      const d = await post('plan', { interview, settings, material });
      return { questions: d.questions, ai: true };
    } catch (e) { console.warn('AI 질문 생성 실패, 질문 은행 사용', e); }
  }
  return { questions: offlinePlan(interview, settings, material), ai: false };
}

export async function getFollowUp({ interview, question, answer, mode, material }) {
  if (status.ai) {
    try {
      const d = await post('followup', { interviewName: interview.name, question, answer, mode, material: material?.slice(0, 2000) });
      return d.followUp;
    } catch (e) { console.warn('꼬리질문 실패', e); }
  }
  // 오프라인: 답변이 짧거나 은행에 준비된 꼬리질문이 있으면 사용
  const bankQ = interview.questions.find(q => q.id === question.bankId);
  const options = bankQ?.followUps || [];
  const short = answer.replace(/\s/g, '').length < 60;
  if (!answer.trim()) return '천천히 생각해도 괜찮습니다. 떠오르는 경험 하나만 짧게 말씀해 주시겠어요?';
  if (short) return options[0] || '조금 더 구체적으로, 실제 경험을 예로 들어 말씀해 주시겠어요?';
  if (options.length && Math.random() < 0.45) return options[Math.floor(Math.random() * options.length)];
  return null;
}

export async function evaluate(interview, settings, items, overall) {
  if (status.ai) {
    try {
      const d = await post('evaluate', { interview, settings, items, overall });
      if (d && d.overall) return d;
    } catch (e) { console.warn('AI 평가 실패, 기본 평가 사용', e); }
  }
  return offlineEvaluate(interview, items, overall);
}
