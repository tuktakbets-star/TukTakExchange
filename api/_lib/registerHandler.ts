import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { normalizeReferralCode, findReferrerByCode, deriveReferralCode } from "./referralHandler.js";
import { isEmailVerifiedTokenValid, isSmtpConfigured } from "./emailOtpHandler.js";
import { dispatchTelegramEvent } from "./telegramHelper.js";

const SUPPORTED_SENDER_COUNTRIES = [
  { code: "SA", name: "Saudi Arabia", currency: "SAR" },
  { code: "AE", name: "Dubai (UAE)", currency: "AED" },
  { code: "VN", name: "Vietnam", currency: "VND" },
  { code: "KW", name: "Kuwait", currency: "KWD" },
  { code: "JO", name: "Jordan", currency: "JOD" },
  { code: "BN", name: "Brunei", currency: "BND" },
  { code: "AZ", name: "Azerbaijan", currency: "AZN" },
  { code: "MD", name: "Moldova", currency: "MDL" },
  { code: "BA", name: "Bosnia & Herzegovina", currency: "BAM" },
  { code: "OM", name: "Oman", currency: "OMR" },
  { code: "KG", name: "Kyrgyzstan", currency: "KGS" },
];
const SUPPORTED_PAYOUT_CURRENCIES = new Set(["BDT", "INR", "PKR", "NPR"]);

const extractMissingColumn = (error: any): string | null => {
  if (!error) return null;
  const code = String(error.code || "");
  const msg = String(error.message || "");
  if (code === "PGRST204" || msg.includes("schema cache")) {
    const match = msg.match(/Could not find the '([^']+)' column/i);
    if (match?.[1]) return match[1];
  }
  const pgMatch = msg.match(/column\s+(?:[a-zA-Z0-9_]+\.)?"?([a-zA-Z0-9_]+)"?\s+(?:of relation|does not exist)/i);
  return pgMatch?.[1] || null;
};

const schemaSafeUpsert = async (
  client: SupabaseClient,
  table: string,
  onConflict: string,
  rawPayload: Record<string, any>
): Promise<{ error: any | null }> => {
  const payload = { ...rawPayload };
  for (let attempt = 0; attempt < 8; attempt++) {
    const { error } = await client.from(table).upsert(payload, { onConflict });
    if (!error) return { error: null };
    const missingCol = extractMissingColumn(error);
    if (missingCol && missingCol in payload) {
      delete payload[missingCol];
      continue;
    }
    return { error };
  }
  return { error: new Error(`Failed upsert on ${table} after stripping missing columns`) };
};

const schemaSafeInsert = async (
  client: SupabaseClient,
  table: string,
  rawPayload: Record<string, any>
): Promise<{ error: any | null }> => {
  const payload = { ...rawPayload };
  for (let attempt = 0; attempt < 8; attempt++) {
    const { error } = await client.from(table).insert(payload);
    if (!error) return { error: null };
    const missingCol = extractMissingColumn(error);
    if (missingCol && missingCol in payload) {
      delete payload[missingCol];
      continue;
    }
    return { error };
  }
  return { error: new Error(`Failed insert on ${table} after stripping missing columns`) };
};

const safeSelectUsers = async (
  client: SupabaseClient,
  baseCols: string[],
  applyFilter: (q: any) => any
): Promise<{ data: any[]; error: any | null }> => {
  let cols = [...baseCols];
  for (let attempt = 0; attempt < 8; attempt++) {
    if (cols.length === 0) return { data: [], error: null };
    let query = client.from("users").select(cols.join(","));
    query = applyFilter(query);
    const { data, error } = await query;
    if (!error) return { data: data || [], error: null };
    const missingCol = extractMissingColumn(error);
    if (missingCol) {
      if (!cols.includes(missingCol)) {
        // Missing column is in the filter itself (e.g. passport_number column missing)
        return { data: [], error: null };
      }
      cols = cols.filter((c) => c !== missingCol);
      continue;
    }
    return { data: [], error };
  }
  return { data: [], error: null };
};

const isValidImageDataUrl = (raw: unknown): boolean => {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return false;
  const bytes = Buffer.byteLength(match[1].replace(/\s+/g, ""), "base64");
  return bytes >= 256 && bytes <= 3.5 * 1024 * 1024;
};

const cleanupOrphanUser = async (adminClient: SupabaseClient, uid: string) => {
  try {
    await adminClient.from("wallets").delete().eq("uid", uid);
  } catch {}
  try {
    await adminClient.from("kyc_submissions").delete().eq("uid", uid);
  } catch {}
  try {
    await adminClient.from("notifications").delete().eq("uid", uid);
  } catch {}
  try {
    await adminClient.from("users").delete().eq("uid", uid);
  } catch {}
  try {
    await adminClient.auth.admin.deleteUser(uid);
  } catch {}
};

