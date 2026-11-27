// 로컬 테스트용 서버 (Node.js 18 이상, 설치할 패키지 없음)
// 실행: npm start  →  http://localhost:3000
// Vercel에 배포하면 이 파일 대신 api/ 폴더가 서버리스 함수로 동작해요.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

// .env 파일 읽기
try {
  const env = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
  for (const line of env.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* .env 없음 */ }

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

function wrapRes(res) {
  res.status = code => { res.statusCode = code; return res; };
  res.json = obj => {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

async function handleApi(req, res, name) {
  const file = path.join(ROOT, 'api', name + '.js');
  if (name.startsWith('_') || !fs.existsSync(file)) return wrapRes(res).status(404).json({ error: 'not found' });
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
  const mod = await import(pathToFileURL(file).href);
  await mod.default(req, wrapRes(res));
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const apiMatch = url.pathname.match(/^\/api\/([\w-]+)$/);
    if (apiMatch) return await handleApi(req, res, apiMatch[1]);

    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT) || /[\\/](api|node_modules)[\\/]|[\\/]\.env/.test(file.slice(ROOT.length))) {
      res.statusCode = 403; return res.end('forbidden');
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.statusCode = 404; return res.end('not found'); }
      res.setHeader('content-type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
      res.setHeader('content-length', st.size);
      fs.createReadStream(file).pipe(res);
    });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) { res.statusCode = 500; res.end('server error'); }
  }
});

server.listen(PORT, () => {
  const key = process.env.ANTHROPIC_API_KEY ? 'AI 모드 (Claude 연결됨)' : '오프라인 모드 (API 키 없음: 질문 은행+기본 평가만 사용)';
  console.log(`\n  모의 면접 서버 실행 중 → http://localhost:${PORT}`);
  console.log(`  ${key}\n  종료: Ctrl + C\n`);
});
