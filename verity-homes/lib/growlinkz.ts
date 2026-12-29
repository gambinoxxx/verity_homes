// Growlinkz (visitor tracking + leads). The tag is in app/layout.tsx; every EnquiryForm sends a
// copy of the enquiry from the visitor's browser once the site's own save has succeeded.
// The key is public by design: it is in the page source and only works from this site's domain.
export const GROWLINKZ_ORIGIN = "https://www.growlinkz.com";
export const GROWLINKZ_KEY = "glk_pmuZITL9_OIBvLKy-c9-21N5SoYCbfGU";
export const GROWLINKZ_LEADS_URL = `${GROWLINKZ_ORIGIN}/api/leads/${GROWLINKZ_KEY}`;

/** Growlinkz's honeypot field. It must stay empty; the site's own one is lib/honeypot.ts. */
export const GROWLINKZ_HONEYPOT = "_gotcha";

export const LEAD_SENT = "Thank you. We'll be in touch soon.";
export const LEAD_FAILED = "That didn't send. Please try again.";

const TIMEOUT_MS = 15_000;

export type GrowlinkzLead = {
  name: string;
  phone: string;
  email: string;
  /** The property title, plan name or enquiry type. */
  interest: string;
  message: string;
  page: string;
  [GROWLINKZ_HONEYPOT]: string;
};

/**
 * Growlinkz only accepts this site's domain. Elsewhere (localhost, e2e, preview deployments)
 * nothing is sent, so test enquiries never reach the real leads list.
 */
export function isLiveHost(hostname: string): boolean {
  return /^(www\.)?verityhomes\.ng$/.test(hostname);
}

/** The lead for a submitted form. The amount and inspection request have no field of their own. */
export function leadFromForm(data: FormData, interest: string, page: string): GrowlinkzLead {
  const text = (name: string) => String(data.get(name) ?? "").trim();
  const amount = text("amount");
  return {
    name: text("name"),
    phone: text("phone"),
    email: text("email"),
    interest,
    message: [
      text("message"),
      amount ? `Amount: ₦${amount.replace(/^(₦|NGN)\s*/i, "")}` : "",
      data.get("wantsInspection") ? "Would like to book an inspection." : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    page,
    [GROWLINKZ_HONEYPOT]: text(GROWLINKZ_HONEYPOT),
  };
}

/** Never throws: a network error, timeout or unreadable answer becomes LEAD_FAILED. */
export async function sendLead(lead: GrowlinkzLead): Promise<{ ok: boolean; message: string }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(GROWLINKZ_LEADS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(lead),
      signal: abort.signal,
    });
    const body = (await res.json()) as { ok?: unknown; message?: unknown } | null;
    if (body?.ok === true) return { ok: true, message: LEAD_SENT };
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    return { ok: false, message: message || LEAD_FAILED };
  } catch {
    return { ok: false, message: LEAD_FAILED };
  } finally {
    clearTimeout(timer);
  }
}
