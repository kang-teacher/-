// 얼굴 분석: MediaPipe Face Landmarker로 시선, 고개 방향, 미소, 눈 깜빡임을 측정해요.
// 영상은 브라우저 안에서만 분석되고 서버로 보내지지 않아요.
const MP_VER = '1.2.3';
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const DEG = 180 / Math.PI;

export class FaceAnalyzer {
  constructor(video) {
    this.video = video;
    this.ready = false;
    this.samples = [];
    this.recording = false;
    this.baseline = { yaw: 0, pitch: 0 };
    this.latest = null;
  }

  async init() {
    const { FaceLandmarker, FilesetResolver } = await import(`${MP_URL}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO', numFaces: 1,
      outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true
    });
    try {
      this.lm = await FaceLandmarker.createFromOptions(fileset, opts('GPU'));
    } catch {
      this.lm = await FaceLandmarker.createFromOptions(fileset, opts('CPU'));
    }
    this.ready = true;
    this._loop();
  }

  setVideo(video) { this.video = video; }

  _loop() {
    let lastTs = -1;
    const step = () => {
      if (this.stopped) return;
      const v = this.video;
      if (v && v.readyState >= 2 && v.videoWidth) {
        const ts = performance.now();
        if (ts - lastTs >= 140) { // 약 7회/초
          lastTs = ts;
          try { this._process(this.lm.detectForVideo(v, ts), ts); } catch (e) { /* 프레임 건너뜀 */ }
        }
      }
      this.raf = requestAnimationFrame(step);
    };
    step();
  }

  _process(res, ts) {
    const face = res.faceLandmarks && res.faceLandmarks.length > 0;
    let s = { t: ts, face };
    if (face) {
      const bs = {};
      (res.faceBlendshapes?.[0]?.categories || []).forEach(c => { bs[c.categoryName] = c.score; });
      const d = res.facialTransformationMatrixes?.[0]?.data;
      let yaw = 0, pitch = 0;
      if (d) {
        // 열 우선(column-major) 4x4 행렬에서 회전 각도 추출
        const r20 = d[2], r21 = d[6], r22 = d[10];
        pitch = Math.atan2(r21, r22) * DEG;
        yaw = Math.atan2(-r20, Math.hypot(r21, r22)) * DEG;
      }
      const gazeOff = Math.max(
        (bs.eyeLookOutLeft + bs.eyeLookInRight) / 2 || 0,
        (bs.eyeLookInLeft + bs.eyeLookOutRight) / 2 || 0,
        (bs.eyeLookUpLeft + bs.eyeLookUpRight) / 2 || 0,
        (bs.eyeLookDownLeft + bs.eyeLookDownRight) / 2 || 0
      );
      s.yaw = yaw; s.pitch = pitch;
      s.smile = ((bs.mouthSmileLeft || 0) + (bs.mouthSmileRight || 0)) / 2;
      s.blink = ((bs.eyeBlinkLeft || 0) + (bs.eyeBlinkRight || 0)) / 2;
      s.gazeOff = gazeOff;
      s.eye = Math.abs(yaw - this.baseline.yaw) < 13 && Math.abs(pitch - this.baseline.pitch) < 13 && gazeOff < 0.55;
    }
    this.latest = s;
    if (this.recording) this.samples.push(s);
    if (this._calib) this._calib.push(s);
  }

  // 카메라를 정면으로 볼 때의 각도를 기준값으로 저장
  async calibrate(ms = 2500) {
    this._calib = [];
    await new Promise(r => setTimeout(r, ms));
    const f = this._calib.filter(s => s.face);
    this._calib = null;
    if (f.length < 5) return false;
    const avg = k => f.reduce((a, s) => a + s[k], 0) / f.length;
    this.baseline = { yaw: avg('yaw'), pitch: avg('pitch') };
    return true;
  }

  startRecording() { this.samples = []; this.recording = true; }
  stopRecording() { this.recording = false; return this.samples; }
  mark() { return this.samples.length; }

  // 구간(샘플 인덱스 from~to) 요약
  summarize(from = 0, to = this.samples.length) {
    const list = this.samples.slice(from, to);
    if (!list.length) return null;
    const f = list.filter(s => s.face);
    const pct = x => Math.round(x * 100);
    if (!f.length) return { facePresent: 0, eyeContact: 0, smile: 0, headMotion: null, blinkPerMin: null };
    let motion = 0;
    for (let i = 1; i < f.length; i++) motion += Math.abs(f[i].yaw - f[i - 1].yaw) + Math.abs(f[i].pitch - f[i - 1].pitch);
    const sec = (list[list.length - 1].t - list[0].t) / 1000 || 1;
    let blinks = 0, closed = false;
    for (const s of f) { if (s.blink > 0.5 && !closed) { blinks++; closed = true; } else if (s.blink < 0.3) closed = false; }
    return {
      facePresent: pct(f.length / list.length),
      eyeContact: pct(f.filter(s => s.eye).length / list.length),
      smile: pct(f.filter(s => s.smile > 0.35).length / f.length),
      headMotion: +(motion / sec).toFixed(1),       // 초당 고개 움직임(도)
      blinkPerMin: Math.round(blinks / sec * 60)
    };
  }

  // 리포트 그래프용: 일정 간격으로 응시 여부를 줄인 배열
  timeline(buckets = 120) {
    const list = this.samples;
    if (!list.length) return [];
    const t0 = list[0].t, t1 = list[list.length - 1].t;
    const size = (t1 - t0) / buckets || 1;
    const out = Array.from({ length: buckets }, () => ({ n: 0, eye: 0, smile: 0 }));
    for (const s of list) {
      const b = out[Math.min(buckets - 1, Math.floor((s.t - t0) / size))];
      b.n++; if (s.eye) b.eye++; if (s.face && s.smile > 0.35) b.smile++;
    }
    return out.map(b => ({ eye: b.n ? b.eye / b.n : 0, smile: b.n ? b.smile / b.n : 0 }));
  }

  destroy() { this.stopped = true; cancelAnimationFrame(this.raf); try { this.lm?.close(); } catch {} }
}
