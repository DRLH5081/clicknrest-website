import { requireAdmin } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { listAllProperties } from "@/lib/properties";
import { listReviews, monthLabel, type Review } from "@/lib/reviews";
import { PageHeader, Panel, Field, Flash } from "@/components/admin/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { saveReview, deleteReview, saveReviewSettings } from "../../actions";

export const metadata = { title: "Reviews" };
export const dynamic = "force-dynamic";

function ReviewForm({ r, props }: { r?: Review; props: { id: number; name: string }[] }) {
  return (
    <form action={saveReview} className="space-y-4">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="grid gap-4 md:grid-cols-4">
        <Field label="Guest first name" name="guest_name"><input name="guest_name" required defaultValue={r?.guest_name} className="input" /></Field>
        <Field label="Month of stay" name="stay_month"><input type="month" name="stay_month" defaultValue={r?.stay_month} className="input" /></Field>
        <Field label="Apartment" name="property_id">
          <select name="property_id" defaultValue={r?.property_id ?? ""} className="input">
            <option value="">General (no apartment)</option>
            {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Stars" name="rating">
          <select name="rating" defaultValue={r?.rating ?? 5} className="input">
            <option value="0">Not shown</option>
            {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Review (copy it word for word)" name="body"><textarea name="body" required rows={4} defaultValue={r?.body} className="input" /></Field>
      <div className="flex flex-wrap items-center gap-5 text-sm">
        <label className="flex items-center gap-2">Left on <input name="source" defaultValue={r?.source ?? "Airbnb"} className="input w-32" /></label>
        <label className="flex items-center gap-2"><input type="checkbox" name="published" defaultChecked={r ? !!r.published : true} className="accent-gold-600" /> Show on the website</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="featured" defaultChecked={!!r?.featured} className="accent-gold-600" /> Spotlight on the homepage</label>
        <SubmitButton>{r ? "Save" : "Add review"}</SubmitButton>
      </div>
    </form>
  );
}

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const settings = getSetting("reviews");
  const props = listAllProperties(false).map((p) => ({ id: p.id, name: p.name }));
  const reviews = listReviews();
  return (
    <>
      <PageHeader title="Reviews" description="Real reviews from your guests, shown on the homepage and on each apartment's page. Only add reviews guests actually wrote, word for word." />
      <Flash ok={sp.ok} error={sp.error} />
      <Panel title="Homepage section" description="Up to 3 spotlighted reviews appear on the homepage.">
        <form action={saveReviewSettings} className="flex flex-wrap items-end gap-5">
          <Field label="Section title" name="title"><input name="title" defaultValue={settings.title} className="input w-72" /></Field>
          <Field label="Rating line (update it now and then so it stays true)" name="summary"><input name="summary" defaultValue={settings.summary} placeholder="Rated 4.83 out of 5 from 200 guest reviews on Airbnb" className="input w-96 max-w-full" /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="superhost" defaultChecked={settings.superhost} className="accent-gold-600" /> Show &quot;Superhost on Airbnb&quot; (only while it&apos;s true)</label>
          <SubmitButton>Save</SubmitButton>
        </form>
      </Panel>
      <Panel className="mt-6" title="Add a review">
        <ReviewForm props={props} />
      </Panel>
      <div className="mt-6 space-y-4">
        {reviews.map((r) => (
          <Panel key={r.id} title={`${r.guest_name}${r.stay_month ? ` · ${monthLabel(r.stay_month)}` : ""}${r.property_name ? ` · ${r.property_name}` : ""}`} description={`${r.published ? "Shown" : "Hidden"}${r.featured ? " · Spotlighted on homepage" : ""}`}>
            <ReviewForm r={r} props={props} />
            <form action={deleteReview.bind(null, r.id)} className="mt-3">
              <SubmitButton className="btn-outline btn-sm" confirm="Delete this review?">Delete</SubmitButton>
            </form>
          </Panel>
        ))}
      </div>
    </>
  );
}
