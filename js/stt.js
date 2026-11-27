// 음성 인식: 브라우저 내장 Web Speech API (크롬 권장, 인터넷 필요)
export class SpeechToText {
  constructor() {
    this.SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.supported = Boolean(this.SR);
    this.active = false;
    this.finalText = '';
    this.interim = '';
    this.lastError = null;
  }

  start(onUpdate) {
    if (!this.supported) return false;
    this.finalText = '';
    this.interim = '';
    this.onUpdate = onUpdate;
    this.active = true;
    this._run();
    return true;
  }

  _run() {
    const rec = new this.SR();
    rec.lang = 'ko-KR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) this.finalText += t.trim() + ' ';
        else interim += t;
      }
      this.interim = interim;
      this.onUpdate?.(this.text());
    };
    rec.onerror = e => {
      this.lastError = e.error;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.active = false;
    };
    rec.onend = () => {
      // 크롬은 침묵이 길면 인식을 멈추므로, 답변 중이면 다시 켜요
      if (this.interim) { this.finalText += this.interim.trim() + ' '; this.interim = ''; }
      if (this.active) setTimeout(() => this.active && this._run(), 120);
      else this._endResolve?.();
    };
    this.rec = rec;
    try { rec.start(); } catch (e) { this.lastError = e.message; }
  }

  text() {
    return (this.finalText + this.interim).replace(/\s+/g, ' ').trim();
  }

  stop() {
    return new Promise(resolve => {
      if (!this.active) return resolve(this.text());
      this.active = false;
      const done = () => { clearTimeout(timer); resolve(this.text()); };
      const timer = setTimeout(done, 1800);
      this._endResolve = done;
      try { this.rec?.stop(); } catch { done(); }
    });
  }

  // 점검용: 짧게 한 번 듣기
  async test(seconds = 4) {
    if (!this.supported) return { ok: false, error: '이 브라우저는 음성 인식을 지원하지 않아요. 크롬을 사용해 주세요.' };
    this.start();
    await new Promise(r => setTimeout(r, seconds * 1000));
    const text = await this.stop();
    if (this.lastError && !text) return { ok: false, error: '음성 인식 오류: ' + this.lastError };
    return { ok: Boolean(text), text };
  }
}
