import { VercelRequest, VercelResponse } from "@vercel/node";
import { handleSupportRingRequest } from "./_lib/supportAiHandler.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, X-Operator-Id, X-Operator-Username, Content-Type"
  );

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  return handleSupportRingRequest(req, res);
}
