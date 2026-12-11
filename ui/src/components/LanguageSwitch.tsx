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
      className={`h-10 rounded-md border-2 px-4 text-base font-bold ${
        onSign ? "border-white/40 text-white hover:border-white" : "border-rule text-ink hover:border-sign hover:text-sign"
      } ${
        target === "ar" ? "font-arabic" : "font-sans"
      } ${className}`}
    >
      {t.switchTo}
    </button>
  );
}
