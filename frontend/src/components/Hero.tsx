import { useDropzone } from "react-dropzone";
import { Link } from "react-router-dom";
import { FileText, UploadCloud, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useApp } from "../store/app";
import { suggestForFiles } from "../data/tools";
import { useI18n } from "../i18n";

const MAX_MB = 100;
const ACCEPT = {
  "application/pdf": [".pdf"], "application/msword": [".doc"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/vnd.ms-excel": [".xls"], "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
  "application/vnd.ms-powerpoint": [".ppt"], "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
  "image/jpeg": [".jpg", ".jpeg"], "image/png": [".png"], "text/plain": [".txt", ".md"], "text/html": [".html", ".htm"],
};
const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function Hero() {
  const { tray, addToTray, removeFromTray, clearTray, pushRecent } = useApp();
  const { t } = useI18n();
  const { getRootProps, getInputProps, isDragActive, open, fileRejections } = useDropzone({
    accept: ACCEPT, maxSize: MAX_MB * 1048576, noClick: true, noKeyboard: true, onDrop: addToTray,
  });
  const suggestions = suggestForFiles(tray);

  return (
    <section className="mx-auto max-w-6xl px-4 pb-4 pt-14 sm:px-6 sm:pt-20">
      <h1 className="max-w-3xl font-display text-[2.6rem] font-bold leading-[1.02] tracking-tight sm:text-6xl">{t("hero.title")}</h1>
      <p className="mt-5 max-w-xl text-lg leading-relaxed text-mute">{t("hero.sub")}</p>

      <div
        {...getRootProps()}
        className={`mt-10 rounded-2xl border-2 border-dashed p-6 transition-colors sm:p-8 ${isDragActive ? "border-accent bg-accent/5" : "border-line bg-surface"}`}
      >
        <input {...getInputProps()} aria-label="Upload files" />
        <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-sunk text-accent"><UploadCloud size={24} /></span>
            <div>
              <p className="font-display text-xl font-semibold">{isDragActive ? "Release to add" : t("hero.drop")}</p>
              <p className="text-sm text-mute">{t("hero.hint")}. Up to {MAX_MB} MB each.</p>
            </div>
          </div>
          <button type="button" onClick={open}
            className="h-12 rounded-xl bg-accent px-7 font-display text-base font-semibold text-accent-ink transition hover:brightness-110 active:scale-[0.98]">
            {t("hero.browse")}
          </button>
        </div>
        <p className="mt-4 text-[13px] text-mute">{t("hero.private")}</p>

        {fileRejections.length > 0 && (
          <ul role="alert" className="mt-4 space-y-1 text-sm text-red-600 dark:text-red-400">
            {fileRejections.map(({ file, errors }) => (
              <li key={file.name}>{file.name}: {errors[0].code === "file-too-large" ? `larger than ${MAX_MB} MB.` : "this file type isn't supported."}</li>
            ))}
          </ul>
        )}

        <AnimatePresence initial={false}>
          {tray.length > 0 && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <ul className="mt-6 grid gap-2 sm:grid-cols-2">
                {tray.map((f, i) => (
                  <li key={`${f.name}-${f.size}-${f.lastModified}`} className="flex items-center gap-3 rounded-lg border border-line bg-bg px-3 py-2 text-sm">
                    <FileText size={16} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="text-xs text-mute">{size(f.size)}</span>
                    <button type="button" onClick={() => removeFromTray(i)} aria-label={`Remove ${f.name}`} className="rounded p-1 text-mute hover:bg-sunk hover:text-ink"><X size={14} /></button>
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex items-center justify-between gap-4">
                <p className="font-display text-base font-semibold">{t("hero.next")}</p>
                <button type="button" onClick={clearTray} className="text-sm text-mute underline-offset-2 hover:text-ink hover:underline">Clear all</button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {suggestions.length === 0 && <p className="text-sm text-mute">No tool accepts these file types yet.</p>}
                {suggestions.map((s) => (
                  <Link key={s.id} to={`/tool/${s.id}`} onClick={() => pushRecent(s.id)}
                    className="flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm font-medium hover:border-accent hover:text-accent">
                    <s.icon size={15} /> {s.name}
                  </Link>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
