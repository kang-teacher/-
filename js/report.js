// 결과 리포트 화면
import { judge } from './analysis.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const colorOf = s => s >= 80 ? 'var(--good)' : s >= 60 ? 'var(--primary)' : s >= 45 ? 'var(--warn)' : 'var(--bad)';

function metricCard(label, value, unit, key, hint) {
  const j = judge(key, value);
  return `<div class="metric ${j}"><div class="label">${label}</div><div class="value">${value == null ? '-' : value}<small>${value == null ? '' : unit}</small></div><div class="hint muted">${hint}</div></div>`;
}

function timelineSvg(tl, items, totalMs) {
  if (!tl.length) return '<p class="muted small">얼굴 분석 데이터가 없어요.</p>';
  const w = 600, h = 70, bw = w / tl.length;
  const bars = tl.map((b, i) => `<rect x="${(i * bw).toFixed(1)}" y="${(h - 10 - b.eye * (h - 20)).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${(b.eye * (h - 20)).toFixed(1)}" fill="#2f5bea" opacity=".75"/>`).join('');
  const marks = items.map((it, i) => {
    const x = totalMs ? (it.startMs / totalMs) * w : 0;
    return `<line x1="${x}" x2="${x}" y1="0" y2="${h}" stroke="#d98a10" stroke-dasharray="3 3"/><text x="${x + 3}" y="10" font-size="10" fill="#d98a10">Q${i + 1}</text>`;
  }).join('');
  return `<svg class="timeline" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${bars}${marks}<line x1="0" x2="${w}" y1="${h - 10}" y2="${h - 10}" stroke="#ccd"/></svg>
  <p class="muted small">파란 막대: 시간대별 카메라 응시 비율 · 점선: 질문 시작 지점</p>`;
}

