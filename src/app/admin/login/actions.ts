"use server";

import { redirect } from "next/navigation";
import { rateLimit, checkAdminPassword, startAdminSession, twoStepEnabled, beginTwoStep, completeTwoStep, pendingTwoStep, isTrustedBrowser, signOutAdmin, createPasswordResetToken, checkPasswordResetToken, setAdminPassword } from "@/lib/auth";
import { sendAdminPasswordReset, sendAdminSignInCode } from "@/lib/email";
import { siteUrl } from "@/lib/site-url";
import { clientIp } from "@/lib/client-ip";

export async function login(_prev: string | null, formData: FormData): Promise<string | null> {
  const ip = await clientIp();
  if (!rateLimit(`login:${ip}`, 8, 15 * 60_000)) return "Too many sign-in attempts. Please wait 15 minutes and try again.";
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const row = checkAdminPassword(email, password);
  if (!row) return "That email and password don't match.";
  if (twoStepEnabled() && !(await isTrustedBrowser(row))) {
    const code = await beginTwoStep(row);
    try {
      await sendAdminSignInCode(row.email, code);
    } catch {
      return "We couldn't send your sign-in code. Please try again in a few minutes.";
    }
    redirect("/admin/login/code");
  }
  const user = await startAdminSession(row);
  redirect(user.must_change_password ? "/admin/settings?tab=account&first=1" : "/admin");
}

export async function verifySignInCode(_prev: string | null, formData: FormData): Promise<string | null> {
  const ip = await clientIp();
  const pending = await pendingTwoStep();
  if (!pending) return "Your code has expired. Go back and sign in again.";
  if (!rateLimit(`code:${ip}`, 10, 15 * 60_000) || !rateLimit(`code-try:${pending.jti}`, 5, 10 * 60_000)) {
    return "Too many wrong codes. Go back and sign in again to get a new code.";
  }
  const user = await completeTwoStep(String(formData.get("code") ?? ""), formData.get("remember") === "on");
  if (!user) return "That code isn't right. Check the latest email and try again.";
  redirect(user.must_change_password ? "/admin/settings?tab=account&first=1" : "/admin");
}

export async function logout() {
  await signOutAdmin();
  redirect("/admin/login");
}

export async function requestPasswordReset(_prev: string | null, formData: FormData): Promise<string | null> {
  const ip = await clientIp();
  const done = "If that email belongs to the dashboard, a reset link is on its way. Check your inbox (and spam) in a few minutes.";
  if (!rateLimit(`reset:${ip}`, 5, 60 * 60_000)) return done;
  const email = String(formData.get("email") ?? "");
  const r = await createPasswordResetToken(email);
  if (r && rateLimit(`reset-email:${r.email}`, 3, 60 * 60_000)) {
    try {
      await sendAdminPasswordReset(r.email, `${siteUrl()}/admin/reset?token=${encodeURIComponent(r.token)}`);
    } catch {}
  }
  return done;
}

export async function resetPassword(_prev: string | null, formData: FormData): Promise<string | null> {
  const ip = await clientIp();
  if (!rateLimit(`reset-submit:${ip}`, 10, 15 * 60_000)) return "Too many attempts. Please wait 15 minutes and try again.";
  const id = await checkPasswordResetToken(String(formData.get("token") ?? ""));
  if (!id) return "This reset link has expired or has already been used. Please ask for a new one.";
  const next = String(formData.get("next") ?? "");
  if (next.length < 12) return "Choose a password of at least 12 characters.";
  if (next !== String(formData.get("confirm") ?? "")) return "The two passwords don't match.";
  setAdminPassword(id, next);
  redirect("/admin/login?reset=1");
}
