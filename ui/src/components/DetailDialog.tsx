"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useI18n } from "@/i18n";
import { IconClose } from "./icons";

/** Native modal focus handling and Escape support for list details. */
export default function DetailDialog({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-auto rounded-xl bg-white text-ink shadow-float backdrop:bg-ink/30 ${wide ? "max-w-3xl" : "max-w-lg"}`}
    >
      <div className="p-5 sm:p-6">
        <header className="mb-4 flex items-center justify-between gap-4">
          <h2 id={id} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            aria-label={t.common.close}
            onClick={onClose}
            className="grid size-9 shrink-0 place-items-center rounded-md text-ink-soft hover:bg-hover"
          >
            <IconClose size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
