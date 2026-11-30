import * as THREE from "three";
import { Capacitor } from "@capacitor/core";
import { KeepAwake } from "@capacitor-community/keep-awake";
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { ANIMALS, type Head } from "./heads";
import { FaceTracks, blendshapeMap, createLandmarker, poseFromLandmarks } from "./tracker";
import { pickVideoMime, saveMedia, shareFile } from "./capture";

const MAX_FACES = 4;
const MAX_VIDEO_MS = 60_000;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const stage = $("stage"), video = $<HTMLVideoElement>("cam"), glCanvas = $<HTMLCanvasElement>("gl");
const strip = $("strip"), toastEl = $("toast"), statusEl = $("status"), statusText = $("statusText");
const retryBtn = $<HTMLButtonElement>("retry"), shareBtn = $<HTMLButtonElement>("share"), countEl = $("count");

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, alpha: true, antialias: true });
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -5000, 5000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f9c, 1.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(-0.4, 0.8, 1);
scene.add(sun);

// ---------- state ----------
let W = 0, H = 0, fit = 1, glScale = 1;
let facing: "user" | "environment" = "user";
let mirrored = true;
let stream: MediaStream | null = null;
let landmarker: FaceLandmarker | null = null;
let animal = Math.max(0, ANIMALS.findIndex((a) => a.id === localStorage.getItem("zoocam.animal")));
let mode: "photo" | "video" = "photo";
let lastVideoTime = -1;
let wantPhoto = false;
let lastSaved: string | undefined;
let hinted = false;

const tracks = new FaceTracks();
const heads = new Map<number, { head: Head; animal: number; fresh: boolean }>();

const out = document.createElement("canvas");
const outCtx = out.getContext("2d")!;

// ---------- small UI helpers ----------
let toastTimer = 0;
function toast(msg: string, ms = 1800) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), ms);
}
function status(msg: string | null, error = false) {
  statusEl.hidden = msg === null;
  statusEl.classList.toggle("error", error);
  retryBtn.hidden = !error;
  if (msg !== null) statusText.textContent = msg;
}

ANIMALS.forEach((a, i) => {
  const b = document.createElement("button");
  b.textContent = a.emoji;
  b.setAttribute("role", "option");
  b.setAttribute("aria-label", a.name);
  b.onclick = () => { animal = i; localStorage.setItem("zoocam.animal", a.id); paintStrip(); };
  strip.append(b);
});
function paintStrip() {
  [...strip.children].forEach((c, i) => {
    c.classList.toggle("on", i === animal);
    c.setAttribute("aria-selected", String(i === animal));
  });
}
paintStrip();

// ---------- layout: the stage is the camera frame, scaled to cover the screen ----------
function layout() {
  if (!W || !H) return;
  fit = Math.max(innerWidth / W, innerHeight / H);
  stage.style.width = `${W * fit}px`;
  stage.style.height = `${H * fit}px`;
  stage.classList.toggle("mirror", mirrored);
  glScale = Math.min(2.5, Math.max(1, fit * Math.min(devicePixelRatio || 1, 3)));
  renderer.setSize(Math.round(W * glScale), Math.round(H * glScale), false);
  camera.right = W; camera.bottom = -H;
  camera.updateProjectionMatrix();
  if (!recorder) {
    // Captures match what is visible on screen. Even sizes keep video encoders happy.
    const k = Math.min(glScale, 1600 / Math.max(innerWidth / fit, innerHeight / fit));
    out.width = Math.round((innerWidth / fit) * k / 2) * 2;
    out.height = Math.round((innerHeight / fit) * k / 2) * 2;
  }
}
addEventListener("resize", layout);

