import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

const en = {
  "hero.title": "Everything You Need to Work With Documents.",
  "hero.sub": "Merge, convert, compress, edit, organize, and secure your documents — all in one place.",
  "hero.drop": "Drop files here",
  "hero.browse": "Choose files",
  "hero.hint": "PDF, Word, Excel, PowerPoint, images, text, or HTML",
  "hero.private": "Files stay in this browser tab until you run a tool.",
  "hero.next": "What do you want to do with these files?",
  "search.placeholder": "Search tools (merge, compress, OCR…)",
  "search.none": "No tool matches that. Try a different word.",
  "section.recent": "Recently used",
  "section.favorites": "Favorites",
  "section.popular": "Popular tools",
  "tag.browser": "On your device",
  "tag.server": "Secure server",
  "tag.ready": "Ready",
  "nav.signin": "Sign in",
  "nav.history": "History",
  "nav.signout": "Sign out",
  "footer.about": "About",
  "footer.privacy": "Privacy Policy",
  "footer.terms": "Terms",
  "footer.contact": "Contact",
} as const;
type Key = keyof typeof en;

const hi: Partial<Record<Key, string>> = {
  "hero.title": "दस्तावेज़ों के साथ काम करने के लिए आपको जो कुछ चाहिए।",
  "hero.sub": "अपने दस्तावेज़ों को एक ही जगह मर्ज, कन्वर्ट, कंप्रेस, एडिट, व्यवस्थित और सुरक्षित करें।",
  "hero.drop": "फ़ाइलें यहाँ छोड़ें",
  "hero.browse": "फ़ाइलें चुनें",
  "hero.hint": "PDF, Word, Excel, PowerPoint, चित्र, टेक्स्ट, या HTML",
  "hero.private": "फ़ाइलें इस ब्राउज़र टैब में ही रहती हैं जब तक आप टूल नहीं चलाते।",
  "hero.next": "आप इन फ़ाइलों के साथ क्या करना चाहते हैं?",
  "search.placeholder": "टूल खोजें (merge, compress, OCR…)",
  "search.none": "कोई टूल नहीं मिला। दूसरा शब्द आज़माएं।",
  "section.popular": "लोकप्रिय टूल",
  "section.recent": "हाल में उपयोग किए गए",
  "section.favorites": "पसंदीदा",
  "tag.browser": "आपके डिवाइस पर",
  "tag.server": "सुरक्षित सर्वर",
  "tag.ready": "तैयार",
  "nav.signin": "साइन इन",
  "nav.history": "इतिहास",
  "nav.signout": "साइन आउट",
};

export const LANGS = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी" },
] as const;
type Lang = (typeof LANGS)[number]["code"];
const dict: Record<Lang, Partial<Record<Key, string>>> = { en, hi };

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: Key) => string }>({
  lang: "en",
  setLang: () => {},
  t: (k) => en[k],
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem("sheaf-lang") as Lang) || "en");
  useEffect(() => {
    localStorage.setItem("sheaf-lang", lang);
    document.documentElement.lang = lang;
  }, [lang]);
  const value = useMemo(() => ({ lang, setLang, t: (k: Key) => dict[lang][k] ?? en[k] }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useI18n = () => useContext(Ctx);
