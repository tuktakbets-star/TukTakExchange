import fs from "fs";
import path from "path";
import vm from "vm";
import { createRequire } from "module";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";

export interface FaceImageInput {
  mimeType: string;
  data: string;
}

export interface ReferenceFaceInput {
  image: FaceImageInput;
  source: "selfie" | "passport" | "avatar";
}

export interface LocalFaceVerifyResult {
  liveHasClearRealFace: boolean;
  isSamePerson: boolean;
  confidence: number;
  distance: number | null;
  reasonCode: "ok" | "no_live_face" | "no_ref_face" | "mismatch";
  reason: string;
}

const MAX_IMAGE_DIM = 480;
const MATCH_DISTANCE_THRESHOLD = 0.62;

let faceApiInitPromise: Promise<any> | null = null;

function ensureBrowserShims() {
  if (typeof (globalThis as any).window === "undefined") {
    (globalThis as any).window = globalThis;
  }
  if (typeof (globalThis as any).document === "undefined") {
    (globalThis as any).document = {
      createElement: () => ({ getContext: () => null }),
    };
  }
}

function resolveModelDir(): string {
  const cwdCandidate = path.resolve(process.cwd(), "node_modules/@vladmandic/face-api/model");
  if (fs.existsSync(path.join(cwdCandidate, "tiny_face_detector_model-weights_manifest.json"))) {
    return cwdCandidate;
  }
  try {
    const req = createRequire(import.meta.url);
    const pkgPath = req.resolve("@vladmandic/face-api/package.json");
    const resolved = path.join(path.dirname(pkgPath), "model");
    if (fs.existsSync(path.join(resolved, "tiny_face_detector_model-weights_manifest.json"))) {
      return resolved;
    }
  } catch {
    // ignore and fall through
  }
  throw new Error("Face verification model directory could not be located.");
}

async function loadWeightsFromDisk(faceapi: any, net: any, modelDir: string, manifestFile: string) {
  const manifestPath = path.join(modelDir, manifestFile);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const weightSpecs = Array.isArray(manifest) ? manifest.flatMap((m: any) => m.weights || []) : [];
  const weightFile = manifest?.[0]?.paths?.[0];
  if (!weightFile) {
    throw new Error(`Invalid face-api manifest: ${manifestFile}`);
  }
  const binBuf = fs.readFileSync(path.join(modelDir, weightFile));
  const arrayBuf = binBuf.buffer.slice(binBuf.byteOffset, binBuf.byteOffset + binBuf.byteLength);
  const weightMap = await faceapi.tf.io.decodeWeights(arrayBuf, weightSpecs);
  await net.loadFromWeightMap(weightMap);
}

function loadFaceApiBundle(): any {
  const candidates = [
    path.resolve(process.cwd(), "node_modules/@vladmandic/face-api/dist/face-api.js"),
  ];
  try {
    const req = createRequire(import.meta.url);
    candidates.push(req.resolve("@vladmandic/face-api/dist/face-api.js"));
  } catch {}

  const bundlePath = candidates.find((p) => fs.existsSync(p));
  if (!bundlePath) {
    throw new Error("Face verification engine bundle (face-api.js) not found.");
  }
  const code = fs.readFileSync(bundlePath, "utf8");
  return vm.runInThisContext(`(function(){\n${code}\nreturn faceapi;\n})();`, {
    filename: "face-api.js",
  });
}

async function getInitializedFaceApi() {
  if (!faceApiInitPromise) {
    faceApiInitPromise = (async () => {
      ensureBrowserShims();
      const faceapi: any = loadFaceApiBundle();
      await faceapi.tf.setBackend("cpu");
      await faceapi.tf.ready();

      const modelDir = resolveModelDir();
      await Promise.all([
        loadWeightsFromDisk(
          faceapi,
          faceapi.nets.tinyFaceDetector,
          modelDir,
          "tiny_face_detector_model-weights_manifest.json"
        ),
        loadWeightsFromDisk(
          faceapi,
          faceapi.nets.faceLandmark68TinyNet,
          modelDir,
          "face_landmark_68_tiny_model-weights_manifest.json"
        ),
        loadWeightsFromDisk(
          faceapi,
          faceapi.nets.faceRecognitionNet,
          modelDir,
          "face_recognition_model-weights_manifest.json"
        ),
      ]);

      return faceapi;
    })().catch((err) => {
      faceApiInitPromise = null;
      throw err;
    });
  }
  return faceApiInitPromise;
}

function decodeImageToRgba(image: FaceImageInput): { width: number; height: number; data: Uint8Array } | null {
  const buf = Buffer.from(image.data, "base64");
  const mime = (image.mimeType || "").toLowerCase();

  if (mime === "image/jpeg" || mime === "image/jpg") {
    const decoded = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
    if (decoded?.width && decoded?.height && decoded?.data) {
      return { width: decoded.width, height: decoded.height, data: decoded.data };
    }
    return null;
  }

  if (mime === "image/png") {
    const decoded = PNG.sync.read(buf);
    if (decoded?.width && decoded?.height && decoded?.data) {
      return { width: decoded.width, height: decoded.height, data: new Uint8Array(decoded.data) };
    }
    return null;
  }

  // Attempt magic-byte sniffing if mime was mislabeled
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    const decoded = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
    if (decoded?.width && decoded?.height && decoded?.data) {
      return { width: decoded.width, height: decoded.height, data: decoded.data };
    }
  } else if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const decoded = PNG.sync.read(buf);
    if (decoded?.width && decoded?.height && decoded?.data) {
      return { width: decoded.width, height: decoded.height, data: new Uint8Array(decoded.data) };
    }
  }

  return null;
}

