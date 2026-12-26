"use server";

// Property video actions (2026-12). Like photos (lib/actions/property-photos.ts), a video is
// saved as a row as soon as it is added, so an upload isn't lost if the editor is left; order,
// captions, posters and removals are saved with the property (updateProperty → syncVideos).
//
// addPropertyVideo: the browser has uploaded the file to Blob (token from /api/blob/upload, which
// allows MP4/MOV/WebM ≤ 200 MB only into properties/<id>/videos/). Blob doesn't enforce the
// size limit on multipart uploads, so the stored file's size and type are read back from Blob
// here; a file over the limit (or not a video) is deleted and refused.
// addPropertyVideoLink: a YouTube / Instagram / TikTok link, shown with that site's player.
//
// Order in both: Zod → requireAdmin() → write → updateTag + revalidatePath.
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { ForbiddenError, requireAdmin } from "@/lib/auth";
import { insertPropertyVideo, type NewPropertyVideo } from "@/lib/db/mutations/properties";
import { PROPERTIES_TAG } from "@/lib/db/queries/properties";
import {
  MAX_VIDEOS,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_MB,
  VIDEO_CONTENT_TYPES,
  VIDEO_TITLE_MAX,
  formatMb,
  isPropertyVideoPathname,
  parseVideoLink,
} from "@/lib/property-videos";
import { blobInfo, blobPathPrefix, isBlobUrl, remove } from "@/lib/storage";

export type VideoActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

export type SavedVideo = {
  id: string;
  kind: "UPLOAD" | "YOUTUBE" | "INSTAGRAM" | "TIKTOK";
  url: string;
  externalId: string | null;
  title: string;
  contentType: string | null;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
};

const propertyId = z
  .string()
  .trim()
  .regex(/^[a-z0-9]{8,40}$/);
const title = z.string().trim().max(VIDEO_TITLE_MAX).default("");
const dimension = z.number().int().min(1).max(10_000).nullable().default(null);

const uploadSchema = z.object({
  propertyId,
  url: z.url().max(500),
  pathname: z.string().max(300),
  title,
  width: dimension,
  height: dimension,
});

const linkSchema = z.object({
  propertyId,
  link: z.string().trim().min(1).max(500),
  title,
});

const BAD_UPLOAD = "That upload doesn't look right. Please try again.";
const FORBIDDEN = "You don't have permission to do that.";
const FULL = `This property already has ${MAX_VIDEOS} videos, or no longer exists.`;

async function isAdmin(): Promise<boolean> {
  try {
    await requireAdmin();
    return true;
  } catch (e) {
    if (e instanceof ForbiddenError) return false;
    throw e;
  }
}

function refresh(slug: string) {
  updateTag(PROPERTIES_TAG);
  revalidatePath(`/properties/${slug}`);
}

/** Deletes an upload we refused; a failure only leaves an orphan (logged, never shown). */
async function discard(url: string) {
  try {
    await remove([url]);
  } catch (e) {
    console.error("addPropertyVideo: removing a refused upload failed:", e instanceof Error ? e.message : e);
  }
}

export async function addPropertyVideo(input: unknown): Promise<VideoActionResult<SavedVideo>> {
  const parsed = uploadSchema.safeParse(input);
  const prefix = blobPathPrefix();
  if (
    !parsed.success ||
    !isBlobUrl(parsed.data.url) ||
    !isPropertyVideoPathname(prefix, parsed.data.propertyId, parsed.data.pathname) ||
    !new URL(parsed.data.url).pathname.endsWith(`/${parsed.data.pathname}`)
  ) {
    return { ok: false, error: BAD_UPLOAD };
  }
  if (!(await isAdmin())) return { ok: false, error: FORBIDDEN };
  const { propertyId: id, url, pathname, ...rest } = parsed.data;

  let info: { size: number; contentType: string };
  try {
    info = await blobInfo(url);
  } catch (e) {
    console.error("addPropertyVideo: reading the upload failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "The video uploaded but couldn't be checked. Please try again." };
  }
  const contentType = info.contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!(VIDEO_CONTENT_TYPES as readonly string[]).includes(contentType)) {
    console.error(`addPropertyVideo refused: stored type ${contentType || "(none)"}`);
    await discard(url);
    return { ok: false, error: "Choose an MP4, MOV (iPhone) or WebM video." };
  }
  if (info.size > MAX_VIDEO_BYTES) {
    console.error(`addPropertyVideo refused: ${info.size} bytes is over the limit`);
    await discard(url);
    return {
      ok: false,
      error: `This video is ${formatMb(info.size)} — the limit is ${MAX_VIDEO_MB} MB.`,
    };
  }

  const video: NewPropertyVideo = {
    kind: "UPLOAD",
    url,
    pathname,
    title: rest.title,
    contentType,
    sizeBytes: info.size,
    width: rest.width,
    height: rest.height,
  };
  try {
    const saved = await insertPropertyVideo(id, video, MAX_VIDEOS);
    if (!saved) {
      await discard(url);
      return { ok: false, error: FULL };
    }
    refresh(saved.slug);
    return { ok: true, data: saved.video };
  } catch (e) {
    console.error("addPropertyVideo failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "The video uploaded but couldn't be saved. Please try again." };
  }
}

export async function addPropertyVideoLink(input: unknown): Promise<VideoActionResult<SavedVideo>> {
  const parsed = linkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Paste a YouTube, Instagram or TikTok link." };
  const link = parseVideoLink(parsed.data.link);
  if (!link.ok) return { ok: false, error: link.error };
  if (!(await isAdmin())) return { ok: false, error: FORBIDDEN };
  try {
    const saved = await insertPropertyVideo(
      parsed.data.propertyId,
      {
        kind: link.link.provider,
        url: link.link.url,
        externalId: link.link.externalId,
        title: parsed.data.title,
      },
      MAX_VIDEOS,
    );
    if (!saved) return { ok: false, error: FULL };
    refresh(saved.slug);
    return { ok: true, data: saved.video };
  } catch (e) {
    console.error("addPropertyVideoLink failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "The link couldn't be saved. Please try again." };
  }
}
