"use client";

import type { NodeStatus } from "@/api/types";
import { useI18n } from "@/i18n";
import { deptName, hospitalName } from "@/i18n/places";

/** Show both languages so staff can identify their department before signing in. */
export default function DepartmentSign({ status }: { status: NodeStatus | null }) {
  const { t, lang } = useI18n();
  const dept = status?.department;

  return (
    <div>
      <p className="eyebrow mb-3">{t.pcOf}{status ? ` · ${hospitalName(status.hospital, lang)}` : ""}</p>
      {/* the plaque */}
      <div className="relative overflow-hidden rounded-xl bg-sign p-5 lg:p-7 text-white shadow-[0_1px_0_rgb(255_255_255/0.15)_inset,0_18px_40px_-18px_color-mix(in_oklch,var(--color-sign)_70%,transparent)]">
        <span aria-hidden className="absolute start-4 top-4 size-1.5 rounded-full bg-white/35" />
        <span aria-hidden className="absolute end-4 top-4 size-1.5 rounded-full bg-white/35" />
        <span aria-hidden className="absolute bottom-4 start-4 size-1.5 rounded-full bg-white/35" />
        <span aria-hidden className="absolute bottom-4 end-4 size-1.5 rounded-full bg-white/35" />
        {dept ? (
          <>
            <p lang="fr" dir="ltr" className="text-left font-sans text-2xl lg:text-[2rem] font-semibold leading-[1.08] tracking-[-0.02em]">
              {deptName(dept, "fr")}
            </p>
            <div className="my-3 h-px lg:my-4 bg-white/25" aria-hidden />
            <p lang="ar" dir="rtl" className="text-right font-arabic text-xl lg:text-[1.75rem] font-semibold leading-[1.5]">
              {deptName(dept, "ar")}
            </p>
          </>
        ) : (
          <p className="h-20 lg:h-[6.75rem] text-2xl font-semibold text-white/50">…</p>
        )}
      </div>
    </div>
  );
}
