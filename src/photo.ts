// Masks made from the user's own photos (a pet, a friend, a drawing).
// The photo is cut to a circle and wrapped on a shallow dome. To make it "talk", the
// part below the mouth line is a second copy of the photo that is pulled downwards as
// the wearer opens their mouth, revealing a dark mouth interior behind it. The pull
// fades to nothing at the mouth corners, so the picture never tears.
import * as THREE from "three";
import { SHARED, type Animal, type Expr, type Head } from "./heads";

/** A saved photo mask. Mouth numbers are fractions of the square crop (0..1). */
export interface PhotoMask { id: string; img: string; mx: number; my: number; hw: number }

export const TEX = 512;
const KEY = "zoocam.photos";
export const MAX_MASKS = 12;

const R = 1.12;           // disc radius in head units (the 3D animals have radius 1)
const SEG = 36;

export function loadMasks(): PhotoMask[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((m) => m && typeof m.img === "string" && typeof m.id === "string") : [];
  } catch { return []; }
}
export function saveMasks(list: PhotoMask[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; }
}

// ---- mouth shape, in texture pixels (shared by the editor preview and the textures) ----
const halfW = (m: PhotoMask) => m.hw * TEX;
/** How far the mouth opens at most, in pixels: wider mouths open further. */
export const maxOpen = (m: PhotoMask) => Math.min(0.19, m.hw * 0.75) * TEX;
/** Upper edge of the moving jaw at pixel column x (a gentle smile curve), or null outside the mouth. */
export function jawTop(m: PhotoMask, x: number) {
  const t = (x - m.mx * TEX) / halfW(m);
  if (Math.abs(t) >= 1) return null;
  return m.my * TEX + 0.16 * halfW(m) * (1 - t * t);
}
/** Share of the full opening that column x gets: 1 in the middle, easing to 0 at the corners. */
export function pull(m: PhotoMask, x: number) {
  const t = (x - m.mx * TEX) / halfW(m);
  return Math.abs(t) >= 1 ? 0 : (1 - t * t) ** 1.5;
}
/** Outline of the jaw piece: mouth curve on top, straight down to the bottom of the picture. */
function jawPath(ctx: CanvasRenderingContext2D, m: PhotoMask, inset = 0) {
  const cx = m.mx * TEX, hw = halfW(m) - inset;
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const x = cx - hw + (2 * hw * i) / 40;
    const y = (jawTop(m, x) ?? m.my * TEX) + inset;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.lineTo(cx + hw, TEX + 4); ctx.lineTo(cx - hw, TEX + 4);
  ctx.closePath();
}
function circleMask(ctx: CanvasRenderingContext2D) {
  const g = ctx.createRadialGradient(TEX / 2, TEX / 2, TEX / 2 - 6, TEX / 2, TEX / 2, TEX / 2 - 1);
  g.addColorStop(0, "#000f"); g.addColorStop(1, "#0000");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, TEX, TEX);
  ctx.globalCompositeOperation = "source-over";
}
function layer() {
  const c = document.createElement("canvas");
  c.width = c.height = TEX;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { c, ctx: c.getContext("2d")!, tex };
}

// One dome shared by every photo mask; the jaw gets its own copy because it is reshaped.
let dome: THREE.PlaneGeometry | null = null;
function domeGeometry() {
  if (dome) return dome;
  dome = new THREE.PlaneGeometry(2 * R, 2 * R, SEG, SEG);
  const p = dome.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const r2 = (p.getX(i) ** 2 + p.getY(i) ** 2) / (1.3 * R) ** 2;
    p.setZ(i, 0.34 * Math.sqrt(Math.max(0, 1 - r2)));
  }
  SHARED.add(dome);
  return dome;
}

export interface PhotoAnimal extends Animal { mask: PhotoMask; release(): void }

