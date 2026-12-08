import crypto from "crypto";
import fs from "fs";
import path from "path";
import vm from "vm";
import { createRequire } from "module";
import { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

const getSupabaseConfig = () => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  return { supabaseUrl, serviceRoleKey, anonKey };
};

const getSupabaseAdmin = () => {
  const { supabaseUrl, serviceRoleKey, anonKey } = getSupabaseConfig();
  const key = serviceRoleKey || anonKey;
  if (!supabaseUrl || !key) return null;
  return createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
};

const sha256Hex = (val: string): string =>
  crypto.createHash("sha256").update(val).digest("hex");

const maskEmail = (email: string): string => {
  const parts = email.split("@");
  if (parts.length !== 2) return "***";
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
};

const escapeHtml = (unsafe: string): string =>
  unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

const getSigningSecret = (): string => {
  const material =
    process.env.AUTH_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GEMINI_API_KEY ||
    EPHEMERAL_FALLBACK_SECRET;
  return crypto.createHash("sha256").update(`tuktak-auth-v1:${material}`).digest("hex");
};

const signStatelessToken = (payload: Record<string, any>): string => {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
};

const resolveUserByIdentifier = async (
  rawIdentifier: string
): Promise<{ uid: string; email: string; displayName: string } | null> => {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const clean = (rawIdentifier || "").trim();
  if (!clean || clean.length > 150) return null;

  if (clean.includes("@")) {
    const lowerEmail = clean.toLowerCase();
    const { data: byEmail } = await supabase
      .from("users")
      .select("uid, email, display_name")
      .ilike("email", lowerEmail)
      .limit(1)
      .maybeSingle();
    if (byEmail?.email && byEmail?.uid) {
      return { uid: byEmail.uid, email: byEmail.email, displayName: byEmail.display_name || "User" };
    }
    return { uid: "", email: lowerEmail, displayName: "User" };
  }

  const stripped = clean.replace(/[\s\-()]/g, "");

  const { data: byAccount } = await supabase
    .from("users")
    .select("uid, email, display_name, account_number, phone_number")
    .eq("account_number", clean)
    .limit(1)
    .maybeSingle();
  if (byAccount?.email) {
    return { uid: byAccount.uid, email: byAccount.email, displayName: byAccount.display_name || "User" };
  }

  const { data: byPhone } = await supabase
    .from("users")
    .select("uid, email, display_name, account_number, phone_number")
    .eq("phone_number", clean)
    .limit(1)
    .maybeSingle();
  if (byPhone?.email) {
    return { uid: byPhone.uid, email: byPhone.email, displayName: byPhone.display_name || "User" };
  }

  if (stripped && stripped !== clean) {
    const { data: byStrippedAcc } = await supabase
      .from("users")
      .select("uid, email, display_name")
      .eq("account_number", stripped)
      .limit(1)
      .maybeSingle();
    if (byStrippedAcc?.email) {
      return { uid: byStrippedAcc.uid, email: byStrippedAcc.email, displayName: byStrippedAcc.display_name || "User" };
    }

    const { data: byStrippedPhone } = await supabase
      .from("users")
      .select("uid, email, display_name")
      .eq("phone_number", stripped)
      .limit(1)
      .maybeSingle();
    if (byStrippedPhone?.email) {
      return { uid: byStrippedPhone.uid, email: byStrippedPhone.email, displayName: byStrippedPhone.display_name || "User" };
    }
  }

  const digitsOnly = clean.replace(/\D/g, "");
  if (digitsOnly.length >= 6) {
    const tailDigits = digitsOnly.slice(-6);
    const { data: candidates } = await supabase
      .from("users")
      .select("uid, email, display_name, account_number, phone_number")
      .ilike("phone_number", `%${tailDigits}%`)
      .limit(20);

    if (candidates && candidates.length > 0) {
      const match = candidates.find((u: any) => {
        const normPhone = (u.phone_number || "").replace(/[\s\-()]/g, "");
        const normAcc = (u.account_number || "").replace(/[\s\-()]/g, "");
        return normPhone === stripped || normAcc === stripped;
      });
      if (match?.email) {
        return { uid: match.uid, email: match.email, displayName: match.display_name || "User" };
      }
      if (digitsOnly.length >= 8) {
        const tail9 = digitsOnly.slice(-9);
        const digitMatches = candidates.filter((u: any) => {
          const pDigits = (u.phone_number || "").replace(/\D/g, "");
          const aDigits = (u.account_number || "").replace(/\D/g, "");
          return (pDigits.length >= 8 && pDigits.slice(-9) === tail9) || (aDigits.length >= 8 && aDigits.slice(-9) === tail9);
        });
        if (digitMatches.length === 1 && digitMatches[0]?.email) {
          return { uid: digitMatches[0].uid, email: digitMatches[0].email, displayName: digitMatches[0].display_name || "User" };
        }
      }
    }

    const { data: accCandidates } = await supabase
      .from("users")
      .select("uid, email, display_name, account_number, phone_number")
      .ilike("account_number", `%${tailDigits}%`)
      .limit(20);

    if (accCandidates && accCandidates.length > 0) {
      const match = accCandidates.find((u: any) => {
        const normPhone = (u.phone_number || "").replace(/[\s\-()]/g, "");
        const normAcc = (u.account_number || "").replace(/[\s\-()]/g, "");
        return normPhone === stripped || normAcc === stripped;
      });
      if (match?.email) {
        return { uid: match.uid, email: match.email, displayName: match.display_name || "User" };
      }
      if (digitsOnly.length >= 8) {
        const tail9 = digitsOnly.slice(-9);
        const digitMatches = accCandidates.filter((u: any) => {
          const pDigits = (u.phone_number || "").replace(/\D/g, "");
          const aDigits = (u.account_number || "").replace(/\D/g, "");
          return (pDigits.length >= 8 && pDigits.slice(-9) === tail9) || (aDigits.length >= 8 && aDigits.slice(-9) === tail9);
        });
        if (digitMatches.length === 1 && digitMatches[0]?.email) {
          return { uid: digitMatches[0].uid, email: digitMatches[0].email, displayName: digitMatches[0].display_name || "User" };
        }
      }
    }
  }

  return null;
};

