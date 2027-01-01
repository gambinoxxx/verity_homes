// Test-branch database access for e2e assertions. playwright.config.ts has already loaded
// .env.test (and refused to run if it points at the dev database).
// Plain SQL through Neon's driver: Playwright compiles tests as CommonJS, and the generated
// Prisma 7 client is ES-module only.
import { neon } from "@neondatabase/serverless";

function sql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set — run e2e through playwright.config.ts.");
  return neon(url);
}

export type EnquiryRow = {
  phone: string;
  email: string | null;
  interest: string;
  source: string;
  ipHash: string | null;
  emailSentAt: Date | null;
};

export async function findEnquiryByName(name: string): Promise<EnquiryRow | null> {
  const rows = (await sql()`
    SELECT phone, email, interest::text AS interest, source::text AS source,
           "ipHash", "emailSentAt"
    FROM "Enquiry" WHERE name = ${name} LIMIT 1`) as EnquiryRow[];
  return rows[0] ?? null;
}

export async function countEnquiriesByName(name: string): Promise<number> {
  const rows = (await sql()`SELECT count(*)::int AS n FROM "Enquiry" WHERE name = ${name}`) as {
    n: number;
  }[];
  return rows[0]?.n ?? 0;
}

export async function countSubscribers(email: string): Promise<number> {
  const rows =
    (await sql()`SELECT count(*)::int AS n FROM "Subscriber" WHERE email = ${email}`) as {
      n: number;
    }[];
  return rows[0]?.n ?? 0;
}

/**
 * Removes exactly the rows a test file created. (Desktop and mobile run in parallel workers,
 * so a blanket "delete all [E2E] rows" could remove a row another worker is about to check.)
 */
export async function cleanUpE2eRows(
  enquiryNames: string[],
  subscriberEmails: string[],
): Promise<void> {
  const db = sql();
  if (enquiryNames.length) await db`DELETE FROM "Enquiry" WHERE name = ANY(${enquiryNames})`;
  if (subscriberEmails.length)
    await db`DELETE FROM "Subscriber" WHERE email = ANY(${subscriberEmails})`;
}

export type SettingsRow = {
  phone: string | null;
  email: string | null;
  whatsapp: string | null;
  officeArea: string;
  officeAddress: string | null;
  showFullAddress: boolean;
  mapQuery: string;
  rcNumber: string;
  companyName: string;
};

export async function getSettingsRow(): Promise<SettingsRow> {
  const rows = (await sql()`
    SELECT phone, email, whatsapp, "officeArea", "officeAddress", "showFullAddress", "mapQuery",
           "rcNumber", "companyName"
    FROM "SiteSettings" WHERE id = 1`) as SettingsRow[];
  if (!rows[0]) throw new Error("SiteSettings row missing — run npm run db:test:reset");
  return rows[0];
}

export async function findEnquirySource(name: string): Promise<string | null> {
  const rows = (await sql()`SELECT source::text AS source FROM "Enquiry" WHERE name = ${name}`) as {
    source: string;
  }[];
  return rows[0]?.source ?? null;
}

/** Unit 21 step 4: the lead-source columns of an enquiry. */
export async function findEnquiryLead(name: string): Promise<Record<string, string | null> | null> {
  const rows = (await sql()`
    SELECT "utmSource", "utmMedium", "utmCampaign", "utmTerm", "utmContent", gclid, fbclid,
           "landingPage", referrer
    FROM "Enquiry" WHERE name = ${name}`) as Record<string, string | null>[];
  return rows[0] ?? null;
}

export type PlanRow = {
  id: string;
  name: string;
  slug: string | null;
  status: string;
  highlighted: boolean;
};

export async function getPlanRows(): Promise<PlanRow[]> {
  return (await sql()`
    SELECT id, name, slug, status::text AS status, highlighted
    FROM "InvestmentPlan" ORDER BY "sortOrder", "createdAt"`) as PlanRow[];
}

export type InvestEnquiryRow = { source: string; planId: string | null; amountKobo: string | null };

