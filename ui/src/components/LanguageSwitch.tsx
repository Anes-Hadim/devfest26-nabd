"use client";

import { useI18n } from "@/i18n";

export default function LanguageSwitch({ className = "", onSign = false }: { className?: string; onSign?: boolean }) {
  const { t, lang, toggle } = useI18n();
  const target = lang === "fr" ? "ar" : "fr";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={t.switchLabel}
      lang={target}
      className={`h-8 rounded-md px-2.5 text-sm font-medium ${
        onSign ? "text-white hover:bg-white/10" : "bg-white text-ink shadow-panel hover:bg-hover"
      } ${
        target === "ar" ? "font-arabic" : "font-sans"
      } ${className}`}
    >
      {t.switchTo}
    </button>
  );
}
