// lib/property-videos.ts (2026-12): the rules shared by the editor, the upload route, the save
// actions and the public page — file types and sizes, Blob folders, video links, embeds — and
// next.config.ts's frame-src allowing every embed host.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_VIDEO_BYTES,
  VIDEO_EMBED_ORIGINS,
  embedUrl,
  formatMb,
  isPropertyVideoPathname,
  isVertical,
  parseVideoLink,
  propertyIdFromVideoPathname,
  videoContentType,
  videoFileProblem,
  videoPathname,
} from "@/lib/property-videos";
import { isPropertyPhotoPathname, propertyIdFromPathname } from "@/lib/property-photos";

const ID = "cmwdewcs90000vo5m5qhcppl7";
const MB = 1024 * 1024;

describe("video files", () => {
  it("takes MP4, iPhone MOV and WebM — by type, or by extension when the browser gives none", () => {
    expect(videoContentType({ type: "video/mp4", name: "tour.mp4" })).toBe("video/mp4");
    expect(videoContentType({ type: "video/quicktime", name: "IMG_0412.MOV" })).toBe("video/quicktime");
    expect(videoContentType({ type: "video/webm", name: "a.webm" })).toBe("video/webm");
    expect(videoContentType({ type: "", name: "IMG_0412.MOV" })).toBe("video/quicktime");
    expect(videoContentType({ type: "application/octet-stream", name: "clip.m4v" })).toBe("video/mp4");
    expect(videoContentType({ type: "video/x-quicktime", name: "IMG_1.mov" })).toBe("video/quicktime");
  });

  it("refuses photos, documents and unknown video formats", () => {
    expect(videoContentType({ type: "image/jpeg", name: "front.mp4" })).toBeNull();
    expect(videoContentType({ type: "application/pdf", name: "plan.pdf" })).toBeNull();
    expect(videoContentType({ type: "video/x-msvideo", name: "old.avi" })).toBeNull();
    expect(videoContentType({ type: "", name: "noext" })).toBeNull();
  });

  it("allows up to 200 MB and names the size when it's too big", () => {
    const ok = { type: "video/quicktime", name: "IMG_0412.MOV" };
    expect(videoFileProblem({ ...ok, size: 80 * MB })).toBeNull();
    expect(videoFileProblem({ ...ok, size: MAX_VIDEO_BYTES })).toBeNull();
    expect(videoFileProblem({ ...ok, size: MAX_VIDEO_BYTES + 1 })).toMatch(/200\.?0? MB|the limit is 200 MB/);
    expect(videoFileProblem({ ...ok, size: 245 * MB })).toBe(
      "This video is 245 MB — the limit is 200 MB. Trim it, record at 1080p, or add it as a YouTube link instead.",
    );
    expect(videoFileProblem({ ...ok, size: 0 })).toBe("This file is empty.");
    expect(videoFileProblem({ type: "image/png", name: "a.png", size: 10 })).toMatch(/MP4, MOV/);
  });
});

describe("formatMb", () => {
  it("shows KB under 1 MB, one decimal under 100 MB, whole MB above", () => {
    expect(formatMb(17_837)).toBe("17 KB");
    expect(formatMb(12.44 * MB)).toBe("12.4 MB");
    expect(formatMb(245.4 * MB)).toBe("245 MB");
  });
});

describe("video folders", () => {
  it("uploads into properties/<id>/videos/ with the right extension", () => {
    expect(videoPathname("e2e/", ID, "IMG_0412.MOV", "video/quicktime")).toBe(
      `e2e/properties/${ID}/videos/img-0412.mov`,
    );
    expect(videoPathname("", ID, "Walk through.mp4", "video/mp4")).toBe(
      `properties/${ID}/videos/walk-through.mp4`,
    );
  });

  it("recognises only video files directly in that property's videos/ folder", () => {
    const ok = `properties/${ID}/videos/img-0412-Ab12XyZ9.mov`;
    expect(isPropertyVideoPathname("", ID, ok)).toBe(true);
    expect(propertyIdFromVideoPathname("", ok)).toBe(ID);
    expect(propertyIdFromVideoPathname("e2e/", `e2e/${ok}`)).toBe(ID);
    // not a video, wrong folder, nested, other property, bad id
    expect(isPropertyVideoPathname("", ID, `properties/${ID}/videos/x.jpg`)).toBe(false);
    expect(isPropertyVideoPathname("", ID, `properties/${ID}/x.mp4`)).toBe(false);
    expect(isPropertyVideoPathname("", ID, `properties/${ID}/videos/a/x.mp4`)).toBe(false);
    expect(isPropertyVideoPathname("", "otherprop12", ok)).toBe(false);
    expect(propertyIdFromVideoPathname("", "properties/BAD!/videos/x.mp4")).toBeNull();
    expect(propertyIdFromVideoPathname("", `posts/${ID}/videos/x.mp4`)).toBeNull();
    // and the photo rules never take a video, nor the video rules a photo
    expect(isPropertyPhotoPathname("", ID, ok)).toBe(false);
    expect(propertyIdFromPathname("", ok)).toBeNull();
    expect(propertyIdFromVideoPathname("", `properties/${ID}/front-Ab12.webp`)).toBeNull();
  });
});

