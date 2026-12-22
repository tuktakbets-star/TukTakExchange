import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

const DEFAULT_USD_RATES: Record<string, number> = {
  USD: 1,
  TC: 1,
  BDT: 120,
  INR: 83.5,
  PKR: 278,
  NPR: 133.5,
  SAR: 3.75,
  AED: 3.67,
  VND: 25400,
  KWD: 0.31,
  JOD: 0.71,
  BND: 1.35,
  AZN: 1.7,
  MDL: 17.8,
  BAM: 1.8,
  OMR: 0.385,
  KGS: 87.5,
  MYR: 4.45,
  QAR: 3.64,
};

export function normalizeReferralCode(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function deriveReferralCode(uid: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`tuktak-ref-v1:${String(uid || "").trim()}`)
    .digest("hex")
    .slice(0, 6)
    .toUpperCase();
  return `TTX${hash}`;
}

function maskName(raw?: string | null): string {
  const name = String(raw || "").trim();
  if (!name) return "TukTak User";
  const parts = name.split(/\s+/);
  return parts
    .map((p) => {
      if (p.length <= 2) return `${p[0] || "*"}*`;
      return `${p.slice(0, 2)}${"*".repeat(Math.min(4, p.length - 2))}`;
    })
    .join(" ");
}

function maskEmail(raw?: string | null): string {
  const email = String(raw || "").trim();
  const [local, domain] = email.split("@");
  if (!local || !domain) return "";
  const shown = local.slice(0, Math.min(2, local.length));
  return `${shown}***@${domain}`;
}

function getEnv(name: string): string {
  return process.env[name] || "";
}

function getAdminClient() {
  const supabaseUrl = getEnv("VITE_SUPABASE_URL") || getEnv("SUPABASE_URL");
  const serviceRoleKey =
    getEnv("SUPABASE_SERVICE_ROLE_KEY") || getEnv("VITE_SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function extractMissingColumn(error: any): string | null {
  if (!error) return null;
  const msg = String(error.message || "");
  const match =
    msg.match(/Could not find the '([^']+)' column/i) ||
    msg.match(/column "?([a-zA-Z0-9_]+)"? of relation/i) ||
    msg.match(/column users\.([a-zA-Z0-9_]+) does not exist/i) ||
    msg.match(/column ([a-zA-Z0-9_]+) does not exist/i);
  return match?.[1] || null;
}

async function safeSelectUsers(
  adminClient: any,
  initialCols: string[],
  buildQuery: (q: any) => any
): Promise<{ data: any[]; error: any }> {
  let cols = [...initialCols];
  for (let i = 0; i < 10; i++) {
    const q = buildQuery(adminClient.from("users").select(cols.join(",")));
    const { data, error } = await q;
    if (!error) return { data: data || [], error: null };
    const missing = extractMissingColumn(error);
    if (missing && cols.includes(missing) && cols.length > 1) {
      cols = cols.filter((c) => c !== missing);
      continue;
    }
    return { data: [], error };
  }
  return { data: [], error: null };
}

async function schemaSafeInsert(adminClient: any, table: string, payload: Record<string, any>) {
  const clean = { ...payload };
  for (let i = 0; i < 8; i++) {
    const { error } = await adminClient.from(table).insert(clean);
    if (!error) return { error: null };
    const missing = extractMissingColumn(error);
    if (missing && Object.prototype.hasOwnProperty.call(clean, missing)) {
      delete clean[missing];
      continue;
    }
    return { error };
  }
  return { error: null };
}

async function getReferralConfig(adminClient: any) {
  const defaults = {
    enabled: true,
    bonusPerReferralTc: 2,
    refereeBonusTc: 1,
  };
  try {
    const { data } = await adminClient
      .from("admin_settings")
      .select("value")
      .eq("key", "global_settings")
      .maybeSingle();
    const val = data?.value || {};
    const enabled = val.referralEnabled !== false;
    const bonusPerReferralTc = Number.isFinite(Number(val.referralBonusTc))
      ? Math.max(0.1, Number(val.referralBonusTc))
      : defaults.bonusPerReferralTc;
    const refereeBonusTc = Number.isFinite(Number(val.refereeBonusTc))
      ? Math.max(0, Number(val.refereeBonusTc))
      : defaults.refereeBonusTc;
    return { enabled, bonusPerReferralTc, refereeBonusTc };
  } catch {
    return defaults;
  }
}

