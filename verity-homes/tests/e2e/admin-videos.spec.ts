import { randomUUID } from "node:crypto";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { blobExists, deleteE2ePhotos } from "./helpers/blob";
import { cleanUpE2eProperties, insertE2eProperty, propertyVideos } from "./helpers/db";
import { storageStateFor } from "./setup/clerk-users";
import { readyForm, saveAndWaitForRemount } from "./helpers/editor";

// 2026-12: property videos end to end, against the TEST database and the Blob store (files
// under e2e/properties/<id>/videos/, all removed afterwards). Runs on admin-desktop and
// admin-mobile: upload a small upright MP4 and an iPhone-style .mov → save → both play on the
// public property page → remove one → save → gone from the page and from Blob.

const FIXTURES = path.resolve("tests/e2e/fixtures");
const created: { id: string; title: string }[] = [];

test.afterAll(async () => {
  for (const p of created) await deleteE2ePhotos(p.id); // whole e2e/properties/<id>/ folder
  await cleanUpE2eProperties(created.map((p) => p.title));
});

const editor = (page: Page) => readyForm(page, "Property editor");

/** Plays the video muted and waits until time has moved: the browser really decoded it. */
async function expectPlays(page: Page, index: number) {
  const video = page.getByTestId("property-video").nth(index);
  await video.scrollIntoViewIfNeeded();
  await expect
    .poll(
      () =>
        video.evaluate(async (v: HTMLVideoElement) => {
          v.muted = true;
          try {
            await v.play();
          } catch {
            return -1;
          }
          await new Promise((r) => setTimeout(r, 400));
          return v.currentTime;
        }),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0);
}

test.describe("signed-in admin", () => {
  test.use({ storageState: storageStateFor("admin") });

  test("upload MP4 + iPhone MOV → save → they play on the public page → remove one → gone from page and Blob", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const token = randomUUID().slice(0, 8);
    const title = `[SAMPLE] E2E Videos ${token}`;
    const p = await insertE2eProperty(title, `sample-e2e-videos-${token}`);
    created.push({ id: p.id, title });

    await page.goto(`/admin/properties/${p.id}`);
    const panel = editor(page).getByRole("region", { name: /^Videos/ });
    await expect(panel.getByText("MP4, MOV (iPhone) or WebM · up to 200 MB each")).toBeVisible();

    // ---- Upload (no photo resize step; straight to Blob; row saved by addPropertyVideo) ----
    await panel
      .getByTestId("video-file-input")
      .setInputFiles([path.join(FIXTURES, "tour-upright.mp4"), path.join(FIXTURES, "iphone-clip.mov")]);
    const uploads = panel.getByRole("list", { name: "Video uploads" });
    await expect(uploads.locator('li[data-status="done"]')).toHaveCount(2, { timeout: 90_000 });
    await expect(uploads).toContainText("tour-upright.mp4");
    await expect(uploads).toContainText(/\(\d+ KB\)/); // the file size is shown
    const list = panel.getByRole("list", { name: "Videos" });
    await expect(list.getByRole("listitem")).toHaveCount(2);

    const rows = await propertyVideos(p.id);
    expect(rows.map((r) => [r.kind, r.contentType])).toEqual([
      ["UPLOAD", "video/mp4"],
      ["UPLOAD", "video/quicktime"],
    ]);
    for (const r of rows)
      expect(r.url).toMatch(new RegExp(`\\.public\\.blob\\.vercel-storage\\.com/e2e/properties/${p.id}/videos/`));
    expect(rows[0]).toMatchObject({ width: 360, height: 640 }); // read from the file: upright
    expect(rows[1]!.sizeBytes).toBeGreaterThan(1000);
    const [mp4, mov] = rows;

    // ---- Caption + save ----
    await list.getByLabel("Caption (optional)").first().fill("Walk-through of the living room");
    await saveAndWaitForRemount(page, editor(page), editor(page).getByRole("button", { name: "Save changes" }));
    await expect.poll(async () => (await propertyVideos(p.id))[0]?.title).toBe("Walk-through of the living room");

    // ---- Public page: real <video> players that play (MP4, and the .mov via its mp4 source) ----
    const pub = await browser.newPage();
    await pub.goto(`/properties/${p.slug}`);
    const section = pub.getByRole("region", { name: "Videos" });
    await expect(section.getByTestId("property-video")).toHaveCount(2);
    const first = section.getByTestId("property-video").first();
    await expect(first).toHaveAttribute("controls", "");
    await expect(first).toHaveAttribute("preload", "metadata");
    await expect(first).toHaveAttribute("playsinline", "");
    expect(await first.getAttribute("autoplay")).toBeNull();
    await expect(section.getByText("Walk-through of the living room")).toBeVisible();
    await expectPlays(pub, 0);
    await expectPlays(pub, 1);

    // ---- Remove the MP4 → save → gone from the page, the database and Blob ----
    await list.getByRole("button", { name: "Remove video 1" }).click();
    await saveAndWaitForRemount(page, editor(page), editor(page).getByRole("button", { name: "Save changes" }));
    await expect.poll(async () => (await propertyVideos(p.id)).map((r) => r.id)).toEqual([mov!.id]);
    await expect.poll(() => blobExists(mp4!.url), { timeout: 20_000 }).toBe(false);
    expect(await blobExists(mov!.url)).toBe(true);
    await expect
      .poll(async () => {
        await pub.goto(`/properties/${p.slug}`);
        return pub.getByTestId("property-video").count();
      })
      .toBe(1);
    await pub.close();
  });
});
