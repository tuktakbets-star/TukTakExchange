import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { securityShield } from "./securityShield.js";

export interface VaultWalletRecord {
  walletId: string;
  currency: string;
  balance: number;
  pendingLocked: number;
  updatedAt?: string;
}

export interface VaultUserRecord {
  uid: string;
  registrationNumber: string;
  phoneNumber: string;
  email: string;
  displayName: string;
  passportNumber: string;
  countryCode: string;
  country: string;
  currency: string;
  nationalityCurrency: string;
  kycStatus: string;
  status: string;
  role: string;
  wallets: VaultWalletRecord[];
  primaryBalance: number;
  lastAmount: number;
  lastCurrency: string;
  lastTransactionId: string | null;
  lastTransactionType: string | null;
  lastTransactionStatus: string | null;
  lastTransactionAt: string | null;
  createdAt?: string;
}

export interface VaultSnapshotPayload {
  users: VaultUserRecord[];
  pendingTransactions: any[];
  rates: any[];
  adminSettings: any[];
}

export interface VaultSnapshot {
  id: string;
  createdAt: string;
  reason: string;
  triggerType: "scheduled" | "manual" | "anomaly" | "pre_crash" | "lockdown";
  stats: {
    userCount: number;
    walletCount: number;
    pendingTxCount: number;
    totalBalanceByCurrency: Record<string, number>;
  };
  integrity: {
    sha256: string;
    hmacSha256: string;
    algorithm: "sha256+hmac-sha256";
  };
  storageLocations: {
    localVault: boolean;
    cloudArchive: boolean;
    offsitePush: boolean;
    offsiteError?: string;
  };
  data: VaultSnapshotPayload;
}

export interface VaultSnapshotSummary {
  id: string;
  createdAt: string;
  reason: string;
  triggerType: VaultSnapshot["triggerType"];
  stats: VaultSnapshot["stats"];
  integrityValid: boolean;
  sha256: string;
  storageLocations: VaultSnapshot["storageLocations"];
}

export interface IntegrityIssue {
  severity: "warning" | "critical";
  type: "missing_user" | "negative_balance" | "wiped_identity" | "balance_mismatch" | "snapshot_tampered";
  uid?: string;
  email?: string;
  message: string;
}

export interface IntegrityAuditReport {
  checkedAt: string;
  status: "healthy" | "warning" | "critical";
  snapshotId: string | null;
  liveUserCount: number;
  vaultUserCount: number;
  issues: IntegrityIssue[];
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString("hex");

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

class VaultDisasterRecoveryEngine {
  private vaultDir = path.join(os.tmpdir(), "tuktak_vault_backups");
  private snapshotsDir = path.join(os.tmpdir(), "tuktak_vault_backups", "snapshots");
  private latestPath = path.join(os.tmpdir(), "tuktak_vault_backups", "vault-latest.json");
  private journalPath = path.join(os.tmpdir(), "tuktak_vault_backups", "ledger-journal.ndjson");

  private supabase: SupabaseClient | null = null;
  private telegramToken = "";
  private telegramChatId = "";
  private backupInProgress = false;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private latestSnapshot: VaultSnapshot | null = null;
  private lastAuditReport: IntegrityAuditReport | null = null;
  private publicRatesCache: { data: any[]; cachedAt: number } | null = null;
  private lastOffsitePushAt: string | null = null;
  private lastOffsiteOk = false;
  private lastOffsiteError: string | null = null;

  private getSigningSecret(): string {
    return (
      process.env.VAULT_SIGNING_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      EPHEMERAL_FALLBACK_KEY
    );
  }

  private ensureDirs() {
    if (!fs.existsSync(this.vaultDir)) fs.mkdirSync(this.vaultDir, { recursive: true });
    if (!fs.existsSync(this.snapshotsDir)) fs.mkdirSync(this.snapshotsDir, { recursive: true });
  }

  private appendJournal(entry: Record<string, any>) {
    try {
      this.ensureDirs();
      fs.appendFileSync(
        this.journalPath,
        JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + "\n",
        "utf8"
      );
    } catch (e) {
      console.warn("Vault journal write skipped:", (e as any)?.message || e);
    }
  }

  private signData(data: VaultSnapshotPayload): VaultSnapshot["integrity"] {
    const serialized = JSON.stringify(data);
    const sha256 = crypto.createHash("sha256").update(serialized).digest("hex");
    const hmacSha256 = crypto
      .createHmac("sha256", this.getSigningSecret())
      .update(sha256)
      .digest("hex");
    return {
      sha256,
      hmacSha256,
      algorithm: "sha256+hmac-sha256",
    };
  }