// ---------- camera ----------
async function startCamera() {
  stopCamera();
  const test = new URLSearchParams(location.search).get("img");
  if (test) { await startTestImage(test); return; }
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 720 }, height: { ideal: 1280 }, frameRate: { ideal: 30 } },
    audio: false,
  });
  mirrored = facing === "user";
  video.srcObject = stream;
  await video.play();
}
/** Developer aid: `?img=photo.jpg` runs the filter on a still picture instead of the camera. */
async function startTestImage(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext("2d")!;
  const draw = () => ctx.drawImage(img, 0, 0);
  draw();
  setInterval(draw, 66);
  mirrored = false;
  (window as unknown as Record<string, unknown>).__zoo = { tracks, heads, scene, get landmarker() { return landmarker; } };
  video.srcObject = c.captureStream(15);
  await video.play();
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}
video.addEventListener("loadedmetadata", () => { W = video.videoWidth; H = video.videoHeight; layout(); });
video.addEventListener("resize", () => { W = video.videoWidth; H = video.videoHeight; layout(); });

// ---------- per-frame work ----------
function track(now: number) {
  if (!landmarker || !W || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const res = landmarker.detectForVideo(video, now);
  const poses = res.faceLandmarks.map((lm, i) => poseFromLandmarks(lm, blendshapeMap(res.faceBlendshapes?.[i]?.categories), W, H));
  for (const id of tracks.update(poses, now)) dropHead(id);
  const n = poses.length;
  countEl.textContent = n ? `${n} face${n > 1 ? "s" : ""}` : "";
  if (n && !hinted) { hinted = true; toast("Tap a face to switch its mask on or off", 3500); }
}
function dropHead(id: number) {
  const h = heads.get(id);
  if (!h) return;
  scene.remove(h.head.group);
  h.head.dispose();
  heads.delete(id);
}
function syncHeads(now: number) {
  for (const t of tracks.tracks) {
    let h = heads.get(t.id);
    if (h && h.animal !== animal) { dropHead(t.id); h = undefined; }
    if (!h) {
      h = { head: ANIMALS[animal].build(), animal, fresh: true };
      heads.set(t.id, h);
      scene.add(h.head.group);
    }
    const g = h.head.group, p = t.pose;
    g.visible = t.masked && now - t.seen < 500;
    if (!g.visible) { h.fresh = true; continue; }
    if (h.fresh) { g.position.copy(p.pos); g.quaternion.copy(p.quat); g.scale.setScalar(p.radius); h.fresh = false; }
    else {
      // Light smoothing takes the jitter out without making the mask lag behind the head.
      g.position.lerp(p.pos, 0.6);
      g.quaternion.slerp(p.quat, 0.5);
      g.scale.setScalar(g.scale.x + (p.radius - g.scale.x) * 0.4);
    }
    h.head.setExpr(p.expr);
  }
}
/** Draw camera + masks into the capture canvas, cropped and mirrored like the screen. */
function composite() {
  const cw = innerWidth / fit, ch = innerHeight / fit, sx = (W - cw) / 2, sy = (H - ch) / 2;
  outCtx.save();
  if (mirrored) { outCtx.translate(out.width, 0); outCtx.scale(-1, 1); }
  outCtx.drawImage(video, sx, sy, cw, ch, 0, 0, out.width, out.height);
  outCtx.drawImage(glCanvas, sx * glScale, sy * glScale, cw * glScale, ch * glScale, 0, 0, out.width, out.height);
  outCtx.restore();
}
function frame() {
  const now = performance.now();
  try { track(now); } catch (e) { console.error(e); }
  syncHeads(now);
  renderer.render(scene, camera);
  if (W && (recorder || wantPhoto)) composite();
  if (wantPhoto) { wantPhoto = false; out.toBlob((b) => b && finishCapture(b, "photo"), "image/jpeg", 0.92); }
  requestAnimationFrame(frame);
}

// ---------- tap a face to toggle its mask ----------
stage.addEventListener("click", (ev) => {
  const r = stage.getBoundingClientRect();
  let u = (ev.clientX - r.left) / r.width;
  const v = (ev.clientY - r.top) / r.height;
  if (mirrored) u = 1 - u;
  const t = tracks.at(u * W, -v * H, performance.now());
  if (!t) return;
  t.masked = !t.masked;
  toast(t.masked ? "Mask on" : "Mask off", 900);
});

// ---------- capture ----------
let recorder: MediaRecorder | null = null;
let recStart = 0, recTick = 0, micStream: MediaStream | null = null;

async function finishCapture(blob: Blob, kind: "photo" | "video") {
  try {
    const saved = await saveMedia(blob, kind);
    lastSaved = saved.uri;
    shareBtn.hidden = !lastSaved;
    if (saved.where !== "shared") toast(`Saved to ${saved.where}`);
  } catch (e) {
    toast(`Couldn't save: ${(e as Error).message}`, 3500);
  }
}
async function startRecording() {
  const mimeType = pickVideoMime();
  if (!mimeType) { toast("Video recording isn't supported on this device"); return; }
  composite();
  const rec = out.captureStream(30);
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    micStream.getAudioTracks().forEach((t) => rec.addTrack(t));
  } catch { toast("Recording without sound (microphone not allowed)"); }
  const chunks: Blob[] = [];
  const r = new MediaRecorder(rec, { mimeType, videoBitsPerSecond: 6_000_000 });
  r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  r.onstop = () => {
    micStream?.getTracks().forEach((t) => t.stop());
    micStream = null;
    recorder = null;
    clearInterval(recTick);
    document.body.classList.remove("recording");
    layout();
    if (chunks.length) void finishCapture(new Blob(chunks, { type: mimeType.split(";")[0] }), "video");
  };
  recorder = r;
  r.start(1000);
  recStart = performance.now();
  document.body.classList.add("recording");
  const tick = () => {
    const ms = performance.now() - recStart, s = Math.floor(ms / 1000);
    $("recTime").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    if (ms >= MAX_VIDEO_MS) stopRecording();
  };
  tick();
  recTick = window.setInterval(tick, 250);
}
function stopRecording() { if (recorder && recorder.state !== "inactive") recorder.stop(); }

