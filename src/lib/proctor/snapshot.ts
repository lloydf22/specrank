import jpeg from "jpeg-js";
import { frameStats, isBlackFrame } from "@/lib/proctor/cameraCheck";

/** Server-side sanity check of the lobby snapshot: refuse an obviously black or blank picture. Undecodable images pass (best effort). */
export function snapshotLooksBlack(bytes: Buffer): boolean {
  try {
    const img = jpeg.decode(bytes, { useTArray: true, maxMemoryUsageInMB: 64 });
    return isBlackFrame(frameStats(img.data));
  } catch {
    return false;
  }
}