function rgbaToResizedRgbTensor(faceapi: any, rgba: { width: number; height: number; data: Uint8Array }) {
  const { width, height, data } = rgba;
  const maxDim = Math.max(width, height);
  const scale = maxDim > MAX_IMAGE_DIM ? MAX_IMAGE_DIM / maxDim : 1;
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const rgb = new Int32Array(targetW * targetH * 3);

  if (scale === 1) {
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
      rgb[j] = data[i];
      rgb[j + 1] = data[i + 1];
      rgb[j + 2] = data[i + 2];
    }
  } else {
    // Bilinear downsampling preserves facial edges cleanly for landmark/descriptor extraction
    const xRatio = (width - 1) / Math.max(1, targetW - 1);
    const yRatio = (height - 1) / Math.max(1, targetH - 1);
    let outIdx = 0;

    for (let y = 0; y < targetH; y++) {
      const sy = y * yRatio;
      const y0 = Math.floor(sy);
      const y1 = Math.min(height - 1, y0 + 1);
      const fy = sy - y0;

      for (let x = 0; x < targetW; x++) {
        const sx = x * xRatio;
        const x0 = Math.floor(sx);
        const x1 = Math.min(width - 1, x0 + 1);
        const fx = sx - x0;

        const i00 = (y0 * width + x0) * 4;
        const i10 = (y0 * width + x1) * 4;
        const i01 = (y1 * width + x0) * 4;
        const i11 = (y1 * width + x1) * 4;

        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        rgb[outIdx++] = Math.round(data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11);
        rgb[outIdx++] = Math.round(data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11);
        rgb[outIdx++] = Math.round(data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11);
      }
    }
  }

  return faceapi.tf.tensor3d(rgb, [targetH, targetW, 3], "int32");
}

async function extractPrimaryFaceDescriptor(faceapi: any, image: FaceImageInput): Promise<Float32Array | null> {
  const rgba = decodeImageToRgba(image);
  if (!rgba) return null;

  const tensor = rgbaToResizedRgbTensor(faceapi, rgba);
  try {
    let detections = await faceapi
      .detectAllFaces(tensor, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.3 }))
      .withFaceLandmarks(true)
      .withFaceDescriptors();

    if (!detections || detections.length === 0) {
      detections = await faceapi
        .detectAllFaces(tensor, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.22 }))
        .withFaceLandmarks(true)
        .withFaceDescriptors();
    }

    if (!detections || detections.length === 0) {
      return null;
    }

    // Pick the largest prominent face (handles KYC selfies where a passport photo also appears)
    detections.sort((a: any, b: any) => {
      const areaA = (a.detection?.box?.width || 0) * (a.detection?.box?.height || 0);
      const areaB = (b.detection?.box?.width || 0) * (b.detection?.box?.height || 0);
      return areaB - areaA;
    });

    return detections[0]?.descriptor || null;
  } finally {
    tensor.dispose();
  }
}

export async function verifyFaceLocally(
  referenceFaces: ReferenceFaceInput[],
  liveImage: FaceImageInput
): Promise<LocalFaceVerifyResult> {
  const faceapi = await getInitializedFaceApi();

  const liveDescriptor = await extractPrimaryFaceDescriptor(faceapi, liveImage);
  if (!liveDescriptor) {
    return {
      liveHasClearRealFace: false,
      isSamePerson: false,
      confidence: 0,
      distance: null,
      reasonCode: "no_live_face",
      reason: "No clear human face detected in the live webcam capture.",
    };
  }

  // Prefer selfie/avatar over passport first, checking all available reference faces for best match
  const orderedRefs = [...referenceFaces].sort((a, b) => {
    const rank = (s: ReferenceFaceInput["source"]) => (s === "selfie" ? 0 : s === "avatar" ? 1 : 2);
    return rank(a.source) - rank(b.source);
  });

  let bestDistance = Infinity;
  let comparedCount = 0;

  for (const ref of orderedRefs) {
    const refDescriptor = await extractPrimaryFaceDescriptor(faceapi, ref.image);
    if (refDescriptor) {
      comparedCount += 1;
      const distance = faceapi.euclideanDistance(liveDescriptor, refDescriptor);
      if (distance < bestDistance) {
        bestDistance = distance;
      }
      if (bestDistance <= 0.48) {
        break; // Strong match found early
      }
    }
  }

  if (comparedCount === 0 || !Number.isFinite(bestDistance)) {
    return {
      liveHasClearRealFace: true,
      isSamePerson: false,
      confidence: 0,
      distance: null,
      reasonCode: "no_ref_face",
      reason: "Could not extract facial features from the registered reference photo.",
    };
  }

  const isSamePerson = bestDistance <= MATCH_DISTANCE_THRESHOLD;
  // Map Euclidean distance (0.20..0.95) cleanly to confidence (98..10)
  const rawConfidence = isSamePerson
    ? 65 + Math.max(0, (MATCH_DISTANCE_THRESHOLD - bestDistance) / MATCH_DISTANCE_THRESHOLD) * 35
    : Math.max(5, 58 - (bestDistance - MATCH_DISTANCE_THRESHOLD) * 90);
  const confidence = Math.round(Math.min(99, Math.max(1, rawConfidence)));

  return {
    liveHasClearRealFace: true,
    isSamePerson,
    confidence,
    distance: Number(bestDistance.toFixed(4)),
    reasonCode: isSamePerson ? "ok" : "mismatch",
    reason: isSamePerson
      ? `Local neural face match passed (distance=${bestDistance.toFixed(3)})`
      : `Face mismatch (distance=${bestDistance.toFixed(3)})`,
  };
}
