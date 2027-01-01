// Growlinkz leads (lib/growlinkz.ts): payload, the answers a visitor sees, live domain only —
// and the phone formats Nigerians type, which the site's own schema must accept.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GROWLINKZ_LEADS_URL,
  LEAD_FAILED,
  LEAD_SENT,
  isLiveHost,
  leadFromForm,
  sendLead,
} from "@/lib/growlinkz";
import { enquirySchema } from "@/lib/validation/enquiry";

function data(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const lead = leadFromForm(data({ name: "Ada", phone: "0803 000 0000" }), "Buying", "/contact");

afterEach(() => vi.unstubAllGlobals());

describe("leadFromForm", () => {
  it("sends the agreed fields, with an empty honeypot", () => {
    expect(
      leadFromForm(
        data({ name: " Ada ", phone: "0803 000 0000", email: "a@b.co", message: "Hi" }),
        "A house",
        "/properties/a-house",
      ),
    ).toEqual({
      name: "Ada",
      phone: "0803 000 0000",
      email: "a@b.co",
      interest: "A house",
      message: "Hi",
      page: "/properties/a-house",
      _gotcha: "",
    });
  });

  it("adds the amount and the inspection request to the message", () => {
    const l = leadFromForm(
      data({ message: "Hi", amount: "₦2,500,000", wantsInspection: "true", _gotcha: "bot" }),
      "Plan",
      "/invest",
    );
    expect(l.message).toBe("Hi\n\nAmount: ₦2,500,000\n\nWould like to book an inspection.");
    expect(l._gotcha).toBe("bot");
  });
});

describe("sendLead", () => {
  const answer = (body: string, status = 200) => {
    const f = vi.fn(async () => new Response(body, { status }));
    vi.stubGlobal("fetch", f);
    return f;
  };

  it("POSTs JSON and thanks the visitor on ok", async () => {
    const f = answer('{"ok":true,"message":"x"}');
    expect(await sendLead(lead)).toEqual({ ok: true, message: LEAD_SENT });
    expect(f).toHaveBeenCalledWith(
      GROWLINKZ_LEADS_URL,
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(lead),
      }),
    );
  });

  it("shows Growlinkz's message when it refuses", async () => {
    answer('{"ok":false,"message":"Enter a valid phone number."}', 400);
    expect(await sendLead(lead)).toEqual({ ok: false, message: "Enter a valid phone number." });
  });

  it("asks to try again on a network error or an unreadable answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    expect(await sendLead(lead)).toEqual({ ok: false, message: LEAD_FAILED });
    answer("<html>", 502);
    expect(await sendLead(lead)).toEqual({ ok: false, message: LEAD_FAILED });
  });
});

it("sends from the live domain only", () => {
  expect(["verityhomes.ng", "www.verityhomes.ng"].every(isLiveHost)).toBe(true);
  expect(["localhost", "x.vercel.app", "verityhomes.ng.evil.com"].some(isLiveHost)).toBe(false);
});

it.each([
  "08030000000",
  "0803 000 0000",
  "0803-000-0000",
  "+2348030000000",
  "+234 803 000 0000",
  "2348030000000",
  "(+234) 803 000 0000",
])("the site accepts the phone format %s", (phone) => {
  const r = enquirySchema.safeParse({ name: "Ada", phone, source: "HOME_PAGE", startedAt: 1 });
  expect(r.data?.phone).toBe("2348030000000");
});
