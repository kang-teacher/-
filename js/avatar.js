// 3D 면접관: TalkingHead(3D 아바타) + 브라우저 음성 합성(TTS) + 한국어 입모양
import { textToVisemes, countSpeechUnits } from './korean-visemes.js';

export const INTERVIEWERS = [
  {
    id: 'f1', name: '이서연 면접관', gender: 'F', desc: '차분한 실사형',
    avatar: { url: './avatars/avaturn.glb', body: 'F',
      retarget: { Hips: { y: 0.03 }, Spine: { y: 0.02 }, Spine1: { y: 0.02, z: 0.01 }, Spine2: { y: 0.02, z: 0.01 },
        Neck: { z: 0.02, y: 0.01 }, Head: { z: 0.02 }, LeftShoulder: { rx: -0.5 }, RightShoulder: { rx: -0.5 }, scaleToHipsLevel: 1.0 },
      baseline: { headRotateX: -0.05, eyeBlinkLeft: 0.15, eyeBlinkRight: 0.15 } }
  },
  {
    id: 'm1', name: '김도윤 면접관', gender: 'M', desc: '단정한 실사형',
    avatar: { url: './avatars/avatarsdk.glb', body: 'M',
      retarget: { Neck: { z: -0.01, rx: -0.15 }, Neck1: { z: -0.01, rx: -0.15 }, Neck2: { z: -0.01, rx: -0.15 },
        LeftShoulder: { rz: -0.3 }, RightShoulder: { rz: 0.3 }, scaleToEyesLevel: 1.0, origin: { y: -0.1 } },
      baseline: { headRotateX: -0.04, eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 } }
  },
  {
    id: 'f2', name: '박지민 면접관', gender: 'F', desc: '부드러운 캐릭터형 (가벼움)',
    avatar: { url: './avatars/brunette.glb', body: 'F' }
  }
];

// 일부 모바일 앱 내 브라우저(카카오톡, 네이버 앱 등)에는 음성 합성 기능이 없어요.
export const HAS_TTS = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';

// iOS 등은 사용자가 버튼을 누른 순간에 한 번 말해야 이후 음성이 나와요.
export function unlockTTS() {
  if (!HAS_TTS) return;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch {}
}

// 한국어 목소리 목록
export function koreanVoices() {
  if (!HAS_TTS) return Promise.resolve([]);
  return new Promise(resolve => {
    const pick = () => speechSynthesis.getVoices().filter(v => /^ko/i.test(v.lang));
    let list = pick();
    if (list.length) return resolve(list);
    speechSynthesis.onvoiceschanged = () => resolve(pick());
    setTimeout(() => resolve(pick()), 1500);
  });
}

export function guessVoiceGender(v) {
  const n = v.name.toLowerCase();
  if (/injoon|hyunsu|bongjin|gookmin|male|남/.test(n)) return 'M';
  if (/sunhi|heami|yuna|jimin|seoyeon|female|여|google/.test(n)) return 'F';
  return '?';
}

export class Interviewer {
  constructor(container, fallbackEl) {
    this.container = container;
    this.fallbackEl = fallbackEl;
    this.head = null;
    this.mode3d = false;
    this.voice = null;
    this.rate = 1.0;
    this.msPerSyl = Number(localStorage.getItem('mi_msPerSyl')) || 185;
    this.onSubtitle = null;
  }

  async load(info, onProgress) {
    this.info = info;
    if (this.fallbackEl) this.fallbackEl.querySelector('.name').textContent = info.name;
    try {
      const { TalkingHead } = await import('talkinghead');
      // 이전 면접관 정리
      try { this.head?.dispose?.(); } catch {}
      this.container.querySelectorAll('canvas').forEach(c => c.remove());
      this.head = new TalkingHead(this.container, {
        ttsEndpoint: null,
        lipsyncModules: ['en'],
        lipsyncLang: 'en',
        cameraView: 'upper',
        cameraRotateEnable: false,
        avatarIdleEyeContact: 0.6,
        avatarSpeakingEyeContact: 0.85,
        avatarIdleHeadMove: 0.4,
        modelFPS: 30
      });
      await this.head.showAvatar({ ...info.avatar, avatarMood: 'neutral', lipsyncLang: 'en' }, ev => {
        if (ev && ev.lengthComputable && onProgress) onProgress(Math.round(ev.loaded / ev.total * 100));
      });
      this.mode3d = true;
      this.fallbackEl?.classList.add('hidden');
      return true;
    } catch (e) {
      console.warn('3D 아바타를 불러오지 못해 2D 면접관으로 대체합니다.', e);
      this.mode3d = false;
      this.fallbackEl?.classList.remove('hidden');
      return false;
    }
  }

