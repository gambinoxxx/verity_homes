// lib/actions/property-videos.ts + app/api/blob/upload/route.ts (2026-12): saving an uploaded
// video re-checks the stored file in Blob (type, size — multipart uploads skip Blob's own size
// limit) and deletes anything refused; links are validated; non-admins are refused everywhere.
// Auth, DB and Blob are mocked.
import { beforeEach, describe, expect, it, vi } from "vitest";

class ForbiddenError extends Error {}
const requireAdmin = vi.fn(async () => ({ userId: "user_admin" }));
const adminAccess = vi.fn(async (): Promise<"admin" | "viewer" | "signed-out"> => "admin");
vi.mock("@/lib/auth", () => ({ requireAdmin, adminAccess, ForbiddenError }));
const updateTag = vi.fn();
vi.mock("next/cache", () => ({
  updateTag,
  revalidatePath: vi.fn(),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));
vi.mock("@/lib/db/queries/properties", () => ({ PROPERTIES_TAG: "properties" }));
const insertPropertyVideo = vi.fn(async (_id: string, v: { kind: string; url: string }) => ({
  video: { id: "vid1", kind: v.kind, url: v.url, externalId: null, title: "", contentType: "video/quicktime", sizeBytes: 1, width: null, height: null },
  slug: "home",
}));
vi.mock("@/lib/db/mutations/properties", () => ({ insertPropertyVideo }));
const getVideoUploadState = vi.fn(async () => ({ exists: true, videoCount: 0 }));
vi.mock("@/lib/db/queries/admin-properties", () => ({
  getVideoUploadState,
  getPhotoUploadState: vi.fn(async () => ({ exists: true, photoCount: 0 })),
}));
vi.mock("@/lib/db/queries/admin-posts", () => ({ postExists: vi.fn(async () => true) }));
vi.mock("@/lib/db/queries/admin-trust", () => ({
  partnerExists: vi.fn(async () => true),
  testimonialExists: vi.fn(async () => true),
}));
const blobInfo = vi.fn(async () => ({ size: 80 * 1024 * 1024, contentType: "video/quicktime" }));
const remove = vi.fn(async () => ({ removed: 1 }));
class UploadRefused extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
type Gate = (t: { kind: string; id: string }) => Promise<void>;
let target = { kind: "property-video", id: "cmwdewcs90000vo5m5qhcppl7" };
const handleImageUpload = vi.fn(async (_r: Request, _b: unknown, gate: Gate) => {
  await gate(target);
  return { type: "blob.generate-client-token", clientToken: "t" };
});
vi.mock("@/lib/storage", () => ({
  blobPathPrefix: () => "e2e/",
  isBlobUrl: (u: string) => u.startsWith("https://abc.public.blob.vercel-storage.com/"),
  blobInfo,
  remove,
  UploadRefused,
  blobConfigured: () => true,
  handleImageUpload,
}));

const { addPropertyVideo, addPropertyVideoLink } = await import("@/lib/actions/property-videos");
const { POST } = await import("@/app/api/blob/upload/route");

const ID = "cmwdewcs90000vo5m5qhcppl7";
const pathname = `e2e/properties/${ID}/videos/img-0412-Xy12AbC9.mov`;
const url = `https://abc.public.blob.vercel-storage.com/${pathname}`;
const valid = { propertyId: ID, url, pathname, title: "", width: 1080, height: 1920 };

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockImplementation(async () => ({ userId: "user_admin" }));
  adminAccess.mockImplementation(async () => "admin");
  blobInfo.mockImplementation(async () => ({ size: 80 * 1024 * 1024, contentType: "video/quicktime" }));
  target = { kind: "property-video", id: ID };
});