export async function findInvestEnquiry(name: string): Promise<InvestEnquiryRow | null> {
  const rows = (await sql()`
    SELECT source::text AS source, "planId", "amountKobo"::text AS "amountKobo"
    FROM "Enquiry" WHERE name = ${name} LIMIT 1`) as InvestEnquiryRow[];
  return rows[0] ?? null;
}

export type PartnerRow = { name: string; status: string; consentConfirmed: boolean };

export async function getPartnerRows(): Promise<PartnerRow[]> {
  return (await sql()`
    SELECT name, status::text AS status, "consentConfirmed"
    FROM "Partner" ORDER BY "sortOrder", name`) as PartnerRow[];
}

export async function countPublishedPosts(): Promise<number> {
  const rows = (await sql()`
    SELECT count(*)::int AS n FROM "Post" WHERE status = 'PUBLISHED'`) as { n: number }[];
  return rows[0]?.n ?? 0;
}

// ---- Admin dashboard (Unit 13) ----

export type DashboardCounts = {
  newEnquiries: number;
  published: number;
  featured: number;
  drafts: number;
  plans: number;
};

export async function dashboardCounts(): Promise<DashboardCounts> {
  const rows = (await sql()`
    SELECT
      (SELECT count(*)::int FROM "Enquiry" WHERE status = 'NEW') AS "newEnquiries",
      (SELECT count(*)::int FROM "Property" WHERE status = 'PUBLISHED') AS published,
      (SELECT count(*)::int FROM "Property" WHERE status = 'PUBLISHED' AND featured) AS featured,
      (SELECT count(*)::int FROM "Property" WHERE status = 'DRAFT') AS drafts,
      (SELECT count(*)::int FROM "InvestmentPlan" WHERE status = 'PUBLISHED') AS plans`) as DashboardCounts[];
  return rows[0]!;
}

/** Ids of the newest enquiries, in dashboard order (createdAt desc, id desc). */
export async function latestEnquiryIds(limit = 5): Promise<string[]> {
  const rows = (await sql()`
    SELECT id FROM "Enquiry" ORDER BY "createdAt" DESC, id DESC LIMIT ${limit}`) as {
    id: string;
  }[];
  return rows.map((r) => r.id);
}

export type SetupFacts = {
  whatsappSet: boolean;
  emailSet: boolean;
  realPublished: number;
  privacyReviewed: boolean;
};

export async function setupFacts(): Promise<SetupFacts> {
  const rows = (await sql()`
    SELECT
      coalesce((SELECT btrim(whatsapp) <> '' FROM "SiteSettings" WHERE id = 1), false) AS "whatsappSet",
      coalesce((SELECT btrim(email) <> '' FROM "SiteSettings" WHERE id = 1), false) AS "emailSet",
      coalesce((SELECT "privacyReviewedAt" IS NOT NULL FROM "SiteSettings" WHERE id = 1), false)
        AS "privacyReviewed",
      (SELECT count(*)::int FROM "Property"
        WHERE status = 'PUBLISHED' AND title NOT LIKE '[SAMPLE]%') AS "realPublished"`) as SetupFacts[];
  return rows[0]!;
}

// ---- Admin properties (Unit 14) ----

/** Removes properties this test created (by exact title) and any redirects to/from their slugs. */
export async function cleanUpE2eProperties(titles: string[]): Promise<void> {
  if (!titles.length) return;
  const db = sql();
  const rows = (await db`SELECT slug FROM "Property" WHERE title = ANY(${titles})`) as {
    slug: string;
  }[];
  const slugs = rows.map((r) => r.slug);
  await db`DELETE FROM "Property" WHERE title = ANY(${titles})`;
  if (slugs.length)
    await db`DELETE FROM "SlugRedirect" WHERE entity = 'PROPERTY'
             AND ("toSlug" = ANY(${slugs}) OR "fromSlug" = ANY(${slugs}))`;
}

