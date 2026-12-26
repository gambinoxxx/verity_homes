import Link from "next/link";
import { GROWLINKZ_URL } from "@/lib/site";
import { cacheLife } from "next/cache";
import { telHref } from "@/lib/contact-links";
import { prefetchFor } from "@/lib/nav";
import type { SiteSettingsView } from "@/lib/db/queries/settings";
import { Brand } from "./brand";
import { NewsletterForm } from "./newsletter-form";
import { CookieSettingsButton } from "./analytics";
import { LANDING_LINKS } from "@/lib/landing-pages";
import styles from "./footer.module.css";

type FooterProps = { settings: SiteSettingsView };

const SOCIALS = [
  {
    key: "instagram",
    label: "Instagram",
    icon: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
      </>
    ),
  },
  {
    key: "facebook",
    label: "Facebook",
    icon: <path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8z" />,
  },
  { key: "x", label: "X", icon: <path d="M4 4l16 16M20 4 4 20" /> },
  {
    key: "linkedin",
    label: "LinkedIn",
    icon: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7" />
      </>
    ),
  },
] as const;

// Request-independent, so it can be prerendered with the rest of the shell.
async function copyrightYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}

export async function Footer({ settings }: FooterProps) {
  const year = await copyrightYear();
  const { phone, email } = settings;

  return (
    <footer className={styles.footer}>
      <div className="container">
        <div className={styles.grid}>
          <div>
            <Brand />
            <p>Homes, land and real estate investment plans — handled with honesty.</p>
            <NewsletterForm />
          </div>
          <div className={styles.links}>
            <h2>Explore</h2>
            <Link href="/properties" prefetch={prefetchFor("/properties")}>
              Properties
            </Link>
            <Link href="/invest" prefetch={prefetchFor("/invest")}>
              Invest
            </Link>
            <Link href="/#services" prefetch={prefetchFor("/#services")}>
              Services
            </Link>
            <Link href="/blog" prefetch={prefetchFor("/blog")}>
              Blog
            </Link>
          </div>
          <div className={styles.links}>
            <h2>Company</h2>
            <Link href="/about" prefetch={prefetchFor("/about")}>
              About
            </Link>
            <Link href="/contact" prefetch={prefetchFor("/contact")}>
              Contact
            </Link>
            <Link href="/privacy" prefetch={prefetchFor("/privacy")}>
              Privacy policy
            </Link>
          </div>
          <div>
            <h2>Get in touch</h2>
            <p className={styles.contact}>
              {phone ? (
                <a href={telHref(phone)} data-contact="phone">
                  {phone}
                </a>
              ) : (
                <span className="ph">Phone number</span>
              )}
              <br />
              {email ? (
                <a href={`mailto:${email}`} data-contact="email">
                  {email}
                </a>
              ) : (
                <span className="ph">Email address</span>
              )}
              <br />
              {settings.officeDisplay}
            </p>
            {/* Only the networks with an address in site settings (Unit 19a). */}
            {SOCIALS.some(({ key }) => settings.socials[key]) ? (
              <div className={styles.socials} data-testid="footer-socials">
                {SOCIALS.map(({ key, label, icon }) => {
                  const url = settings.socials[key];
                  if (!url) return null;
                  return (
                    <a
                      key={key}
                      href={url}
                      aria-label={label}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        aria-hidden="true"
                      >
                        {icon}
                      </svg>
                    </a>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
        {/* Unit 21: links to the SEO / ad landing pages */}
        <nav className={styles.popular} aria-label="Popular searches">
          <h2>Popular searches</h2>
          <ul>
            {LANDING_LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} prefetch={false}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.bottom}>
          <span>
            © {year} {settings.companyName}. All rights reserved.
          </span>
          <span>RC {settings.rcNumber}</span>
          <CookieSettingsButton className={styles.cookieBtn} />
          {/* Developer credit. rel="noopener" without noreferrer on purpose: Growlinkz's
              analytics should see the visit came from Verity. */}
          <a
            className={styles.credit}
            href={GROWLINKZ_URL}
            target="_blank"
            rel="noopener"
            data-testid="growlinkz-credit"
          >
            Website built &amp; grown by <b>Growlinkz</b>
            <span className={styles.creditMore}> · Need a site like this?</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