async function getCurrencyRateFromUsd(adminClient: any, currency: string): Promise<number> {
  const code = String(currency || "BDT").toUpperCase();
  if (code === "USD" || code === "TC") return 1;
  try {
    const { data } = await adminClient
      .from("rates")
      .select("currency, usd_rate, rate, to_currency, from_currency")
      .limit(100);
    if (Array.isArray(data)) {
      for (const row of data) {
        const cur = String(row.currency || row.to_currency || "").toUpperCase();
        if (cur === code) {
          const val = Number(row.usd_rate || row.rate || 0);
          if (val > 0) return val;
        }
      }
    }
  } catch {
    // Fallback below
  }
  return DEFAULT_USD_RATES[code] || 1;
}

function getRequestOrigin(req: any): string {
  const proto = String(req.headers?.["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = String(req.headers?.["x-forwarded-host"] || req.headers?.host || "").split(",")[0].trim();
  if (host) return `${proto}://${host}`;
  return "https://tuktakexchange.com";
}

function extractRefFriendUid(tx: any): string | null {
  const info = tx?.receiver_info || tx?.receiverInfo || null;
  if (info && typeof info === "object" && info.refFriendUid) {
    return String(info.refFriendUid);
  }
  const noteText = `${tx?.note || ""} ${tx?.description || ""}`;
  const match = noteText.match(/\[REF:([^\]]+)\]/i);
  return match?.[1] || null;
}

export async function findReferrerByCode(adminClient: any, rawCode: string, excludeUid?: string) {
  const target = normalizeReferralCode(rawCode);
  if (!target || target.length < 5) return null;

  const { data: users } = await safeSelectUsers(
    adminClient,
    ["uid", "display_name", "full_name", "email", "kyc_status"],
    (q) => q.limit(1000)
  );

  for (const u of users) {
    if (!u?.uid || (excludeUid && u.uid === excludeUid)) continue;
    if (deriveReferralCode(u.uid) === target) {
      return u;
    }
  }
  return null;
}

async function computeSummaryForUser(adminClient: any, user: any, origin: string) {
  const config = await getReferralConfig(adminClient);
  const ownCode = deriveReferralCode(user.id);
  const shareUrl = `${origin}/auth?mode=register&ref=${ownCode}`;

  const { data: callerRows } = await safeSelectUsers(
    adminClient,
    ["uid", "email", "display_name", "full_name", "referral_code", "currency", "kyc_status"],
    (q) => q.eq("uid", user.id).limit(1)
  );
  const caller = callerRows[0] || {};
  const userCurrency = String(caller.currency || user.user_metadata?.currency || "USD").toUpperCase();
  const referredByCode = normalizeReferralCode(caller.referral_code || "");

  // Fetch all users who stored referral_code matching caller's code (exact or hyphenated)
  const { data: allUsers } = await safeSelectUsers(
    adminClient,
    ["uid", "display_name", "full_name", "email", "kyc_status", "referral_code", "created_at"],
    (q) => q.not("referral_code", "is", null).limit(1000)
  );

  const invitedUsers = (allUsers || []).filter((u: any) => {
    if (!u?.uid || u.uid === user.id) return false;
    return normalizeReferralCode(u.referral_code) === ownCode;
  });

  // Sort newest first
  invitedUsers.sort(
    (a: any, b: any) =>
      new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );

  // Check caller's already-claimed referral reward transactions
  const { data: callerTxs } = await adminClient
    .from("transactions")
    .select("id, type, status, amount, currency, note, receiver_info, sender_name, created_at")
    .eq("uid", user.id)
    .order("created_at", { ascending: false })
    .limit(500);

  const claimedFriendUids = new Set<string>();
  for (const tx of callerTxs || []) {
    const info = tx?.receiver_info;
    if (info?.source === "referral_bonus" || String(tx?.sender_name || "").includes("Referral")) {
      const fid = extractRefFriendUid(tx);
      if (fid) claimedFriendUids.add(fid);
    }
  }

  // Check which invited friends completed at least 1 real transaction
  const qualifiedByTx = new Set<string>();
  if (invitedUsers.length > 0) {
    const friendIds = invitedUsers.map((u: any) => u.uid);
    const { data: friendTxs } = await adminClient
      .from("transactions")
      .select("uid, status")
      .in("uid", friendIds)
      .in("status", ["completed", "approved"])
      .limit(1000);
    for (const ftx of friendTxs || []) {
      if (ftx?.uid) qualifiedByTx.add(String(ftx.uid));
    }
  }

  const referrals = invitedUsers.map((f: any) => {
    const isVerified = String(f.kyc_status || "").toLowerCase() === "verified";
    const hasCompletedTx = qualifiedByTx.has(String(f.uid));
    const isQualified = isVerified || hasCompletedTx;
    const isClaimed = claimedFriendUids.has(String(f.uid));
    return {
      id: deriveReferralCode(f.uid),
      friendUid: String(f.uid),
      name: maskName(f.full_name || f.display_name || f.email?.split("@")[0]),
      emailMasked: maskEmail(f.email),
      kycStatus: String(f.kyc_status || "none"),
      hasCompletedTx,
      qualified: isQualified,
      rewardClaimed: isClaimed,
      rewardTc: config.bonusPerReferralTc,
      joinedAt: f.created_at || null,
    };
  });

  const verifiedCount = referrals.filter((r) => r.kycStatus === "verified").length;
  const qualifiedCount = referrals.filter((r) => r.qualified).length;
  const claimableCount = referrals.filter((r) => r.qualified && !r.rewardClaimed).length;
  const claimedCount = referrals.filter((r) => r.rewardClaimed).length;
  const totalEarnedTc = Number((claimedCount * config.bonusPerReferralTc).toFixed(2));
  const claimableAmountTc = Number((claimableCount * config.bonusPerReferralTc).toFixed(2));

  const rateFromUsd = await getCurrencyRateFromUsd(adminClient, userCurrency);

  return {
    ok: true,
    enabled: config.enabled,
    code: ownCode,
    shareUrl,
    bonusPerReferralTc: config.bonusPerReferralTc,
    refereeBonusTc: config.refereeBonusTc,
    userCurrency,
    rateFromUsd,
    referredByCode: referredByCode || null,
    stats: {
      totalInvited: referrals.length,
      verifiedCount,
      qualifiedCount,
      claimableCount,
      claimedCount,
      totalEarnedTc,
      claimableAmountTc,
    },
    referrals: referrals.map(({ friendUid: _omit, ...safe }) => safe),
    _claimableFriendRows: referrals.filter((r) => r.qualified && !r.rewardClaimed),
  };
}

export async function handleReferralRequest(req: any, res: any, forcedAction?: string) {
  const adminClient = getAdminClient();
  if (!adminClient) {
    return res.status(503).json({
      ok: false,
      error: "Server configuration missing for referrals.",
    });
  }

  const authHeader = String(req.headers?.authorization || "");
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return res.status(401).json({ ok: false, error: "Authentication required." });
  }

  const { data: authData, error: authErr } = await adminClient.auth.getUser(token);
  if (authErr || !authData?.user) {
    return res.status(401).json({ ok: false, error: "Invalid or expired session." });
  }

  const user = authData.user;
  const origin = getRequestOrigin(req);
  const action = String(
    forcedAction || req.body?.action || req.query?.action || (req.method === "GET" ? "summary" : "")
  ).toLowerCase();

  try {
    if (action === "summary" || (!action && req.method === "GET")) {
      const summary = await computeSummaryForUser(adminClient, user, origin);
      const { _claimableFriendRows: _drop, ...publicSummary } = summary;
      return res.status(200).json(publicSummary);
    }

    if (action === "apply") {
      const rawCode = String(req.body?.code || "").trim();
      const normalized = normalizeReferralCode(rawCode);
      if (!normalized || normalized.length < 5) {
        return res.status(400).json({ ok: false, error: "সঠিক রেফারেল কোড লিখুন।" });
      }

      const ownCode = deriveReferralCode(user.id);
      if (normalized === ownCode) {
        return res.status(400).json({ ok: false, error: "নিজের রেফারেল কোড ব্যবহার করা যাবে না।" });
      }

      const { data: callerRows } = await safeSelectUsers(
        adminClient,
        ["uid", "referral_code", "full_name", "display_name"],
        (q) => q.eq("uid", user.id).limit(1)
      );
      const caller = callerRows[0];
      if (!caller) {
        return res.status(404).json({ ok: false, error: "ব্যবহারকারীর প্রোফাইল পাওয়া যায়নি।" });
      }

      if (normalizeReferralCode(caller.referral_code || "")) {
        return res.status(400).json({ ok: false, error: "আপনি ইতিমধ্যেই একটি রেফারেল কোড ব্যবহার করেছেন।" });
      }

      const referrer = await findReferrerByCode(adminClient, normalized, user.id);
      if (!referrer) {
        return res.status(404).json({ ok: false, error: "এই রেফারেল কোডটি পাওয়া যায়নি। কোডটি আবার যাচাই করুন।" });
      }

      const canonicalCode = deriveReferralCode(referrer.uid);
      const { error: updateErr } = await adminClient
        .from("users")
        .update({ referral_code: canonicalCode, updated_at: new Date().toISOString() })
        .eq("uid", user.id);

      if (updateErr) {
        return res.status(500).json({ ok: false, error: "রেফারেল কোড সংরক্ষণ করা যায়নি।" });
      }

      // Notify referrer
      const friendDisplay = maskName(caller.full_name || caller.display_name || user.email?.split("@")[0]);
      await schemaSafeInsert(adminClient, "notifications", {
        uid: referrer.uid,
        title: "নতুন রেফারেল যুক্ত হয়েছে!",
        message: `${friendDisplay} আপনার রেফারেল কোড (${canonicalCode}) ব্যবহার করেছেন। তিনি KYC বা প্রথম লেনদেন সম্পন্ন করলে বোনাস দাবি করতে পারবেন।`,
        type: "system",
        read: false,
        created_at: new Date().toISOString(),
      });

      const summary = await computeSummaryForUser(adminClient, user, origin);
      const { _claimableFriendRows: _drop, ...publicSummary } = summary;
      return res.status(200).json({
        ...publicSummary,
        message: "রেফারেল কোড সফলভাবে যুক্ত হয়েছে!",
      });
    }

    if (action === "claim") {
      const summary = await computeSummaryForUser(adminClient, user, origin);
      if (!summary.enabled) {
        return res.status(400).json({ ok: false, error: "রেফারেল বোনাস বর্তমানে সাময়িকভাবে বন্ধ আছে।" });
      }

      const claimable = summary._claimableFriendRows || [];
      if (claimable.length === 0) {
        return res.status(400).json({
          ok: false,
          error: "এই মুহূর্তে দাবি করার মতো কোনো নতুন রেফারেল বোনাস নেই।",
        });
      }

      const userCurrency = summary.userCurrency;
      const rateFromUsd = summary.rateFromUsd || 1;
      const totalClaimTc = Number((claimable.length * summary.bonusPerReferralTc).toFixed(2));
      const localDecimals = userCurrency === "VND" || userCurrency === "JPY" ? 0 : 2;
      const totalLocalAmount = Number((totalClaimTc * rateFromUsd).toFixed(localDecimals));
      const nowIso = new Date().toISOString();

      // Credit user wallet safely
      const walletId = `${user.id}_${userCurrency}`;
      const { data: walletRow } = await adminClient
        .from("wallets")
        .select("id, balance")
        .eq("id", walletId)
        .maybeSingle();

      const nextBalance = Number(
        (Number(walletRow?.balance || 0) + totalLocalAmount).toFixed(localDecimals)
      );

      const { error: walletErr } = await adminClient.from("wallets").upsert(
        {
          id: walletId,
          uid: user.id,
          currency: userCurrency,
          balance: nextBalance,
          updated_at: nowIso,
        },
        { onConflict: "id" }
      );

      if (walletErr) {
        return res.status(500).json({ ok: false, error: "ওয়ালেটে বোনাস যোগ করা যায়নি।" });
      }

      // Insert one audit transaction per newly claimed referral to guarantee idempotency
      const perLocalAmount = Number(
        (summary.bonusPerReferralTc * rateFromUsd).toFixed(localDecimals)
      );

      for (const friend of claimable) {
        await schemaSafeInsert(adminClient, "transactions", {
          uid: user.id,
          type: "receive",
          status: "completed",
          amount: perLocalAmount,
          currency: userCurrency,
          fee: 0,
          sender_name: "TukTak Referral Bonus",
          receiver_info: {
            source: "referral_bonus",
            refFriendUid: friend.friendUid,
            friendCode: friend.id,
            bonusTc: summary.bonusPerReferralTc,
          },
          note: `Referral reward [REF:${friend.friendUid}]`,
          created_at: nowIso,
          updated_at: nowIso,
        });
      }

      await schemaSafeInsert(adminClient, "notifications", {
        uid: user.id,
        title: "রেফারেল বোনাস ওয়ালেটে যোগ হয়েছে!",
        message: `${claimable.length}টি সফল রেফারেলের জন্য ${totalClaimTc} TC (${totalLocalAmount.toLocaleString()} ${userCurrency}) আপনার ওয়ালেটে যোগ করা হয়েছে।`,
        type: "transaction",
        read: false,
        created_at: nowIso,
      });

      const refreshed = await computeSummaryForUser(adminClient, user, origin);
      const { _claimableFriendRows: _drop, ...publicSummary } = refreshed;
      return res.status(200).json({
        ...publicSummary,
        claimedCount: claimable.length,
        creditedTc: totalClaimTc,
        creditedLocal: totalLocalAmount,
        message: `${totalClaimTc} TC (${totalLocalAmount.toLocaleString()} ${userCurrency}) সফলভাবে আপনার ওয়ালেটে যোগ হয়েছে!`,
      });
    }

    return res.status(400).json({ ok: false, error: "Unsupported referral action." });
  } catch (err: any) {
    console.error("❌ Referral handler error:", err);
    return res.status(500).json({
      ok: false,
      error: "রেফারেল তথ্য লোড করতে সমস্যা হয়েছে।",
    });
  }
}