export async function findPropertyByTitle(title: string): Promise<{
  id: string;
  slug: string;
  status: string;
  publishedAt: Date | null;
  address: string | null;
} | null> {
  const rows = (await sql()`
    SELECT id, slug, status::text AS status, "publishedAt", address
    FROM "Property" WHERE title = ${title} LIMIT 1`) as {
    id: string;
    slug: string;
    status: string;
    publishedAt: Date | null;
    address: string | null;
  }[];
  return rows[0] ?? null;
}

// ---- Admin photos + map (Unit 15) ----

/** A published [SAMPLE] E2E property to attach photos to; returns its id and slug. */
export async function insertE2eProperty(
  title: string,
  slug: string,
): Promise<{ id: string; slug: string }> {
  const id = `e2e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await sql()`
    INSERT INTO "Property" (id, slug, title, "listingType", "propertyType", status, area, city,
      "priceOnRequest", "publishedAt", "createdAt", "updatedAt")
    VALUES (${id}, ${slug}, ${title}, 'SALE', 'DETACHED', 'PUBLISHED', 'Yaba', 'Lagos',
      true, now(), now(), now())`;
  return { id, slug };
}

export async function propertyPhotos(
  propertyId: string,
): Promise<{ id: string; url: string; alt: string; sortOrder: number; width: number | null }[]> {
  return (await sql()`
    SELECT id, url, alt, "sortOrder", width FROM "PropertyImage"
    WHERE "propertyId" = ${propertyId} ORDER BY "sortOrder"`) as {
    id: string;
    url: string;
    alt: string;
    sortOrder: number;
    width: number | null;
  }[];
}

/** 2026-12: a property's video rows, in order. */
export async function propertyVideos(propertyId: string): Promise<
  {
    id: string;
    kind: string;
    url: string;
    title: string;
    posterUrl: string | null;
    contentType: string | null;
    sizeBytes: number | null;
    width: number | null;
    height: number | null;
  }[]
> {
  return (await sql()`
    SELECT id, kind::text AS kind, url, title, "posterUrl", "contentType", "sizeBytes", width, height
    FROM "PropertyVideo" WHERE "propertyId" = ${propertyId} ORDER BY "sortOrder"`) as never;
}

export async function propertyLocation(
  propertyId: string,
): Promise<{ latitude: string | null; longitude: string | null; showExactLocation: boolean }> {
  const rows = (await sql()`
    SELECT latitude::text AS latitude, longitude::text AS longitude, "showExactLocation"
    FROM "Property" WHERE id = ${propertyId}`) as {
    latitude: string | null;
    longitude: string | null;
    showExactLocation: boolean;
  }[];
  return rows[0]!;
}

// ---- Admin enquiries (Unit 16) ----

export type FixtureEnquiry = {
  name: string;
  phone: string;
  email?: string | null;
  interest:
    | "BUYING"
    | "RENTING"
    | "LAND"
    | "INVESTING"
    | "MANAGEMENT"
    | "DEVELOPMENT"
    | "LISTING"
    | "OTHER";
  status?: "NEW" | "CONTACTED" | "CLOSED";
  message?: string;
  source?: "HOME_PAGE" | "PROPERTY_PAGE" | "INVEST_PAGE" | "CONTACT_PAGE";
  propertyId?: string | null;
  wantsInspection?: boolean;
  amountKobo?: bigint | null;
  minutesAgo?: number;
};

/** Inserts enquiries directly (names must start "[SAMPLE] E2E "); returns their ids in order. */
export async function insertE2eEnquiries(rows: FixtureEnquiry[]): Promise<string[]> {
  const db = sql();
  const ids: string[] = [];
  for (const r of rows) {
    if (!r.name.startsWith("[SAMPLE] E2E "))
      throw new Error("fixture names must start '[SAMPLE] E2E '");
    const id = `e2e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const at = new Date(Date.now() - (r.minutesAgo ?? 0) * 60_000);
    await db`
      INSERT INTO "Enquiry" (id, name, phone, email, interest, message, source, status,
        "propertyId", "wantsInspection", "amountKobo", "createdAt", "updatedAt")
      VALUES (${id}, ${r.name}, ${r.phone}, ${r.email ?? null}, ${r.interest}::"EnquiryInterest",
        ${r.message ?? ""}, ${r.source ?? "CONTACT_PAGE"}::"EnquirySource",
        ${r.status ?? "NEW"}::"EnquiryStatus", ${r.propertyId ?? null}, ${r.wantsInspection ?? false},
        ${r.amountKobo === undefined || r.amountKobo === null ? null : r.amountKobo.toString()},
        ${at.toISOString()}, ${at.toISOString()})`;
    ids.push(id);
  }
  return ids;
}

