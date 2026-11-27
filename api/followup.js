// 꼬리질문: 학생의 답변을 듣고 추가 질문이 필요한지 판단해요.
import { askClaudeJSON, readBody, send, handleError, clip } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const { interviewName, question, answer, mode, material } = await readBody(req);
    const system = `당신은 ${interviewName || '면접'}의 면접관입니다. 지원자의 답변을 듣고 꼬리질문을 할지 정합니다.
- 답변이 추상적이거나, 근거·사례가 없거나, 흥미로운 지점이 있으면 꼬리질문을 1개 만드세요.
- 답변이 충분히 구체적이면 꼬리질문 없이 넘어가세요(followUp을 null).
- 답변이 거의 없거나 "모르겠다"면, 부담을 줄여 다시 답할 수 있게 쉽게 바꾼 질문을 하세요.
- 꼬리질문은 존댓말 구어체 1문장, 답변 속 표현을 직접 인용해서 이어가세요.
- ${mode === 'pressure' ? '압박 면접: 답변의 허점을 날카롭게 짚으세요. 인격 공격은 금지.' : '정중한 톤.'}
- 반드시 JSON만 출력: {"followUp": "질문" 또는 null, "reason": "짧은 이유"}`;
    const user = `[질문] ${question?.text || ''}
[질문 의도] ${question?.intent || ''}
[지원자 답변] ${clip(answer, 3000) || '(답변 없음)'}
${material ? `[참고: 지원자 자료 일부]\n${clip(material, 2000)}` : ''}`;
    const out = await askClaudeJSON({ system, user, maxTokens: 400, temperature: 0.6 });
    send(res, 200, { followUp: out.followUp || null, reason: out.reason || '' });
  } catch (e) {
    handleError(res, e);
  }
}