const parseImageDataUri = (raw: unknown): { mimeType: string; data: string } | null => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const data = match[2].replace(/\s+/g, "");
  const approxBytes = Buffer.byteLength(data, "base64");
  if (approxBytes < 1024 || approxBytes > 4 * 1024 * 1024) {
    return null;
  }
  return { mimeType, data };
};

const isPrivateOrLocalHostname = (hostname: string): boolean => {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "0.0.0.0" ||
    lower.endsWith(".local")
  ) {
    return true;
  }
  if (/^10\./.test(lower) || /^192\.168\./.test(lower) || /^169\.254\./.test(lower)) {
    return true;
  }
  const octets = lower.match(/^172\.(\d+)\./);
  if (octets && Number(octets[1]) >= 16 && Number(octets[1]) <= 31) {
    return true;
  }
  return false;
};

const loadImageCandidate = async (candidate: unknown): Promise<{ mimeType: string; data: string } | null> => {
  if (typeof candidate !== "string" || !candidate.trim()) return null;
  const trimmed = candidate.trim();

  if (trimmed.startsWith("data:image/")) {
    return parseImageDataUri(trimmed);
  }

  const { supabaseUrl } = getSupabaseConfig();
  if (trimmed.startsWith("https://")) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" || isPrivateOrLocalHostname(parsed.hostname)) {
        return null;
      }
      const allowedHosts = new Set<string>(["lh3.googleusercontent.com"]);
      if (supabaseUrl) {
        try {
          allowedHosts.add(new URL(supabaseUrl).hostname);
        } catch {}
      }
      if (!allowedHosts.has(parsed.hostname) && !parsed.hostname.endsWith(".googleusercontent.com")) {
        return null;
      }
      const resp = await fetch(parsed.toString(), { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) return null;
      const contentType = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(contentType)) {
        return null;
      }
      const arr = await resp.arrayBuffer();
      if (arr.byteLength < 1024 || arr.byteLength > 4 * 1024 * 1024) return null;
      return {
        mimeType: contentType === "image/jpg" ? "image/jpeg" : contentType,
        data: Buffer.from(arr).toString("base64"),
      };
    } catch {
      return null;
    }
  }

  return null;
};

