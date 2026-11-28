import Link from "next/link";
import { Icon } from "@/components/Icon";
import { monthLabel, type Review } from "@/lib/reviews";

export function Stars({ n }: { n: number }) {
  return (
    <span className="flex gap-0.5 text-gold-500" aria-label={`${n} out of 5 stars`}>
      {Array.from({ length: n }, (_, i) => (
        <Icon key={i} name="star" className="h-4 w-4 fill-current" />
      ))}
    </span>
  );
}

export function ReviewCard({ r, showProperty = true }: { r: Review; showProperty?: boolean }) {
  return (
    <figure className="card flex h-full flex-col p-6">
      {r.rating ? <Stars n={r.rating} /> : null}
      <blockquote className="mt-3 flex-1 whitespace-pre-line text-sm leading-relaxed text-ink-soft">&ldquo;{r.body}&rdquo;</blockquote>
      <figcaption className="mt-4 text-sm">
        <span className="font-semibold text-ink">{r.guest_name}</span>
        <span className="text-ink-muted">
          {r.stay_month ? ` · ${monthLabel(r.stay_month)}` : ""}
          {r.source ? ` · ${r.source} review` : ""}
        </span>
        {showProperty && r.property_name && r.property_slug && (
          <span className="mt-0.5 block">
            <Link href={`/stays/${r.property_slug}`} className="text-ink-muted underline-offset-2 hover:text-ink hover:underline">{r.property_name}</Link>
          </span>
        )}
      </figcaption>
    </figure>
  );
}
