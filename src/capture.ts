// Saving photos and videos. On the phone they go to Pictures/ZooCam or Movies/ZooCam
// (so they show in the gallery); if that is refused, the share sheet opens instead.
// In a desktop browser they simply download.
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

function stamp() {
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function toBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export interface Saved { where: string; uri?: string }

export async function saveMedia(blob: Blob, kind: "photo" | "video"): Promise<Saved> {
  const ext = kind === "photo" ? "jpg" : blob.type.includes("mp4") ? "mp4" : "webm";
  const name = `ZooCam_${stamp()}.${ext}`;
  if (!Capacitor.isNativePlatform()) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return { where: "Downloads" };
  }
  const data = await toBase64(blob);
  const folder = kind === "photo" ? "Pictures/ZooCam" : "Movies/ZooCam";
  try {
    const res = await Filesystem.writeFile({ path: `${folder}/${name}`, data, directory: Directory.ExternalStorage, recursive: true });
    return { where: folder, uri: res.uri };
  } catch {
    const res = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: name, files: [res.uri] });
    return { where: "shared", uri: res.uri };
  }
}

export async function shareFile(uri: string) {
  // Files in public folders can't be handed to the share sheet directly, so share a cache copy.
  const name = uri.split("/").pop() || "zoocam";
  try {
    const copy = await Filesystem.copy({ from: uri, to: name, toDirectory: Directory.Cache });
    await Share.share({ title: name, files: [copy.uri] });
  } catch {
    await Share.share({ title: name, files: [uri] });
  }
}

export function pickVideoMime() {
  const options = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
  return options.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}