export async function enquiryState(
  id: string,
): Promise<{ status: string; note: string | null } | null> {
  const rows =
    (await sql()`SELECT status::text AS status, note FROM "Enquiry" WHERE id = ${id}`) as {
      status: string;
      note: string | null;
    }[];
  return rows[0] ?? null;
}

export async function deleteE2eEnquiries(ids: string[]): Promise<void> {
  if (ids.length) await sql()`DELETE FROM "Enquiry" WHERE id = ANY(${ids})`;
}

export async function newEnquiryCount(): Promise<number> {
  const rows = (await sql()`SELECT count(*)::int AS n FROM "Enquiry" WHERE status = 'NEW'`) as {
    n: number;
  }[];
  return rows[0]!.n;
}

/** A published seed property to link fixture enquiries to. */
export async function aPublishedProperty(): Promise<{ id: string; slug: string; title: string }> {
  const rows = (await sql()`
    SELECT id, slug, title FROM "Property" WHERE status = 'PUBLISHED' AND title NOT LIKE ${"[SAMPLE] E2E %"}
    ORDER BY "createdAt" LIMIT 1`) as { id: string; slug: string; title: string }[];
  return rows[0]!;
}

// ---- Admin plans + FAQs (Unit 17) ----

export type PlanSnapshot = { id: string; highlighted: boolean; sortOrder: number }[];

/** Highlight + order of every plan, to put back after a test that changes them. */
export async function snapshotPlans(): Promise<PlanSnapshot> {
  return (await sql()`SELECT id, highlighted, "sortOrder" FROM "InvestmentPlan"`) as PlanSnapshot;
}

/**
 * Deletes this test's own plans (by name — never another worker's "[SAMPLE] E2E …" plan, which
 * may be mid-test) and their redirects, then restores the snapshot's highlight and order.
 */
export async function restorePlans(snapshot: PlanSnapshot, names: string[]): Promise<void> {
  const db = sql();
  await deleteE2ePlans(names);
  for (const p of snapshot) {
    await db`UPDATE "InvestmentPlan" SET highlighted = ${p.highlighted}, "sortOrder" = ${p.sortOrder}
             WHERE id = ${p.id}`;
  }
}

export async function planByName(
  name: string,
): Promise<{ id: string; status: string; highlighted: boolean; minimumKobo: string } | null> {
  const rows = (await sql()`
    SELECT id, status::text AS status, highlighted, "minimumKobo"::text AS "minimumKobo"
    FROM "InvestmentPlan" WHERE name = ${name} LIMIT 1`) as {
    id: string;
    status: string;
    highlighted: boolean;
    minimumKobo: string;
  }[];
  return rows[0] ?? null;
}

export async function highlightedPlanNames(): Promise<string[]> {
  const rows = (await sql()`SELECT name FROM "InvestmentPlan" WHERE highlighted`) as {
    name: string;
  }[];
  return rows.map((r) => r.name);
}

export async function deleteE2eFaqs(): Promise<void> {
  await sql()`DELETE FROM "Faq" WHERE question LIKE ${"[SAMPLE] E2E %"}`;
}