$("shutter").onclick = () => {
  if (!W) return;
  if (mode === "photo") {
    wantPhoto = true;
    const f = $("flash");
    f.classList.remove("go"); void f.offsetWidth; f.classList.add("go");
  } else if (recorder) stopRecording();
  else void startRecording();
};
document.querySelectorAll<HTMLButtonElement>("#modes button").forEach((b) => {
  b.onclick = () => {
    mode = b.dataset.mode as typeof mode;
    document.body.classList.toggle("video", mode === "video");
    document.querySelectorAll("#modes button").forEach((x) => x.classList.toggle("on", x === b));
    $("shutter").setAttribute("aria-label", mode === "photo" ? "Take photo" : "Record video");
  };
});
shareBtn.onclick = () => { if (lastSaved) void shareFile(lastSaved).catch(() => toast("Couldn't open sharing")); };
$("flip").onclick = async () => {
  if (recorder) return;
  facing = facing === "user" ? "environment" : "user";
  try { await startCamera(); } catch { facing = facing === "user" ? "environment" : "user"; await boot(); }
};

// ---------- start-up ----------
async function boot() {
  status("Starting camera…");
  try {
    await startCamera();
  } catch (e) {
    const name = (e as Error).name;
    status(name === "NotAllowedError"
      ? "Zoo Cam needs the camera to work.\nAllow camera access, then try again."
      : `Couldn't start the camera.\n${(e as Error).message}`, true);
    return;
  }
  if (!landmarker) {
    status("Loading face tracking…");
    try {
      landmarker = await createLandmarker(MAX_FACES);
    } catch (e) {
      status(`Couldn't load face tracking.\n${(e as Error).message}`, true);
      return;
    }
  }
  status(null);
}
retryBtn.onclick = () => void boot();

document.addEventListener("visibilitychange", () => {
  if (document.hidden) { stopRecording(); stopCamera(); }
  else if (!stream && statusEl.hidden) void startCamera().catch(() => void boot());
});

if (Capacitor.isNativePlatform()) void KeepAwake.keepAwake().catch(() => {});
requestAnimationFrame(frame);
void boot();