export function photoAnimal(mask: PhotoMask): PhotoAnimal {
  const full = layer(), jaw = layer(), inner = layer();
  const img = new Image();
  img.onload = () => {
    full.ctx.drawImage(img, 0, 0, TEX, TEX);
    circleMask(full.ctx);

    jaw.ctx.drawImage(full.c, 0, 0);
    jaw.ctx.globalCompositeOperation = "destination-in";
    jawPath(jaw.ctx, mask); jaw.ctx.fill();
    jaw.ctx.globalCompositeOperation = "source-over";

    // Mouth interior: dark red, with a tongue that comes into view as the jaw drops.
    const top = mask.my * TEX, open = maxOpen(mask);
    const g = inner.ctx.createLinearGradient(0, top, 0, top + open * 1.2);
    g.addColorStop(0, "#2a0710"); g.addColorStop(1, "#7a1626");
    inner.ctx.fillStyle = g;
    inner.ctx.fillRect(0, 0, TEX, TEX);
    inner.ctx.fillStyle = "#e8758c";
    inner.ctx.beginPath();
    inner.ctx.ellipse(mask.mx * TEX, top + 0.16 * halfW(mask) + open * 0.95, halfW(mask) * 0.5, open * 0.5, 0, 0, Math.PI * 2);
    inner.ctx.fill();
    inner.ctx.globalCompositeOperation = "destination-in";
    jawPath(inner.ctx, mask, 2); inner.ctx.fill();
    circleMask(inner.ctx);

    full.tex.needsUpdate = jaw.tex.needsUpdate = inner.tex.needsUpdate = true;
  };
  img.src = mask.img;

  // Per-vertex pull for the jaw copy, worked out once per mask.
  const base = domeGeometry();
  const bp = base.attributes.position;
  const weights = new Float32Array(bp.count);
  for (let i = 0; i < bp.count; i++) {
    const x = (bp.getX(i) / (2 * R) + 0.5) * TEX, y = (0.5 - bp.getY(i) / (2 * R)) * TEX;
    // Full pull at the lips, easing off towards the chin so the outline of the head
    // only drops a little instead of growing a spike.
    const top = jawTop(mask, x) ?? mask.my * TEX;
    const down = Math.min(1, Math.max(0, (y - top) / (TEX - top)));
    weights[i] = pull(mask, x) * (1 - 0.7 * down);
  }
  const openUnits = (maxOpen(mask) / TEX) * 2 * R;

  const material = (t: THREE.Texture) => new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide });

  function build(): Head {
    const group = new THREE.Group();
    const card = new THREE.Group();          // flipped to undo the selfie mirror
    card.position.set(0, -0.06, 0.3);
    group.add(card);
    const upper = new THREE.Mesh(base, material(full.tex));
    const mouth = new THREE.Mesh(base, material(inner.tex));
    const jawGeo = base.clone();
    const lower = new THREE.Mesh(jawGeo, material(jaw.tex));
    mouth.position.z = 0.012; lower.position.z = 0.024;
    upper.renderOrder = 1; mouth.renderOrder = 2; lower.renderOrder = 3;
    card.add(upper, mouth, lower);
    const jp = jawGeo.attributes.position;
    let shown = -1;
    return {
      group,
      setExpr(e: Expr) {
        const open = e.jaw < 0.05 ? 0 : e.jaw;
        mouth.visible = lower.visible = open > 0;
        if (open === shown) return;
        shown = open;
        const d = open * openUnits;
        for (let i = 0; i < jp.count; i++) if (weights[i]) jp.setY(i, bp.getY(i) - d * weights[i]);
        jp.needsUpdate = true;
      },
      setMirror(on: boolean) { card.scale.x = on ? -1 : 1; },
      dispose() {
        jawGeo.dispose();
        for (const m of [upper, mouth, lower]) (m.material as THREE.Material).dispose();
      },
    };
  }

  return {
    id: mask.id, name: "Photo mask", emoji: "", thumb: mask.img, mask, build,
    release() { full.tex.dispose(); jaw.tex.dispose(); inner.tex.dispose(); },
  };
}