/** Deletes the named "[SAMPLE] E2E …" plans (packages cascade) and the redirects to them. */
export async function deleteE2ePlans(names: string[]): Promise<void> {
  const own = names.filter((n) => n.startsWith("[SAMPLE] E2E "));
  if (!own.length) return;
  const db = sql();
  const rows = (await db`SELECT slug FROM "InvestmentPlan" WHERE name = ANY(${own})`) as {
    slug: string | null;
  }[];
  const slugs = rows.flatMap((r) => (r.slug ? [r.slug] : []));
  await db`DELETE FROM "InvestmentPlan" WHERE name = ANY(${own})`;
  if (slugs.length)
    await db`DELETE FROM "SlugRedirect" WHERE entity = 'PLAN'
             AND ("toSlug" = ANY(${slugs}) OR "fromSlug" = ANY(${slugs}))`;
}

// ---- Admin blog posts + categories (Unit 18) ----

export type PostRow = {
  id: string;
  slug: string;
  status: string;
  publishedAt: Date | null;
  coverUrl: string | null;
  coverAlt: string;
  content: string;
  readingMinutes: number;
  categoryId: string | null;
};

export async function findPostByTitle(title: string): Promise<PostRow | null> {
  const rows = (await sql()`
    SELECT id, slug, status::text AS status, "publishedAt", "coverUrl", "coverAlt", content,
           "readingMinutes", "categoryId"
    FROM "Post" WHERE title = ${title} LIMIT 1`) as PostRow[];
  return rows[0] ?? null;
}

export async function findPostById(id: string): Promise<PostRow | null> {
  const rows = (await sql()`
    SELECT id, slug, status::text AS status, "publishedAt", "coverUrl", "coverAlt", content,
           "readingMinutes", "categoryId"
    FROM "Post" WHERE id = ${id} LIMIT 1`) as PostRow[];
  return rows[0] ?? null;
}

