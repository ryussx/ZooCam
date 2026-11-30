// Face tracking (MediaPipe Face Landmarker, runs fully on the phone) plus a small
// matcher that keeps each person's identity from frame to frame, so a mask that was
// switched off for one face stays off as they move.
import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import * as THREE from "three";
import type { Expr } from "./heads";

const LOCAL_MODEL = "./models/face_landmarker.task";
const REMOTE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export interface Pose { pos: THREE.Vector3; quat: THREE.Quaternion; radius: number; expr: Expr }

async function modelUrl() {
  try {
    const r = await fetch(LOCAL_MODEL, { method: "HEAD" });
    if (r.ok) return LOCAL_MODEL;
  } catch { /* not bundled — fall through */ }
  return REMOTE_MODEL;
}

export async function createLandmarker(maxFaces: number) {
  const fileset = await FilesetResolver.forVisionTasks("./wasm");
  const modelAssetPath = await modelUrl();
  const make = (delegate: "GPU" | "CPU") =>
    FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: "VIDEO",
      numFaces: maxFaces,
      outputFaceBlendshapes: true,
      minFaceDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  try { return await make("GPU"); } catch { return await make("CPU"); }
}

const vx = new THREE.Vector3(), vy = new THREE.Vector3(), vz = new THREE.Vector3(), basis = new THREE.Matrix4();

/** Landmark → scene space: pixels, +X right, +Y up, +Z towards the viewer. */
function pt(l: NormalizedLandmark, w: number, h: number, out: THREE.Vector3) {
  return out.set(l.x * w, -l.y * h, -l.z * w);
}

/** Head centre, size and orientation from four stable landmarks (cheeks, forehead, chin). */
export function poseFromLandmarks(lm: NormalizedLandmark[], shapes: Map<string, number> | null, w: number, h: number): Pose {
  const right = pt(lm[234], w, h, new THREE.Vector3()); // wearer's right cheek (left side of the image)
  const left = pt(lm[454], w, h, new THREE.Vector3());
  const top = pt(lm[10], w, h, new THREE.Vector3());
  const chin = pt(lm[152], w, h, new THREE.Vector3());
  vx.subVectors(left, right);
  const width = vx.length();
  vx.normalize();
  vy.subVectors(top, chin);
  vz.crossVectors(vx, vy).normalize();
  vy.crossVectors(vz, vx).normalize();
  basis.makeBasis(vx, vy, vz);
  const s = (k: string) => shapes?.get(k) ?? 0;
  return {
    pos: right.add(left).multiplyScalar(0.5),
    quat: new THREE.Quaternion().setFromRotationMatrix(basis),
    radius: width * 0.64,
    expr: {
      jaw: Math.min(1, s("jawOpen") * 1.4),
      blinkL: s("eyeBlinkLeft"),
      blinkR: s("eyeBlinkRight"),
      smile: (s("mouthSmileLeft") + s("mouthSmileRight")) / 2,
      brow: s("browInnerUp"),
    },
  };
}

export interface Track { id: number; pose: Pose; seen: number; masked: boolean }

export class FaceTracks {
  tracks: Track[] = [];
  private nextId = 1;

  /** Match this frame's faces to known people by distance; returns ids that disappeared. */
  update(poses: Pose[], now: number): number[] {
    const free = new Set(this.tracks);
    const pairs: { d: number; p: Pose; t: Track }[] = [];
    for (const p of poses) for (const t of this.tracks) {
      const d = Math.hypot(p.pos.x - t.pose.pos.x, p.pos.y - t.pose.pos.y);
      if (d < Math.max(p.radius, t.pose.radius) * 1.6) pairs.push({ d, p, t });
    }
    pairs.sort((a, b) => a.d - b.d);
    const done = new Set<Pose>();
    for (const { p, t } of pairs) {
      if (done.has(p) || !free.has(t)) continue;
      done.add(p); free.delete(t);
      t.pose = p; t.seen = now;
    }
    for (const p of poses) if (!done.has(p)) this.tracks.push({ id: this.nextId++, pose: p, seen: now, masked: true });
    const gone = this.tracks.filter((t) => now - t.seen > 1200).map((t) => t.id);
    this.tracks = this.tracks.filter((t) => now - t.seen <= 1200);
    return gone;
  }

  /** The person under a tap (scene coordinates), if any. */
  at(x: number, y: number, now: number) {
    let best: Track | null = null, bd = Infinity;
    for (const t of this.tracks) {
      if (now - t.seen > 400) continue;
      const d = Math.hypot(x - t.pose.pos.x, y - t.pose.pos.y);
      if (d < t.pose.radius * 1.15 && d < bd) { best = t; bd = d; }
    }
    return best;
  }
}

export function blendshapeMap(cats: { categoryName: string; score: number }[] | undefined) {
  if (!cats) return null;
  const m = new Map<string, number>();
  for (const c of cats) m.set(c.categoryName, c.score);
  return m;
}