export async function handleRegisterRequest(body: Record<string, any>): Promise<{
  status: number;
  body: Record<string, any>;
}> {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

  if (!supabaseUrl || !serviceRoleKey) {
    return {
      status: 503,
      body: {
        ok: false,
        success: false,
        fallback: true,
        error: "Server registration service unavailable",
      },
    };
  }

  const cleanEmail = typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const cleanPhone = typeof body.phoneNumber === "string" ? body.phoneNumber.trim() : "";
  const cleanPassport = typeof body.passportNumber === "string" ? body.passportNumber.trim() : "";
  const referralCode = normalizeReferralCode(typeof body.referralCode === "string" ? body.referralCode : "");
  const localSessionId = typeof body.localSessionId === "string" ? body.localSessionId.trim() : "";
  const passportUrl = body.passportUrl;
  const selfieUrl = body.selfieUrl;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 150) {
    return { status: 400, body: { ok: false, success: false, error: "Please enter a valid email address." } };
  }
  if (password.length < 6 || password.length > 128) {
    return { status: 400, body: { ok: false, success: false, error: "Password must be between 6 and 128 characters." } };
  }
  if (!fullName || fullName.length > 120) {
    return { status: 400, body: { ok: false, success: false, error: "Full name is required." } };
  }
  if (!cleanPhone || cleanPhone.length > 40) {
    return { status: 400, body: { ok: false, success: false, error: "Phone number is required." } };
  }
  if (!cleanPassport || cleanPassport.length > 60) {
    return { status: 400, body: { ok: false, success: false, error: "Passport number is required." } };
  }
  if (!isValidImageDataUrl(passportUrl) || !isValidImageDataUrl(selfieUrl)) {
    return {
      status: 400,
      body: {
        ok: false,
        success: false,
        error: "Please upload valid Passport and Selfie photos (JPG, PNG, or WebP).",
      },
    };
  }

  // Enforce server-side email verification OTP before creating the account
  if (isSmtpConfigured()) {
    const emailOtpOk = isEmailVerifiedTokenValid({
      token: body.emailOtpVerifiedToken,
      purpose: "register",
      email: cleanEmail,
    });
    if (!emailOtpOk) {
      return {
        status: 403,
        body: {
          ok: false,
          success: false,
          error: "রেজিস্ট্রেশন সম্পন্ন করার আগে ইমেইল ভেরিফিকেশন কোড যাচাই করা আবশ্যক।",
        },
      };
    }
  }

  const rawCountryCode = String(body.countryCode || "SA").toUpperCase().trim();
  const matchedCountry =
    SUPPORTED_SENDER_COUNTRIES.find((c) => c.code === rawCountryCode) ||
    SUPPORTED_SENDER_COUNTRIES.find((c) => c.code === "SA") ||
    SUPPORTED_SENDER_COUNTRIES[0];

  const rawNatCurr = String(body.nationalityCurrency || "BDT").toUpperCase().trim();
  const nationalityCurrency = SUPPORTED_PAYOUT_CURRENCIES.has(rawNatCurr) ? rawNatCurr : "BDT";

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const authKey = anonKey || serviceRoleKey;
  const ephemeralAuthClient = createClient(supabaseUrl, authKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const userSummaryCols = ["uid", "email", "phone_number", "account_number", "passport_number", "kyc_status", "role", "created_at"];

  const { data: emailMatches } = await safeSelectUsers(adminClient, userSummaryCols, (q) =>
    q.ilike("email", cleanEmail).limit(5)
  );

  let targetUid: string | null = null;
  let createdNewAuthUser = false;
  let repairedExisting = false;

  if (emailMatches.length > 0) {
    const existing = emailMatches[0];
    if (existing.role === "admin") {
      return { status: 409, body: { ok: false, success: false, error: "Email already in use" } };
    }

    // Verify if the caller actually owns this account with the same password
    const { data: signInData, error: signInErr } = await ephemeralAuthClient.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (signInErr || !signInData?.user) {
      return { status: 409, body: { ok: false, success: false, error: "Email already in use" } };
    }

    const ownerUid = signInData.user.id;
    const { data: wallets } = await adminClient
      .from("wallets")
      .select("id, balance")
      .eq("uid", ownerUid);
    const { data: txs } = await adminClient
      .from("transactions")
      .select("id")
      .eq("uid", ownerUid)
      .limit(1);

    const hasWallet = (wallets || []).length > 0;
    const hasBalance = (wallets || []).some((w: any) => Number(w.balance || 0) > 0);
    const hasTransactions = (txs || []).length > 0;
    const kycMissing = !existing.kyc_status || existing.kyc_status === "none";
    const phoneMissing = !existing.phone_number;
    const ageMs = existing.created_at ? Date.now() - new Date(existing.created_at).getTime() : Number.MAX_SAFE_INTEGER;
    const isFreshRetriedRegistration = ageMs >= 0 && ageMs <= 15 * 60 * 1000 && !hasBalance && !hasTransactions;

    if (!hasTransactions && !hasBalance && (kycMissing || phoneMissing || !hasWallet || isFreshRetriedRegistration)) {
      targetUid = ownerUid;
      repairedExisting = true;
    } else {
      return { status: 409, body: { ok: false, success: false, error: "Email already in use" } };
    }
  }

  // Check phone & passport uniqueness against all OTHER users
  const strippedPhone = cleanPhone.replace(/[\s\-()]/g, "");
  const phoneCandidates = Array.from(new Set([cleanPhone, strippedPhone].filter(Boolean)));
  const { data: phoneMatches } = await safeSelectUsers(adminClient, ["uid", "email", "phone_number"], (q) =>
    q.in("phone_number", phoneCandidates).limit(5)
  );
  const phoneConflict = phoneMatches.find((u: any) => u.uid !== targetUid);
  if (phoneConflict) {
    return {
      status: 409,
      body: { ok: false, success: false, error: "Phone number already associated with another account" },
    };
  }

  const { data: passportMatches } = await safeSelectUsers(adminClient, ["uid", "email", "passport_number"], (q) =>
    q.ilike("passport_number", cleanPassport).limit(5)
  );
  const passportConflict = passportMatches.find((u: any) => u.uid !== targetUid);
  if (passportConflict) {
    return {
      status: 409,
      body: { ok: false, success: false, error: "Passport number already associated with another account" },
    };
  }

  // Create auth user if we aren't recovering an existing one
  if (!targetUid) {
    const { data: createdData, error: createErr } = await adminClient.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        country_code: matchedCountry.code,
        country: matchedCountry.name,
        currency: matchedCountry.currency,
      },
    });

    if (createErr) {
      const msgLower = String(createErr.message || "").toLowerCase();
      if (msgLower.includes("already") || msgLower.includes("exists") || msgLower.includes("registered")) {
        // Recover orphan auth.users account (auth user exists, but public.users row was missing!)
        const { data: signInData, error: signInErr } = await ephemeralAuthClient.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInErr || !signInData?.user) {
          return {
            status: 409,
            body: {
              ok: false,
              success: false,
              error:
                "এই ইমেইলটি দিয়ে আগেই একটি অ্যাকাউন্ট তৈরি করা হয়েছিল। আগের পাসওয়ার্ড দিয়ে পুনরায় চেষ্টা করুন বা লগইন করুন। (Email already registered)",
            },
          };
        }
        targetUid = signInData.user.id;
        repairedExisting = true;
      } else {
        return {
          status: 400,
          body: { ok: false, success: false, error: createErr.message || "Registration failed" },
        };
      }
    } else if (createdData?.user) {
      targetUid = createdData.user.id;
      createdNewAuthUser = true;
    }
  }

  if (!targetUid) {
    return { status: 500, body: { ok: false, success: false, error: "Registration failed to create user." } };
  }

  const nowIso = new Date().toISOString();
  const userPayload: Record<string, any> = {
    uid: targetUid,
    email: cleanEmail,
    display_name: fullName,
    full_name: fullName,
    phone_number: cleanPhone,
    account_number: cleanPhone,
    passport_number: cleanPassport,
    referral_code: referralCode,
    country_code: matchedCountry.code,
    country: matchedCountry.name,
    currency: matchedCountry.currency,
    role: "client",
    status: "active",
    kyc_status: "submitted",
    kyc_data: {
      passportUrl,
      selfieUrl,
      submittedAt: nowIso,
      countryCode: matchedCountry.code,
      country: matchedCountry.name,
      currency: matchedCountry.currency,
      nationalityCurrency,
    },
    ...(localSessionId
      ? {
          current_session_id: localSessionId,
          session_status: "active",
          last_active_at: nowIso,
        }
      : {}),
    created_at: nowIso,
    updated_at: nowIso,
  };

  // Preserve original created_at on repaired accounts
  if (repairedExisting && emailMatches[0]?.created_at) {
    userPayload.created_at = emailMatches[0].created_at;
  }

  const { error: userErr } = await schemaSafeUpsert(adminClient, "users", "uid", userPayload);
  if (userErr) {
    console.error("❌ Register users upsert error:", userErr);
    if (createdNewAuthUser) {
      await cleanupOrphanUser(adminClient, targetUid);
    }
    return {
      status: 500,
      body: { ok: false, success: false, error: "প্রোফাইল সংরক্ষণ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।" },
    };
  }

  // Ensure wallet exists
  const walletId = `${targetUid}_${matchedCountry.currency}`;
  const { data: existingWallet } = await adminClient
    .from("wallets")
    .select("id")
    .eq("id", walletId)
    .maybeSingle();

  if (!existingWallet) {
    const { error: walletErr } = await schemaSafeUpsert(adminClient, "wallets", "id", {
      id: walletId,
      uid: targetUid,
      currency: matchedCountry.currency,
      balance: 0,
      updated_at: nowIso,
    });
    if (walletErr) {
      console.error("❌ Register wallet upsert error:", walletErr);
      if (createdNewAuthUser) {
        await cleanupOrphanUser(adminClient, targetUid);
      }
      return {
        status: 500,
        body: { ok: false, success: false, error: "ওয়ালেট তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।" },
      };
    }
  }

  // Ensure KYC submission record exists
  const { data: existingKyc } = await adminClient
    .from("kyc_submissions")
    .select("id")
    .eq("uid", targetUid)
    .limit(1);

  if (!existingKyc || existingKyc.length === 0) {
    const { error: kycErr } = await schemaSafeInsert(adminClient, "kyc_submissions", {
      uid: targetUid,
      user_email: cleanEmail,
      user_name: fullName,
      passport_number: cleanPassport,
      passport_url: passportUrl,
      selfie_url: selfieUrl,
      status: "pending",
      submitted_at: nowIso,
    });
    if (kycErr) {
      console.warn("⚠️ Register kyc_submissions warning:", kycErr.message);
    }
  }

  // Ensure welcome notification exists
  const { data: existingNotif } = await adminClient
    .from("notifications")
    .select("id")
    .eq("uid", targetUid)
    .limit(1);

  if (!existingNotif || existingNotif.length === 0) {
    await schemaSafeInsert(adminClient, "notifications", {
      uid: targetUid,
      title: "Welcome to Tuktak Exchange",
      message: "Your account has been created successfully. Your profile is currently pending verification.",
      type: "system",
      read: false,
      created_at: nowIso,
    });
  }

  // Notify referrer when a new user registers using a valid referral code
  if (createdNewAuthUser && referralCode) {
    try {
      const referrer = await findReferrerByCode(adminClient, referralCode, targetUid);
      if (referrer?.uid) {
        const canonical = deriveReferralCode(referrer.uid);
        if (canonical !== referralCode) {
          await adminClient
            .from("users")
            .update({ referral_code: canonical })
            .eq("uid", targetUid);
        }
        const shortName = fullName.split(/\s+/)[0] || "একজন বন্ধু";
        await schemaSafeInsert(adminClient, "notifications", {
          uid: referrer.uid,
          title: "নতুন বন্ধু রেফারে যুক্ত হয়েছে!",
          message: `${shortName} আপনার রেফারেল কোড (${canonical}) ব্যবহার করে নিবন্ধন করেছেন। তিনি KYC বা প্রথম লেনদেন সম্পন্ন করলে বোনাস দাবি করতে পারবেন।`,
          type: "system",
          read: false,
          created_at: nowIso,
        });
      }
    } catch (refErr) {
      console.warn("⚠️ Referrer notification warning:", refErr);
    }
  }

  // Send Telegram group alert for new registration & KYC submission (non-blocking)
  if (createdNewAuthUser || repairedExisting) {
    void dispatchTelegramEvent({
      eventType: "registration",
      uid: targetUid,
      full_name: fullName,
      email: cleanEmail,
      phone_number: cleanPhone,
      passport_number: cleanPassport,
      country: matchedCountry.name,
      country_code: matchedCountry.code,
      currency: matchedCountry.currency,
      referral_code: referralCode || "",
    }).catch((err) => console.warn("⚠️ Telegram registration alert warning:", err?.message || err));
  }

  // Sign in cleanly so the client receives a ready-to-use session
  const { data: sessionData, error: sessionErr } = await ephemeralAuthClient.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });

  if (sessionErr || !sessionData?.session || !sessionData?.user) {
    if (createdNewAuthUser) {
      await cleanupOrphanUser(adminClient, targetUid);
    }
    return {
      status: 500,
      body: { ok: false, success: false, error: sessionErr?.message || "Failed to start session after registration." },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      success: true,
      repaired: repairedExisting,
      session: sessionData.session,
      user: sessionData.user,
    },
  };
}