  public verifySnapshotIntegrity(snapshot: VaultSnapshot): boolean {
    try {
      if (!snapshot?.data || !snapshot?.integrity?.sha256) return false;
      const actualSha = crypto
        .createHash("sha256")
        .update(JSON.stringify(snapshot.data))
        .digest("hex");
      if (actualSha !== snapshot.integrity.sha256) return false;
      // Check HMAC when signed with the active server secret
      const expectedHmac = crypto
        .createHmac("sha256", this.getSigningSecret())
        .update(actualSha)
        .digest("hex");
      if (snapshot.integrity.hmacSha256 === expectedHmac) return true;
      // If server restarted with ephemeral secret (no VAULT_SIGNING_SECRET), SHA-256 still validates integrity
      return !process.env.VAULT_SIGNING_SECRET && !process.env.SUPABASE_SERVICE_ROLE_KEY ? true : false;
    } catch {
      return false;
    }
  }

  private writeFileAtomically(targetPath: string, content: string) {
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, targetPath);
  }

  private async safeSelectAll(table: string, cols: string[], orderByCol?: string): Promise<any[]> {
    if (!this.supabase) return [];
    let activeCols = [...cols];
    for (let attempt = 0; attempt < 8; attempt++) {
      if (activeCols.length === 0) return [];
      let query: any = this.supabase.from(table).select(activeCols.join(","));
      if (orderByCol) {
        query = query.order(orderByCol, { ascending: false });
      }
      const { data, error } = await query;
      if (!error) return data || [];
      const missingCol = extractMissingColumn(error);
      if (missingCol) {
        if (missingCol === "kyc_data") {
          activeCols = activeCols.filter((c) => !c.includes("kyc_data"));
        } else {
          activeCols = activeCols.filter((c) => c !== missingCol && !c.startsWith(`${missingCol}:`));
        }
        continue;
      }
      if (orderByCol && String(error.message || "").includes(orderByCol)) {
        orderByCol = undefined;
        continue;
      }
      console.warn(`Vault select warning on ${table}:`, error.message);
      return [];
    }
    return [];
  }

  public async init(supabase: SupabaseClient, telegramToken: string, telegramChatId: string) {
    this.supabase = supabase;
    this.telegramToken = telegramToken;
    this.telegramChatId = process.env.BACKUP_TELEGRAM_CHAT_ID || telegramChatId;

    this.ensureDirs();
    this.loadLatestFromDisk();

    if (!this.latestSnapshot) {
      await this.restoreLatestCacheFromCloud();
    }

    // Wire anomaly detector -> instant pre-crash emergency backup + off-site push
    securityShield.setAnomalyCallback((reason) => {
      void this.createBackup("anomaly", reason, true);
    });

    // Initial startup backup after 45 seconds so startup stays responsive, then every 10 minutes
    const bootTimer = setTimeout(() => {
      void this.createBackup("scheduled", "Server startup initial vault snapshot", false);
    }, 45_000);
    if (typeof bootTimer.unref === "function") bootTimer.unref();

    this.schedulerTimer = setInterval(() => {
      void this.createBackup("scheduled", "Automatic 10-minute scheduled backup", false);
    }, 10 * 60 * 1000);
    if (typeof this.schedulerTimer.unref === "function") this.schedulerTimer.unref();
  }

  private loadLatestFromDisk() {
    try {
      if (fs.existsSync(this.latestPath)) {
        const raw = fs.readFileSync(this.latestPath, "utf8");
        const parsed = JSON.parse(raw) as VaultSnapshot;
        if (parsed?.id && parsed?.data) {
          this.latestSnapshot = parsed;
        }
      }
    } catch (e) {
      console.warn("Could not read latest disk vault:", (e as any)?.message || e);
    }
  }

  private async restoreLatestCacheFromCloud() {
    if (!this.supabase) return;
    try {
      const { data } = await this.supabase
        .from("admin_settings")
        .select("value")
        .eq("key", "vault_latest_snapshot")
        .maybeSingle();
      if (data?.value?.id && data?.value?.data) {
        this.latestSnapshot = data.value as VaultSnapshot;
        this.ensureDirs();
        this.writeFileAtomically(this.latestPath, JSON.stringify(this.latestSnapshot));
        console.log(`✅ Vault restored from Supabase cloud archive (${this.latestSnapshot.id})`);
      }
    } catch (e) {
      console.warn("Could not load cloud vault fallback:", (e as any)?.message || e);
    }
  }

