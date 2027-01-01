// Growlinkz: the tag on every page and the lead sent from the visitor's browser. Leads are only
// sent from the live domain, so Chromium maps www.verityhomes.ng to the local e2e server, and every
// request to Growlinkz is answered here: nothing reaches the real leads list.
import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { GROWLINKZ_KEY, GROWLINKZ_LEADS_URL } from "@/lib/growlinkz";
import { cleanUpE2eRows, countEnquiriesByName, findEnquiryByName } from "./helpers/db";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP www.verityhomes.ng 127.0.0.1"] },
});
test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "needs the local server");

const created: string[] = [];
test.afterAll(async () => {
  await cleanUpE2eRows(created, []);
});

type Answer = { status: number; body: object } | "network error";

/** Opens a page on the mapped live domain; returns the leads Growlinkz "received". */
async function open(page: Page, baseURL: string, path: string, answers: Answer[] = []) {
  const leads: Record<string, string>[] = [];
  const n = () => Math.floor(Math.random() * 250) + 1;
  await page.route("https://www.growlinkz.com/**", async (route) => {
    const req = route.request();
    if (!req.url().startsWith(GROWLINKZ_LEADS_URL)) {
      return route.fulfill({ contentType: "application/javascript", body: "" });
    }
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "Content-Type",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    expect(req.headers()["content-type"]).toBe("application/json");
    leads.push(req.postDataJSON());
    const a = answers.shift() ?? { status: 200, body: { ok: true, message: "Received" } };
    if (a === "network error") return route.abort();
    return route.fulfill({ status: a.status, headers, json: a.body });
  });
  await page.route(`${baseURL.replace("localhost", "www.verityhomes.ng")}/**`, (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        "x-forwarded-for": `203.0.113.${n()}, 10.0.${n()}.${n()}`,
      },
    }),
  );
  await page.goto(baseURL.replace("localhost", "www.verityhomes.ng") + path);
  return leads;
}

function visitor() {
  const name = `[E2E] ${randomUUID().slice(0, 8)}`;
  created.push(name);
  return name;
}

test("the tag is on public, 404 and admin sign-in pages with its key", async ({
  page,
  baseURL,
}) => {
  for (const path of ["/", "/contact", "/no-such-page", "/admin/sign-in"]) {
    await open(page, baseURL!, path);
    const tag = page.locator('script[src="https://www.growlinkz.com/t.js"]');
    await expect(tag, path).toHaveCount(1);
    await expect(tag, path).toHaveAttribute("data-key", GROWLINKZ_KEY);
  }
});

test("a property enquiry is saved here and sent to Growlinkz", async ({ page, baseURL }) => {
  const path = "/properties/sample-contemporary-detached-duplex";
  const leads = await open(page, baseURL!, path);
  const form = page.locator("form#enquiry");
  const name = visitor();
  const title = (await page.locator("h1").innerText()).trim();
  await expect(form.locator('input[name="_gotcha"]')).toHaveValue("");
  await expect(form.locator('input[name="_gotcha"]')).toHaveAttribute("tabindex", "-1");
  await expect(form.locator('input[name="_gotcha"]')).toHaveAttribute("autocomplete", "off");

  // Incomplete: the site's own field errors, nothing sent.
  await form.getByRole("button", { name: "Send enquiry" }).click();
  await expect(form.getByText("Enter your name")).toBeVisible();
  expect(leads).toHaveLength(0);

  await form.getByLabel("Full name").fill(name);
  await form.getByLabel("Phone / WhatsApp").fill("+234 803 000 0000");
  await form.getByRole("button", { name: "Send enquiry" }).click();
  await expect(form.getByRole("status")).toHaveText("Thank you. We'll be in touch soon.", {
    timeout: 20_000,
  });
  await expect(form.getByLabel("Full name")).toHaveValue("");
  expect(leads).toHaveLength(1);
  expect(leads[0]).toMatchObject({ name, phone: "+234 803 000 0000", page: path, _gotcha: "" });
  expect(leads[0]?.interest?.toLowerCase()).toBe(title.toLowerCase());
  expect(await findEnquiryByName(name)).toMatchObject({ phone: "2348030000000" });
});

test("a refusal or network error is shown, and retrying never saves twice", async ({
  page,
  baseURL,
}) => {
  const leads = await open(page, baseURL!, "/contact", [
    { status: 400, body: { ok: false, message: "Please check your phone number." } },
    "network error",
  ]);
  const form = page.locator("#contact-form");
  const name = visitor();
  await form.getByLabel(/First name/).fill(name);
  await form.getByLabel(/Phone/).fill("08030000000");
  const send = form.getByRole("button", { name: "Get a call back" });
  await send.click();
  await expect(form.getByRole("alert")).toHaveText("Please check your phone number.", {
    timeout: 20_000,
  });
  expect(await countEnquiriesByName(name)).toBe(1);
  await send.click();
  await expect(form.getByRole("alert")).toHaveText("That didn't send. Please try again.");
  await expect(form.getByLabel(/First name/)).toHaveValue(name);
  await send.click();
  await expect(form.getByRole("status")).toHaveText("Thank you. We'll be in touch soon.");
  expect(leads.map((l) => l.interest)).toEqual(["Buying", "Buying", "Buying"]);
  expect(await countEnquiriesByName(name)).toBe(1);
});
