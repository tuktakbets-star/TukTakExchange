import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";

export interface SecurityEvent {
  id: string;
  timestamp: string;
  severity: "info" | "warning" | "critical";
  category: "rate_limit" | "ddos_shield" | "brute_force" | "injection_block" | "crash_detect" | "lockdown" | "backup" | "restore";
  ip: string;
  path: string;
  message: string;
}

export interface BlockedIpEntry {
  ip: string;
  reason: string;
  blockedAt: string;
  expiresAt: number | null; // null = manual permanent block
  hits: number;
}

interface RateBucket {
  timestamps: number[];
}

interface AuthFailureTracker {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

type AnomalyCallback = (reason: string) => void;

class SecurityShieldEngine {
  private globalBuckets = new Map<string, RateBucket>();
  private burstBuckets = new Map<string, RateBucket>();
  private routeBuckets = new Map<string, RateBucket>();
  private blockedIps = new Map<string, BlockedIpEntry>();
  private authFailures = new Map<string, AuthFailureTracker>();
  private events: SecurityEvent[] = [];

  private requestTimestamps: number[] = [];
  private rateLimitedTimestamps: number[] = [];
  private error5xxTimestamps: number[] = [];
  private totalRequestsServed = 0;
  private totalBlockedRequests = 0;

  private emergencyLockdown = false;
  private lockdownReason = "";
  private lockdownActivatedAt: string | null = null;
  private lastAnomalyTriggerAt = 0;
  private lastAnomalyReason: string | null = null;
  private anomalyCallback: AnomalyCallback | null = null;

  constructor() {
    // Periodically sweep expired buckets & temporary IP bans to guarantee bounded memory under heavy traffic
    const timer = setInterval(() => this.sweepExpired(), 60_000);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
  }

  public setAnomalyCallback(cb: AnomalyCallback) {
    this.anomalyCallback = cb;
  }

  public getClientIp(req: Request): string {
    const xff = req.headers["x-forwarded-for"];
    if (typeof xff === "string" && xff.trim()) {
      return xff.split(",")[0].trim();
    }
    const realIp = req.headers["x-real-ip"];
    if (typeof realIp === "string" && realIp.trim()) {
      return realIp.trim();
    }
    return req.ip || req.socket?.remoteAddress || "unknown";
  }

  public logEvent(
    severity: SecurityEvent["severity"],
    category: SecurityEvent["category"],
    ip: string,
    path: string,
    message: string
  ) {
    this.events.unshift({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      severity,
      category,
      ip,
      path,
      message,
    });
    if (this.events.length > 150) {
      this.events.length = 150;
    }
  }