export function renderReport(root, data, handlers) {
  const { interview, settings, items, result, overall, videoUrl, timeline, totalMs, ai } = data;
  const r = result;
  const sc = r.overall?.score ?? 0;
  const sumM = key => {
    const v = items.map(it => it.metrics[key]).filter(x => x != null);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  };
  const totalFillers = items.reduce((a, it) => a + (it.metrics.fillers || 0), 0);
  const target = settings.fields?.target ? ` · ${esc(settings.fields.target)}` : '';

  root.innerHTML = `
  <div class="panel">
    <div class="row between no-print">
      <h2>📋 면접 결과 리포트</h2>
      <div class="row">
        <button class="btn ghost small" data-act="print">인쇄 / PDF</button>
        ${videoUrl ? '<button class="btn ghost small" data-act="download">녹화 영상 저장</button>' : ''}
        <button class="btn primary small" data-act="again">다시 연습하기</button>
      </div>
    </div>
    <p class="muted">${esc(interview.name)}${target} · ${new Date().toLocaleString('ko-KR')} · ${items.length}문항 · ${settings.mode === 'pressure' ? '압박 면접' : '일반 면접'} · ${r.offline ? '기본 평가' : 'AI 평가'}</p>
    <div class="report-head">
      <div class="score-ring" style="--p:${sc}"><div><b>${sc}</b><span>등급 ${esc(r.overall?.grade || '-')}</span></div></div>
      <div>
        <p style="font-size:1.05rem">${esc(r.overall?.summary)}</p>
        <div class="bars">
          ${(r.criteria || []).map(c => `
            <div class="bar-row"><span>${esc(c.name)}</span><div class="bar"><div style="width:${c.score}%;background:${colorOf(c.score)}"></div></div><b>${c.score}</b>
            <div class="bar-comment">${esc(c.comment)}</div></div>`).join('')}
        </div>
      </div>
    </div>
  </div>

  <div class="panel">
    <h2>🗣️ 말하기</h2>
    <div class="metric-grid">
      ${metricCard('말 속도', sumM('spm'), '음절/분', 'spm', '적정 260~360')}
      ${metricCard('습관어(음, 어…)', totalFillers, '회', 'fillers', '문항당 3회 이하 권장')}
      ${metricCard('첫마디까지', sumM('latencySec'), '초', 'latencySec', '3초 이내 권장')}
      ${metricCard('최장 침묵', Math.max(0, ...items.map(it => it.metrics.longestPauseSec || 0)), '초', 'longestPauseSec', '3초 이하 권장')}
    </div>
    <p>${esc(r.delivery)}</p>
    <p class="muted small">※ 음성 인식은 '음, 어' 같은 소리를 일부 빼고 적을 수 있어 실제 습관어는 더 많을 수 있어요.</p>
  </div>

  <div class="panel">
    <h2>👀 시선·표정·자세</h2>
    <div class="metric-grid">
      ${metricCard('카메라 응시', overall.eyeContact, '%', 'eyeContact', '60% 이상 양호')}
      ${metricCard('미소 비율', overall.smile, '%', 'smile', '자연스러운 미소 10% 이상')}
      ${metricCard('고개 흔들림', overall.headMotion, '°/초', 'headMotion', '낮을수록 안정적')}
      ${metricCard('얼굴 인식', overall.facePresent, '%', 'facePresent', '화면 안에 머문 비율')}
    </div>
    ${timelineSvg(timeline, items, totalMs)}
    <p>${esc(r.nonverbal)}</p>
  </div>

  <div class="panel">
    <h2>💬 문항별 피드백</h2>
    ${items.map((it, i) => {
      const q = (r.questions || []).find(x => x.index === i + 1) || {};
      const m = it.metrics;
      return `<details class="qa" ${i === 0 ? 'open' : ''}>
        <summary><span class="tag">Q${i + 1} ${esc(it.categoryName || '')}</span> ${esc(it.question)} <span class="qscore">${q.score ?? '-'}점</span></summary>
        <div class="body">
          ${it.basis ? `<p class="muted small">📎 자료 근거: ${esc(it.basis)}</p>` : ''}
          <div class="answer">${esc(it.answer) || '<span class="muted">(인식된 답변 없음)</span>'}</div>
          ${it.followUp ? `<p class="fb"><b>↳ 꼬리질문:</b> ${esc(it.followUp)}</p><div class="answer">${esc(it.followUpAnswer) || '<span class="muted">(인식된 답변 없음)</span>'}</div>` : ''}
          <p class="muted small">⏱ ${m.durationSec ?? '-'}초 · 속도 ${m.spm ?? '-'}음절/분 · 습관어 ${m.fillers ?? 0}회 · 응시 ${m.eyeContact ?? '-'}%${videoUrl ? ` · <a href="#" data-seek="${it.startMs}">영상에서 보기</a>` : ''}</p>
          <p class="fb">👍 <b>잘한 점</b> ${esc(q.good)}</p>
          <p class="fb">🔧 <b>고칠 점</b> ${esc(q.improve)}</p>
          <p class="fb">💡 <b>이렇게 답해보세요</b> ${esc(q.betterAnswer)}</p>
        </div>
      </details>`;
    }).join('')}
  </div>

  ${videoUrl ? `
  <div class="panel no-print">
    <h2>🎬 녹화 다시 보기</h2>
    <div class="replay">
      <video id="replayVideo" src="${videoUrl}" controls playsinline></video>
      <ul class="chapters">${items.map((it, i) => `<li><button data-seek="${it.startMs}"><b>${fmtTime(it.startMs)}</b> Q${i + 1}. ${esc(it.question)}</button></li>`).join('')}</ul>
    </div>
    <p class="muted small">녹화 영상은 이 컴퓨터의 브라우저에만 있어요. 페이지를 닫기 전에 필요하면 저장하세요.</p>
  </div>` : ''}

  <div class="panel">
    <h2>🎯 다음 연습 과제</h2>
    <ol class="next-steps">${(r.nextSteps || []).map(s => `<li>${esc(s)}</li>`).join('')}</ol>
    ${!ai ? '<p class="notice">지금은 기본 평가 모드예요. .env에 Claude API 키를 넣으면 답변 내용을 AI가 읽고 자세히 평가해요.</p>' : ''}
  </div>`;

  // MediaRecorder로 만든 webm은 길이 정보가 없어 처음엔 탐색이 안 되므로 한 번 끝까지 이동시켜 길이를 계산해요.
  const rv = root.querySelector('#replayVideo');
  if (rv) rv.addEventListener('loadedmetadata', () => {
    if (rv.duration === Infinity || isNaN(rv.duration)) {
      rv.currentTime = 1e101;
      rv.addEventListener('timeupdate', function fix() { rv.removeEventListener('timeupdate', fix); rv.currentTime = 0; });
    }
  });

  root.onclick = e => {
    const seek = e.target.closest('[data-seek]');
    if (seek) {
      e.preventDefault();
      const v = root.querySelector('#replayVideo');
      if (v) { v.currentTime = Number(seek.dataset.seek) / 1000; v.play(); v.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) handlers[act]?.();
  };
}
