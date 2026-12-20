import path from "path";
import jpeg from "jpeg-js";

/**
 * Tier-1 proctoring filter: YOLOv8-nano (ONNX, COCO classes) run locally, no per-frame LLM cost.
 * We only care about class 0 (person) and class 67 (cell phone).
 * Model path: YOLO_MODEL_PATH (default models/yolov8n-fp32.onnx, the fp16 export converted to fp32 so it works on every Node version). Export your own with
 *   yolo export model=yolov8n.pt format=onnx
 */
const SIZE = 640;
const PERSON = 0;
const PHONE = 67;
const PERSON_CONF = 0.4;
// Deliberately low: Tier 1 only decides whether to ask the (conservative) Tier-2 reviewer. A phone seen from
// behind, at an angle, or partly in a hand scores far lower than a clean catalogue photo.
const PHONE_CONF = 0.25;
const NMS_IOU = 0.45;

export interface Detection {
  available: boolean;
  persons: number;
  phones: number;
  maxPhoneConf: number;
  /** Best raw phone score on any anchor (>= 0.05), for calibration/debugging even when below the cutoff. */
  phoneBest: number;
}

type Ort = typeof import("onnxruntime-node");
let sessionPromise: Promise<{ ort: Ort; session: import("onnxruntime-node").InferenceSession; fp16: boolean } | null> | null = null;

async function getSession() {
  sessionPromise ??= (async () => {
    try {
      const ort = (await import("onnxruntime-node")) as Ort;
      const modelPath = path.resolve(process.cwd(), process.env.YOLO_MODEL_PATH || "models/yolov8n-fp32.onnx");
      const session = await ort.InferenceSession.create(modelPath);
      // Probe numeric precision: some exports are fp16, some fp32.
      let fp16 = false;
      try {
        const probe = new ort.Tensor("float32", new Float32Array(3 * SIZE * SIZE), [1, 3, SIZE, SIZE]);
        await session.run({ [session.inputNames[0]]: probe });
      } catch {
        fp16 = true;
      }
      return { ort, session, fp16 };
    } catch (e) {
      console.error("[proctor] YOLO model unavailable:", e instanceof Error ? e.message : e);
      return null;
    }
  })();
  return sessionPromise;
}

// ---- float16 helpers (Node 20 has no Float16Array) ----
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  let exp = ((x >>> 23) & 0xff) - 127 + 15;
  const mant = x & 0x7fffff;
  if (exp <= 0) return sign;
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | (mant >>> 13);
}
function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * Math.pow(2, -14) * (mant / 1024);
  if (exp === 31) return mant ? NaN : sign * Infinity;
  return sign * Math.pow(2, exp - 15) * (1 + mant / 1024);
}

/** Decode JPEG and letterbox to 640x640 CHW floats in [0,1] (padding 114/255, as Ultralytics does). */
function preprocess(jpegBytes: Buffer): { data: Float32Array; width: number; height: number; scale: number; padX: number; padY: number } {
  const img = jpeg.decode(jpegBytes, { useTArray: true, maxMemoryUsageInMB: 256 });
  const scale = Math.min(SIZE / img.width, SIZE / img.height);
  const nw = Math.round(img.width * scale);
  const nh = Math.round(img.height * scale);
  const padX = Math.floor((SIZE - nw) / 2);
  const padY = Math.floor((SIZE - nh) / 2);
  const plane = SIZE * SIZE;
  const out = new Float32Array(3 * plane).fill(114 / 255);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(img.height - 1, (y + 0.5) / scale - 0.5);
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(img.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(img.width - 1, (x + 0.5) / scale - 0.5);
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(img.width - 1, x0 + 1);
      const fx = sx - x0;
      const o = (y + padY) * SIZE + (x + padX);
      for (let c = 0; c < 3; c++) {
        const p = (yy: number, xx: number) => img.data[(yy * img.width + xx) * 4 + c];
        const v = (p(y0, x0) * (1 - fx) + p(y0, x1) * fx) * (1 - fy) + (p(y1, x0) * (1 - fx) + p(y1, x1) * fx) * fy;
        out[c * plane + o] = v / 255;
      }
    }
  }
  return { data: out, width: img.width, height: img.height, scale, padX, padY };
}

export interface Box { x1: number; y1: number; x2: number; y2: number; score: number }

function iou(a: Box, b: Box) {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const inter = ix * iy;
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return union <= 0 ? 0 : inter / union;
}

function nms(boxes: Box[]): Box[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const keep: Box[] = [];
  for (const b of sorted) if (keep.every((k) => iou(k, b) < NMS_IOU)) keep.push(b);
  return keep;
}

