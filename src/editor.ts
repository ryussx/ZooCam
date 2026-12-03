// Two-step editor for turning a gallery photo into a mask:
//   1. drag / pinch / twist the photo until the face fills the circle
//   2. drag the mouth marker onto the mouth and set its width
import { TEX, jawTop, maxOpen, pull, type PhotoMask } from "./photo";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function loadPhoto(file: Blob): Promise<HTMLCanvasElement> {
  let src: CanvasImageSource & { width: number; height: number };
  try {
    src = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const img = new Image();
    img.src = URL.createObjectURL(file);
    await img.decode();
    src = img;
  }
  // Phone photos are huge; a smaller working copy keeps dragging smooth.
  const k = Math.min(1, 1600 / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export async function editPhoto(file: Blob): Promise<PhotoMask | null> {
  const photo = await loadPhoto(file);
  const root = $("editor"), canvas = $<HTMLCanvasElement>("edCanvas"), ctx = canvas.getContext("2d")!;
  const title = $("edTitle"), help = $("edHelp"), back = $<HTMLButtonElement>("edCancel"), next = $<HTMLButtonElement>("edNext");
  const widthRow = $("edWidthRow"), width = $<HTMLInputElement>("edWidth");
  canvas.width = canvas.height = TEX;

  let step: 1 | 2 = 1;
  // Photo placement: centre position, zoom and rotation in canvas pixels.
  let tx = TEX / 2, ty = TEX / 2, rot = 0;
  let sc = TEX / Math.min(photo.width, photo.height);
  const mouth: PhotoMask = { id: "", img: "", mx: 0.5, my: 0.66, hw: Number(width.value) / 100 };
  const crop = document.createElement("canvas");
  crop.width = crop.height = TEX;

  function drawPhoto(c: CanvasRenderingContext2D) {
    c.fillStyle = "#111";
    c.fillRect(0, 0, TEX, TEX);
    c.save();
    c.translate(tx, ty); c.rotate(rot); c.scale(sc, sc);
    c.imageSmoothingQuality = "high";
    c.drawImage(photo, -photo.width / 2, -photo.height / 2);
    c.restore();
  }
  function dimOutside(alpha: number) {
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    ctx.beginPath();
    ctx.rect(0, 0, TEX, TEX);
    ctx.arc(TEX / 2, TEX / 2, TEX / 2 - 3, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(TEX / 2, TEX / 2, TEX / 2 - 3, 0, Math.PI * 2); ctx.stroke();
  }
  function draw() {
    if (step === 1) { drawPhoto(ctx); dimOutside(0.62); return; }
    ctx.drawImage(crop, 0, 0);
    dimOutside(0.8);
    // Preview of the mouth at its widest: the jaw line (solid) and how far it drops.
    const cx = mouth.mx * TEX, hw = mouth.hw * TEX, open = maxOpen(mouth);
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) { const x = cx - hw + (2 * hw * i) / 40; ctx.lineTo(x, jawTop(mouth, x) ?? mouth.my * TEX); }
    for (let i = 40; i >= 0; i--) { const x = cx - hw + (2 * hw * i) / 40; ctx.lineTo(x, (jawTop(mouth, x) ?? mouth.my * TEX) + open * pull(mouth, x)); }
    ctx.closePath();
    ctx.fillStyle = "rgba(90,10,25,.6)"; ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.setLineDash([8, 6]); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = "#4da3ff"; ctx.strokeStyle = "#fff";
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + s * hw, mouth.my * TEX, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  }
  function show(s: 1 | 2) {
    step = s;
    if (s === 2) drawPhoto(crop.getContext("2d")!);
    title.textContent = s === 1 ? "Fit the face" : "Place the mouth";
    help.textContent = s === 1
      ? "Drag to move. Pinch to zoom, twist to straighten. Fill the circle with the face."
      : "Drag the red shape onto the mouth. It shows how far the mouth will open.";
    back.textContent = s === 1 ? "Cancel" : "Back";
    next.textContent = s === 1 ? "Next" : "Save";
    widthRow.style.visibility = s === 1 ? "hidden" : "visible"; // keeps the layout from jumping
    draw();
  }

  // ---- gestures ----
  const pts = new Map<number, { x: number; y: number }>();
  const at = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * TEX) / r.width, y: ((e.clientY - r.top) * TEX) / r.height };
  };
  const pair = () => {
    const [a, b] = [...pts.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(b.x - a.x, b.y - a.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  function zoomAbout(px: number, py: number, k: number, da: number) {
    k = Math.min(Math.max(sc * k, 0.05), 40) / sc;
    const cos = Math.cos(da) * k, sin = Math.sin(da) * k, vx = tx - px, vy = ty - py;
    tx = px + vx * cos - vy * sin; ty = py + vx * sin + vy * cos;
    sc *= k; rot += da;
  }
  const down = (e: PointerEvent) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, at(e)); };
  const move = (e: PointerEvent) => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const now = at(e);
    if (step === 2) {
      mouth.mx = Math.min(0.9, Math.max(0.1, mouth.mx + (now.x - prev.x) / TEX));
      mouth.my = Math.min(0.92, Math.max(0.1, mouth.my + (now.y - prev.y) / TEX));
      pts.set(e.pointerId, now);
    } else if (pts.size === 1) {
      tx += now.x - prev.x; ty += now.y - prev.y;
      pts.set(e.pointerId, now);
    } else if (pts.size === 2) {
      const before = pair();
      pts.set(e.pointerId, now);
      const after = pair();
      tx += after.x - before.x; ty += after.y - before.y;
      zoomAbout(after.x, after.y, after.d / before.d, after.a - before.a);
    }
    draw();
  };
  const up = (e: PointerEvent) => { pts.delete(e.pointerId); };
  const wheel = (e: WheelEvent) => {
    if (step !== 1) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    zoomAbout(((e.clientX - r.left) * TEX) / r.width, ((e.clientY - r.top) * TEX) / r.height, Math.exp(-e.deltaY * 0.0015), 0);
    draw();
  };
  const onWidth = () => { mouth.hw = Number(width.value) / 100; draw(); };

  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", wheel, { passive: false });
  width.addEventListener("input", onWidth);

  root.hidden = false;
  show(1);

  return new Promise((resolve) => {
    const close = (result: PhotoMask | null) => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("wheel", wheel);
      width.removeEventListener("input", onWidth);
      back.onclick = next.onclick = null;
      root.hidden = true;
      resolve(result);
    };
    back.onclick = () => (step === 1 ? close(null) : show(1));
    next.onclick = () => {
      if (step === 1) { show(2); return; }
      close({ ...mouth, id: `photo-${Date.now().toString(36)}`, img: crop.toDataURL("image/jpeg", 0.88) });
    };
  });
}
