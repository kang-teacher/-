// 카메라·마이크, 녹화, 목소리 활동(말하는 중/침묵) 측정
export async function openMedia() {
  return navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
    audio: { echoCancellation: true, noiseSuppression: true }
  });
}

export class Recorder {
  constructor(stream) { this.stream = stream; this.chunks = []; }
  start() {
    const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    this.mime = types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
    this.rec = new MediaRecorder(this.stream, this.mime ? { mimeType: this.mime, videoBitsPerSecond: 1_500_000 } : undefined);
    this.chunks = [];
    this.rec.ondataavailable = e => e.data.size && this.chunks.push(e.data);
    this.rec.start(1000);
    this.t0 = performance.now();
  }
  now() { return this.t0 ? performance.now() - this.t0 : 0; }
  stop() {
    return new Promise(resolve => {
      if (!this.rec || this.rec.state === 'inactive') return resolve(new Blob(this.chunks, { type: this.mime || 'video/webm' }));
      this.rec.onstop = () => resolve(new Blob(this.chunks, { type: this.mime || 'video/webm' }));
      this.rec.stop();
    });
  }
}

// 마이크 음량으로 말하는 구간과 침묵을 재요
export class VoiceMeter {
  constructor(stream) {
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.noise = 0.01;
    this.level = 0;
    this.seg = null;
    this.timer = setInterval(() => this._tick(), 50);
  }

  _tick() {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const x of this.buf) sum += x * x;
    const rms = Math.sqrt(sum / this.buf.length);
    this.level = Math.min(1, rms * 12);
    // 주변 소음 수준을 천천히 따라가요
    if (rms < this.noise * 1.5) this.noise = this.noise * 0.98 + rms * 0.02;
    const voiced = rms > Math.max(0.012, this.noise * 3);
    this.voiced = voiced;
    const s = this.seg;
    if (!s) return;
    const t = performance.now() - s.t0;
    if (voiced) {
      if (s.first == null) s.first = t;
      if (s.last != null) {
        const gap = t - s.last;
        if (gap > s.longest) s.longest = gap;
        if (gap > 2000) s.longPauses++;
      }
      s.last = t;
      s.voicedMs += 50;
    }
    s.silentFor = voiced ? 0 : (s.last != null ? t - s.last : t);
  }

  startSegment() {
    this.ctx.resume();
    this.seg = { t0: performance.now(), first: null, last: null, longest: 0, longPauses: 0, voicedMs: 0, silentFor: 0 };
  }

  // 현재 구간에서 몇 ms째 말이 없는지
  silenceMs() { return this.seg ? this.seg.silentFor : 0; }
  hasSpoken() { return Boolean(this.seg && this.seg.voicedMs > 1500); }

  endSegment() {
    const s = this.seg;
    this.seg = null;
    if (!s) return null;
    const total = performance.now() - s.t0;
    const span = s.first != null ? (s.last - s.first) : 0;
    return {
      durationSec: +(total / 1000).toFixed(1),
      latencySec: s.first != null ? +(s.first / 1000).toFixed(1) : null,
      speakingSpanSec: +(span / 1000).toFixed(1),
      voicedSec: +(s.voicedMs / 1000).toFixed(1),
      longestPauseSec: +(s.longest / 1000).toFixed(1),
      longPauses: s.longPauses
    };
  }

  close() { clearInterval(this.timer); try { this.ctx.close(); } catch {} }
}