describe("video links", () => {
  const ok = (input: string) => {
    const r = parseVideoLink(input);
    if (!r.ok) throw new Error(r.error);
    return r.link;
  };

  it("reads YouTube watch, short, Shorts and embed links", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "m.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
    ]) {
      expect(ok(url)).toEqual({
        provider: "YOUTUBE",
        externalId: "dQw4w9WgXcQ",
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      });
    }
    expect(ok("https://youtube.com/shorts/dQw4w9WgXcQ")).toEqual({
      provider: "YOUTUBE",
      externalId: "shorts/dQw4w9WgXcQ",
      url: "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    });
  });

  it("reads Instagram posts and reels, and full TikTok video links", () => {
    expect(ok("https://www.instagram.com/reel/C1a2B3c4D5e/?igsh=xyz")).toEqual({
      provider: "INSTAGRAM",
      externalId: "reel/C1a2B3c4D5e",
      url: "https://www.instagram.com/reel/C1a2B3c4D5e/",
    });
    expect(ok("instagram.com/reels/C1a2B3c4D5e").externalId).toBe("reel/C1a2B3c4D5e");
    expect(ok("https://www.instagram.com/p/C1a2B3c4D5e/").externalId).toBe("p/C1a2B3c4D5e");
    expect(ok("https://www.tiktok.com/@verityhomes/video/7312345678901234567?lang=en")).toEqual({
      provider: "TIKTOK",
      externalId: "7312345678901234567",
      url: "https://www.tiktok.com/@verityhomes/video/7312345678901234567",
    });
  });

  it("refuses other sites, profiles, playlists and short TikTok links with a clear reason", () => {
    const err = (input: string) => {
      const r = parseVideoLink(input);
      expect(r.ok).toBe(false);
      return r.ok ? "" : r.error;
    };
    expect(err("https://vimeo.com/123")).toMatch(/YouTube, Instagram or TikTok/);
    expect(err("javascript:alert(1)")).toMatch(/YouTube, Instagram or TikTok/);
    expect(err("ftp://youtube.com/watch?v=dQw4w9WgXcQ")).toMatch(/YouTube, Instagram or TikTok/);
    expect(err("https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ")).toMatch(/YouTube, Instagram/);
    expect(err("https://www.youtube.com/playlist?list=PL123")).toMatch(/no video in it/);
    expect(err("https://www.youtube.com/watch?v=short")).toMatch(/no video in it/);
    expect(err("https://www.instagram.com/verityhomes/")).toMatch(/one Instagram post or reel/);
    expect(err("https://vm.tiktok.com/ZMabc123/")).toMatch(/Short TikTok links/);
    expect(err("https://www.tiktok.com/@verityhomes")).toMatch(/full TikTok link/);
    expect(err("")).toMatch(/Paste a YouTube/);
  });

  it("embeds each provider from its player host, all allowed by next.config.ts frame-src", () => {
    expect(embedUrl("YOUTUBE", "dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
    );
    expect(embedUrl("YOUTUBE", "shorts/dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
    );
    expect(embedUrl("INSTAGRAM", "reel/C1a2B3c4D5e")).toBe(
      "https://www.instagram.com/reel/C1a2B3c4D5e/embed/",
    );
    expect(embedUrl("TIKTOK", "7312345678901234567")).toBe(
      "https://www.tiktok.com/embed/v2/7312345678901234567",
    );
    const config = readFileSync("next.config.ts", "utf8");
    const frameSrc = /"frame-src ([^"]+)"/.exec(config)?.[1] ?? "";
    for (const origin of VIDEO_EMBED_ORIGINS) expect(frameSrc.split(" ")).toContain(origin);
    for (const [p, id] of [["YOUTUBE", "x"], ["INSTAGRAM", "reel/x"], ["TIKTOK", "1"]] as const)
      expect(VIDEO_EMBED_ORIGINS).toContain(new URL(embedUrl(p, id)).origin);
    // no default-src / media-src that could block the Blob video files
    expect(config).not.toMatch(/"(default|media)-src /);
  });

  it("gives upright players to phone clips, reels, TikToks and Shorts", () => {
    const v = (kind: "UPLOAD" | "YOUTUBE" | "INSTAGRAM" | "TIKTOK", w: number | null, h: number | null, externalId: string | null = null) =>
      isVertical({ kind, externalId, width: w, height: h });
    expect(v("UPLOAD", 1080, 1920)).toBe(true);
    expect(v("UPLOAD", 1920, 1080)).toBe(false);
    expect(v("UPLOAD", null, null)).toBe(false);
    expect(v("INSTAGRAM", null, null)).toBe(true);
    expect(v("TIKTOK", null, null)).toBe(true);
    expect(v("YOUTUBE", null, null, "shorts/dQw4w9WgXcQ")).toBe(true);
    expect(v("YOUTUBE", null, null, "dQw4w9WgXcQ")).toBe(false);
  });
});
