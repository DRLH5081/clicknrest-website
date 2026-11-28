import { getDb } from "./db";

/** Real guest reviews, copied word for word from where they were left (usually Airbnb). Never invent or edit them. */
export type Review = {
  id: number;
  property_id: number | null;
  property_name: string | null;
  property_slug: string | null;
  guest_name: string;
  stay_month: string; // YYYY-MM
  rating: number | null;
  body: string;
  source: string;
  featured: number;
  published: number;
};

const SELECT = `SELECT r.*, p.name AS property_name, p.slug AS property_slug FROM reviews r LEFT JOIN properties p ON p.id = r.property_id`;

export function listReviews(): Review[] {
  return getDb().prepare(`${SELECT} ORDER BY r.stay_month DESC, r.id DESC`).all() as Review[];
}

export function featuredReviews(limit = 3): Review[] {
  return getDb().prepare(`${SELECT} WHERE r.published = 1 AND r.featured = 1 ORDER BY r.stay_month DESC, r.id DESC LIMIT ?`).all(limit) as Review[];
}

export function reviewsForProperty(propertyId: number): Review[] {
  return getDb().prepare(`${SELECT} WHERE r.published = 1 AND r.property_id = ? ORDER BY r.stay_month DESC, r.id DESC`).all(propertyId) as Review[];
}

export function monthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return "";
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}