  public async getCachedRates(): Promise<any[]> {
    const now = Date.now();
    if (this.publicRatesCache && now - this.publicRatesCache.cachedAt < 20_000) {
      return this.publicRatesCache.data;
    }
    if (!this.supabase) return [];
    const { data, error } = await this.supabase.from("rates").select("*");
    if (!error && Array.isArray(data)) {
      this.publicRatesCache = { data, cachedAt: now };
      return data;
    }
    return this.publicRatesCache?.data || [];
  }

  public async createBackup(
    triggerType: VaultSnapshot["triggerType"],
    reason: string,
    pushOffsite = false
  ): Promise<VaultSnapshot | null> {
    if (!this.supabase || this.backupInProgress) {
      return this.latestSnapshot;
    }

    this.backupInProgress = true;
    try {
      const [usersRaw, walletsRaw, recentTxRaw, pendingTxRaw, ratesRaw, settingsRaw] = await Promise.all([
        this.safeSelectAll(
          "users",
          [
            "uid",
            "email",
            "display_name",
            "full_name",
            "phone_number",
            "account_number",
            "passport_number",
            "role",
            "status",
            "kyc_status",
            "created_at",
            "kyc_country_code:kyc_data->>countryCode",
            "kyc_country_code_alt:kyc_data->>country_code",
            "kyc_country:kyc_data->>country",
            "kyc_currency:kyc_data->>currency",
            "kyc_nationality_currency:kyc_data->>nationalityCurrency",
          ],
          "created_at"
        ),
        this.safeSelectAll("wallets", ["id", "uid", "currency", "balance", "pending_locked", "updated_at"]),
        this.supabase
          .from("transactions")
          .select("id, uid, type, amount, currency, status, created_at")
          .order("created_at", { ascending: false })
          .limit(2000)
          .then((r) => r.data || []),
        this.supabase
          .from("transactions")
          .select("*")
          .in("status", [
            "pending",
            "accepted",
            "processing",
            "paid",
            "waiting_confirmation",
            "mark_as_paid",
            "disputed",
            "waiting_payment_info",
            "waiting_user_payment",
          ])
          .order("created_at", { ascending: false })
          .limit(500)
          .then((r) => r.data || []),
        this.supabase.from("rates").select("*").then((r) => r.data || []),
        this.supabase
          .from("admin_settings")
          .select("id, key, value, updated_at")
          .neq("key", "vault_latest_snapshot")
          .then((r) => r.data || []),
      ]);

      const walletsByUid = new Map<string, VaultWalletRecord[]>();
      const totalBalanceByCurrency: Record<string, number> = {};
      for (const w of walletsRaw) {
        const bal = Number(w.balance || 0);
        const locked = Number(w.pending_locked || 0);
        const curr = String(w.currency || "USD").toUpperCase();
        totalBalanceByCurrency[curr] = Number(((totalBalanceByCurrency[curr] || 0) + bal).toFixed(4));
        const list = walletsByUid.get(w.uid) || [];
        list.push({
          walletId: w.id || `${w.uid}_${curr}`,
          currency: curr,
          balance: bal,
          pendingLocked: locked,
          updatedAt: w.updated_at,
        });
        walletsByUid.set(w.uid, list);
      }

      const lastTxByUid = new Map<string, any>();
      for (const tx of recentTxRaw) {
        if (tx.uid && !lastTxByUid.has(tx.uid)) {
          lastTxByUid.set(tx.uid, tx);
        }
      }

      const users: VaultUserRecord[] = usersRaw.map((u: any) => {
        const userWallets = walletsByUid.get(u.uid) || [];
        const countryCode = u.country_code || u.kyc_country_code || u.kyc_country_code_alt || "";
        const country = u.country || u.kyc_country || "";
        const currency = String(u.currency || u.kyc_currency || userWallets[0]?.currency || "USD").toUpperCase();
        const primaryWallet =
          userWallets.find((w) => w.currency === currency) || userWallets[0];
        const primaryBalance = primaryWallet ? Number(primaryWallet.balance || 0) : 0;
        const lastTx = lastTxByUid.get(u.uid);

        return {
          uid: u.uid,
          registrationNumber: String(u.account_number || u.phone_number || u.uid || ""),
          phoneNumber: String(u.phone_number || ""),
          email: String(u.email || ""),
          displayName: String(u.display_name || u.full_name || ""),
          passportNumber: String(u.passport_number || ""),
          countryCode,
          country,
          currency,
          nationalityCurrency: String(u.kyc_nationality_currency || "BDT").toUpperCase(),
          kycStatus: String(u.kyc_status || "none"),
          status: String(u.status || "active"),
          role: String(u.role || "client"),
          wallets: userWallets,
          primaryBalance,
          lastAmount: lastTx ? Number(lastTx.amount || 0) : primaryBalance,
          lastCurrency: lastTx ? String(lastTx.currency || currency).toUpperCase() : currency,
          lastTransactionId: lastTx?.id || null,
          lastTransactionType: lastTx?.type || null,
          lastTransactionStatus: lastTx?.status || null,
          lastTransactionAt: lastTx?.created_at || null,
          createdAt: u.created_at,
        };
      });

      const dataPayload: VaultSnapshotPayload = {
        users,
        pendingTransactions: pendingTxRaw,
        rates: ratesRaw,
        adminSettings: settingsRaw,
      };

      const integrity = this.signData(dataPayload);
      const now = new Date();
      const stamp = now.toISOString().replace(/[:.]/g, "-");
      const snapshotId = `vault-${stamp}-${triggerType}`;

      const snapshot: VaultSnapshot = {
        id: snapshotId,
        createdAt: now.toISOString(),
        reason,
        triggerType,
        stats: {
          userCount: users.length,
          walletCount: walletsRaw.length,
          pendingTxCount: pendingTxRaw.length,
          totalBalanceByCurrency,
        },
        integrity,
        storageLocations: {
          localVault: false,
          cloudArchive: false,
          offsitePush: false,
        },
        data: dataPayload,
      };

      // Location 1: Local Disk Isolated Vault (atomic write + rotating archive)
      try {
        this.ensureDirs();
        const serializedSnapshot = JSON.stringify(snapshot);
        this.writeFileAtomically(this.latestPath, serializedSnapshot);
        this.writeFileAtomically(path.join(this.snapshotsDir, `${snapshotId}.json`), serializedSnapshot);
        snapshot.storageLocations.localVault = true;
        this.pruneOldDiskSnapshots(3);
      } catch (diskErr: any) {
        console.warn("⚠️ Vault local disk write failed:", diskErr?.message || diskErr);
      }

      const compactSnapshot = this.buildCompactOffsitePayload(snapshot);

      // Location 2: Separate Cloud Archive in Supabase admin_settings (vault_latest_snapshot - compact to keep fast)
      try {
        const { data: existingCloud } = await this.supabase
          .from("admin_settings")
          .select("id")
          .eq("key", "vault_latest_snapshot")
          .maybeSingle();

        if (existingCloud) {
          const { error } = await this.supabase
            .from("admin_settings")
            .update({ value: compactSnapshot, updated_at: now.toISOString() })
            .eq("id", existingCloud.id);
          if (!error) snapshot.storageLocations.cloudArchive = true;
        } else {
          const { error } = await this.supabase
            .from("admin_settings")
            .insert({ key: "vault_latest_snapshot", value: compactSnapshot, updated_at: now.toISOString() });
          if (!error) snapshot.storageLocations.cloudArchive = true;
        }
      } catch (cloudErr: any) {
        console.warn("⚠️ Vault cloud archive write failed:", cloudErr?.message || cloudErr);
      }

      // Location 3: Off-Site Emergency Push (Telegram Document + Optional Secondary Webhook)
      if (pushOffsite) {
        const offsiteResult = await this.pushOffsiteBackup(snapshot);
        snapshot.storageLocations.offsitePush = offsiteResult.ok;
        if (offsiteResult.error) snapshot.storageLocations.offsiteError = offsiteResult.error;
        // Update disk latest file with offsite status
        try {
          if (snapshot.storageLocations.localVault) {
            this.writeFileAtomically(this.latestPath, JSON.stringify(snapshot));
            this.writeFileAtomically(path.join(this.snapshotsDir, `${snapshotId}.json`), JSON.stringify(snapshot));
          }
        } catch {}
      }

      this.latestSnapshot = snapshot;
      this.appendJournal({
        type: "backup_created",
        snapshotId,
        triggerType,
        reason,
        users: users.length,
        pendingTx: pendingTxRaw.length,
        sha256: integrity.sha256,
        locations: snapshot.storageLocations,
      });
      securityShield.logEvent(
        triggerType === "anomaly" || triggerType === "pre_crash" ? "critical" : "info",
        "backup",
        "vault",
        "/vault",
        `Vault snapshot ${snapshotId} saved (${users.length} users, ${pendingTxRaw.length} pending orders)`
      );

      // Refresh integrity audit automatically after snapshot
      this.lastAuditReport = this.evaluateLiveVsSnapshot(usersRaw, walletsRaw, snapshot);

      return snapshot;
    } catch (err: any) {
      console.error("❌ Vault backup failed:", err);
      return this.latestSnapshot;
    } finally {
      this.backupInProgress = false;
    }
  }

