import { Link } from "react-router-dom";
import { ShieldCheck, Sparkles, ArrowUpRight } from "lucide-react";
import { useI18n } from "../i18n";
import { TOOLS } from "../data/tools";
import { Logo } from "./Logo";

const QUICK_TOOLS = [
  { id: "merge-pdf", label: "Merge PDF" },
  { id: "compress-pdf", label: "Compress PDF" },
  { id: "ocr-pdf", label: "OCR & Scan" },
  { id: "sign-pdf", label: "Sign PDF" },
  { id: "pdf-to-word", label: "PDF to Word" },
];

const CATEGORY_LINKS = [
  { href: "/#organize", label: "Organize PDF" },
  { href: "/#optimize", label: "Optimize & Compress" },
  { href: "/#to-pdf", label: "Convert to PDF" },
  { href: "/#security", label: "Security & Redact" },
  { href: "/#smart", label: "Smart & OCR Tools" },
];

export function Footer() {
  const { t } = useI18n();
  const year = new Date().getFullYear();

  return (
    <footer className="relative mt-24 border-t border-line bg-surface/70 backdrop-blur">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/60 to-transparent" />

      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
          {/* Brand & Status */}
          <div className="space-y-4">
            <Link to="/" className="inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-ink">
              <Logo className="h-8 w-8" />
              <span>Sheaf</span>
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-mute">
              All-in-one document studio. Process PDFs, Office files, and scans locally in your browser or on ephemeral zero-retention workers.
            </p>
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-bg px-3 py-1.5 text-xs font-medium text-ink">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
              </span>
              <ShieldCheck size={13} className="text-accent" />
              <span>Privacy-first · No account required</span>
            </div>
          </div>

          {/* Popular Tools */}
          <div>
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-ink">Popular Tools</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-mute">
              {QUICK_TOOLS.map((item) => (
                <li key={item.id}>
                  <Link
                    to={`/tool/${item.id}`}
                    className="group inline-flex items-center gap-1 transition hover:text-accent"
                  >
                    <span>{item.label}</span>
                    <ArrowUpRight size={13} className="opacity-0 transition-opacity group-hover:opacity-100" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Workspace */}
          <div>
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-ink">Workspace</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-mute">
              {CATEGORY_LINKS.map((cat) => (
                <li key={cat.href}>
                  <a href={cat.href} className="transition hover:text-accent">
                    {cat.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal & Info */}
          <div>
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-ink">Project</h3>
            <nav aria-label="Footer" className="mt-4 flex flex-col space-y-2.5 text-sm text-mute">
              <Link to="/developer" className="transition hover:text-accent">Know About Developer</Link>
              <Link to="/about" className="transition hover:text-accent">{t("footer.about")}</Link>
              <Link to="/privacy" className="transition hover:text-accent">{t("footer.privacy")}</Link>
              <Link to="/terms" className="transition hover:text-accent">{t("footer.terms")}</Link>
              <Link to="/contact" className="transition hover:text-accent">{t("footer.contact")}</Link>
            </nav>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-line pt-6 text-xs text-mute sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <span>© {year} Sheaf. All rights reserved.</span>
            <span className="hidden text-line sm:inline">•</span>
            <span className="inline-flex items-center gap-1 text-mute">
              <Sparkles size={12} className="text-accent" /> {TOOLS.length} tools ready
            </span>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-line bg-bg px-3.5 py-1.5 text-xs font-medium text-ink shadow-sm">
            <span>
              Designed with{" "}
              <span role="img" aria-label="love" className="text-red-500">
                ❤️
              </span>{" "}
              by Ashish kumar
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
