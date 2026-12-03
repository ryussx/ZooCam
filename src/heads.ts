// Cartoon animal heads built from simple shapes — no model files to download.
// Every head is modelled around a unit sphere (radius 1) facing +Z, with +X on the
// wearer's left, so the tracker can scale and rotate any of them the same way.
import * as THREE from "three";

export interface Expr { jaw: number; blinkL: number; blinkR: number; smile: number; brow: number }
export interface Head { group: THREE.Group; setExpr(e: Expr): void; dispose(): void; setMirror?(on: boolean): void }
export interface Animal { id: string; name: string; emoji: string; thumb?: string; build(): Head }

const SPHERE = new THREE.SphereGeometry(1, 40, 28);
const CONE = new THREE.ConeGeometry(1, 1, 28);
const CAPSULE = new THREE.CapsuleGeometry(1, 3, 8, 20);
export const SHARED = new Set<THREE.BufferGeometry>([SPHERE, CONE, CAPSULE]);

const mat = (color: number, roughness = 0.7) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });

function ball(color: number, r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(SPHERE, mat(color));
  m.position.set(x, y, z);
  m.scale.set(r * sx, r * sy, r * sz);
  return m;
}
/** Cone whose tip points along +Z (r = base radius, len = length). */
function coneZ(color: number, r: number, len: number, x: number, y: number, z: number, flat = 1) {
  const m = new THREE.Mesh(CONE, mat(color, 0.55));
  m.rotation.x = Math.PI / 2;
  m.scale.set(r, len, r * flat); // after the X rotation, local Z becomes world Y
  m.position.set(x, y, z);
  return m;
}
function capsule(color: number, r: number, x: number, y: number, z: number, tilt = 0) {
  const m = new THREE.Mesh(CAPSULE, mat(color));
  m.scale.setScalar(r);
  m.position.set(x, y, z);
  m.rotation.z = tilt;
  return m;
}

interface EyeOpts { r: number; white?: number; iris?: number; slit?: boolean }
/** An eye that looks along +Z. Returns the group so it can be squashed to blink. */
function eye(x: number, y: number, z: number, o: EyeOpts) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  // Turn the eye part-way towards the head's surface normal so it sits flush on the curve.
  g.rotation.set(-Math.atan2(y, z) * 0.6, Math.atan2(x, z) * 0.6, 0);
  const hasWhite = o.white !== undefined;
  if (hasWhite) g.add(ball(o.white!, o.r, 0, 0, 0, 1, 1, 0.55));
  const pr = hasWhite ? o.r * 0.6 : o.r;
  const pz = hasWhite ? o.r * 0.32 : 0;
  if (o.iris !== undefined) g.add(ball(o.iris, pr, 0, 0, pz, 1, 1, 0.5));
  const pupil = ball(0x15161a, o.iris !== undefined ? pr * 0.62 : pr, 0, 0, pz + (o.iris !== undefined ? pr * 0.22 : 0), o.slit ? 0.38 : 1, 1, 0.5);
  (pupil.material as THREE.MeshStandardMaterial).roughness = 0.25;
  g.add(pupil);
  const glint = ball(0xffffff, pr * 0.24, -pr * 0.28, pr * 0.3, pz + pr * 0.5);
  (glint.material as THREE.MeshStandardMaterial).emissive = new THREE.Color(0xffffff);
  g.add(glint);
  return g;
}

function finish(group: THREE.Group, apply: (e: Expr) => void): Head {
  return {
    group,
    setExpr: apply,
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (!SHARED.has(m.geometry)) m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
    },
  };
}
const blink = (g: THREE.Group, v: number) => { g.scale.y = Math.max(0.08, 1 - 0.95 * v); };
/** Dark mouth that grows as the wearer opens theirs. */
function mouth(x: number, y: number, z: number, w: number) {
  const m = ball(0x4a1420, 1, x, y, z);
  const set = (jaw: number, smile: number) => m.scale.set(w * (1 + 0.25 * smile - 0.25 * jaw), 0.02 + 0.3 * jaw, 0.12);
  set(0, 0);
  return { mesh: m, set };
}

function penguin(): Head {
  const g = new THREE.Group();
  g.add(ball(0x23262e, 1, 0, 0, 0, 1, 1.05, 0.96));
  g.add(ball(0xfbfbfb, 0.9, 0, -0.1, 0.3, 1.02, 1, 0.9));
  const eL = eye(0.36, 0.16, 0.98, { r: 0.24, white: 0xffffff, iris: 0x3b6b3a });
  const eR = eye(-0.36, 0.16, 0.98, { r: 0.24, white: 0xffffff, iris: 0x3b6b3a });
  g.add(eL, eR);
  g.add(coneZ(0xf6a821, 0.28, 0.6, 0, -0.2, 1.3, 0.5));
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.27, 1.0);
  jaw.add(coneZ(0xe8890c, 0.23, 0.5, 0, -0.03, 0.25, 0.4));
  jaw.add(ball(0xb5354a, 0.15, 0, 0.0, 0.13, 1, 0.3, 1.4));
  g.add(jaw);
  g.add(ball(0xffb3b3, 0.14, 0.64, -0.22, 0.8, 1, 0.6, 0.3), ball(0xffb3b3, 0.14, -0.64, -0.22, 0.8, 1, 0.6, 0.3));
  return finish(g, (e) => { blink(eL, e.blinkL); blink(eR, e.blinkR); jaw.rotation.x = 0.04 + e.jaw * 0.75; });
}