describe("addPropertyVideo", () => {
  it("saves an 80 MB iPhone .mov with the size and type read from Blob", async () => {
    const res = await addPropertyVideo(valid);
    expect(res).toMatchObject({ ok: true, data: { id: "vid1" } });
    expect(blobInfo).toHaveBeenCalledWith(url);
    expect(insertPropertyVideo).toHaveBeenCalledWith(
      ID,
      {
        kind: "UPLOAD",
        url,
        pathname,
        title: "",
        contentType: "video/quicktime",
        sizeBytes: 80 * 1024 * 1024,
        width: 1080,
        height: 1920,
      },
      5,
    );
    expect(updateTag).toHaveBeenCalledWith("properties");
    expect(remove).not.toHaveBeenCalled();
  });

  it("refuses files outside the property's videos/ folder or off Blob, before any auth or DB", async () => {
    for (const bad of [
      { ...valid, pathname: `e2e/properties/${ID}/front.webp`, url: url.replace(pathname, `e2e/properties/${ID}/front.webp`) },
      { ...valid, pathname: `e2e/properties/otherprop123/videos/a.mp4` },
      { ...valid, url: `https://evil.example/${pathname}` },
      { ...valid, propertyId: "BAD ID" },
    ]) {
      expect(await addPropertyVideo(bad)).toEqual({ ok: false, error: expect.stringMatching(/doesn't look right/) });
    }
    expect(requireAdmin).not.toHaveBeenCalled();
    expect(insertPropertyVideo).not.toHaveBeenCalled();
  });

  it("refuses a non-admin without reading or writing anything", async () => {
    requireAdmin.mockImplementation(async () => {
      throw new ForbiddenError();
    });
    expect(await addPropertyVideo(valid)).toEqual({ ok: false, error: "You don't have permission to do that." });
    expect(blobInfo).not.toHaveBeenCalled();
    expect(insertPropertyVideo).not.toHaveBeenCalled();
  });

  it("deletes and refuses a stored file over 200 MB (multipart skips Blob's size limit)", async () => {
    blobInfo.mockImplementation(async () => ({ size: 250 * 1024 * 1024, contentType: "video/mp4" }));
    expect(await addPropertyVideo(valid)).toEqual({
      ok: false,
      error: "This video is 250 MB — the limit is 200 MB.",
    });
    expect(remove).toHaveBeenCalledWith([url]);
    expect(insertPropertyVideo).not.toHaveBeenCalled();
  });

  it("deletes and refuses a stored file that isn't a video", async () => {
    blobInfo.mockImplementation(async () => ({ size: 1000, contentType: "text/html" }));
    expect(await addPropertyVideo(valid)).toMatchObject({ ok: false });
    expect(remove).toHaveBeenCalledWith([url]);
  });

  it("deletes the file when the property already has 5 videos", async () => {
    insertPropertyVideo.mockImplementationOnce(async () => null as never);
    expect(await addPropertyVideo(valid)).toMatchObject({ ok: false, error: expect.stringMatching(/5 videos/) });
    expect(remove).toHaveBeenCalledWith([url]);
  });
});

describe("addPropertyVideoLink", () => {
  it("saves a YouTube link with its id", async () => {
    const res = await addPropertyVideoLink({ propertyId: ID, link: "https://youtu.be/dQw4w9WgXcQ", title: "Tour" });
    expect(res.ok).toBe(true);
    expect(insertPropertyVideo).toHaveBeenCalledWith(
      ID,
      { kind: "YOUTUBE", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", externalId: "dQw4w9WgXcQ", title: "Tour" },
      5,
    );
  });

  it("refuses other sites and non-admins", async () => {
    expect(await addPropertyVideoLink({ propertyId: ID, link: "https://vimeo.com/1" })).toMatchObject({ ok: false });
    requireAdmin.mockImplementation(async () => {
      throw new ForbiddenError();
    });
    expect(await addPropertyVideoLink({ propertyId: ID, link: "https://youtu.be/dQw4w9WgXcQ" })).toEqual({
      ok: false,
      error: "You don't have permission to do that.",
    });
    expect(insertPropertyVideo).not.toHaveBeenCalled();
  });
});

describe("POST /api/blob/upload for property videos", () => {
  const req = () =>
    new Request("http://localhost/api/blob/upload", {
      method: "POST",
      body: JSON.stringify({ type: "blob.generate-client-token", payload: {} }),
    });

  it("answers 401 signed out and 403 for a non-admin, before any upload rules", async () => {
    adminAccess.mockImplementation(async () => "signed-out");
    expect((await POST(req())).status).toBe(401);
    adminAccess.mockImplementation(async () => "viewer");
    expect((await POST(req())).status).toBe(403);
    expect(handleImageUpload).not.toHaveBeenCalled();
  });

  it("issues a token while the property has room, 409 at 5 videos, 404 when it's gone", async () => {
    expect((await POST(req())).status).toBe(200);
    expect(getVideoUploadState).toHaveBeenCalledWith(ID);
    getVideoUploadState.mockImplementationOnce(async () => ({ exists: true, videoCount: 5 }));
    const full = await POST(req());
    expect(full.status).toBe(409);
    expect(await full.json()).toEqual({ error: "A property can have up to 5 videos." });
    getVideoUploadState.mockImplementationOnce(async () => ({ exists: false, videoCount: 0 }));
    expect((await POST(req())).status).toBe(404);
  });
});
