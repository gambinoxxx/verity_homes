// Property videos (2026-12): pure rules shared by the admin editor, the upload route, the save
// actions and the public page. Unit-tested in tests/unit/property-videos.test.ts.
//
// Two kinds of video:
// - UPLOAD: an MP4 / MOV (iPhone) / WebM file uploaded straight to Vercel Blob (no resize step),
//   into `<prefix>properties/<id>/videos/`. Up to 200 MB; big files use Blob's multipart upload.
// - YOUTUBE / INSTAGRAM / TIKTOK: a link to a post on those sites, shown as their embed player
//   (no storage or bandwidth for us).
// A property has at most MAX_VIDEOS videos of either kind.
import { photoBaseName, photoFolder } from "@/lib/property-photos";

export const MAX_VIDEOS = 5;
export const MAX_VIDEO_MB = 200;
export const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;
/** Above this, the browser uploads in parts (Blob multipart): steadier on mobile data. */
export const MULTIPART_FROM_BYTES = 5 * 1024 * 1024;
export const VIDEO_TITLE_MAX = 120;

export const VIDEO_CONTENT_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export type VideoContentType = (typeof VIDEO_CONTENT_TYPES)[number];

/** For the file picker: MIME types plus extensions (some browsers report .mov as ""). */
export const VIDEO_ACCEPT = "video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm";

const EXT: Record<VideoContentType, "mp4" | "mov" | "webm"> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

const BY_EXTENSION: Record<string, VideoContentType> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  qt: "video/quicktime",
  webm: "video/webm",
};

/**
 * The content type to upload a file as: the browser's type when it's one we take, else from the
 * extension (Windows/Chrome sometimes report an iPhone .mov as "" or "video/x-quicktime").
 * null → not a video we take.
 */
export function videoContentType(file: { type: string; name: string }): VideoContentType | null {
  const t = file.type.toLowerCase();
  if ((VIDEO_CONTENT_TYPES as readonly string[]).includes(t)) return t as VideoContentType;
  if (t && !t.startsWith("video/") && t !== "application/octet-stream") return null;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "";
  return BY_EXTENSION[ext] ?? null;
}