  setVoice(voice) { this.voice = voice; }

  setMood(mood) { try { this.head?.setMood(mood); } catch {} }

  listen() {
    // 학생이 답변하는 동안: 눈을 맞추고 가만히 듣는 모습
    try { this.head?.makeEyeContact(8000); } catch {}
  }

  async resumeAudio() {
    try { await this.head?.audioCtx?.resume(); } catch {}
  }

  stop() {
    if (HAS_TTS) speechSynthesis.cancel();
    try { this.head?.stopSpeaking(); } catch {}
    this._stopFallbackMouth();
  }

  // 텍스트를 말하고, 끝나면 resolve
  speak(text) {
    if (!HAS_TTS) return this._speakSilently(text);
    return new Promise(resolve => {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR';
      if (this.voice) u.voice = this.voice;
      u.rate = this.rate;
      const units = Math.max(1, countSpeechUnits(text));
      const predicted = textToVisemes(text, this.msPerSyl).totalMs;
      let started = 0, finished = false;

      const finish = (calibrate) => {
        if (finished) return;
        finished = true;
        if (calibrate && started) {
          const actual = performance.now() - started;
          // 실제 말한 시간에 맞춰 다음 입모양 속도를 보정
          const ratio = actual / Math.max(300, predicted);
          if (ratio > 0.4 && ratio < 2.5) {
            this.msPerSyl = Math.round(Math.min(320, Math.max(110, this.msPerSyl * (0.5 + 0.5 * ratio))));
            localStorage.setItem('mi_msPerSyl', String(this.msPerSyl));
          }
        }
        setTimeout(() => { try { this.head?.stopSpeaking(); } catch {} this._stopFallbackMouth(); }, 120);
        this.onSubtitle?.('');
        resolve();
      };

      u.onstart = () => {
        started = performance.now();
        this._animate(text);
        this.onSubtitle?.(text);
      };
      u.onend = () => finish(true);
      u.onerror = () => finish(false);
      speechSynthesis.speak(u);

      // 목소리가 없거나 재생이 막힌 경우: 입모양+자막만 보여주고 넘어가요
      setTimeout(() => {
        if (!started && !finished) {
          speechSynthesis.cancel();
          started = performance.now();
          this._animate(text);
          this.onSubtitle?.(text);
          setTimeout(() => finish(false), Math.max(1500, units * this.msPerSyl + 600));
        }
      }, 2500);
    });
  }

  // 음성 합성이 없을 때: 입모양과 자막만 보여주고 읽을 시간만큼 기다려요
  _speakSilently(text) {
    return new Promise(resolve => {
      this._animate(text);
      this.onSubtitle?.(text);
      const ms = Math.max(2000, countSpeechUnits(text) * 230 + 800);
      setTimeout(() => {
        try { this.head?.stopSpeaking(); } catch {}
        this._stopFallbackMouth();
        this.onSubtitle?.('');
        resolve();
      }, ms);
    });
  }

  _animate(text) {
    const v = textToVisemes(text, this.msPerSyl);
    if (this.mode3d && this.head) {
      try {
        const ctx = this.head.audioCtx;
        const sr = ctx.sampleRate;
        const buf = ctx.createBuffer(1, Math.ceil(sr * (v.totalMs / 1000 + 0.3)), sr); // 무음 오디오에 입모양만 싣기
        this.head.speakAudio({
          audio: buf, words: v.words, wtimes: v.wtimes, wdurations: v.wdurations,
          visemes: v.visemes, vtimes: v.vtimes, vdurations: v.vdurations
        }, { lipsyncLang: 'en' });
      } catch (e) { console.warn(e); }
    } else {
      this._fallbackMouth(v);
    }
  }

  _fallbackMouth(v) {
    const mouth = this.fallbackEl?.querySelector('.mouth');
    if (!mouth) return;
    const open = { aa: 30, O: 24, E: 18, I: 10, U: 14, PP: 4, FF: 6, DD: 12, nn: 10, kk: 14, SS: 8, CH: 10, RR: 12, TH: 10 };
    const t0 = performance.now();
    this._stopFallbackMouth();
    this._mouthTimer = setInterval(() => {
      const t = performance.now() - t0;
      let i = v.vtimes.findIndex((x, k) => t >= x && t < x + v.vdurations[k]);
      mouth.style.height = (i >= 0 ? open[v.visemes[i]] || 8 : 8) + 'px';
      if (t > v.totalMs + 200) this._stopFallbackMouth();
    }, 40);
  }

  _stopFallbackMouth() {
    clearInterval(this._mouthTimer);
    const mouth = this.fallbackEl?.querySelector('.mouth');
    if (mouth) mouth.style.height = '8px';
  }
}