function bunny(): Head {
  const g = new THREE.Group();
  g.add(ball(0xf6f2ee, 1));
  const earL = new THREE.Group(), earR = new THREE.Group();
  earL.position.set(0.36, 0.8, -0.05); earR.position.set(-0.36, 0.8, -0.05);
  for (const [ear, s] of [[earL, 1], [earR, -1]] as const) {
    ear.add(capsule(0xf6f2ee, 0.19, 0, 0.6, 0));
    ear.add(capsule(0xf7b6c2, 0.11, 0, 0.6, 0.1));
    ear.rotation.z = -0.16 * s;
    g.add(ear);
  }
  const eL = eye(0.4, 0.14, 0.86, { r: 0.15 }), eR = eye(-0.4, 0.14, 0.86, { r: 0.15 });
  g.add(eL, eR);
  g.add(ball(0xffffff, 0.26, 0.17, -0.3, 0.86), ball(0xffffff, 0.26, -0.17, -0.3, 0.86));
  g.add(ball(0xf28ca0, 0.1, 0, -0.16, 1.08, 1.2, 0.8, 0.8));
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.42, 0.8);
  jaw.add(ball(0xb5354a, 0.16, 0, -0.04, 0.08, 1, 0.9, 0.6));
  const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.05), mat(0xffffff, 0.4));
  teeth.position.set(0, -0.46, 1.0);
  g.add(jaw, teeth);
  g.add(ball(0xffc2cc, 0.14, 0.62, -0.18, 0.72, 1, 0.6, 0.3), ball(0xffc2cc, 0.14, -0.62, -0.18, 0.72, 1, 0.6, 0.3));
  return finish(g, (e) => {
    blink(eL, e.blinkL); blink(eR, e.blinkR);
    jaw.scale.setScalar(0.3 + e.jaw * 1.3); jaw.position.y = -0.42 - e.jaw * 0.14;
    earL.rotation.x = earR.rotation.x = -0.25 * e.brow;
  });
}

function cat(): Head {
  const g = new THREE.Group();
  g.add(ball(0xf2a24a, 1, 0, 0, 0, 1.05, 0.95, 0.95));
  for (const s of [1, -1]) {
    const ear = new THREE.Mesh(CONE, mat(0xf2a24a)); ear.scale.set(0.36, 0.62, 0.2); ear.position.set(0.6 * s, 0.95, 0); ear.rotation.z = -0.35 * s;
    const inner = new THREE.Mesh(CONE, mat(0xf7b6c2)); inner.scale.set(0.22, 0.42, 0.12); inner.position.set(0.59 * s, 0.9, 0.1); inner.rotation.z = -0.35 * s;
    g.add(ear, inner);
  }
  for (const x of [-0.3, 0, 0.3]) g.add(ball(0xc97824, 0.07, x, 0.8 - Math.abs(x) * 0.3, 0.58 + (x === 0 ? 0.02 : -0.08), 1, 2.2, 0.5));
  const eL = eye(0.38, 0.12, 0.84, { r: 0.2, white: 0xd8f08c, slit: true }), eR = eye(-0.38, 0.12, 0.84, { r: 0.2, white: 0xd8f08c, slit: true });
  g.add(eL, eR);
  g.add(ball(0xfff6ea, 0.24, 0.16, -0.3, 0.84), ball(0xfff6ea, 0.24, -0.16, -0.3, 0.84));
  g.add(ball(0xf28ca0, 0.085, 0, -0.17, 1.04, 1.3, 0.8, 0.8));
  const whisk = new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6);
  for (const s of [1, -1]) for (const a of [-0.18, 0.05, 0.28]) {
    const w = new THREE.Mesh(whisk, mat(0xffffff, 0.4));
    w.position.set(0.6 * s, -0.28 + a * 0.3, 0.8); w.rotation.z = Math.PI / 2 + a * s;
    g.add(w);
  }
  const m = mouth(0, -0.47, 0.86, 0.14);
  g.add(m.mesh);
  return finish(g, (e) => { blink(eL, e.blinkL); blink(eR, e.blinkR); m.set(e.jaw, e.smile); });
}

