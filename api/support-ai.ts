import { VercelRequest, VercelResponse } from "@vercel/node";
import { handleSupportAiRequest, handleSupportRingRequest } from "./_lib/supportAiHandler.js";
import { handleReferralRequest } from "./_lib/referralHandler.js";
import { handleDeviceRequest } from "./_lib/deviceHandler.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, X-Operator-Id, X-Operator-Username, X-Operator-Session, X-Device-Id, Content-Type"
  );

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const routeParam = String(req.query?.__route || "").toLowerCase();
  const pathname = String(req.url || "").split("?")[0];

  if (routeParam === "devices" || pathname === "/api/devices") {
    return handleDeviceRequest(req, res);
  }

  if (routeParam === "support-ring" || pathname === "/api/support-ring") {
    return handleSupportRingRequest(req, res);
  }

  if (routeParam === "referrals" || pathname.startsWith("/api/referrals")) {
    const subAction =
      typeof req.query?.action === "string"
        ? req.query.action
        : pathname.startsWith("/api/referrals/")
          ? pathname.slice("/api/referrals/".length).split("/")[0]
          : undefined;
    return handleReferralRequest(req, res, subAction || undefined);
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  return handleSupportAiRequest(req, res);
}

