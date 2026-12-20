/** Browser-only loader for the MediaPipe face landmarker used for head pose (WASM + model come from CDNs at runtime). */

export type Landmarker = {
  detectForVideo: (v: HTMLVideoElement, t: number) => {
    facialTransformationMatrixes?: Array<{ data: ArrayLike<number> }>;
    faceLandmarks?: Array<Array<{ x: number; y: number }>>;
  };
  close: () => void;
};

/**
 * MediaPipe's WASM runtime prints informational lines (e.g. "INFO: Created TensorFlow Lite XNNPACK delegate")
 * through console.error, which Next's dev overlay shows as an error. Drop only those INFO/TensorFlow Lite lines and
 * pass everything else through untouched.
 */
export function withoutMediapipeInfoNoise<T>(fn: () => T): T {
  const original = console.error;
  console.error = (...args: unknown[]) => {
    // The runtime's text may carry a prefix or leading whitespace/newlines, so match anywhere in the message.
    const text = args.map((a) => (typeof a === "string" ? a : "")).join(" ");
    if (/\bINFO:|XNNPACK delegate|TensorFlow Lite/i.test(text)) return;
    original.apply(console, args);
  };
  try {
    return fn();
  } finally {
    console.error = original;
  }
}

export async function loadFaceLandmarker(): Promise<Landmarker> {
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.0/wasm");
  const lm = await withoutMediapipeInfoNoise(() =>
    FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
      },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFacialTransformationMatrixes: true,
    }),
  );
  return lm as unknown as Landmarker;
}
