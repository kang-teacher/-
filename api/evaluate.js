// 면접 평가: 답변 내용 + 말하기·비언어 수치를 바탕으로 리포트를 만들어요.
import { askClaudeJSON, readBody, send, handleError, clip } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const { interview, settings = {}, items = [], overall = {} } = await readBody(req);
    if (!interview || !items.length) return send(res, 400, { error: '평가할 답변이 없어요.' });

    const criteria = (interview.criteria || []).map(c => `- ${c.id} | ${c.name} (${c.weight}%) : ${c.desc}`).join('\n');
    const fields = Object.entries(settings.fields || {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ');

    const qa = items.map((it, i) => {
      const m = it.metrics || {};
      return `### Q${i + 1} [${it.category || ''}] ${it.question}
의도: ${it.intent || ''}
답변: ${clip(it.answer, 2500) || '(답변 없음)'}
${it.followUp ? `꼬리질문: ${it.followUp}\n꼬리 답변: ${clip(it.followUpAnswer, 1500) || '(답변 없음)'}` : ''}
수치: 답변시간 ${m.durationSec ?? '-'}초, 첫 발화까지 ${m.latencySec ?? '-'}초, 말속도 ${m.spm ?? '-'}음절/분, 습관어 ${m.fillers ?? '-'}회, 최장 침묵 ${m.longestPauseSec ?? '-'}초, 카메라 응시 ${m.eyeContact ?? '-'}%, 미소 ${m.smile ?? '-'}%, 고개 흔들림 ${m.headMotion ?? '-'}`;
    }).join('\n\n');

    const system = `당신은 ${interview.name} 평가 전문가이자 학생을 돕는 진로 교사입니다.
학생의 모의 면접 기록을 보고 실제 면접관 기준으로 공정하게 평가하되, 학생이 다음 연습에서 바로 고칠 수 있게 구체적으로 피드백합니다.
- 점수는 0~100 정수. 답변이 없거나 매우 짧으면 낮게 주세요. 후하게 주지 마세요.
- 피드백은 학생에게 말하듯 쉬운 존댓말, 각 항목 1~2문장.
- betterAnswer는 모범 답안 전체가 아니라 '이렇게 구성하면 좋다'는 방향과 예시 첫 문장.
- 말하기·비언어 수치 기준: 말속도 260~360음절/분 적정, 습관어 답변당 3회 이하, 첫 발화 3초 이내, 카메라 응시 60% 이상 양호.
- 음성 인식 특성상 습관어가 일부 빠지거나 오타가 있을 수 있음을 감안하세요.
- 반드시 JSON만 출력하세요.`;

    const user = `면접 유형: ${interview.name} / ${fields || ''} / 모드: ${settings.mode === 'pressure' ? '압박' : '일반'}
[평가 기준]
${criteria}

[전체 비언어 요약]
카메라 응시 ${overall.eyeContact ?? '-'}%, 얼굴 인식 ${overall.facePresent ?? '-'}%, 미소 ${overall.smile ?? '-'}%, 고개 흔들림 ${overall.headMotion ?? '-'}, 분당 눈 깜빡임 ${overall.blinkPerMin ?? '-'}회

[질문과 답변]
${qa}

출력 형식:
{"overall":{"score":0,"grade":"A~E","summary":"총평 2~3문장"},
"criteria":[{"id":"기준id","name":"기준명","score":0,"comment":"설명"}],
"questions":[{"index":1,"score":0,"good":"잘한 점","improve":"고칠 점","betterAnswer":"구성 방향과 예시 첫 문장"}],
"delivery":"말하기(속도·습관어·침묵) 피드백",
"nonverbal":"시선·표정·자세 피드백",
"nextSteps":["다음 연습 과제1","과제2","과제3"]}`;

    const out = await askClaudeJSON({ system, user, maxTokens: 4000, temperature: 0.4 });
    send(res, 200, out);
  } catch (e) {
    handleError(res, e);
  }
}
