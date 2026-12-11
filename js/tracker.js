// NeuroPokret · tracker.js — kamera (getUserMedia) + MediaPipe Tasks Vision.
// Sve se izvršava u pregledaču; kadrovi se samo proslijede modelu i odmah zaborave.

const MP_VERSION = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODELS = {
  hand: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
};

let visionMod = null, fileset = null;
const landmarkers = {};

async function loadVision() {
  if (!visionMod) {
    visionMod = await import(`${MP_BASE}/vision_bundle.mjs`);
    fileset = await visionMod.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
  }
  return visionMod;
}

/** Učitava model za ruku ili tijelo (prvi put traje nekoliko sekundi). */
export async function getLandmarker(kind) {
  if (landmarkers[kind]) return landmarkers[kind];
  const m = await loadVision();
  const Cls = kind === 'hand' ? m.HandLandmarker : m.PoseLandmarker;
  const make = (delegate) =>
    Cls.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELS[kind], delegate },
      runningMode: 'VIDEO',
      ...(kind === 'hand'
        ? { numHands: 1, minHandDetectionConfidence: 0.5, minTrackingConfidence: 0.5 }
        : { numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5 }),
    });
  try { landmarkers[kind] = await make('GPU'); }
  catch { landmarkers[kind] = await make('CPU'); }
  return landmarkers[kind];
}

export class CameraTracker {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.running = false;
    this.facing = 'user';
  }

  async start(kind, onFrame) {
    if (!window.isSecureContext) throw new Error('Kamera radi samo preko https ili na localhost adresi.');
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Ovaj pregledač ne podržava pristup kameri.');
    this.stop();
    const lmPromise = getLandmarker(kind);
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: this.facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    const lm = await lmPromise;
    this.running = true;
    let lastVideoTime = -1;
    const step = () => {
      if (!this.running) return;
      const v = this.video;
      if (v.readyState >= 2 && v.currentTime !== lastVideoTime) {
        lastVideoTime = v.currentTime;
        const ts = performance.now();
        const res = lm.detectForVideo(v, ts);
        const landmarks = res.landmarks && res.landmarks[0] ? res.landmarks[0] : null;
        onFrame({ t: ts, landmarks, aspect: v.videoWidth / v.videoHeight, width: v.videoWidth, height: v.videoHeight });
      }
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step);
      else requestAnimationFrame(step);
    };
    step();
  }

  stop() {
    this.running = false;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }
}

/** Reprodukcija snimljenog niza tačaka (demo režim) u realnom vremenu, kroz isti interfejs. */
export class DemoPlayer {
  constructor() { this.running = false; }
  start(seq, aspect, onFrame, onEnd) {
    this.stop();
    this.running = true;
    const t0 = performance.now();
    let i = 0;
    const step = () => {
      if (!this.running) return;
      const el = performance.now() - t0;
      // pošalji sve kadrove čije je vrijeme prošlo (zadnji se crta)
      while (i < seq.frames.length && seq.frames[i].t <= el) {
        onFrame({ t: t0 + seq.frames[i].t, rel: seq.frames[i].t, landmarks: seq.frames[i].landmarks, aspect, width: 640, height: 480, demo: true });
        i++;
      }
      if (i >= seq.frames.length) { this.running = false; onEnd && onEnd(); return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  stop() { this.running = false; }
}

// ---------- Crtanje skeleta ----------
export const HAND_EDGES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
export const POSE_EDGES = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[15,17],[15,19],[15,21],[17,19],[16,18],[16,20],[16,22],[18,20],[27,29],[29,31],[27,31],[28,30],[30,32],[28,32],[0,1],[1,2],[2,3],[3,7],[0,4],[4,5],[5,6],[6,8],[9,10]];

/** Crta skelet; highlight = indeksi tačaka koje mjerimo (deblje, u boji). */
export function drawSkeleton(ctx, lm, kind, w, h, highlight = [], highlightEdges = []) {
  if (!lm) return;
  const edges = kind === 'hand' ? HAND_EDGES : POSE_EDGES;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = kind === 'hand' ? 3 : 4;
  for (const [a, b] of edges) {
    if (!lm[a] || !lm[b]) continue;
    if (kind === 'pose' && ((lm[a].visibility ?? 1) < 0.4 || (lm[b].visibility ?? 1) < 0.4)) continue;
    ctx.beginPath(); ctx.moveTo(lm[a].x * w, lm[a].y * h); ctx.lineTo(lm[b].x * w, lm[b].y * h); ctx.stroke();
  }
  ctx.strokeStyle = '#ffb703'; ctx.lineWidth = 6;
  for (const [a, b] of highlightEdges) {
    if (!lm[a] || !lm[b]) continue;
    ctx.beginPath(); ctx.moveTo(lm[a].x * w, lm[a].y * h); ctx.lineTo(lm[b].x * w, lm[b].y * h); ctx.stroke();
  }
  lm.forEach((p, i) => {
    if (!p) return;
    if (kind === 'pose' && i > 0 && i < 11) return; // lice crtamo samo linijama
    const hi = highlight.includes(i);
    ctx.fillStyle = hi ? '#ffb703' : '#1fb5ad';
    ctx.beginPath(); ctx.arc(p.x * w, p.y * h, hi ? 7 : 4, 0, 2 * Math.PI); ctx.fill();
  });
}
