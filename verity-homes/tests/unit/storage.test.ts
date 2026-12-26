// lib/storage remove() (Unit 14): only Blob-hosted files are deleted; /samples/ seed images and
// anything else are skipped, and the Blob token is read only when there is work to do.
import { beforeEach, describe, expect, it, vi } from "vitest";

const del = vi.fn<(urls: string[], opts: { token: string }) => Promise<void>>(async () => {});
vi.mock("@vercel/blob", () => ({ del }));
type TokenOpts = {
  allowedContentTypes?: string[];
  maximumSizeInBytes?: number;
  addRandomSuffix?: boolean;
};
const handleUpload = vi.fn(
  async (opts: {
    onBeforeGenerateToken: (pathname: string) => Promise<TokenOpts>;
  }) => opts.onBeforeGenerateToken,
);
vi.mock("@vercel/blob/client", () => ({ handleUpload }));
const blobEnv = vi.fn(() => ({ BLOB_READ_WRITE_TOKEN: "test-token" }));
vi.mock("@/lib/env", () => ({ blobEnv }));

const { remove, isBlobUrl, uploadTargetFromPathname, handleImageUpload, UploadRefused } =
  await import("@/lib/storage");
import { MAX_POST_VIDEO_BYTES, VIDEO_CONTENT_TYPES } from "@/lib/post-images";
import { MAX_PHOTO_BYTES, PHOTO_CONTENT_TYPES } from "@/lib/property-photos";
import { MAX_VIDEO_BYTES, VIDEO_CONTENT_TYPES as PROPERTY_VIDEO_TYPES } from "@/lib/property-videos";
const BLOB = "https://abc.public.blob.vercel-storage.com/properties/x.jpg";

beforeEach(() => vi.clearAllMocks());

describe("lib/storage remove()", () => {
  it("skips /samples/ and non-Blob URLs without reading the token", async () => {
    expect(await remove(["/samples/villa.jpg", "https://example.com/a.jpg"])).toEqual({
      removed: 0,
    });
    expect(blobEnv).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it("deletes only the Blob files", async () => {
    expect(await remove(["/samples/villa.jpg", BLOB])).toEqual({ removed: 1 });
    expect(del).toHaveBeenCalledWith([BLOB], { token: "test-token" });
  });

  it("recognises Blob hosts only over https", () => {
    expect(isBlobUrl(BLOB)).toBe(true);
    expect(isBlobUrl("http://abc.public.blob.vercel-storage.com/x.jpg")).toBe(false);
    expect(isBlobUrl("https://blob.vercel-storage.com.evil.com/x.jpg")).toBe(false);
    expect(isBlobUrl("/samples/x.jpg")).toBe(false);
  });

  it("maps inline post videos to the post upload target only inside inline/", () => {
    expect(uploadTargetFromPathname("", "posts/post12345678/inline/tour-Ab12.mp4")).toEqual({
      kind: "post",
      id: "post12345678",
    });
    expect(uploadTargetFromPathname("", "posts/post12345678/inline/tour-Ab12.webm")).toEqual({
      kind: "post",
      id: "post12345678",
    });
    expect(uploadTargetFromPathname("", "posts/post12345678/tour-Ab12.mp4")).toBeNull();
    expect(uploadTargetFromPathname("", "properties/prop12345678/tour-Ab12.mp4")).toBeNull();
  });

  it("allows MP4/WebM up to 25 MB only for inline post videos and keeps images at 10 MB", async () => {
    const req = new Request("http://localhost/api/blob/upload", { method: "POST" });
    const body = { type: "blob.generate-client-token", payload: {} } as never;
    const authorize = vi.fn(async () => {});
    const onBefore = (await handleImageUpload(req, body, authorize)) as unknown as (
      pathname: string,
    ) => Promise<TokenOpts>;

    const videoOpts = await onBefore("posts/post12345678/inline/tour.mp4");
    expect(authorize).toHaveBeenCalledWith({ kind: "post", id: "post12345678" });
    expect(videoOpts).toEqual({
      allowedContentTypes: [...VIDEO_CONTENT_TYPES],
      maximumSizeInBytes: MAX_POST_VIDEO_BYTES,
      addRandomSuffix: true,
    });

    const imageOpts = await onBefore("posts/post12345678/inline/photo.webp");
    expect(imageOpts).toEqual({
      allowedContentTypes: [...PHOTO_CONTENT_TYPES],
      maximumSizeInBytes: MAX_PHOTO_BYTES,
      addRandomSuffix: true,
    });

    await expect(onBefore("posts/post12345678/cover.mp4")).rejects.toBeInstanceOf(UploadRefused);
    await expect(onBefore("properties/prop12345678/tour.mp4")).rejects.toBeInstanceOf(
      UploadRefused,
    );
  });

  it("allows MP4/MOV/WebM up to 200 MB only into a property's videos/ folder (2026-12)", async () => {
    expect(uploadTargetFromPathname("", "properties/prop12345678/videos/tour-Ab12.mov")).toEqual({
      kind: "property-video",
      id: "prop12345678",
    });
    expect(uploadTargetFromPathname("", "properties/prop12345678/videos/x.jpg")).toBeNull();
    const req = new Request("http://localhost/api/blob/upload", { method: "POST" });
    const body = { type: "blob.generate-client-token", payload: {} } as never;
    const authorize = vi.fn(async () => {});
    const onBefore = (await handleImageUpload(req, body, authorize)) as unknown as (
      pathname: string,
    ) => Promise<TokenOpts>;
    expect(await onBefore("properties/prop12345678/videos/img-0412.mov")).toEqual({
      allowedContentTypes: [...PROPERTY_VIDEO_TYPES],
      maximumSizeInBytes: MAX_VIDEO_BYTES,
      addRandomSuffix: true,
    });
    expect(PROPERTY_VIDEO_TYPES).toEqual(["video/mp4", "video/quicktime", "video/webm"]);
    expect(authorize).toHaveBeenCalledWith({ kind: "property-video", id: "prop12345678" });
    // photos keep their own limit
    expect(await onBefore("properties/prop12345678/front.webp")).toMatchObject({
      maximumSizeInBytes: MAX_PHOTO_BYTES,
    });
    await expect(onBefore("properties/prop12345678/videos/nested/a.mp4")).rejects.toBeInstanceOf(
      UploadRefused,
    );
  });
});