  private pruneOldDiskSnapshots(keepCount: number) {
    try {
      const files = fs
        .readdirSync(this.snapshotsDir)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .reverse();
      for (const oldFile of files.slice(keepCount)) {
        fs.unlinkSync(path.join(this.snapshotsDir, oldFile));
      }
    } catch {}
  }

  private buildCompactOffsitePayload(snapshot: VaultSnapshot): VaultSnapshot {
    const compactSettings = (snapshot.data.adminSettings || []).map((s: any) => {
      const serialized = JSON.stringify(s);
      if (serialized.length > 32_000) {
        return {
          id: s?.id,
          key: s?.key,
          updated_at: s?.updated_at,
          value: { _omittedLargeMediaBytes: serialized.length },
        };
      }
      return s;
    });

    return {
      ...snapshot,
      data: {
        ...snapshot.data,
        adminSettings: compactSettings,
      },
    };
  }

  private async pushOffsiteBackup(snapshot: VaultSnapshot): Promise<{ ok: boolean; error?: string }> {
    const errors: string[] = [];
    let pushedAny = false;
    const compactSnapshot = this.buildCompactOffsitePayload(snapshot);
    const compactJson = JSON.stringify(compactSnapshot);

    const webhookUrl = (process.env.SECONDARY_BACKUP_WEBHOOK_URL || "").trim().replace(/^['"]|['"]$/g, "");

    const webhookTask = async () => {
      if (!webhookUrl) {
        errors.push("SECONDARY_BACKUP_WEBHOOK_URL not set");
        return;
      }
      try {
        const resp = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Vault-Signature": snapshot.integrity.hmacSha256,
          },
          body: compactJson,
          signal: AbortSignal.timeout(15_000),
        });
        const text = await resp.text().catch(() => "");
        let parsed: any = null;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch {}

        if (resp.ok && (!parsed || parsed.ok !== false)) {
          pushedAny = true;
        } else {
          errors.push(`Webhook: ${parsed?.error || `HTTP ${resp.status}`}`);
        }
      } catch (e: any) {
        errors.push(`Webhook: ${e?.message || "failed"}`);
      }
    };

