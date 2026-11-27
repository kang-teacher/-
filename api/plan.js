// 면접 질문 목록 생성: 질문 은행 + 학생 자료를 바탕으로 Claude가 면접 순서를 짜요.
import { askClaudeJSON, readBody, send, handleError, clip } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const { interview, settings = {}, material = '' } = await readBody(req);
    if (!interview) return send(res, 400, { error: 'interview 필요' });

    const count = Math.min(Math.max(Number(settings.count) || 6, 3), 12);
    const bank = (interview.questions || []).map(q =>
      `- [${q.id}|${q.category}] ${q.text} (의도: ${q.intent})`).join('\n');
    const cats = (interview.categories || []).map(c => `${c.id}=${c.name}`).join(', ');
    const fields = Object.entries(settings.fields || {}).filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`).join('\n') || '(입력 없음)';
    const hasMaterial = material && material.trim().length > 30;

    const system = `당신은 한국의 ${interview.name} 전문 면접관이자 진로 교사입니다.
학생이 실전처럼 연습할 수 있도록 실제 면접에서 나올 법한 질문 목록을 만듭니다.
규칙:
- 질문은 존댓말, 구어체, 한 번에 소리 내어 읽기 좋은 1~2문장.
- 첫 질문은 도입(intro), 마지막 질문은 마무리(closing) 카테고리.
- 질문 은행을 기본으로 하되 지원처·직무에 맞게 자연스럽게 다듬어도 됩니다.
- ${hasMaterial ? `학생 자료가 있으므로 전체의 40~60%는 자료의 구체적 내용(활동명, 과목, 경험)을 직접 언급하는 질문으로 만드세요. basis에 근거가 된 자료 내용을 짧게 적으세요.` : '학생 자료가 없으므로 질문 은행 중심으로 구성하세요.'}
- ${settings.mode === 'pressure' ? '압박 면접 모드: 일부 질문은 약점이나 모순을 짚는 날카로운 질문으로 만드세요. 단, 인격을 공격하지 마세요.' : '일반 면접 모드: 정중하고 차분한 톤.'}
- ${interview.id === 'public' ? '블라인드 채용 원칙: 출신 학교, 가족, 외모, 나이 등 직무와 무관한 개인 정보는 묻지 마세요.' : '개인 신상(가족, 외모, 경제 사정)은 묻지 마세요.'}
- 반드시 JSON만 출력하세요.`;

    const user = `면접 유형: ${interview.name}
카테고리: ${cats}
지원 정보:
${fields}
질문 수: ${count}개

[질문 은행]
${bank}

[학생 자료]
${hasMaterial ? clip(material, 12000) : '(없음)'}

다음 형식으로 출력:
{"questions":[{"text":"질문","category":"카테고리id","source":"bank 또는 material","bankId":"은행 질문 id 또는 null","intent":"질문 의도","basis":"자료 근거 또는 빈 문자열","points":["좋은 답변의 핵심 1","핵심 2"]}]}`;

    const out = await askClaudeJSON({ system, user, maxTokens: 3000, temperature: 0.8 });
    const questions = (out.questions || []).filter(q => q && q.text).slice(0, count);
    if (!questions.length) throw new Error('질문을 만들지 못했어요.');
    send(res, 200, { questions });
  } catch (e) {
    handleError(res, e);
  }
}
