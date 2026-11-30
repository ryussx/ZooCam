// Copies the face-tracking engine into public/ and makes sure the model file is
// there, so the finished app works with no internet connection.
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";

cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/wasm", { recursive: true });

const MODEL = "public/models/face_landmarker.task";
const URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
if (existsSync(MODEL) && statSync(MODEL).size > 1_000_000) {
  console.log("model: already present");
} else {
  mkdirSync("public/models", { recursive: true });
  try {
    const res = await fetch(URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1_000_000) throw new Error("download too small");
    writeFileSync(MODEL, buf);
    console.log(`model: downloaded (${(buf.length / 1e6).toFixed(1)} MB)`);
  } catch (e) {
    const msg = `model: could not download (${e.message})`;
    if (process.env.CI) { console.error(msg); process.exit(1); }
    console.warn(msg + " — the app will fetch it from the internet at runtime instead");
  }
}