    const telegramTask = async () => {
      if (!this.telegramToken || !this.telegramChatId) return;
      try {
        const form = new FormData();
        const jsonBlob = new Blob([JSON.stringify(compactSnapshot, null, 2)], { type: "application/json" });
        form.append("chat_id", this.telegramChatId);
        form.append("document", jsonBlob, `${snapshot.id}.json`);
        form.append(
          "caption",
          `🛡️ Tuktak Vault Backup (${snapshot.triggerType.toUpperCase()})\n` +
            `📌 Reason: ${snapshot.reason}\n` +
            `👥 Users: ${snapshot.stats.userCount} | ⏳ Pending Orders: ${snapshot.stats.pendingTxCount}\n` +
            `🔐 SHA-256: ${snapshot.integrity.sha256.slice(0, 16)}...`
        );

        const tgResp = await fetch(`https://api.telegram.org/bot${this.telegramToken}/sendDocument`, {
          method: "POST",
          body: form,
          signal: AbortSignal.timeout(12_000),
        });
        const tgJson: any = await tgResp.json().catch(() => null);
        if (tgResp.ok && tgJson?.ok) {
          pushedAny = true;
        } else {
          errors.push(`Telegram: ${tgJson?.description || tgResp.status}`);
        }
      } catch (e: any) {
        errors.push(`Telegram: ${e?.message || "network error"}`);
      }
    };

    await Promise.all([webhookTask(), telegramTask()]);

    this.lastOffsitePushAt = new Date().toISOString();
    this.lastOffsiteOk = pushedAny;
    this.lastOffsiteError = errors.length > 0 ? errors.join("; ") : null;

