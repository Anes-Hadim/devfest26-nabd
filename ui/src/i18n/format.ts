"use client";

import { useMemo } from "react";
import { useI18n } from "./index";

const LOCALE = { fr: "fr-DZ", ar: "ar-DZ" } as const;

/** Dates and relative times in the interface language (ar-DZ keeps Latin digits). */
export function useFormat() {
  const { lang } = useI18n();
  return useMemo(() => {
    const loc = LOCALE[lang];
    const rel = new Intl.RelativeTimeFormat(loc, { numeric: "auto", style: "short" });
    const dShort = new Intl.DateTimeFormat(loc, { day: "2-digit", month: "2-digit", year: "numeric" });
    const dLong = new Intl.DateTimeFormat(loc, { weekday: "long", day: "numeric", month: "long" });
    const dt = new Intl.DateTimeFormat(loc, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const tm = new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    const hm = new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const num = new Intl.NumberFormat(loc);
    return {
      /** "il y a 3 min" */
      ago(ms: number | null | undefined, now = Date.now()): string {
        if (!ms) return "";
        const s = Math.round((ms - now) / 1000);
        const a = Math.abs(s);
        if (a < 60) return rel.format(s, "second");
        if (a < 3600) return rel.format(Math.round(s / 60), "minute");
        if (a < 86400) return rel.format(Math.round(s / 3600), "hour");
        return rel.format(Math.round(s / 86400), "day");
      },
      /** a duration in seconds, "12 s", "3 min" */
      duration(sec: number): string {
        const r = new Intl.NumberFormat(loc, { maximumFractionDigits: 0 });
        if (sec < 60) return `${r.format(sec)} s`;
        if (sec < 3600) return `${r.format(sec / 60)} min`;
        return `${r.format(sec / 3600)} h`;
      },
      date: (ms: number | string) => dShort.format(new Date(ms)),
      longDate: (ms: number) => dLong.format(new Date(ms)),
      dateTime: (ms: number) => dt.format(new Date(ms)),
      time: (ms: number) => tm.format(new Date(ms)),
      hm: (ms: number) => hm.format(new Date(ms)),
      num: (n: number) => num.format(n),
    };
  }, [lang]);
}
