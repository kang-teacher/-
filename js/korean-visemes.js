// 한국어 문장을 3D 아바타 입모양(Oculus viseme)으로 바꿔요.
// 한글 음절을 초성·중성·종성으로 나눠서 각각 비슷한 입모양에 대응시킵니다.

const CHO = ['kk','kk','nn','DD','DD','RR','PP','PP','PP','SS','SS',null,'CH','CH','CH','kk','DD','PP',null];
//          ㄱ   ㄲ   ㄴ   ㄷ   ㄸ   ㄹ   ㅁ   ㅂ   ㅃ   ㅅ   ㅆ   ㅇ   ㅈ   ㅉ   ㅊ   ㅋ   ㅌ   ㅍ  ㅎ
const JUNG = [
  ['aa'], ['E'], ['I','aa'], ['I','E'], ['O'], ['E'], ['I','O'], ['I','E'],   // ㅏㅐㅑㅒㅓㅔㅕㅖ
  ['O'], ['U','aa'], ['U','E'], ['U','E'], ['I','O'],                         // ㅗㅘㅙㅚㅛ
  ['U'], ['U','O'], ['U','E'], ['U','I'], ['I','U'], ['I'], ['I'], ['I']      // ㅜㅝㅞㅟㅠㅡㅢㅣ
];
const JONG = [null,'kk','kk','kk','nn','nn','nn','DD','RR','kk','PP','PP','RR','RR','PP','RR','PP','PP','PP','DD','DD','nn','DD','DD','kk','DD','PP',null];

const LATIN = { a:'aa', e:'E', i:'I', o:'O', u:'U', b:'PP', p:'PP', m:'PP', f:'FF', v:'FF', t:'DD', d:'DD', n:'nn', l:'RR', r:'RR', s:'SS', z:'SS', c:'kk', k:'kk', g:'kk', q:'kk', j:'CH', x:'kk', y:'I', w:'U', h:null };

// 한 글자(음절)를 입모양 목록으로
function syllableVisemes(ch) {
  const code = ch.charCodeAt(0);
  if (code >= 0xAC00 && code <= 0xD7A3) {
    const c = code - 0xAC00;
    const l = Math.floor(c / 588), v = Math.floor((c % 588) / 28), t = c % 28;
    const out = [];
    if (CHO[l]) out.push({ v: CHO[l], w: 0.25 });
    const vs = JUNG[v];
    vs.forEach((x, i) => out.push({ v: x, w: (vs.length === 1 ? 0.55 : (i === 0 ? 0.2 : 0.35)) }));
    if (JONG[t]) out.push({ v: JONG[t], w: 0.2 });
    return out;
  }
  const lv = LATIN[ch.toLowerCase()];
  if (lv) return [{ v: lv, w: 0.6 }];
  if (/[0-9]/.test(ch)) return [{ v: 'aa', w: 0.3 }, { v: 'I', w: 0.3 }];
  return null;
}

export function countSpeechUnits(text) {
  let n = 0;
  for (const ch of text) if (syllableVisemes(ch)) n++;
  return n;
}

// msPerSyllable: 한 음절을 말하는 데 걸리는 평균 시간(ms)
export function textToVisemes(text, msPerSyllable = 190) {
  const visemes = [], vtimes = [], vdurations = [];
  const words = [], wtimes = [], wdurations = [];
  let t = 0;
  for (const word of text.split(/(\s+)/)) {
    if (!word) continue;
    if (/^\s+$/.test(word)) { t += msPerSyllable * 0.3; continue; }
    const start = t;
    for (const ch of word) {
      const list = syllableVisemes(ch);
      if (!list) {
        if (/[,，]/.test(ch)) t += 220;
        else if (/[.?!。]/.test(ch)) t += 380;
        continue;
      }
      const total = list.reduce((a, b) => a + b.w, 0);
      for (const item of list) {
        const d = msPerSyllable * item.w / total;
        visemes.push(item.v); vtimes.push(Math.round(t)); vdurations.push(Math.round(d));
        t += d;
      }
    }
    words.push(word); wtimes.push(Math.round(start)); wdurations.push(Math.max(1, Math.round(t - start)));
  }
  return { visemes, vtimes, vdurations, words, wtimes, wdurations, totalMs: Math.round(t) };
}