    return { ok: pushedAny, error: errors.length > 0 ? errors.join("; ") : undefined };
  }

  public listSnapshots(): VaultSnapshotSummary[] {
    const summaries: VaultSnapshotSummary[] = [];
    try {
      this.ensureDirs();
      const files = fs
        .readdirSync(this.snapshotsDir)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .reverse();

      for (const file of files.slice(0, 30)) {
        try {
          const snap = JSON.parse(fs.readFileSync(path.join(this.snapshotsDir, file), "utf8")) as VaultSnapshot;
          summaries.push({
            id: snap.id,
            createdAt: snap.createdAt,
            reason: snap.reason,
            triggerType: snap.triggerType,
            stats: snap.stats,
            integrityValid: this.verifySnapshotIntegrity(snap),
            sha256: snap.integrity?.sha256 || "",
            storageLocations: snap.storageLocations,
          });
        } catch {}
      }
    } catch {}

    if (summaries.length === 0 && this.latestSnapshot) {
      summaries.push({
        id: this.latestSnapshot.id,
        createdAt: this.latestSnapshot.createdAt,
        reason: this.latestSnapshot.reason,
        triggerType: this.latestSnapshot.triggerType,
        stats: this.latestSnapshot.stats,
        integrityValid: this.verifySnapshotIntegrity(this.latestSnapshot),
        sha256: this.latestSnapshot.integrity?.sha256 || "",
        storageLocations: this.latestSnapshot.storageLocations,
      });
    }

    return summaries;
  }

  public getSnapshotById(id?: string): VaultSnapshot | null {
    if (!id || id === "latest") {
      if (!this.latestSnapshot) this.loadLatestFromDisk();
      return this.latestSnapshot;
    }
    const safeId = path.basename(id).replace(/[^a-zA-Z0-9._-]/g, "");
    const candidate = path.join(this.snapshotsDir, safeId.endsWith(".json") ? safeId : `${safeId}.json`);
    if (candidate.startsWith(this.snapshotsDir + path.sep) && fs.existsSync(candidate)) {
      try {
        return JSON.parse(fs.readFileSync(candidate, "utf8")) as VaultSnapshot;
      } catch {}
    }
    if (this.latestSnapshot?.id === id) return this.latestSnapshot;
    return null;
  }

  private evaluateLiveVsSnapshot(
    liveUsers: any[],
    liveWallets: any[],
    referenceSnapshot: VaultSnapshot | null
  ): IntegrityAuditReport {
    const issues: IntegrityIssue[] = [];

    if (referenceSnapshot && !this.verifySnapshotIntegrity(referenceSnapshot)) {
      issues.push({
        severity: "critical",
        type: "snapshot_tampered",
        message: `Latest vault snapshot (${referenceSnapshot.id}) failed integrity verification!`,
      });
    }

    for (const w of liveWallets) {
      if (Number(w.balance || 0) < 0) {
        issues.push({
          severity: "critical",
          type: "negative_balance",
          uid: w.uid,
          message: `Negative wallet balance detected (${w.currency}: ${w.balance}) for UID ${w.uid}`,
        });
      }
    }

    const liveUidSet = new Set(liveUsers.map((u: any) => u.uid));
    const liveByUid = new Map(liveUsers.map((u: any) => [u.uid, u]));

    if (referenceSnapshot?.data?.users) {
      for (const vu of referenceSnapshot.data.users) {
        if (!liveUidSet.has(vu.uid)) {
          issues.push({
            severity: "critical",
            type: "missing_user",
            uid: vu.uid,
            email: vu.email,
            message: `User ${vu.email || vu.uid} (${vu.registrationNumber}) exists in Vault backup but is missing from live database!`,
          });
          continue;
        }
        const liveU = liveByUid.get(vu.uid);
        if (vu.passportNumber && !liveU.passport_number) {
          issues.push({
            severity: "warning",
            type: "wiped_identity",
            uid: vu.uid,
            email: vu.email,
            message: `Passport number (${vu.passportNumber}) missing in live DB for ${vu.email}`,
          });
        }
      }
    }

    const hasCritical = issues.some((i) => i.severity === "critical");
    const hasWarning = issues.length > 0;

    return {
      checkedAt: new Date().toISOString(),
      status: hasCritical ? "critical" : hasWarning ? "warning" : "healthy",
      snapshotId: referenceSnapshot?.id || null,
      liveUserCount: liveUsers.length,
      vaultUserCount: referenceSnapshot?.data?.users?.length || 0,
      issues: issues.slice(0, 50),
    };
  }

  public async runLiveIntegrityAudit(): Promise<IntegrityAuditReport> {
    if (!this.supabase) {
      return {
        checkedAt: new Date().toISOString(),
        status: "warning",
        snapshotId: this.latestSnapshot?.id || null,
        liveUserCount: 0,
        vaultUserCount: this.latestSnapshot?.data?.users?.length || 0,
        issues: [{ severity: "warning", type: "snapshot_tampered", message: "Database client unavailable" }],
      };
    }

    const [liveUsers, liveWallets] = await Promise.all([
      this.safeSelectAll("users", ["uid", "email", "passport_number", "phone_number"]),
      this.safeSelectAll("wallets", ["id", "uid", "currency", "balance"]),
    ]);

    const report = this.evaluateLiveVsSnapshot(liveUsers, liveWallets, this.latestSnapshot);
    this.lastAuditReport = report;
    return report;
  }

  public getLastAuditReport(): IntegrityAuditReport | null {
    return this.lastAuditReport;
  }

  public async restoreFromSnapshot(
    snapshotId: string,
    mode: "user" | "pending_transactions" | "rates_and_settings" | "full_wallets",
    targetUid?: string,
    actor = "admin"
  ): Promise<{ ok: boolean; restoredCount: number; message: string }> {
    if (!this.supabase) {
      return { ok: false, restoredCount: 0, message: "Database client unavailable" };
    }

    const snap = this.getSnapshotById(snapshotId);
    if (!snap) {
      return { ok: false, restoredCount: 0, message: "Snapshot not found" };
    }
    if (!this.verifySnapshotIntegrity(snap)) {
      return {
        ok: false,
        restoredCount: 0,
        message: "Snapshot integrity signature failed — restore blocked for safety.",
      };
    }

    let restoredCount = 0;

    if (mode === "user") {
      if (!targetUid) return { ok: false, restoredCount: 0, message: "Target user UID is required." };
      const vu = snap.data.users.find((u) => u.uid === targetUid);
      if (!vu) return { ok: false, restoredCount: 0, message: "User not found in selected snapshot." };

      // Restore user's identity record if missing or damaged
      const { data: liveUser } = await this.supabase
        .from("users")
        .select("uid, kyc_data")
        .eq("uid", vu.uid)
        .maybeSingle();

      const existingKyc =
        liveUser?.kyc_data && typeof liveUser.kyc_data === "object" ? liveUser.kyc_data : {};

      const userRestorePayload: Record<string, any> = {
        uid: vu.uid,
        email: vu.email,
        display_name: vu.displayName,
        phone_number: vu.phoneNumber,
        account_number: vu.registrationNumber,
        passport_number: vu.passportNumber,
        kyc_status: vu.kycStatus,
        status: vu.status,
        kyc_data: {
          ...existingKyc,
          countryCode: vu.countryCode || existingKyc.countryCode,
          country: vu.country || existingKyc.country,
          currency: vu.currency || existingKyc.currency,
          nationalityCurrency: vu.nationalityCurrency || existingKyc.nationalityCurrency,
        },
        updated_at: new Date().toISOString(),
      };

      // Schema-safe upsert
      for (let attempt = 0; attempt < 6; attempt++) {
        const { error } = await this.supabase.from("users").upsert(userRestorePayload, { onConflict: "uid" });
        if (!error) break;
        const badCol = extractMissingColumn(error);
        if (badCol && badCol in userRestorePayload) {
          delete userRestorePayload[badCol];
          continue;
        }
        throw new Error(error.message);
      }

      // Restore all wallets for this user
      for (const w of vu.wallets) {
        await this.supabase.from("wallets").upsert(
          {
            id: w.walletId,
            uid: vu.uid,
            currency: w.currency,
            balance: w.balance,
            pending_locked: w.pendingLocked,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );
        restoredCount += 1;
      }

      const msg = `Restored ${vu.email || vu.uid} (${restoredCount} wallet(s)) from snapshot ${snap.id}`;
      this.appendJournal({ type: "restore_user", actor, snapshotId: snap.id, targetUid: vu.uid, restoredCount });
      securityShield.logEvent("info", "restore", actor, "/api/admin/security/restore", msg);
      return { ok: true, restoredCount, message: msg };
    }

    if (mode === "full_wallets") {
      for (const vu of snap.data.users) {
        for (const w of vu.wallets) {
          const { error } = await this.supabase.from("wallets").upsert(
            {
              id: w.walletId,
              uid: vu.uid,
              currency: w.currency,
              balance: w.balance,
              pending_locked: w.pendingLocked,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "id" }
          );
          if (!error) restoredCount += 1;
        }
      }
      const msg = `Restored ${restoredCount} wallet balances across ${snap.data.users.length} users from ${snap.id}`;
      this.appendJournal({ type: "restore_full_wallets", actor, snapshotId: snap.id, restoredCount });
      securityShield.logEvent("critical", "restore", actor, "/api/admin/security/restore", msg);
      return { ok: true, restoredCount, message: msg };
    }

    if (mode === "pending_transactions") {
      for (const tx of snap.data.pendingTransactions || []) {
        if (!tx?.id) continue;
        const { data: exists } = await this.supabase
          .from("transactions")
          .select("id")
          .eq("id", tx.id)
          .maybeSingle();
        if (!exists) {
          const { error } = await this.supabase.from("transactions").insert(tx);
          if (!error) restoredCount += 1;
        }
      }
      const msg = `Recovered ${restoredCount} missing pending transaction(s) from ${snap.id}`;
      this.appendJournal({ type: "restore_pending_tx", actor, snapshotId: snap.id, restoredCount });
      securityShield.logEvent("info", "restore", actor, "/api/admin/security/restore", msg);
      return { ok: true, restoredCount, message: msg };
    }

    if (mode === "rates_and_settings") {
      for (const r of snap.data.rates || []) {
        const { error } = await this.supabase.from("rates").upsert(r, { onConflict: "id" });
        if (!error) restoredCount += 1;
      }
      for (const s of snap.data.adminSettings || []) {
        if (!s?.key || s.key === "vault_latest_snapshot") continue;
        const { error } = await this.supabase
          .from("admin_settings")
          .upsert({ id: s.id, key: s.key, value: s.value, updated_at: new Date().toISOString() }, { onConflict: "id" });
        if (!error) restoredCount += 1;
      }
      const msg = `Restored ${restoredCount} rates and settings records from ${snap.id}`;
      this.appendJournal({ type: "restore_rates_settings", actor, snapshotId: snap.id, restoredCount });
      securityShield.logEvent("info", "restore", actor, "/api/admin/security/restore", msg);
      return { ok: true, restoredCount, message: msg };
    }

    return { ok: false, restoredCount: 0, message: "Unsupported restore mode" };
  }

  public snapshotToCsv(snapshot: VaultSnapshot): string {
    const headers = [
      "UID",
      "Registration/Account No",
      "Phone Number",
      "Email",
      "Full Name",
      "Passport Number",
      "Country",
      "Wallet Currency",
      "Balance Before Crash",
      "Last Tx Amount",
      "Last Tx Currency",
      "Last Tx Status",
      "Last Tx ID",
      "KYC Status",
      "Snapshot Timestamp",
    ];
    const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = (snapshot.data.users || []).map((u) => [
      esc(u.uid),
      esc(u.registrationNumber),
      esc(u.phoneNumber),
      esc(u.email),
      esc(u.displayName),
      esc(u.passportNumber),
      esc(u.country),
      esc(u.currency),
      esc(u.primaryBalance),
      esc(u.lastAmount),
      esc(u.lastCurrency),
      esc(u.lastTransactionStatus || ""),
      esc(u.lastTransactionId || ""),
      esc(u.kycStatus),
      esc(snapshot.createdAt),
    ].join(","));
    return [headers.join(","), ...rows].join("\n");
  }

  public readJournal(limit = 40): any[] {
    try {
      if (!fs.existsSync(this.journalPath)) return [];
      const lines = fs.readFileSync(this.journalPath, "utf8").trim().split("\n").filter(Boolean);
      return lines
        .slice(-limit)
        .reverse()
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  private cachedIntegrityId: string | null = null;
  private cachedIntegrityValid = false;

  public hasHealthyBackup(): boolean {
    return Boolean(this.latestSnapshot);
  }

  public getBackupStatus() {
    const snap = this.latestSnapshot;
    const diskStorage = snap?.storageLocations || {
      localVault: fs.existsSync(this.latestPath),
      cloudArchive: false,
      offsitePush: false,
    };
    let latestIntegrityValid = false;
    if (snap) {
      if (this.cachedIntegrityId !== snap.id) {
        this.cachedIntegrityId = snap.id;
        this.cachedIntegrityValid = this.verifySnapshotIntegrity(snap);
      }
      latestIntegrityValid = this.cachedIntegrityValid;
    }
    let snapshotCountOnDisk = 0;
    try {
      snapshotCountOnDisk = fs.readdirSync(this.snapshotsDir).filter((f) => f.endsWith(".json")).length;
    } catch {}
    return {
      hasBackup: Boolean(snap),
      latestSnapshotId: snap?.id || null,
      latestBackupAt: snap?.createdAt || null,
      latestReason: snap?.reason || null,
      latestIntegrityValid,
      sha256: snap?.integrity?.sha256 || null,
      stats: snap?.stats || null,
      storageLocations: {
        ...diskStorage,
        offsitePush: diskStorage.offsitePush || this.lastOffsiteOk,
        offsiteError: diskStorage.offsiteError || this.lastOffsiteError || undefined,
      },
      webhookConfigured: Boolean((process.env.SECONDARY_BACKUP_WEBHOOK_URL || "").trim()),
      lastOffsitePushAt: this.lastOffsitePushAt,
      autoBackupIntervalMinutes: 10,
      snapshotCountOnDisk,
    };
  }
}

export const vaultEngine = new VaultDisasterRecoveryEngine();
