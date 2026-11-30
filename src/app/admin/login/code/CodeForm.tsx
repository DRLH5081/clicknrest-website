"use client";

import Link from "next/link";
import { useActionState } from "react";
import { verifySignInCode } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";

export function CodeForm() {
  const [error, action] = useActionState(verifySignInCode, null);
  return (
    <form action={action} className="space-y-5">
      <div>
        <label htmlFor="code" className="label">Sign-in code</label>
        <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus className="input text-center text-2xl tracking-[0.4em]" />
      </div>
      <label className="flex items-center gap-2 text-sm text-ink-soft">
        <input type="checkbox" name="remember" defaultChecked className="accent-gold-600" /> Don&apos;t ask again on this device for 30 days
      </label>
      {error && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">{error}</p>}
      <SubmitButton className="btn-primary w-full" pendingLabel="Checking…">Sign in</SubmitButton>
      <p className="text-center text-sm"><Link href="/admin/login" className="text-ink-soft underline">Didn&apos;t get it? Sign in again</Link></p>
    </form>
  );
}
