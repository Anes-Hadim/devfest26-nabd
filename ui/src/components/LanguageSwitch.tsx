"use client";

import { useI18n } from "@/i18n";

export default function LanguageSwitch({ className = "" }: { className?: string }) {
  const { t, lang, toggle } = useI18n();
  const target = lang === "fr" ? "ar" : "fr";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={t.switchLabel}
      lang={target}
      className={`h-10 rounded-md border-2 border-rule px-4 text-base font-bold text-ink hover:border-sign hover:text-sign ${
        target === "ar" ? "font-arabic" : "font-sans"
      } ${className}`}
    >
      {t.switchTo}
    </button>
  );
}
