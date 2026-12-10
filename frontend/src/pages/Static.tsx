import { useParams } from "react-router-dom";

const PAGES: Record<string, { title: string; body: string[] }> = {
  about: {
    title: "About",
    body: [
      "Sheaf is an all-in-one workspace for everyday PDF and document tasks. It is free to use and works completely without an account.",
      "Browser tools run locally using pdf-lib and PDF.js so your files never leave your device. Server tools run inside isolated per-job directories with automatic deletion.",
    ],
  },
  privacy: {
    title: "Privacy Policy",
    body: [
      "Tools marked “On your device” run entirely in your browser tab using WebAssembly/JavaScript. Those files are never uploaded.",
      "Server-side tools validate file headers (magic bytes), write uploads into an isolated randomly named directory (never using your filename on disk), and delete the directory immediately when you download the output or after 30 minutes at the latest.",
      "Server logs never store document content. If you choose to create an optional account, only metadata (tool name, filenames, byte size, and timestamp) is recorded in your history — never file contents.",
      "Your favorites, theme, language preference, and recent tools are stored in your browser's local storage.",
    ],
  },
  terms: {
    title: "Terms",
    body: [
      "Use Sheaf only with documents you own or have permission to process. Do not upload unlawful or malicious content.",
      "Tools are provided as-is without warranty; always keep backups of original documents before applying irreversible edits such as redaction or metadata removal.",
    ],
  },
  contact: {
    title: "Contact",
    body: [
      "Sheaf runs locally or self-hosted via Docker Compose. Report bugs or feature requests in the project repository.",
    ],
  },
};

export default function Static() {
  const { page = "" } = useParams();
  const p = PAGES[page];
  if (!p) return <div className="mx-auto max-w-2xl px-4 py-20 sm:px-6"><h1 className="font-display text-3xl font-bold">Page not found</h1></div>;
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <h1 className="font-display text-4xl font-bold tracking-tight">{p.title}</h1>
      <div className="mt-6 space-y-4 leading-relaxed text-mute">{p.body.map((x) => <p key={x}>{x}</p>)}</div>
    </div>
  );
}
