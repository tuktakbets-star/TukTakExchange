import { VercelRequest, VercelResponse } from "@vercel/node";
import {
  getGeminiClient,
  issueAndSendOtpEmail,
  parseImageDataUri,
  resolveUserByIdentifier,
  resolveUserReferenceFaceImages,
  signStatelessToken,
} from "../../_lib/authHelpers.js";
import { verifyFaceLocally } from "../../_lib/localFaceVerify.js";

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

    const ai = await getGeminiClient();
    if (ai) {
      try {
        const { Type } = await import("@google/genai");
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
                liveHasClearRealFace: {
                  type: Type.BOOLEAN,
                  description: "True if the live webcam image clearly shows one real human face looking toward the camera.",
                },
                isSamePerson: {
                  type: Type.BOOLEAN,
                  description: "True if the live webcam image and the registered reference image(s) depict the same person.",
                },
                confidence: {
                  type: Type.NUMBER,
                  description: "Facial match confidence score from 0 to 100.",
                },
                reason: {
                  type: Type.STRING,
                  description: "Short plain-language reason for the verification decision.",
                },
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