  private sweepExpired() {
    const now = Date.now();
    const tenMinsAgo = now - 10 * 60 * 1000;
    for (const [k, bucket] of this.globalBuckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => t > now - 60_000);
      if (bucket.timestamps.length === 0) this.globalBuckets.delete(k);
    }
    for (const [k, bucket] of this.burstBuckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => t > now - 5_000);
      if (bucket.timestamps.length === 0) this.burstBuckets.delete(k);
    }
    for (const [k, bucket] of this.routeBuckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => t > tenMinsAgo);
      if (bucket.timestamps.length === 0) this.routeBuckets.delete(k);
    }
    for (const [ip, entry] of this.blockedIps.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.blockedIps.delete(ip);
      }
    }
    for (const [key, tracker] of this.authFailures.entries()) {
      if (tracker.lockedUntil < now && tracker.firstFailureAt < now - 30 * 60 * 1000) {
        this.authFailures.delete(key);
      }
    }
    this.requestTimestamps = this.requestTimestamps.filter((t) => t > now - 60_000);
    this.rateLimitedTimestamps = this.rateLimitedTimestamps.filter((t) => t > now - 60_000);
    this.error5xxTimestamps = this.error5xxTimestamps.filter((t) => t > now - 60_000);
  }

  private triggerAnomaly(reason: string, ip = "system", path = "/system") {
    const now = Date.now();
    this.lastAnomalyReason = reason;
    // 45s cooldown between automatic pre-crash emergency backups
    if (now - this.lastAnomalyTriggerAt < 45_000) return;
    this.lastAnomalyTriggerAt = now;
    this.logEvent("critical", "crash_detect", ip, path, `Anomaly detected: ${reason}`);
    if (this.anomalyCallback) {
      try {
        this.anomalyCallback(reason);
      } catch (e) {
        console.error("Anomaly callback failed:", e);
      }
    }
  }

  public record5xxError(path: string, ip: string) {
    const now = Date.now();
    this.error5xxTimestamps.push(now);
    this.error5xxTimestamps = this.error5xxTimestamps.filter((t) => t > now - 60_000);
    if (this.error5xxTimestamps.length >= 8) {
      this.triggerAnomaly(`High 5xx error spike (${this.error5xxTimestamps.length} errors/min)`, ip, path);
    }
  }

  public blockIp(ip: string, reason: string, durationMs: number | null = 5 * 60 * 1000) {
    const existing = this.blockedIps.get(ip);
    this.blockedIps.set(ip, {
      ip,
      reason,
      blockedAt: new Date().toISOString(),
      expiresAt: durationMs === null ? null : Date.now() + durationMs,
      hits: (existing?.hits || 0) + 1,
    });
    this.logEvent("critical", "ddos_shield", ip, "/api", `Blocked IP (${reason})`);
  }

  public unblockIp(ip: string): boolean {
    const deleted = this.blockedIps.delete(ip);
    if (deleted) {
      this.logEvent("info", "ddos_shield", ip, "/admin", `Admin unblocked IP ${ip}`);
    }
    return deleted;
  }

  public setEmergencyLockdown(enabled: boolean, reason = "Emergency Maintenance & Security Freeze", actor = "admin") {
    this.emergencyLockdown = enabled;
    this.lockdownReason = enabled ? reason : "";
    this.lockdownActivatedAt = enabled ? new Date().toISOString() : null;
    this.logEvent(
      enabled ? "critical" : "info",
      "lockdown",
      actor,
      "/api/admin/security/lockdown",
      enabled ? `Emergency Lockdown ENABLED: ${reason}` : "Emergency Lockdown DISABLED — Normal traffic resumed"
    );
  }

  public getLockdownState() {
    return {
      emergencyLockdown: this.emergencyLockdown,
      lockdownReason: this.lockdownReason,
      lockdownActivatedAt: this.lockdownActivatedAt,
    };
  }

  public isAuthLocked(key: string): { locked: boolean; retryAfterSec: number } {
    const entry = this.authFailures.get(key);
    if (!entry) return { locked: false, retryAfterSec: 0 };
    const now = Date.now();
    if (entry.lockedUntil > now) {
      return { locked: true, retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)) };
    }
    return { locked: false, retryAfterSec: 0 };
  }

  public recordAuthFailure(key: string, ip: string, path: string) {
    const now = Date.now();
    const cur = this.authFailures.get(key);
    if (!cur || now - cur.firstFailureAt > 15 * 60 * 1000) {
      this.authFailures.set(key, { failures: 1, firstFailureAt: now, lockedUntil: 0 });
      return;
    }
    cur.failures += 1;
    if (cur.failures >= 6) {
      cur.lockedUntil = now + 10 * 60 * 1000;
      this.logEvent("warning", "brute_force", ip, path, `Brute-force cooldown triggered for ${key} (${cur.failures} failed attempts)`);
    }
    this.authFailures.set(key, cur);
  }

  public clearAuthFailure(key: string) {
    this.authFailures.delete(key);
  }

  private hasDangerousKeysOrPayloads(value: unknown, depth = 0): string | null {
    if (depth > 8 || value === null || value === undefined) return null;
    if (typeof value === "string") {
      if (/<script\b[^>]*>[\s\S]*?<\/script>/i.test(value)) {
        return "Blocked unsafe script tag in payload";
      }
      if (/javascript:\s*/i.test(value) && value.length < 500) {
        return "Blocked unsafe javascript: URI in payload";
      }
      return null;
    }
    if (Array.isArray(value)) {
      for (let i = 0; i < Math.min(value.length, 200); i++) {
        const res = this.hasDangerousKeysOrPayloads(value[i], depth + 1);
        if (res) return res;
      }
      return null;
    }
    if (typeof value === "object") {
      for (const key of Object.keys(value as Record<string, unknown>)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") {
          return `Blocked prototype-pollution key: ${key}`;
        }
        const res = this.hasDangerousKeysOrPayloads((value as Record<string, unknown>)[key], depth + 1);
        if (res) return res;
      }
    }
    return null;
  }

  // Express middleware: Security headers + CORS allowlist
  public securityHeadersAndCors = (req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    const proto = (req.headers["x-forwarded-proto"] as string)?.split(",")[0]?.trim() || req.protocol;
    if (proto === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }

    const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
    if (origin) {
      const host = (req.headers["x-forwarded-host"] as string)?.split(",")[0]?.trim() || req.headers.host || "";
      const appUrl = process.env.APP_URL && process.env.APP_URL !== "MY_APP_URL" ? process.env.APP_URL : "";
      let allowed = false;
      try {
        const parsed = new URL(origin);
        if (
          (host && parsed.host === host) ||
          (appUrl && new URL(appUrl).origin === parsed.origin) ||
          parsed.hostname === "localhost" ||
          parsed.hostname === "127.0.0.1" ||
          parsed.hostname.endsWith(".run.app") ||
          parsed.hostname.endsWith(".vercel.app")
        ) {
          allowed = true;
        }
      } catch {}

      if (allowed) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With, X-Operator-Id, X-Operator-Username");
      }
    }

    if (req.method === "OPTIONS") {
      return res.status(204).end();
    }
    return next();
  };

  // Express middleware: DDoS burst shield, IP ban gate, payload sanitizer, & global API rate limiting
  public apiShieldMiddleware = (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith("/api")) {
      return next();
    }

    const now = Date.now();
    const ip = this.getClientIp(req);
    this.totalRequestsServed += 1;
    this.requestTimestamps.push(now);

    // 1. Check active IP block
    const blocked = this.blockedIps.get(ip);
    if (blocked) {
      if (blocked.expiresAt === null || blocked.expiresAt > now) {
        this.totalBlockedRequests += 1;
        const retrySec = blocked.expiresAt ? Math.max(1, Math.ceil((blocked.expiresAt - now) / 1000)) : 3600;
        res.setHeader("Retry-After", String(retrySec));
        return res.status(429).json({
          ok: false,
          success: false,
          error: "Too many suspicious requests from your IP. Access temporarily restricted for security.",
          retryAfterSec: retrySec,
        });
      }
      this.blockedIps.delete(ip);
    }

    // 2. Reject abusive query strings or malformed payloads
    if (req.originalUrl && req.originalUrl.length > 4096) {
      this.logEvent("warning", "injection_block", ip, req.path, "Blocked oversized URL query string");
      return res.status(414).json({ ok: false, success: false, error: "Request URL too long." });
    }
    if (req.body && typeof req.body === "object") {
      const danger = this.hasDangerousKeysOrPayloads(req.body);
      if (danger) {
        this.totalBlockedRequests += 1;
        this.logEvent("critical", "injection_block", ip, req.path, danger);
        return res.status(400).json({ ok: false, success: false, error: "Unsafe input rejected by security shield." });
      }
    }

    // 3. Emergency Lockdown Gate (allows health, system status, admin routes, and admin login)
    if (this.emergencyLockdown) {
      const allowedDuringLockdown =
        req.path === "/api/health" ||
        req.path === "/api/system/status" ||
        req.path === "/api/telegram-status" ||
        req.path === "/api/auth/login" ||
        req.path.startsWith("/api/admin");
      if (!allowedDuringLockdown) {
        return res.status(503).json({
          ok: false,
          success: false,
          maintenanceMode: true,
          error: this.lockdownReason || "সিস্টেম নিরাপত্তাজনিত রক্ষণাবেক্ষণের জন্য সাময়িকভাবে বন্ধ আছে।",
        });
      }
    }

    // 4. Burst DDoS detection (skip light cached read/health checks; watch API bursts > 65 reqs in 5s)
    const isExemptRead =
      req.path === "/api/health" ||
      req.path === "/api/system/status" ||
      req.path === "/api/public/rates";
    if (!isExemptRead && ip !== "unknown") {
      let burst = this.burstBuckets.get(ip);
      if (!burst) {
        burst = { timestamps: [] };
        this.burstBuckets.set(ip, burst);
      }
      burst.timestamps = burst.timestamps.filter((t) => t > now - 5_000);
      burst.timestamps.push(now);

      if (burst.timestamps.length > 65) {
        this.totalBlockedRequests += 1;
        this.blockIp(ip, `Burst flood detected (${burst.timestamps.length} reqs / 5s)`, 5 * 60 * 1000);
        this.triggerAnomaly(`DDoS burst flood from IP ${ip}`, ip, req.path);
        res.setHeader("Retry-After", "300");
        return res.status(429).json({
          ok: false,
          success: false,
          error: "Traffic burst limit exceeded. Temporary shield active.",
        });
      }

      // Global sliding-window limit: 180 API requests per 60 seconds per IP
      let globalB = this.globalBuckets.get(ip);
      if (!globalB) {
        globalB = { timestamps: [] };
        this.globalBuckets.set(ip, globalB);
      }
      globalB.timestamps = globalB.timestamps.filter((t) => t > now - 60_000);
      globalB.timestamps.push(now);

      const globalLimit = 180;
      res.setHeader("X-RateLimit-Limit", String(globalLimit));
      res.setHeader("X-RateLimit-Remaining", String(Math.max(0, globalLimit - globalB.timestamps.length)));

      if (globalB.timestamps.length > globalLimit) {
        this.totalBlockedRequests += 1;
        this.rateLimitedTimestamps.push(now);
        this.rateLimitedTimestamps = this.rateLimitedTimestamps.filter((t) => t > now - 60_000);
        this.logEvent("warning", "rate_limit", ip, req.path, `Global API rate limit exceeded (${globalB.timestamps.length}/min)`);
        if (this.rateLimitedTimestamps.length >= 25) {
          this.triggerAnomaly(`High rate-limit spike (${this.rateLimitedTimestamps.length} hits/min)`, ip, req.path);
        }
        res.setHeader("Retry-After", "60");
        return res.status(429).json({
          ok: false,
          success: false,
          error: "অনেক বেশি রিকোয়েস্ট পাঠানো হয়েছে। অনুগ্রহ করে ১ মিনিট পর আবার চেষ্টা করুন।",
        });
      }
    }

    // Monitor 5xx responses for pre-crash detection
    res.on("finish", () => {
      if (res.statusCode >= 500) {
        this.record5xxError(req.path, ip);
      }
    });

    return next();
  };

  // Factory for stricter route-specific rate limits (auth, registration, OTP, uploads)
  public createRouteLimiter(bucketName: string, maxRequests: number, windowMs: number, message?: string) {
    return (req: Request, res: Response, next: NextFunction) => {
      const now = Date.now();
      const ip = this.getClientIp(req);
      const key = `${bucketName}:${ip}`;
      let bucket = this.routeBuckets.get(key);
      if (!bucket) {
        bucket = { timestamps: [] };
        this.routeBuckets.set(key, bucket);
      }
      bucket.timestamps = bucket.timestamps.filter((t) => t > now - windowMs);
      bucket.timestamps.push(now);

      if (bucket.timestamps.length > maxRequests) {
        this.totalBlockedRequests += 1;
        this.rateLimitedTimestamps.push(now);
        const retryAfterSec = Math.max(1, Math.ceil(windowMs / 1000));
        this.logEvent("warning", "rate_limit", ip, req.path, `Route limit exceeded on ${bucketName} (${bucket.timestamps.length}/${maxRequests})`);
        res.setHeader("Retry-After", String(retryAfterSec));
        return res.status(429).json({
          ok: false,
          success: false,
          error: message || "অতিরিক্ত অনুরোধের কারণে সাময়িকভাবে সীমাবদ্ধ করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।",
        });
      }
      return next();
    };
  }

  public getTelemetry() {
    const now = Date.now();
    const reqsLastMin = this.requestTimestamps.filter((t) => t > now - 60_000).length;
    const rateLimitsLastMin = this.rateLimitedTimestamps.filter((t) => t > now - 60_000).length;
    const errors5xxLastMin = this.error5xxTimestamps.filter((t) => t > now - 60_000).length;
    const activeBlockedIps = Array.from(this.blockedIps.values()).filter(
      (b) => b.expiresAt === null || b.expiresAt > now
    );

    return {
      reqsLastMin,
      rateLimitsLastMin,
      errors5xxLastMin,
      totalRequestsServed: this.totalRequestsServed,
      totalBlockedRequests: this.totalBlockedRequests,
      activeBlockedIps,
      emergencyLockdown: this.emergencyLockdown,
      lockdownReason: this.lockdownReason,
      lockdownActivatedAt: this.lockdownActivatedAt,
      lastAnomalyReason: this.lastAnomalyReason,
      lastAnomalyAt: this.lastAnomalyTriggerAt ? new Date(this.lastAnomalyTriggerAt).toISOString() : null,
      recentEvents: this.events.slice(0, 60),
    };
  }
}

export const securityShield = new SecurityShieldEngine();