function dog(): Head {
  const g = new THREE.Group();
  g.add(ball(0xcf9558, 1));
  const earL = new THREE.Group(), earR = new THREE.Group();
  for (const [ear, s] of [[earL, 1], [earR, -1]] as const) {
    ear.position.set(0.78 * s, 0.6, 0);
    ear.add(ball(0x7a4a26, 0.4, 0.12 * s, -0.42, 0.05, 0.6, 1.25, 0.5));
    ear.rotation.z = 0.25 * s;
    g.add(ear);
  }
  g.add(ball(0xfff3e0, 0.3, 0, 0.45, 0.72, 0.5, 1.3, 0.5));
  const eL = eye(0.38, 0.18, 0.84, { r: 0.18, white: 0xffffff, iris: 0x6b3f1d }), eR = eye(-0.38, 0.18, 0.84, { r: 0.18, white: 0xffffff, iris: 0x6b3f1d });
  g.add(eL, eR);
  g.add(ball(0xfff3e0, 0.44, 0, -0.25, 0.82, 1.05, 0.8, 0.95));
  const nose = ball(0x1a1a1e, 0.14, 0, -0.1, 1.24, 1.2, 0.85, 0.8);
  (nose.material as THREE.MeshStandardMaterial).roughness = 0.25;
  g.add(nose);
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.42, 0.6);
  jaw.add(ball(0xfff3e0, 0.3, 0, -0.06, 0.3, 1, 0.5, 1.05));
  jaw.add(ball(0xf0718a, 0.2, 0, 0.0, 0.42, 0.9, 0.3, 1.1));
  g.add(jaw);
  return finish(g, (e) => {
    blink(eL, e.blinkL); blink(eR, e.blinkR);
    jaw.rotation.x = e.jaw * 0.7;
    earL.rotation.z = 0.25 + 0.3 * e.brow; earR.rotation.z = -0.25 - 0.3 * e.brow;
  });
}

function frog(): Head {
  const g = new THREE.Group();
  g.add(ball(0x74c043, 1, 0, 0, 0, 1.1, 0.9, 0.98));
  g.add(ball(0xd9f2a6, 0.8, 0, -0.35, 0.28, 1.1, 0.6, 0.85));
  g.add(ball(0x74c043, 0.36, 0.5, 0.72, 0.3), ball(0x74c043, 0.36, -0.5, 0.72, 0.3));
  const eL = eye(0.5, 0.76, 0.58, { r: 0.26, white: 0xffffff }), eR = eye(-0.5, 0.76, 0.58, { r: 0.26, white: 0xffffff });
  g.add(eL, eR);
  g.add(ball(0x3e7d20, 0.04, 0.12, 0.1, 0.99), ball(0x3e7d20, 0.04, -0.12, 0.1, 0.99));
  const m = mouth(0, -0.28, 0.9, 0.62);
  g.add(m.mesh);
  g.add(ball(0xffa3a3, 0.13, 0.72, -0.12, 0.72, 1, 0.6, 0.3), ball(0xffa3a3, 0.13, -0.72, -0.12, 0.72, 1, 0.6, 0.3));
  return finish(g, (e) => { blink(eL, e.blinkL); blink(eR, e.blinkR); m.set(e.jaw, e.smile); });
}

function panda(): Head {
  const g = new THREE.Group();
  g.add(ball(0xf7f7f5, 1, 0, 0, 0, 1.05, 0.98, 0.96));
  g.add(ball(0x1c1d21, 0.34, 0.72, 0.8, 0, 1, 1, 0.6), ball(0x1c1d21, 0.34, -0.72, 0.8, 0, 1, 1, 0.6));
  for (const s of [1, -1]) {
    const patch = ball(0x1c1d21, 0.27, 0.38 * s, 0.1, 0.84, 0.85, 1.2, 0.35);
    patch.rotation.z = 0.45 * s;
    g.add(patch);
  }
  const eL = eye(0.37, 0.13, 0.93, { r: 0.11, white: 0xffffff }), eR = eye(-0.37, 0.13, 0.93, { r: 0.11, white: 0xffffff });
  g.add(eL, eR);
  g.add(ball(0xffffff, 0.32, 0, -0.3, 0.8, 1.1, 0.8, 0.9));
  g.add(ball(0x1c1d21, 0.1, 0, -0.18, 1.08, 1.3, 0.8, 0.8));
  const m = mouth(0, -0.44, 0.98, 0.16);
  g.add(m.mesh);
  return finish(g, (e) => { blink(eL, e.blinkL); blink(eR, e.blinkR); m.set(e.jaw, e.smile); });
}

export const ANIMALS: Animal[] = [
  { id: "penguin", name: "Penguin", emoji: "🐧", build: penguin },
  { id: "bunny", name: "Bunny", emoji: "🐰", build: bunny },
  { id: "cat", name: "Cat", emoji: "🐱", build: cat },
  { id: "dog", name: "Dog", emoji: "🐶", build: dog },
  { id: "frog", name: "Frog", emoji: "🐸", build: frog },
  { id: "panda", name: "Panda", emoji: "🐼", build: panda },
];
