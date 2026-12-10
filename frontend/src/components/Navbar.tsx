import { useState } from "react";
import { Link } from "react-router-dom";
import { Code2, History, LogOut, Moon, Sun, User } from "lucide-react";
import { Logo } from "./Logo";
import { ToolSearch } from "./ToolSearch";
import { AuthModal } from "./AuthModal";
import { useTheme } from "../hooks/useTheme";
import { LANGS, useI18n } from "../i18n";
import { useApp } from "../store/app";

export function Navbar() {
  const { dark, toggle } = useTheme();
  const { lang, setLang, t } = useI18n();
  const { user, signOut } = useApp();
  const [authOpen, setAuthOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-2.5 sm:h-16 sm:flex-nowrap sm:gap-4 sm:px-6 sm:py-0">
          <Link to="/" aria-label="Sheaf Home" className="flex shrink-0 items-center gap-2.5 font-display text-xl font-bold tracking-tight">
            <Logo /> <span>Sheaf</span>
          </Link>
          <div className="order-last w-full sm:order-none sm:mx-auto sm:w-full sm:max-w-md sm:flex-1 sm:min-w-0">
            <ToolSearch />
          </div>
          <div className="ml-auto flex items-center gap-1.5 sm:ml-0 sm:gap-2">
            <Link
              to="/developer"
              aria-label="Know About Developer"
              title="Know About Developer"
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-sm font-medium text-ink transition hover:border-accent hover:text-accent"
            >
              <Code2 size={15} className="text-accent" />
              <span className="hidden md:inline">Know About Developer</span>
            </Link>
            <select
              aria-label="Interface language"
              value={lang}
              onChange={(e) => setLang(e.target.value as "en" | "hi")}
              className="h-9 shrink-0 rounded-lg border border-line bg-surface px-2 text-sm"
            >
              {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
            <button
              type="button"
              onClick={toggle}
              aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface hover:border-accent"
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {user ? (
              <div className="flex items-center gap-1.5">
                <Link
                  to="/history"
                  title={t("nav.history")}
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-sm hover:border-accent"
                >
                  <History size={15} className="text-accent" />
                  <span className="hidden md:inline">{t("nav.history")}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => signOut()}
                  title={`${t("nav.signout")} (${user.email})`}
                  aria-label={t("nav.signout")}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface hover:border-accent"
                >
                  <LogOut size={15} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                aria-label={t("nav.signin")}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-sm hover:border-accent"
              >
                <User size={15} />
                <span className="hidden sm:inline">{t("nav.signin")}</span>
              </button>
            )}
          </div>
        </div>
      </header>
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
}
