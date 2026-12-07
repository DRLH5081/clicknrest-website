import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { getDb } from "./db";
import crypto from "node:crypto";
import { sessionSecret, verifyPassword, hashPassword, sha256, safeEqual, randomToken } from "./tokens";

const ADMIN_COOKIE = "fs_admin";
const GUEST_COOKIE = "fs_guest";
const secure = process.env.NODE_ENV === "production" && !process.env.SITE_URL?.startsWith("http://");

/** role "owner" = full access; "staff" = bookings, calendar and enquiries only (e.g. a VA). */
export type AdminUser = { id: number; email: string; name: string; must_change_password: number; role: "owner" | "staff" };

// ---------------------------------------------------------------- rate limiting

const attempts = new Map<string, { count: number; first: number }>();
/** Simple in-memory limiter: `max` attempts per `windowMs` per key. */
export function rateLimit(key: string, max = 8, windowMs = 15 * 60_000): boolean {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || now - a.first > windowMs) {
    attempts.set(key, { count: 1, first: now });
    return true;
  }
  a.count++;
  return a.count <= max;
}

// ---------------------------------------------------------------- admin sessions

/** Checks the password only; does not sign in. */
export function checkAdminPassword(email: string, password: string): (AdminUser & { password_hash: string }) | null {
  const row = getDb().prepare("SELECT * FROM admin_users WHERE email = ?").get(email.trim().toLowerCase()) as
    | (AdminUser & { password_hash: string })
    | undefined;
  // Always run a hash comparison so response time doesn't reveal valid emails.
  const ok = row ? verifyPassword(password, row.password_hash) : (verifyPassword(password, "scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "=="), false);
  return row && ok ? row : null;
}

export async function signInAdmin(email: string, password: string): Promise<AdminUser | null> {
  const row = checkAdminPassword(email, password);
  if (!row) return null;
  return startAdminSession(row);
}

export async function startAdminSession(row: AdminUser): Promise<AdminUser> {
  const hash = (getDb().prepare("SELECT password_hash FROM admin_users WHERE id = ?").get(row.id) as { password_hash: string } | undefined)?.password_hash ?? "";
  // pw ties the session to the current password: changing the password signs out every other device.
  const token = await new SignJWT({ sub: String(row.id), role: "owner", pw: pwStamp(hash) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(sessionSecret());
  (await cookies()).set(ADMIN_COOKIE, token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 7 * 86400 });
  return { id: row.id, email: row.email, name: row.name, must_change_password: row.must_change_password, role: row.role };
}

export async function signOutAdmin() {
  (await cookies()).delete(ADMIN_COOKIE);
}

export async function getAdmin(): Promise<AdminUser | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    if (payload.role !== "owner") return null;
    const row = getDb().prepare("SELECT id, email, name, must_change_password, role, password_hash FROM admin_users WHERE id = ?").get(Number(payload.sub)) as
      | (AdminUser & { password_hash: string })
      | undefined;
    if (!row || payload.pw !== pwStamp(row.password_hash)) return null;
    const { password_hash: _h, ...admin } = row;
    return admin;
  } catch {
    return null;
  }
}

/** Owner only. Call at the top of every owner-only admin page and server action (the default). */
export async function requireAdmin(): Promise<AdminUser> {
  const admin = await getAdmin();
  if (!admin) redirect("/admin/login");
  if (admin.role !== "owner") redirect("/admin/bookings");
  return admin;
}

/** Owner or staff (VA). Only for bookings, calendar and enquiries. */
export async function requireStaff(): Promise<AdminUser> {
  const admin = await getAdmin();
  if (!admin) redirect("/admin/login");
  return admin;
}

// ---------------------------------------------------------------- guest access

/**
 * Guests see their booking either through the private link in their
 * confirmation email (?token=...) or after looking it up with reference +
 * email, which sets this short-lived signed cookie.
 */
export async function grantGuestAccess(reference: string) {
  const jar = await cookies();
  let refs: string[] = [];
  const existing = jar.get(GUEST_COOKIE)?.value;
  if (existing) {
    try {
      const { payload } = await jwtVerify(existing, sessionSecret(), { algorithms: ["HS256"] });
      refs = Array.isArray(payload.refs) ? (payload.refs as string[]) : [];
    } catch {}
  }
  refs = Array.from(new Set([reference, ...refs])).slice(0, 10);
  const token = await new SignJWT({ refs }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("2d").sign(sessionSecret());
  jar.set(GUEST_COOKIE, token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 2 * 86400 });
}

export async function hasGuestAccess(reference: string): Promise<boolean> {
  const value = (await cookies()).get(GUEST_COOKIE)?.value;
  if (!value) return false;
  try {
    const { payload } = await jwtVerify(value, sessionSecret(), { algorithms: ["HS256"] });
    return Array.isArray(payload.refs) && (payload.refs as string[]).includes(reference);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- password reset

/** Ties a reset link to the current password, so it stops working once the password changes. */
const pwStamp = (hash: string) => sha256("reset:" + hash).slice(0, 16);

export async function createPasswordResetToken(email: string, ttl = "30m"): Promise<{ email: string; token: string } | null> {
  const row = getDb().prepare("SELECT id, email, password_hash FROM admin_users WHERE email = ?").get(email.trim().toLowerCase()) as
    | { id: number; email: string; password_hash: string }
    | undefined;
  if (!row) return null;
  const token = await new SignJWT({ sub: String(row.id), purpose: "reset", pw: pwStamp(row.password_hash) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(sessionSecret());
  return { email: row.email, token };
}

/** Returns the admin id the reset token belongs to, or null if invalid, expired or already used. */
export async function checkPasswordResetToken(token: string): Promise<number | null> {
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    if (payload.purpose !== "reset") return null;
    const row = getDb().prepare("SELECT password_hash FROM admin_users WHERE id = ?").get(Number(payload.sub)) as { password_hash: string } | undefined;
    if (!row || payload.pw !== pwStamp(row.password_hash)) return null;
    return Number(payload.sub);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- two-step sign-in (code by email)

const TWO_STEP_COOKIE = "cnr_2fa";
const TRUST_COOKIE = "cnr_trust";

/** The email code step is on whenever real email is set up (otherwise the code could never arrive). */
export function twoStepEnabled(): boolean {
  // Emergency switch: set ADMIN_TWO_STEP=off in Render if email ever stops working and you can't get a code.
  return !!process.env.SMTP_HOST && process.env.ADMIN_TWO_STEP !== "off";
}

const codeHash = (code: string, sub: string) => sha256(`2fa:${sub}:${code}`);

/** Starts the code step after a correct password. Returns the 6-digit code to email. */
export async function beginTwoStep(row: AdminUser & { password_hash: string }): Promise<string> {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const token = await new SignJWT({ sub: String(row.id), purpose: "2fa", c: codeHash(code, String(row.id)), pw: pwStamp(row.password_hash), jti: randomToken(9) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(sessionSecret());
  (await cookies()).set(TWO_STEP_COOKIE, token, { httpOnly: true, sameSite: "lax", secure, path: "/admin", maxAge: 10 * 60 });
  return code;
}

/** Whether a code step is in progress in this browser (and its id, for rate limiting). */
export async function pendingTwoStep(): Promise<{ sub: string; jti: string } | null> {
  const token = (await cookies()).get(TWO_STEP_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    if (payload.purpose !== "2fa") return null;
    return { sub: String(payload.sub), jti: String(payload.jti) };
  } catch {
    return null;
  }
}

/** Checks the emailed code; on success signs in (and optionally remembers this browser for 30 days). */
export async function completeTwoStep(code: string, remember: boolean): Promise<AdminUser | null> {
  const jar = await cookies();
  const token = jar.get(TWO_STEP_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    if (payload.purpose !== "2fa") return null;
    const sub = String(payload.sub);
    if (!safeEqual(String(payload.c), codeHash(code.replace(/\D/g, ""), sub))) return null;
    const row = getDb().prepare("SELECT id, email, name, must_change_password, role, password_hash FROM admin_users WHERE id = ?").get(Number(sub)) as
      | (AdminUser & { password_hash: string })
      | undefined;
    if (!row || payload.pw !== pwStamp(row.password_hash)) return null;
    jar.delete({ name: TWO_STEP_COOKIE, path: "/admin" });
    if (remember) {
      const trust = await new SignJWT({ sub, purpose: "trust", pw: pwStamp(row.password_hash) })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("30d")
        .sign(sessionSecret());
      jar.set(TRUST_COOKIE, trust, { httpOnly: true, sameSite: "lax", secure, path: "/admin", maxAge: 30 * 86400 });
    }
    return startAdminSession(row);
  } catch {
    return null;
  }
}

/** A browser that passed the code step in the last 30 days (and the password hasn't changed since). */
export async function isTrustedBrowser(row: AdminUser & { password_hash: string }): Promise<boolean> {
  const token = (await cookies()).get(TRUST_COOKIE)?.value;
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    return payload.purpose === "trust" && payload.sub === String(row.id) && payload.pw === pwStamp(row.password_hash);
  } catch {
    return false;
  }
}

export function setAdminPassword(id: number, password: string) {
  getDb().prepare("UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE id = ?").run(hashPassword(password), id);
}