/** A draft "[SAMPLE] E2E …" post (no category) to edit; returns its id. */
export async function insertE2ePost(title: string, slug: string): Promise<string> {
  if (!title.startsWith("[SAMPLE] E2E ")) throw new Error("titles must start '[SAMPLE] E2E '");
  const id = `e2e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await sql()`
    INSERT INTO "Post" (id, slug, title, excerpt, content, status, "createdAt", "updatedAt")
    VALUES (${id}, ${slug}, ${title}, '', '', 'DRAFT', now(), now())`;
  return id;
}

export async function categoryByName(name: string): Promise<{ id: string; slug: string } | null> {
  const rows = (await sql()`SELECT id, slug FROM "Category" WHERE name = ${name}`) as {
    id: string;
    slug: string;
  }[];
  return rows[0] ?? null;
}

/** Deletes this test's own "[SAMPLE] E2E …" posts (by title) and their redirects. */
export async function cleanUpE2ePosts(titles: string[]): Promise<void> {
  const own = titles.filter((t) => t.startsWith("[SAMPLE] E2E "));
  if (!own.length) return;
  const db = sql();
  const rows = (await db`SELECT slug FROM "Post" WHERE title = ANY(${own})`) as { slug: string }[];
  const slugs = rows.map((r) => r.slug);
  await db`DELETE FROM "Post" WHERE title = ANY(${own})`;
  if (slugs.length)
    await db`DELETE FROM "SlugRedirect" WHERE entity = 'POST'
             AND ("toSlug" = ANY(${slugs}) OR "fromSlug" = ANY(${slugs}))`;
}

/** Deletes this test's own "[SAMPLE] E2E …" categories (posts using them keep, uncategorised). */
export async function cleanUpE2eCategories(names: string[]): Promise<void> {
  const own = names.filter((n) => n.startsWith("[SAMPLE] E2E "));
  if (own.length) await sql()`DELETE FROM "Category" WHERE name = ANY(${own})`;
}

// ---- Site settings (Unit 19a) ----

/** The whole settings row, to put back after admin-settings.spec.ts (values never printed). */
export type SettingsSnapshot = Record<string, unknown>;

export async function snapshotSettings(): Promise<SettingsSnapshot> {
  const rows = (await sql()`SELECT * FROM "SiteSettings" WHERE id = 1`) as SettingsSnapshot[];
  if (!rows[0]) throw new Error("SiteSettings row missing — run npm run db:test:reset");
  return rows[0];
}

/** Writes every column back exactly as snapshotted. */
export async function restoreSettings(s: SettingsSnapshot): Promise<void> {
  const v = (k: string) => (s[k] ?? null) as never;
  await sql()`
    UPDATE "SiteSettings" SET
      phone = ${v("phone")}, whatsapp = ${v("whatsapp")}, email = ${v("email")},
      "officeArea" = ${v("officeArea")}, "officeAddress" = ${v("officeAddress")},
      "showFullAddress" = ${v("showFullAddress")}, "mapQuery" = ${v("mapQuery")},
      "rcNumber" = ${v("rcNumber")}, "companyName" = ${v("companyName")},
      "openingHours" = ${v("openingHours")}, instagram = ${v("instagram")},
      facebook = ${v("facebook")}, x = ${v("x")}, linkedin = ${v("linkedin")},
      "ceoBio" = ${v("ceoBio")}, "ceoPromise" = ${v("ceoPromise")},
      "companyStory" = ${v("companyStory")}, "privacyReviewedAt" = ${v("privacyReviewedAt")},
      "updatedAt" = now()
    WHERE id = 1`;
}

export async function settingsRow(): Promise<SettingsSnapshot> {
  return snapshotSettings();
}

// ---- Testimonials, partners, subscribers (Unit 19b) ----

export async function testimonialByName(name: string): Promise<{
  id: string;
  status: string;
  consentConfirmed: boolean;
  avatarUrl: string | null;
} | null> {
  const rows = (await sql()`
    SELECT id, status::text AS status, "consentConfirmed", "avatarUrl"
    FROM "Testimonial" WHERE name = ${name} LIMIT 1`) as {
    id: string;
    status: string;
    consentConfirmed: boolean;
    avatarUrl: string | null;
  }[];
  return rows[0] ?? null;
}

export async function partnerByName(name: string): Promise<{
  id: string;
  status: string;
  consentConfirmed: boolean;
  logoUrl: string | null;
} | null> {
  const rows = (await sql()`
    SELECT id, status::text AS status, "consentConfirmed", "logoUrl"
    FROM "Partner" WHERE name = ${name} LIMIT 1`) as {
    id: string;
    status: string;
    consentConfirmed: boolean;
    logoUrl: string | null;
  }[];
  return rows[0] ?? null;
}

/** Deletes this test's own "[SAMPLE] E2E …" testimonials and partners (by name). */
export async function cleanUpE2eTrust(names: string[]): Promise<void> {
  const own = names.filter((n) => n.startsWith("[SAMPLE] E2E "));
  if (!own.length) return;
  const db = sql();
  await db`DELETE FROM "Testimonial" WHERE name = ANY(${own})`;
  await db`DELETE FROM "Partner" WHERE name = ANY(${own})`;
}

/** Published + consented partners right now (what the marquees may show). */
export async function visiblePartnerNames(): Promise<string[]> {
  const rows = (await sql()`
    SELECT name FROM "Partner" WHERE status = 'PUBLISHED' AND "consentConfirmed"
    ORDER BY name`) as { name: string }[];
  return rows.map((r) => r.name);
}

// ---- SEO (Unit 20): temporary SlugRedirect rows (from-slugs must start "e2e-seo-") ----

export async function addE2eRedirect(
  entity: "PROPERTY" | "POST" | "PLAN",
  fromSlug: string,
  toSlug: string,
): Promise<void> {
  if (!fromSlug.startsWith("e2e-seo-")) throw new Error("fromSlug must start 'e2e-seo-'");
  const id = `e2e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await sql()`
    INSERT INTO "SlugRedirect" (id, entity, "fromSlug", "toSlug", "createdAt")
    VALUES (${id}, ${entity}::"RedirectEntity", ${fromSlug}, ${toSlug}, now())
    ON CONFLICT (entity, "fromSlug") DO UPDATE SET "toSlug" = EXCLUDED."toSlug"`;
}

export async function removeE2eSeoRedirects(): Promise<void> {
  await sql()`DELETE FROM "SlugRedirect" WHERE "fromSlug" LIKE 'e2e-seo-%'`;
}
