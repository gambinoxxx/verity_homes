// Admin property reads (Unit 14). Every function calls requireAdmin() itself and is not cached:
// the admin sees drafts and the private address, always live.
import "server-only";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { nairaInputFromKobo } from "@/lib/format";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  ADMIN_TYPE_PARAM,
  type AdminPropertyFilters,
} from "@/lib/validation/admin-property-filters";
import type { PropertyFormValues } from "@/lib/validation/property";

export const ADMIN_PAGE_SIZE = 20;

export type AdminPropertyRow = {
  id: string;
  slug: string;
  title: string;
  area: string;
  city: string;
  listingType: "SALE" | "RENT" | "LAND" | "OFF_PLAN";
  priceKobo: bigint | null;
  pricePeriod: "ONE_OFF" | "PER_YEAR" | "PER_MONTH";
  priceOnRequest: boolean;
  status: "DRAFT" | "PUBLISHED";
  featured: boolean;
  showcase: boolean;
  updatedAt: Date;
  cover: { url: string; alt: string } | null;
};

export type AdminPropertyList = {
  rows: AdminPropertyRow[];
  total: number;
  /** Per status tab, within the current search and type filter. */
  counts: { all: number; published: number; draft: number };
  page: number;
  pageSize: number;
};

export async function listAdminProperties(f: AdminPropertyFilters): Promise<AdminPropertyList> {
  await requireAdmin();
  const base: Prisma.PropertyWhereInput = {
    ...(f.type ? { listingType: ADMIN_TYPE_PARAM[f.type] } : {}),
    ...(f.q
      ? {
          OR: [
            { title: { contains: f.q, mode: "insensitive" } },
            { area: { contains: f.q, mode: "insensitive" } },
            { city: { contains: f.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const where: Prisma.PropertyWhereInput =
    f.status === "all"
      ? base
      : { ...base, status: f.status === "published" ? "PUBLISHED" : "DRAFT" };
  const [rows, all, published, draft] = await Promise.all([
    db.property.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (f.page - 1) * ADMIN_PAGE_SIZE,
      take: ADMIN_PAGE_SIZE,
      select: {
        id: true,
        slug: true,
        title: true,
        area: true,
        city: true,
        listingType: true,
        priceKobo: true,
        pricePeriod: true,
        priceOnRequest: true,
        status: true,
        featured: true,
        showcase: true,
        updatedAt: true,
        images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true, alt: true } },
      },
    }),
    db.property.count({ where: base }),
    db.property.count({ where: { ...base, status: "PUBLISHED" } }),
    db.property.count({ where: { ...base, status: "DRAFT" } }),
  ]);
  const counts = { all, published, draft };
  return {
    rows: rows.map(({ images, ...r }) => ({ ...r, cover: images[0] ?? null })),
    total: counts[f.status === "all" ? "all" : f.status],
    counts,
    page: f.page,
    pageSize: ADMIN_PAGE_SIZE,
  };
}

function nearbyValues(json: Prisma.JsonValue | null): PropertyFormValues["nearby"] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((n) => {
    if (!n || typeof n !== "object" || Array.isArray(n)) return [];
    const place = typeof n.place === "string" ? n.place : "";
    const minutes = typeof n.minutes === "number" ? String(n.minutes) : "";
    return place ? [{ place, minutes }] : [];
  });
}

const str = (n: number | null) => (n === null ? "" : String(n));

export type AdminPropertyEditor = {
  id: string;
  slug: string;
  status: "DRAFT" | "PUBLISHED";
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  images: { id: string; url: string; alt: string; width: number | null; height: number | null }[];
  /** 2026-12: display data for the Videos panel (order/caption/poster are in `values`). */
  videos: AdminVideoInfo[];
  values: PropertyFormValues;
};

export type AdminVideoInfo = {
  id: string;
  kind: "UPLOAD" | "YOUTUBE" | "INSTAGRAM" | "TIKTOK";
  url: string;
  externalId: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
};

/** One property for the editor, including the private address. null → 404. */
export async function getAdminProperty(id: string): Promise<AdminPropertyEditor | null> {
  await requireAdmin();
  const p = await db.property.findUnique({
    where: { id },
    include: {
      images: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, url: true, alt: true, width: true, height: true },
      },
      documents: { orderBy: { sortOrder: "asc" } },
      plots: { orderBy: { sortOrder: "asc" } },
      videos: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!p) return null;
  return {
    id: p.id,
    slug: p.slug,
    status: p.status,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    publishedAt: p.publishedAt,
    images: p.images,
    videos: p.videos.map((x) => ({
      id: x.id,
      kind: x.kind,
      url: x.url,
      externalId: x.externalId,
      contentType: x.contentType,
      sizeBytes: x.sizeBytes,
      width: x.width,
      height: x.height,
    })),
    values: {
      title: p.title,
      slug: p.slug,
      listingType: p.listingType,
      propertyType: p.propertyType,
      price: nairaInputFromKobo(p.priceKobo),
      pricePeriod: p.pricePeriod,
      priceOnRequest: p.priceOnRequest,
      bedrooms: str(p.bedrooms),
      bathrooms: str(p.bathrooms),
      sizeSqm: str(p.sizeSqm),
      parkingSpaces: str(p.parkingSpaces),
      titleDocument: p.titleDocument ?? "",
      completionDate: p.completionDate ? p.completionDate.toISOString().slice(0, 7) : "",
      description: p.description,
      features: p.features,
      documents: p.documents.map((d) => ({ id: d.id, name: d.name, verified: d.verified })),
      address: p.address ?? "",
      area: p.area,
      city: p.city,
      latitude: p.latitude === null ? "" : p.latitude.toString(),
      longitude: p.longitude === null ? "" : p.longitude.toString(),
      showExactLocation: p.showExactLocation,
      nearby: nearbyValues(p.nearby),
      featured: p.featured,
      showcase: p.showcase,
      projectStatus: p.projectStatus ?? "",
      seoTitle: p.seoTitle ?? "",
      seoDescription: p.seoDescription ?? "",
      plots: p.plots.map((x) => ({
        id: x.id,
        label: x.label ?? "",
        sizeSqm: String(x.sizeSqm),
        price: nairaInputFromKobo(x.priceKobo),
        deposit: nairaInputFromKobo(x.initialDepositKobo),
        suitableFor: x.suitableFor ?? "",
      })),
      developerName: p.developerName ?? "",
      paymentPlan: p.paymentPlan ?? "",
      offerNote: p.offerNote ?? "",
      // the date in Lagos (offers end at 23:59 Lagos time on that day)
      offerEndsAt: p.offerEndsAt
        ? new Date(p.offerEndsAt.getTime() + 3_600_000).toISOString().slice(0, 10)
        : "",
      termsNote: p.termsNote ?? "",
      photos: p.images.map((i) => ({ id: i.id, alt: i.alt })),
      removedPhotoIds: [],
      videos: p.videos.map((x) => ({ id: x.id, title: x.title, posterUrl: x.posterUrl ?? "" })),
      removedVideoIds: [],
    },
  };
}

/** For the upload route (2026-12): does the property exist, and how many videos does it have? */
export async function getVideoUploadState(
  id: string,
): Promise<{ exists: boolean; videoCount: number }> {
  await requireAdmin();
  const row = await db.property.findUnique({
    where: { id },
    select: { _count: { select: { videos: true } } },
  });
  return { exists: row !== null, videoCount: row?._count.videos ?? 0 };
}

/** For the upload route: does the property exist, and how many photos does it have? */
export async function getPhotoUploadState(
  id: string,
): Promise<{ exists: boolean; photoCount: number }> {
  await requireAdmin();
  const row = await db.property.findUnique({
    where: { id },
    select: { _count: { select: { images: true } } },
  });
  return { exists: row !== null, photoCount: row?._count.images ?? 0 };
}
