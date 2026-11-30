import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdmin, pendingTwoStep } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { Logo } from "@/components/site/Header";
import { CodeForm } from "./CodeForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign-in code", robots: { index: false, follow: false } };

export default async function CodePage() {
  if (await getAdmin()) redirect("/admin");
  const pending = await pendingTwoStep();
  return (
    <main className="flex min-h-screen items-center justify-center bg-sand-100 px-4 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center"><Logo brand={getSetting("site").brandName} /></div>
        <div className="card p-8">
          <h1 className="font-display text-2xl">Check your email</h1>
          {pending ? (
            <>
              <p className="mb-6 mt-1 text-sm text-ink-muted">We&apos;ve emailed you a 6-digit code. It expires in 10 minutes.</p>
              <CodeForm />
            </>
          ) : (
            <p className="mt-2 text-sm text-ink-muted">This code has expired. <Link href="/admin/login" className="font-semibold text-ink underline">Sign in again</Link> to get a new one.</p>
          )}
        </div>
      </div>
    </main>
  );
}
