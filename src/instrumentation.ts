/**
 * Runs once when the server starts.
 * - Deletes old personal data once a day (see lib/retention.ts).
 * - Keeps Smoobu prices, minimum stays and availability fresh by syncing every
 *   10 minutes (only when Smoobu keys are set).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const g = globalThis as typeof globalThis & { __smoobuTimer?: ReturnType<typeof setInterval>; __retentionTimer?: ReturnType<typeof setInterval> };

  if (!g.__retentionTimer) {
    const clean = async () => {
      try {
        const [{ getDb }, { runRetention }] = await Promise.all([import("./lib/db"), import("./lib/retention")]);
        const r = runRetention(getDb());
        if (r.bookings || r.enquiries || r.emails) console.log(`[retention] removed guest details from ${r.bookings} bookings, ${r.enquiries} enquiries, ${r.emails} email copies`);
      } catch (e) {
        console.error("[retention] failed", e);
      }
    };
    setTimeout(() => void clean(), 60_000);
    g.__retentionTimer = setInterval(() => void clean(), 24 * 3600_000);
  }

  if (!process.env.SMOOBU_API_KEY || !process.env.SMOOBU_API_SECRET) return;
  const { syncAll } = await import("./lib/smoobu");
  if (g.__smoobuTimer) return;
  const minutes = Math.max(2, Number(process.env.SMOOBU_SYNC_MINUTES || 10));
  setTimeout(() => void syncAll(), 5_000);
  g.__smoobuTimer = setInterval(() => void syncAll(), minutes * 60_000);
}