/** "640 KB", "12.4 MB" (1 decimal under 100 MB, whole MB above). */
export function formatMb(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** What's wrong with a chosen file, worded for the admin, or null if it can be uploaded. */
export function videoFileProblem(file: { type: string; name: string; size: number }): string | null {
  if (!videoContentType(file))
    return "Choose an MP4, MOV (iPhone) or WebM video.";
  if (file.size <= 0) return "This file is empty.";
  if (file.size > MAX_VIDEO_BYTES)
    return `This video is ${formatMb(file.size)} — the limit is ${MAX_VIDEO_MB} MB. Trim it, record at 1080p, or add it as a YouTube link instead.`;
  return null;
}

/** Folder a property's uploaded videos live in (null for a malformed id). */
export function videoFolder(prefix: string, propertyId: string): string | null {
  const folder = photoFolder(prefix, propertyId);
  return folder ? `${folder}videos/` : null;
}

/** Upload pathname: `<prefix>properties/<id>/videos/<name>.<ext>` (Blob adds a random suffix). */
export function videoPathname(
  prefix: string,
  propertyId: string,
  fileName: string,
  contentType: VideoContentType,
): string {
  return `${prefix}properties/${propertyId}/videos/${photoBaseName(fileName).replace(/^photo$/, "video")}.${EXT[contentType]}`;
}

/** True if `pathname` is a video file directly inside the property's videos/ folder. */
export function isPropertyVideoPathname(
  prefix: string,
  propertyId: string,
  pathname: string,
): boolean {
  const folder = videoFolder(prefix, propertyId);
  if (!folder || !pathname.startsWith(folder)) return false;
  return /^[A-Za-z0-9_-]+\.(mp4|mov|webm)$/.test(pathname.slice(folder.length));
}

/** The property id from `[e2e/]properties/<id>/videos/<file>`, or null. */
export function propertyIdFromVideoPathname(prefix: string, pathname: string): string | null {
  if (!pathname.startsWith(`${prefix}properties/`)) return null;
  const id = pathname.slice(`${prefix}properties/`.length).split("/")[0] ?? "";
  return isPropertyVideoPathname(prefix, id, pathname) ? id : null;
}

// ---- Links (YouTube, Instagram, TikTok) ---------------------------------------------------

export type VideoProvider = "YOUTUBE" | "INSTAGRAM" | "TIKTOK";
export type VideoKind = "UPLOAD" | VideoProvider;

export type VideoLink = {
  provider: VideoProvider;
  /** The id the embed needs: YouTube video id, "reel/<code>" / "p/<code>", TikTok video id. */
  externalId: string;
  /** A clean link back to the post (saved as the video's url). */
  url: string;
};

export type VideoLinkResult = { ok: true; link: VideoLink } | { ok: false; error: string };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const IG_CODE = /^[A-Za-z0-9_-]{5,40}$/;
const TT_ID = /^\d{8,25}$/;

const LINK_HELP =
  "Paste a YouTube, Instagram or TikTok link, e.g. https://youtu.be/… or https://www.instagram.com/reel/…";

/** Parses a pasted video link. Only https links to the three sites are taken. */
export function parseVideoLink(input: string): VideoLinkResult {
  const raw = input.trim();
  if (!raw) return { ok: false, error: LINK_HELP };
  let u: URL;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { ok: false, error: LINK_HELP };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: LINK_HELP };
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "youtu.be" || host === "youtube.com" || host === "youtube-nocookie.com") {
    let id = "";
    if (host === "youtu.be") id = parts[0] ?? "";
    else if (parts[0] === "watch") id = u.searchParams.get("v") ?? "";
    else if (["shorts", "embed", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? "";
    if (!YT_ID.test(id))
      return { ok: false, error: "That YouTube link has no video in it. Copy the video's own link (Share → Copy link)." };
    const shorts = parts[0] === "shorts";
    return {
      ok: true,
      link: {
        provider: "YOUTUBE",
        externalId: shorts ? `shorts/${id}` : id,
        url: shorts ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      },
    };
  }

  if (host === "instagram.com") {
    const kind = parts[0] === "reels" ? "reel" : parts[0];
    const code = parts[1] ?? "";
    if ((kind === "reel" || kind === "p" || kind === "tv") && IG_CODE.test(code)) {
      const k = kind === "tv" ? "reel" : kind;
      return {
        ok: true,
        link: {
          provider: "INSTAGRAM",
          externalId: `${k}/${code}`,
          url: `https://www.instagram.com/${k}/${code}/`,
        },
      };
    }
    return { ok: false, error: "Use the link of one Instagram post or reel (… → Copy link)." };
  }

  if (host === "tiktok.com") {
    const i = parts.indexOf("video");
    const id = i >= 0 ? (parts[i + 1] ?? "") : "";
    if (TT_ID.test(id) && parts[0]?.startsWith("@"))
      return {
        ok: true,
        link: { provider: "TIKTOK", externalId: id, url: `https://www.tiktok.com/${parts[0]}/video/${id}` },
      };
    return {
      ok: false,
      error: "Use the full TikTok link (tiktok.com/@name/video/123…). Short vm./vt. links can't be shown.",
    };
  }
  if (host === "vm.tiktok.com" || host === "vt.tiktok.com")
    return {
      ok: false,
      error: "Short TikTok links can't be shown. Open it in a browser and copy the full address (tiktok.com/@name/video/123…).",
    };

  return { ok: false, error: LINK_HELP };
}

/** The player address for a link video (all three are allowed in the CSP frame-src). */
export function embedUrl(provider: VideoProvider, externalId: string): string {
  switch (provider) {
    case "YOUTUBE":
      // youtube-nocookie: no YouTube cookies until the visitor presses play.
      return `https://www.youtube-nocookie.com/embed/${externalId.replace(/^shorts\//, "")}?rel=0`;
    case "INSTAGRAM":
      return `https://www.instagram.com/${externalId}/embed/`;
    case "TIKTOK":
      return `https://www.tiktok.com/embed/v2/${externalId}`;
  }
}

/** Hosts the public page frames (next.config.ts frame-src must list each). */
export const VIDEO_EMBED_ORIGINS = [
  "https://www.youtube-nocookie.com",
  "https://www.instagram.com",
  "https://www.tiktok.com",
] as const;

/** Upright (portrait) videos get a narrow, tall player: reels, TikToks, Shorts, phone clips. */
export function isVertical(v: {
  kind: VideoKind;
  externalId: string | null;
  width: number | null;
  height: number | null;
}): boolean {
  if (v.kind === "INSTAGRAM" || v.kind === "TIKTOK") return true;
  if (v.kind === "YOUTUBE") return (v.externalId ?? "").startsWith("shorts/");
  return v.width !== null && v.height !== null && v.height > v.width;
}

export const VIDEO_KIND_LABEL: Record<VideoKind, string> = {
  UPLOAD: "Uploaded video",
  YOUTUBE: "YouTube",
  INSTAGRAM: "Instagram",
  TIKTOK: "TikTok",
};
