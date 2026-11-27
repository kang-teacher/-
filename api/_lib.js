// 공통 도우미: Claude API 호출, JSON 파싱, 요청 처리
// 이 파일은 이름이 _ 로 시작해서 Vercel에서 API 경로로 노출되지 않아요.

const API_URL = 'https://api.anthropic.com/v1/messages';

export function hasKey() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function modelName() {
  return process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return {};
}

export function send(res, status, data) {
  res.status(status).json(data);
}

// Claude에게 요청하고 응답에서 JSON 객체를 꺼내요.
export async function askClaudeJSON({ system, user, maxTokens = 2000, temperature = 0.7 }) {
  if (!hasKey()) {
    const err = new Error('NO_API_KEY');
    err.code = 'NO_API_KEY';
    throw err;
  }
  const r = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: modelName(),
      max_tokens: maxTokens,
      temperature,
      system,
      messages: [{ role: 'user', content: user }]
    })
  });
  if (!r.ok) {
    const text = await r.text();
    const err = new Error(`Claude API ${r.status}: ${text.slice(0, 300)}`);
    err.code = 'API_ERROR';
    throw err;
  }
  const data = await r.json();
  const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
  return extractJSON(text);
}

export function extractJSON(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('JSON 응답을 찾지 못했어요.');
  return JSON.parse(raw.slice(start, end + 1));
}

export function handleError(res, e) {
  console.error('[api]', e.message);
  if (e.code === 'NO_API_KEY') return send(res, 503, { error: 'NO_API_KEY' });
  return send(res, 500, { error: e.message || 'SERVER_ERROR' });
}

export function clip(s, n) {
  s = String(s || '');
  return s.length > n ? s.slice(0, n) + '…(이하 생략)' : s;
}
