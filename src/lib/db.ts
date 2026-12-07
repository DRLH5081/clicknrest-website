import Database from "better-sqlite3";
import { LAUNCH_CONTENT_VERSION, HOUSE_RULES, BALCONY_RULES, LEGAL_PAGES, CANCELLATION_FAQ, CANCELLATION, PHOTO_SWAPS, HOME_COPY, ABOUT_PAGE, FAQ_UPDATES, LOCKBOX_SLUGS, CHECK_IN_FORM_TEXT, checkInInfoFor, CHECK_IN_FAQ, DAMAGE_CARD_TEXT, RETENTION_TEXT, PAYMENT_FAQ_OLD, PAYMENT_FAQ_NEW, DAMAGE_FAQS } from "../content/launch";
import { AIRBNB_REVIEWS, AIRBNB_SUMMARY } from "../content/airbnb-reviews";
import fs from "node:fs";
import path from "node:path";

/**
 * SQLite database (single file, persistent on disk).
 *
 * Every booked or blocked night is a row in `booking_nights` with a UNIQUE
 * (property_id, night) constraint, so two reservations can never hold the
 * same night — even if two guests press "Book" at the same moment.
 */

export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || path.join(process.cwd(), "data"));
const DB_PATH = process.env.DATABASE_PATH ? path.resolve(/*turbopackIgnore: true*/ process.env.DATABASE_PATH) : path.join(DATA_DIR, "faron.db");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  featured INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  property_type TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  town TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  latitude REAL,
  longitude REAL,
  area_info TEXT NOT NULL DEFAULT '',
  bedrooms INTEGER NOT NULL DEFAULT 1,
  beds INTEGER NOT NULL DEFAULT 1,
  bathrooms REAL NOT NULL DEFAULT 1,
  max_guests INTEGER NOT NULL DEFAULT 2,
  amenities TEXT NOT NULL DEFAULT '[]',
  base_rate INTEGER NOT NULL DEFAULT 10000,
  weekend_rate INTEGER,
  cleaning_fee INTEGER NOT NULL DEFAULT 0,
  min_nights INTEGER NOT NULL DEFAULT 1,
  max_nights INTEGER NOT NULL DEFAULT 28,
  check_in_time TEXT NOT NULL DEFAULT '15:00',
  check_out_time TEXT NOT NULL DEFAULT '10:00',
  check_in_info TEXT NOT NULL DEFAULT '',
  house_rules TEXT NOT NULL DEFAULT '',
  meta_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS property_images (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  media_key TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_images_property ON property_images(property_id, sort_order);

CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  nightly_rate INTEGER NOT NULL,
  min_nights INTEGER
);
CREATE INDEX IF NOT EXISTS idx_seasons_property ON seasons(property_id, start_date);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  access_token_hash TEXT NOT NULL,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  nights INTEGER NOT NULL,
  adults INTEGER NOT NULL DEFAULT 1,
  children INTEGER NOT NULL DEFAULT 0,
  guest_name TEXT NOT NULL,
  guest_email TEXT NOT NULL,
  guest_phone TEXT NOT NULL DEFAULT '',
  guest_message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','cancelled','expired')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','paid','partially_refunded','refunded','failed','paid_offline')),
  payment_mode TEXT NOT NULL DEFAULT 'demo' CHECK (payment_mode IN ('demo','stripe','manual')),
  source TEXT NOT NULL DEFAULT 'website',
  currency TEXT NOT NULL,
  accommodation_total INTEGER NOT NULL,
  cleaning_fee INTEGER NOT NULL,
  tax_total INTEGER NOT NULL,
  tax_mode TEXT NOT NULL DEFAULT 'included',
  total INTEGER NOT NULL,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  amount_refunded INTEGER NOT NULL DEFAULT 0,
  price_breakdown TEXT NOT NULL DEFAULT '{}',
  hold_expires_at TEXT,
  stripe_session_id TEXT,
  stripe_payment_intent TEXT,
  cancellation_requested_at TEXT,
  cancellation_reason TEXT NOT NULL DEFAULT '',
  cancelled_at TEXT,
  admin_notes TEXT NOT NULL DEFAULT '',
  needs_attention TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_property_dates ON bookings(property_id, check_in, check_out);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status, hold_expires_at);

CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS booking_nights (
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  night TEXT NOT NULL,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
  block_id INTEGER REFERENCES blocks(id) ON DELETE CASCADE,
  PRIMARY KEY (property_id, night)
);
CREATE INDEX IF NOT EXISTS idx_nights_booking ON booking_nights(booking_id);
CREATE INDEX IF NOT EXISTS idx_nights_block ON booking_nights(block_id);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('charge','refund')),
  amount INTEGER NOT NULL,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'succeeded',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS damage_charges (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'succeeded',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS booking_events (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  sort_order INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY,
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  guest_name TEXT NOT NULL,
  stay_month TEXT NOT NULL DEFAULT '',
  rating INTEGER,
  body TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'Airbnb',
  featured INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pages (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  meta_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  is_draft_content INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  dates TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS email_outbox (
  id INTEGER PRIMARY KEY,
  to_address TEXT NOT NULL,
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL,
  html_body TEXT NOT NULL,
  transport TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT NOT NULL DEFAULT '',
  booking_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS smoobu_nights (
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  night TEXT NOT NULL,
  price INTEGER,
  min_stay INTEGER,
  available INTEGER NOT NULL DEFAULT 1,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (property_id, night)
);

CREATE TABLE IF NOT EXISTS media (
  key TEXT PRIMARY KEY,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

type GlobalWithDb = typeof globalThis & { __faronDb?: Database.Database };

/** Adds columns introduced after the first release, so existing databases keep working. */
function migrate(db: Database.Database) {
  const has = (table: string, column: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
  if (!has("bookings", "payment_method")) db.exec("ALTER TABLE bookings ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'card'");
  if (!has("properties", "smoobu_apartment_id")) db.exec("ALTER TABLE properties ADD COLUMN smoobu_apartment_id INTEGER");
  if (!has("admin_users", "role")) db.exec("ALTER TABLE admin_users ADD COLUMN role TEXT NOT NULL DEFAULT 'owner'");
  if (!has("bookings", "smoobu_reservation_id")) db.exec("ALTER TABLE bookings ADD COLUMN smoobu_reservation_id INTEGER");
  applyLaunchContent(db);
}

/** One-off: brings an existing database up to the owner-approved house rules, cancellation rules and legal pages. */
function applyLaunchContent(db: Database.Database) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'launch_content_version'").get() as { value: string } | undefined;
  const v = Number(row?.value ?? 0);
  if (v >= LAUNCH_CONTENT_VERSION) return;
  db.transaction(() => {
    if (v < 3) {
      db.prepare("UPDATE properties SET house_rules = ?, updated_at = datetime('now')").run(HOUSE_RULES);
      db.prepare("UPDATE properties SET house_rules = ? WHERE slug = 'wembley-stadium-view-apartment'").run(`${HOUSE_RULES}\n${BALCONY_RULES}`);
      const upsertPage = db.prepare(
        `INSERT INTO pages (slug, title, body, meta_title, meta_description, is_draft_content, updated_at) VALUES (?, ?, ?, ?, ?, 0, datetime('now'))
       ON CONFLICT(slug) DO UPDATE SET title = excluded.title, body = excluded.body, meta_title = excluded.meta_title, meta_description = excluded.meta_description, is_draft_content = 0, updated_at = excluded.updated_at`,
      );
      for (const p of LEGAL_PAGES) upsertPage.run(p.slug, p.title, p.body, p.meta_title, p.meta_description);
      const booking = db.prepare("SELECT value FROM settings WHERE key = 'booking'").get() as { value: string } | undefined;
      if (booking) {
        let cur = {};
        try {
          cur = JSON.parse(booking.value);
        } catch {}
        db.prepare("UPDATE settings SET value = ? WHERE key = 'booking'").run(JSON.stringify({ ...cur, ...CANCELLATION }));
      }
      db.prepare("UPDATE faqs SET answer = ? WHERE question = 'What is your cancellation policy?'").run(CANCELLATION_FAQ);
    }
    const readHome = () => {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'home'").get() as { value: string } | undefined;
      if (!row) return null;
      try {
        return JSON.parse(row.value);
      } catch {
        return null;
      }
    };
    const saveHome = (h: unknown) => db.prepare("UPDATE settings SET value = ? WHERE key = 'home'").run(JSON.stringify(h));
    if (v < 4) {
      const h = readHome();
      if (h) {
        const swap = (k: unknown) => (typeof k === "string" && PHOTO_SWAPS[k]) || k;
        h.heroImage = swap(h.heroImage);
        h.introImage = swap(h.introImage);
        if (Array.isArray(h.experiences)) h.experiences = h.experiences.map((x: { image?: string }) => ({ ...x, image: swap(x.image) }));
        for (const f of ["heroIntro", "ctaBody"]) if (typeof h[f] === "string") h[f] = h[f].replace("Ten self-catering", "Nine self-catering").replace("all ten apartments", "all nine apartments");
        saveHome(h);
      }
    }
    if (v < 5) {
      // Replace only text that is still placeholder wording, so the owner's own edits are kept.
      const isPlaceholder = (t: unknown) => typeof t === "string" && /placeholder/i.test(t);
      const h = readHome();
      if (h) {
        if (isPlaceholder(h.heroIntro)) h.heroIntro = HOME_COPY.heroIntro;
        if (isPlaceholder(h.introBody)) h.introBody = HOME_COPY.introBody;
        if (isPlaceholder(h.experiencesIntro)) h.experiencesIntro = HOME_COPY.experiencesIntro;
        if (Array.isArray(h.experiences))
          h.experiences = h.experiences.map((x: { body?: string }, i: number) => (isPlaceholder(x.body) && HOME_COPY.experienceBodies[i] ? { ...x, body: HOME_COPY.experienceBodies[i] } : x));
        saveHome(h);
      }
      const about = db.prepare("SELECT body, meta_description FROM pages WHERE slug = 'about'").get() as { body: string; meta_description: string } | undefined;
      if (about && isPlaceholder(about.body)) db.prepare("UPDATE pages SET body = ?, is_draft_content = 0, updated_at = datetime('now') WHERE slug = 'about'").run(ABOUT_PAGE.body);
      if (about && isPlaceholder(about.meta_description)) db.prepare("UPDATE pages SET meta_description = ? WHERE slug = 'about'").run(ABOUT_PAGE.meta_description);
      const faq = db.prepare("SELECT id, answer FROM faqs WHERE question = ?");
      for (const u of FAQ_UPDATES) {
        const f = faq.get(u.match) as { id: number; answer: string } | undefined;
        // Only the seeded answers: the payment one mentions Pay by Bank, the pets one a filter no apartment uses.
        if (f && (isPlaceholder(f.answer) || /Pay by Bank|Dogs welcome/.test(f.answer))) db.prepare("UPDATE faqs SET question = ?, answer = ? WHERE id = ?").run(u.q, u.a, f.id);
      }
    }
    if (v < 6) {
      // New public phone number (owner, 2026-11-27); only replaces the old temporary number.
      const row = db.prepare("SELECT value FROM settings WHERE key = 'site'").get() as { value: string } | undefined;
      if (row) {
        try {
          const site = JSON.parse(row.value);
          if (typeof site.contactPhone === "string" && site.contactPhone.replace(/\s/g, "") === "07485531484") {
            site.contactPhone = "07385 772508";
            db.prepare("UPDATE settings SET value = ? WHERE key = 'site'").run(JSON.stringify(site));
          }
        } catch {}
      }
    }
    if (v < 7) {
      // Check-in arrangements by building: lockbox in Cockfosters and Hounslow, concierge in Wembley and Harrow (client, 2026-11-28).
      const props = db.prepare("SELECT id, slug, amenities, check_in_info FROM properties").all() as { id: number; slug: string; amenities: string; check_in_info: string }[];
      for (const p of props) {
        let am: string[] = [];
        try {
          am = JSON.parse(p.amenities);
        } catch {}
        const lockbox = LOCKBOX_SLUGS.includes(p.slug);
        am = am.filter((a) => a !== "self_check_in" && a !== "concierge");
        am.splice(Math.min(4, am.length), 0, lockbox ? "self_check_in" : "concierge");
        // Keep any check-in text the owner wrote; replace only the shared form text the site was seeded with.
        const info = p.check_in_info.trim() === CHECK_IN_FORM_TEXT || p.check_in_info.trim() === "" ? checkInInfoFor(p.slug) : p.check_in_info;
        db.prepare("UPDATE properties SET amenities = ?, check_in_info = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(am), info, p.id);
      }
      db.prepare("UPDATE faqs SET answer = ? WHERE question = 'What time are check-in and check-out?' AND answer LIKE 'Check-in is from 3pm (15:00) and check-out is by 10am (10:00) at all our homes%'").run(CHECK_IN_FAQ);
      const h = readHome();
      if (h) {
        if (typeof h.heroIntro === "string") h.heroIntro = h.heroIntro.replace("with fast Wi-Fi, self check-in and no booking fees", "with fast Wi-Fi, easy check-in from 3pm and no booking fees");
        if (typeof h.introBody === "string") h.introBody = h.introBody.replace("fresh linen and towels, and self check-in from 3pm.", "fresh linen and towels, and check-in from 3pm.");
        saveHome(h);
      }
      const about = db.prepare("SELECT body FROM pages WHERE slug = 'about'").get() as { body: string } | undefined;
      if (about) {
        const body = about.body
          .replace("with a fully equipped kitchen, fast Wi-Fi and self check-in, so you can settle in from 3pm without waiting around for keys.", "with a fully equipped kitchen, fast Wi-Fi and check-in from 3pm.")
          .replace(
            "- A quick online check-in before your stay, then self check-in on the day.",
            "- A quick online check-in before your stay, then collect your keys from a lockbox or the building's concierge.\n- Earlier check-in or later check-out can often be arranged for £15 per hour. Just message us.",
          );
        if (body !== about.body) db.prepare("UPDATE pages SET body = ?, updated_at = datetime('now') WHERE slug = 'about'").run(body);
      }
    }
    if (v < 8) {
      // Not VAT registered (Hannah, 2026-11-28): prices must not claim to include VAT.
      const row = db.prepare("SELECT value FROM settings WHERE key = 'tax'").get() as { value: string } | undefined;
      if (row) {
        try {
          db.prepare("UPDATE settings SET value = ? WHERE key = 'tax'").run(JSON.stringify({ ...JSON.parse(row.value), mode: "none" }));
        } catch {}
      }
    }
    if (v < 9) {
      // Real Airbnb reviews (copied word for word on 2026-11-28) and the verified Superhost badge, at Hannah's request.
      const hasReviews = (db.prepare("SELECT COUNT(*) AS n FROM reviews").get() as { n: number }).n > 0;
      const findProp = db.prepare("SELECT id FROM properties WHERE slug = ?");
      if (!hasReviews) {
        const ins = db.prepare("INSERT INTO reviews (property_id, guest_name, stay_month, rating, body, source, featured, published) VALUES (?, ?, ?, ?, ?, 'Airbnb', ?, 1)");
        for (const r of AIRBNB_REVIEWS) {
          const prop = findProp.get(r.slug) as { id: number } | undefined;
          if (prop) ins.run(prop.id, r.guest, r.month, r.rating, r.body, r.featured ? 1 : 0);
        }
      }
      const row = db.prepare("SELECT value FROM settings WHERE key = 'reviews'").get() as { value: string } | undefined;
      let cur: Record<string, unknown> = {};
      try { cur = row ? JSON.parse(row.value) : {}; } catch {}
      db.prepare("INSERT INTO settings (key, value) VALUES ('reviews', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ title: "What our guests say", ...cur, superhost: true, summary: (cur.summary as string) || AIRBNB_SUMMARY }));
    }
    if (v < 10) {
      for (const [slug, t] of Object.entries(DAMAGE_CARD_TEXT)) {
        const page = db.prepare("SELECT body FROM pages WHERE slug = ?").get(slug) as { body: string } | undefined;
        if (page && page.body.includes(t.from) && !page.body.includes(t.to)) db.prepare("UPDATE pages SET body = ?, updated_at = datetime('now') WHERE slug = ?").run(page.body.replace(t.from, t.to), slug);
      }
    }
    if (v < 11) {
      const page = db.prepare("SELECT body FROM pages WHERE slug = 'privacy'").get() as { body: string } | undefined;
      if (page && page.body.includes(RETENTION_TEXT.from)) db.prepare("UPDATE pages SET body = ?, updated_at = datetime('now') WHERE slug = 'privacy'").run(page.body.replace(RETENTION_TEXT.from, RETENTION_TEXT.to));
    }
    if (v < 12) {
      // Hours changed to 9am to 5pm (Hannah, 2026-12-07). Swap the wording wherever it still appears.
      const swap = (t: string) => t.replace(/9am to 9pm/g, "9am to 5pm").replace(/9am–9pm/g, "9am–5pm").replace(/9am-9pm/g, "9am-5pm");
      for (const key of ["site", "home"]) {
        const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
        if (row && swap(row.value) !== row.value) db.prepare("UPDATE settings SET value = ? WHERE key = ?").run(swap(row.value), key);
      }
      for (const p of db.prepare("SELECT slug, body FROM pages").all() as { slug: string; body: string }[]) {
        if (swap(p.body) !== p.body) db.prepare("UPDATE pages SET body = ?, updated_at = datetime('now') WHERE slug = ?").run(swap(p.body), p.slug);
      }
      for (const f of db.prepare("SELECT id, answer FROM faqs").all() as { id: number; answer: string }[]) {
        if (swap(f.answer) !== f.answer) db.prepare("UPDATE faqs SET answer = ? WHERE id = ?").run(swap(f.answer), f.id);
      }
    }
    if (v < 13) {
      // Contact email is inquiries@clicknrest.com (Hannah, 2026-12-07). Dashboard sign-in emails are not changed.
      const swap = (t: string) => t.replace(/inquiries@clicknrest\.co\.uk/gi, "inquiries@clicknrest.com");
      for (const key of ["site", "home"]) {
        const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
        if (row && swap(row.value) !== row.value) db.prepare("UPDATE settings SET value = ? WHERE key = ?").run(swap(row.value), key);
      }
      for (const p of db.prepare("SELECT slug, body FROM pages").all() as { slug: string; body: string }[]) {
        if (swap(p.body) !== p.body) db.prepare("UPDATE pages SET body = ?, updated_at = datetime('now') WHERE slug = ?").run(swap(p.body), p.slug);
      }
      for (const f of db.prepare("SELECT id, answer FROM faqs").all() as { id: number; answer: string }[]) {
        if (swap(f.answer) !== f.answer) db.prepare("UPDATE faqs SET answer = ? WHERE id = ?").run(swap(f.answer), f.id);
      }
    }
    if (v < 14) {
      const pay = db.prepare("SELECT id, answer, category, sort_order FROM faqs WHERE question = 'Which payment methods do you accept?'").get() as { id: number; answer: string; category: string; sort_order: number } | undefined;
      if (pay && pay.answer === PAYMENT_FAQ_OLD) db.prepare("UPDATE faqs SET answer = ? WHERE id = ?").run(PAYMENT_FAQ_NEW, pay.id);
      const cat = pay?.category ?? "Booking & payment";
      const base = pay?.sort_order ?? 100;
      db.prepare("UPDATE faqs SET sort_order = sort_order + ? WHERE category = ? AND sort_order > ?").run(DAMAGE_FAQS.length, cat, base);
      DAMAGE_FAQS.forEach((f, i) => {
        if (!db.prepare("SELECT 1 FROM faqs WHERE question = ?").get(f.q)) db.prepare("INSERT INTO faqs (question, answer, category, sort_order, published) VALUES (?, ?, ?, ?, 1)").run(f.q, f.a, cat, base + i + 1);
      });
    }
    if (v < 15) {
      // Security (Hannah, 2026-12-07): someone saw the private site. Cancel the old preview link so every preview visitor is locked out.
      db.prepare("DELETE FROM settings WHERE key = 'site_preview_token'").run();
    }
    if (v < 16) {
      // Privacy (Hannah, 2026-12-07): the old number must appear nowhere. Matches it with or without spaces, dashes or +44.
      const OLD = /(?:\+44\s?\(?0?\)?|0)\s?7485[\s-]?531[\s-]?484/g;
      const NEW = "07385 772508";
      const fix = (t: string, to = NEW) => t.replace(OLD, to);
      for (const r of db.prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[]) {
        if (fix(r.value) !== r.value) db.prepare("UPDATE settings SET value = ? WHERE key = ?").run(fix(r.value), r.key);
      }
      const scrub = (table: string, idCol: string, cols: string[], to = NEW) => {
        for (const r of db.prepare(`SELECT ${idCol} AS id, ${cols.join(", ")} FROM ${table}`).all() as Record<string, unknown>[]) {
          for (const c of cols) {
            const val = r[c];
            if (typeof val === "string" && fix(val, to) !== val) db.prepare(`UPDATE ${table} SET ${c} = ? WHERE ${idCol} = ?`).run(fix(val, to), r.id);
          }
        }
      };
      scrub("pages", "slug", ["title", "body", "meta_title", "meta_description"]);
      scrub("faqs", "id", ["question", "answer"]);
      scrub("properties", "id", ["summary", "description", "area_info", "check_in_info", "house_rules", "meta_title", "meta_description"]);
      scrub("reviews", "id", ["body"]);
      // Old copies of sent emails (shown in the dashboard's email log): blank the number rather than rewrite history.
      scrub("email_outbox", "id", ["subject", "text_body", "html_body"], "[number removed]");
    }
    db.prepare("INSERT INTO settings (key, value) VALUES ('launch_content_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(LAUNCH_CONTENT_VERSION));
  })();
}

function open(): Database.Database {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

export function getDb(): Database.Database {
  const g = globalThis as GlobalWithDb;
  if (!g.__faronDb) g.__faronDb = open();
  return g.__faronDb;
}

export function nowIso(): string {
  return new Date().toISOString();
}