/** Thresholds the live pipeline uses, exported so the debug screen shows the exact same numbers. */
export const DETECTOR_THRESHOLDS = { person: PERSON_CONF, phone: PHONE_CONF, nmsIou: NMS_IOU } as const;

interface RawDetections {
  available: boolean;
  persons: Box[];
  phones: Box[];
  phoneBest: number;
  /** Source image size and letterbox mapping, to convert 640x640 model coordinates back to the original frame. */
  frame: { width: number; height: number; scale: number; padX: number; padY: number } | null;
}

async function infer(jpegBytes: Buffer, personConf: number, phoneConf: number): Promise<RawDetections> {
  const loaded = await getSession();
  if (!loaded) return { available: false, persons: [], phones: [], phoneBest: 0, frame: null };
  const { ort, session, fp16 } = loaded;

  const pre = preprocess(jpegBytes);
  const input = pre.data;
  const tensor = fp16
    ? new ort.Tensor("float16", Uint16Array.from(input, toHalf), [1, 3, SIZE, SIZE])
    : new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]);
  const results = await session.run({ [session.inputNames[0]]: tensor });
  const out = results[session.outputNames[0]];
  const dims = out.dims as number[]; // [1, 84, 8400] (or transposed [1, 8400, 84])
  const channelsFirst = dims[1] < dims[2];
  const channels = channelsFirst ? dims[1] : dims[2];
  const anchors = channelsFirst ? dims[2] : dims[1];
  const raw = out.data as ArrayLike<number>;
  const at = (c: number, a: number) => {
    const v = channelsFirst ? raw[c * anchors + a] : raw[a * channels + c];
    return fp16 ? fromHalf(v as number) : (v as number);
  };

  const persons: Box[] = [];
  const phones: Box[] = [];
  let phoneBest = 0;
  for (let a = 0; a < anchors; a++) {
    const ps = at(4 + PERSON, a);
    const ph = at(4 + PHONE, a);
    if (ph > phoneBest) phoneBest = ph;
    if (ps < personConf && ph < phoneConf) continue;
    const cx = at(0, a), cy = at(1, a), w = at(2, a), h = at(3, a);
    const box = { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 };
    if (ps >= personConf) persons.push({ ...box, score: ps });
    if (ph >= phoneConf) phones.push({ ...box, score: ph });
  }
  return {
    available: true,
    persons: nms(persons),
    phones: nms(phones),
    phoneBest,
    frame: { width: pre.width, height: pre.height, scale: pre.scale, padX: pre.padX, padY: pre.padY },
  };
}

/** Counts people and phones in a JPEG frame. `available:false` means the model could not be loaded. */
export async function detectObjects(jpegBytes: Buffer): Promise<Detection> {
  const r = await infer(jpegBytes, PERSON_CONF, PHONE_CONF);
  if (!r.available) return { available: false, persons: 0, phones: 0, maxPhoneConf: 0, phoneBest: 0 };
  return {
    available: true,
    persons: r.persons.length,
    phones: r.phones.length,
    maxPhoneConf: r.phones.reduce((m, b) => Math.max(m, b.score), 0),
    phoneBest: r.phoneBest,
  };
}

export interface DebugBox {
  /** 0-1 fractions of the original frame (x1,y1 top-left). */
  x1: number; y1: number; x2: number; y2: number; score: number;
}

export interface DetailedDetection {
  available: boolean;
  phoneBest: number;
  persons: DebugBox[];
  phones: DebugBox[];
  inferenceMs: number;
  frame: { width: number; height: number } | null;
}

/**
 * Debug view of the same detector: boxes well below the live cutoffs (persons >= 0.2, phones >= 0.05) so the screen can
 * show what the model almost saw. Anything at or above DETECTOR_THRESHOLDS is exactly what production would count.
 */
export async function detectDetailed(jpegBytes: Buffer): Promise<DetailedDetection> {
  const t0 = Date.now();
  const r = await infer(jpegBytes, 0.2, 0.05);
  if (!r.available || !r.frame) return { available: false, phoneBest: 0, persons: [], phones: [], inferenceMs: Date.now() - t0, frame: null };
  const { width, height, scale, padX, padY } = r.frame;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const toFrame = (b: Box): DebugBox => ({
    x1: clamp((b.x1 - padX) / scale / width),
    y1: clamp((b.y1 - padY) / scale / height),
    x2: clamp((b.x2 - padX) / scale / width),
    y2: clamp((b.y2 - padY) / scale / height),
    score: b.score,
  });
  return {
    available: true,
    phoneBest: r.phoneBest,
    persons: r.persons.map(toFrame),
    phones: r.phones.slice(0, 10).map(toFrame),
    inferenceMs: Date.now() - t0,
    frame: { width, height },
  };
}