const resolveUserReferenceFaceImages = async (
  uid: string,
  email: string
): Promise<Array<{ image: { mimeType: string; data: string }; source: "selfie" | "passport" | "avatar" }>> => {
  const supabase = getSupabaseAdmin();
  if (!supabase) return [];

  let userRow: any = null;
  if (uid) {
    const { data } = await supabase
      .from("users")
      .select("uid, email, kyc_data, selfie_image, photo_url")
      .eq("uid", uid)
      .limit(1)
      .maybeSingle();
    userRow = data;
  } else if (email) {
    const { data } = await supabase
      .from("users")
      .select("uid, email, kyc_data, selfie_image, photo_url")
      .ilike("email", email)
      .limit(1)
      .maybeSingle();
    userRow = data;
  }

  let kycRow: any = null;
  const targetUid = uid || userRow?.uid;
  if (targetUid) {
    const { data } = await supabase
      .from("kyc_submissions")
      .select("selfie_url, passport_url, submitted_at")
      .eq("uid", targetUid)
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    kycRow = data;
  }

  const kycData = userRow?.kyc_data || {};
  const candidates: Array<{ raw: unknown; source: "selfie" | "passport" | "avatar" }> = [
    { raw: kycData.selfieUrl, source: "selfie" },
    { raw: kycData.selfie_url, source: "selfie" },
    { raw: kycData.selfieImage, source: "selfie" },
    { raw: userRow?.selfie_image, source: "selfie" },
    { raw: kycRow?.selfie_url, source: "selfie" },
    { raw: kycData.passportUrl, source: "passport" },
    { raw: kycData.passport_url, source: "passport" },
    { raw: kycRow?.passport_url, source: "passport" },
    { raw: userRow?.photo_url, source: "avatar" },
  ];

  const results: Array<{ image: { mimeType: string; data: string }; source: "selfie" | "passport" | "avatar" }> = [];
  const seenHashes = new Set<string>();

  for (const c of candidates) {
    const loaded = await loadImageCandidate(c.raw);
    if (loaded) {
      const hash = sha256Hex(loaded.data);
      if (!seenHashes.has(hash)) {
        seenHashes.add(hash);
        results.push({ image: loaded, source: c.source });
        if (results.length >= 2) break;
      }
    }
  }

  return results;
};

// --- Offline Neural Face Verification (runs cleanly without GEMINI_API_KEY) ---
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
  } catch {}
  throw new Error("Face verification model directory could not be located.");
}

async function loadWeightsFromDisk(faceapi: any, net: any, modelDir: string, manifestFile: string) {
  const manifestPath = path.join(modelDir, manifestFile);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const weightSpecs = Array.isArray(manifest) ? manifest.flatMap((m: any) => m.weights || []) : [];
  const weightFile = manifest?.[0]?.paths?.[0];
  if (!weightFile) throw new Error(`Invalid face-api manifest: ${manifestFile}`);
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
        loadWeightsFromDisk(faceapi, faceapi.nets.tinyFaceDetector, modelDir, "tiny_face_detector_model-weights_manifest.json"),
        loadWeightsFromDisk(faceapi, faceapi.nets.faceLandmark68TinyNet, modelDir, "face_landmark_68_tiny_model-weights_manifest.json"),
        loadWeightsFromDisk(faceapi, faceapi.nets.faceRecognitionNet, modelDir, "face_recognition_model-weights_manifest.json"),
      ]);
      return faceapi;
    })().catch((err) => {
      faceApiInitPromise = null;
      throw err;
    });
  }
  return faceApiInitPromise;
}

async function decodeImageToRgba(image: { mimeType: string; data: string }): Promise<{ width: number; height: number; data: Uint8Array } | null> {
  const buf = Buffer.from(image.data, "base64");
  const mime = (image.mimeType || "").toLowerCase();

  if (mime === "image/jpeg" || mime === "image/jpg" || (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8)) {
    const jpegMod: any = await import("jpeg-js");
    const jpeg = jpegMod.default || jpegMod;
    const decoded = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
    if (decoded?.width && decoded?.height && decoded?.data) {
      return { width: decoded.width, height: decoded.height, data: decoded.data };
    }
    return null;
  }

  if (mime === "image/png" || (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)) {
    const pngMod: any = await import("pngjs");
    const PNG = pngMod.PNG || pngMod.default?.PNG;
    const decoded = PNG.sync.read(buf);
    if (decoded?.width && decoded?.height && decoded?.data) {
      return { width: decoded.width, height: decoded.height, data: new Uint8Array(decoded.data) };
    }
    return null;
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

async function extractPrimaryFaceDescriptor(faceapi: any, image: { mimeType: string; data: string }): Promise<Float32Array | null> {
  const rgba = await decodeImageToRgba(image);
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
    if (!detections || detections.length === 0) return null;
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

async function verifyFaceLocally(
  referenceFaces: Array<{ image: { mimeType: string; data: string }; source: "selfie" | "passport" | "avatar" }>,
  liveImage: { mimeType: string; data: string }
) {
  const faceapi = await getInitializedFaceApi();
  const liveDescriptor = await extractPrimaryFaceDescriptor(faceapi, liveImage);
  if (!liveDescriptor) {
    return { liveHasClearRealFace: false, isSamePerson: false, confidence: 0, reasonCode: "no_live_face" as const };
  }

  const orderedRefs = [...referenceFaces].sort((a, b) => {
    const rank = (s: string) => (s === "selfie" ? 0 : s === "avatar" ? 1 : 2);
    return rank(a.source) - rank(b.source);
  });

  let bestDistance = Infinity;
  let comparedCount = 0;
  for (const ref of orderedRefs) {
    const refDescriptor = await extractPrimaryFaceDescriptor(faceapi, ref.image);
    if (refDescriptor) {
      comparedCount += 1;
      const distance = faceapi.euclideanDistance(liveDescriptor, refDescriptor);
      if (distance < bestDistance) bestDistance = distance;
      if (bestDistance <= 0.48) break;
    }
  }

  if (comparedCount === 0 || !Number.isFinite(bestDistance)) {
    return { liveHasClearRealFace: true, isSamePerson: false, confidence: 0, reasonCode: "no_ref_face" as const };
  }

  const isSamePerson = bestDistance <= MATCH_DISTANCE_THRESHOLD;
  const rawConfidence = isSamePerson
    ? 65 + Math.max(0, (MATCH_DISTANCE_THRESHOLD - bestDistance) / MATCH_DISTANCE_THRESHOLD) * 35
    : Math.max(5, 58 - (bestDistance - MATCH_DISTANCE_THRESHOLD) * 90);
  const confidence = Math.round(Math.min(99, Math.max(1, rawConfidence)));
  return {
    liveHasClearRealFace: true,
    isSamePerson,
    confidence,
    reasonCode: isSamePerson ? ("ok" as const) : ("mismatch" as const),
  };
}

const issueAndSendOtpEmail = async (userRecord: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<{ status: number; body: Record<string, any> }> => {
  const supabase = getSupabaseAdmin();
  const { serviceRoleKey } = getSupabaseConfig();
  if (!supabase || !serviceRoleKey) {
    return {
      status: 503,
      body: { ok: false, success: false, error: "Server Supabase service key is not configured." },
    };
  }

  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpFromName = process.env.SMTP_FROM_NAME || "Tuktak Exchange";
  const smtpFromAddress = process.env.SMTP_FROM || smtpUser;

  if (!smtpUser || !smtpPass) {
    return {
      status: 503,
      body: {
        ok: false,
        success: false,
        error: "SMTP email settings (SMTP_USER / SMTP_PASS) are not configured on the server.",
      },
    };
  }

  const { data: authUserRes } = await supabase.auth.admin.getUserById(userRecord.uid);
  const uAt = authUserRes?.user?.updated_at || "";

  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = sha256Hex(`${userRecord.uid}:${otp}`);
  const otpToken = signStatelessToken({
    typ: "otp_challenge",
    uid: userRecord.uid,
    otpHash,
    uAt,
    exp: Date.now() + 15 * 60 * 1000,
  });

  const safeName = escapeHtml(userRecord.displayName || "গ্রাহক");

  const nodemailerMod = await import("nodemailer");
  const nodemailer = nodemailerMod.default || nodemailerMod;
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
  });

  await transporter.sendMail({
    from: `"${smtpFromName}" <${smtpFromAddress}>`,
    to: userRecord.email,
    subject: "আপনার Tuktak Exchange-এর পাসওয়ার্ড রিসেট করুন",
    html: `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #0f172a; color: #f8fafc; border-radius: 16px; overflow: hidden; border: 1px solid #1e293b;">
        <div style="background: linear-gradient(135deg, #2563eb, #7c3aed); padding: 24px 28px; text-align: center;">
          <h1 style="margin: 0; font-size: 22px; color: #ffffff; letter-spacing: 0.5px;">Tuktak Exchange</h1>
          <p style="margin: 6px 0 0; font-size: 13px; color: #dbeafe;">পাসওয়ার্ড রিসেট ভেরিফিকেশন কোড</p>
        </div>
        <div style="padding: 28px;">
          <p style="margin: 0 0 12px; font-size: 15px; color: #e2e8f0;">আসসালামু আলাইকুম <strong>${safeName}</strong>,</p>
          <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
            আপনার <strong>Tuktak Exchange</strong> অ্যাকাউন্টের পাসওয়ার্ড রিসেট করুন। নিচের ৬-সংখ্যার ভেরিফিকেশন কোডটি অ্যাপে দিয়ে আপনার নতুন পাসওয়ার্ড সেট করুন:
          </p>
          <div style="background: #1e293b; border: 1px dashed #3b82f6; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 22px;">
            <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; margin-bottom: 6px;">আপনার রিসেট কোড (OTP)</div>
            <div style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #60a5fa; font-family: monospace;">${otp}</div>
          </div>
          <p style="margin: 0 0 8px; font-size: 12px; color: #94a3b8; line-height: 1.5;">
            এই কোডটি আগামী <strong>১৫ মিনিট</strong> পর্যন্ত কার্যকর থাকবে।
          </p>
          <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
            আপনি যদি পাসওয়ার্ড রিসেটের অনুরোধ না করে থাকেন, তবে এই ইমেলটি উপেক্ষা করুন — আপনার অ্যাকাউন্ট সুরক্ষিত থাকবে।
          </p>
        </div>
        <div style="background: #020617; padding: 14px 28px; text-align: center; font-size: 11px; color: #64748b;">
          © ${new Date().getFullYear()} Tuktak Exchange. All rights reserved.
        </div>
      </div>
    `,
  });

  const masked = maskEmail(userRecord.email);
  return {
    status: 200,
    body: {
      ok: true,
      success: true,
      mode: "otp",
      maskedEmail: masked,
      otpToken,
      message: `আপনার ইমেলে (${masked}) ৬-সংখ্যার পাসওয়ার্ড রিসেট কোড পাঠানো হয়েছে।`,
    },
  };
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, success: false, error: "Method not allowed" });
  }

  try {
    const { identifier, liveSelfie, liveSelfieBase64 } = req.body || {};
    if (typeof identifier !== "string" || !identifier.trim()) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "Account number, phone number, or email is required.",
      });
    }

    const liveImage = parseImageDataUri(liveSelfie ?? liveSelfieBase64);
    if (!liveImage) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "অনুগ্রহ করে ক্যামেরা দিয়ে একটি স্পষ্ট ছবি তুলুন।",
      });
    }

    const userRecord = await resolveUserByIdentifier(identifier);
    if (!userRecord?.email || !userRecord?.uid) {
      return res.status(404).json({
        ok: false,
        success: false,
        error: "এই অ্যাকাউন্ট নম্বর, ফোন নম্বর বা ইমেলের সাথে কোনো অ্যাকাউন্ট পাওয়া যায়নি।",
      });
    }

    const referenceFaces = await resolveUserReferenceFaceImages(userRecord.uid, userRecord.email);
    if (referenceFaces.length === 0) {
      return res.status(400).json({
        ok: false,
        success: false,
        error: "এই অ্যাকাউন্টে ফেস ভেরিফিকেশনের জন্য কোনো রেজিস্টার্ড সেলফি বা KYC ছবি পাওয়া যায়নি।",
      });
    }

    let liveOk = false;
    let samePerson = false;
    let confidence = 0;
    let usedLocalFallback = false;
    let refUnreadable = false;

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey && apiKey !== "MY_GEMINI_API_KEY") {
      try {
        const { GoogleGenAI, Type } = await import("@google/genai");
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { "User-Agent": "aistudio-build" } },
        });
        const refLabels = referenceFaces
          .map((r, idx) => `Image ${idx + 1} is the user's registered ${r.source} photo on file.`)
          .join(" ");
        const liveImageNumber = referenceFaces.length + 1;

        const response = await ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: {
            parts: [
              ...referenceFaces.map((r) => ({
                inlineData: { mimeType: r.image.mimeType, data: r.image.data },
              })),
              { inlineData: { mimeType: liveImage.mimeType, data: liveImage.data } },
              {
                text:
                  "You are an accurate KYC identity & face verification engine. " +
                  `${refLabels} Image ${liveImageNumber} is a live webcam selfie captured right now. ` +
                  "Important real-world notes: front cameras may horizontally mirror photos; lighting, webcam resolution, hairstyle, facial hair, or glasses may differ between registration/ID photos and a live webcam; and a KYC selfie may show the user holding their passport/ID card. " +
                  `Check carefully: (1) Does Image ${liveImageNumber} show one real, reasonably visible human face looking toward the camera (not blank, covered, or an obvious spoof photo of a screen)? ` +
                  `(2) Is the person in Image ${liveImageNumber} the same individual as the account holder shown in the registered reference image(s) based on facial structure, eyes, nose, mouth, and proportions? ` +
                  "Respond strictly using the JSON schema.",
              },
            ],
          },
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                liveHasClearRealFace: { type: Type.BOOLEAN },
                isSamePerson: { type: Type.BOOLEAN },
                confidence: { type: Type.NUMBER },
                reason: { type: Type.STRING },
              },
              required: ["liveHasClearRealFace", "isSamePerson", "confidence", "reason"],
            },
          },
        });

        const parsedResult = JSON.parse((response.text ?? "{}").trim());
        liveOk = parsedResult?.liveHasClearRealFace === true;
        samePerson = parsedResult?.isSamePerson === true;
        confidence = Number(parsedResult?.confidence || 0);
      } catch (geminiErr: any) {
        console.warn("⚠️ Gemini face verification unavailable, falling back to local neural verifier:", geminiErr?.message || geminiErr);
        usedLocalFallback = true;
      }
    } else {
      usedLocalFallback = true;
    }

    if (usedLocalFallback) {
      const localResult = await verifyFaceLocally(referenceFaces, liveImage);
      liveOk = localResult.liveHasClearRealFace;
      samePerson = localResult.isSamePerson;
      confidence = localResult.confidence;
      refUnreadable = localResult.reasonCode === "no_ref_face";
    }

    if (refUnreadable) {
      return res.status(400).json({
        ok: false,
        success: false,
        faceVerified: false,
        error: "রেজিস্টার্ড KYC ছবিটি স্পষ্ট নয় বা সাপোর্টেড ফরম্যাটে নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।",
      });
    }

    if (!liveOk || !samePerson || confidence < 60) {
      const failMessage = !liveOk
        ? "ক্যামেরায় আপনার মুখ স্পষ্টভাবে দেখা যাচ্ছে না। অনুগ্রহ করে পর্যাপ্ত আলোতে ক্যামেরার দিকে তাকিয়ে আবার চেষ্টা করুন।"
        : "ফেস ম্যাচ করেনি। অনুগ্রহ করে অ্যাকাউন্টের মূল মালিকের চেহারা স্পষ্টভাবে দেখিয়ে আবার চেষ্টা করুন।";

      return res.status(401).json({
        ok: false,
        success: false,
        faceVerified: false,
        error: failMessage,
      });
    }

    const faceVerificationToken = signStatelessToken({
      typ: "face_ok",
      uid: userRecord.uid,
      exp: Date.now() + 10 * 60 * 1000,
    });

    const dispatchResult = await issueAndSendOtpEmail(userRecord);
    return res.status(dispatchResult.status).json({
      ...dispatchResult.body,
      faceVerified: true,
      faceVerificationToken,
    });
  } catch (err: any) {
    console.error("❌ /api/auth/forgot-password/verify-face error:", err);
    const status = err?.status === 429 ? 429 : 500;
    return res.status(status).json({
      ok: false,
      success: false,
      error: err?.message || "Face verification failed. Please try again.",
    });
  }
}
