"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/api/client";
import { displayName, identifier, maskNin, type PatientRes } from "@/api/fhir";
import type { Item } from "@/api/types";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import { Button, Section, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { explainRefusal } from "@/i18n/refusals";
import { hospitalName } from "@/i18n/places";

const S = {
  title: { fr: "Doublons possibles", ar: "ملفات مكررة محتملة" },
  help: {
    fr: "Même NIN, ou même nom et même date de naissance. Vérifiez avec le patient, puis choisissez le dossier à garder : l'autre y renvoie et disparaît des listes. Rien n'est effacé.",
    ar: "نفس الرقم الوطني، أو نفس الاسم وتاريخ الميلاد. تحققوا مع المريض ثم اختاروا الملف الذي يبقى: يحيل الآخر إليه ويختفي من القوائم. لا يمحى شيء.",
  },
  keep: { fr: "Garder", ar: "الإبقاء" },
  merge: { fr: "Même personne : fusionner", ar: "نفس الشخص: دمج" },
  different: { fr: "Personnes différentes", ar: "أشخاص مختلفون" },
  merging: { fr: "Fusion…", ar: "جار الدمج…" },
  provisional: { fr: "provisoire, sans NIN", ar: "مؤقت، دون رقم وطني" },
  born: { fr: "né(e) le {d}", ar: "مولود في {d}" },
  from: { fr: "créé à {h}", ar: "أنشئ في {h}" },
} as const;

const DISMISSED = "nabd.notDuplicates";

export default function Duplicates({ byId }: { byId: Map<string, Item<PatientRes>> }) {
  const { lang } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string> = {}) => S[k][lang].replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
  const list = usePoll((tok) => api.duplicates(tok), [], 20000);
  const [dismissed, setDismissed] = useState<string[]>([]);
  useEffect(() => setDismissed(JSON.parse(localStorage.getItem(DISMISSED) ?? "[]")), []);

  const groups = (list.data?.candidates ?? [])
    .map((g) => ({ ...g, id: g.patients.join("+") }))
    .filter((g) => !dismissed.includes(g.id) && g.patients.every((p) => byId.has(p)));
  if (groups.length === 0) return null;

  const dismiss = (id: string) => {
    const next = [...dismissed, id];
    localStorage.setItem(DISMISSED, JSON.stringify(next));
    setDismissed(next);
  };

  return (
    <div className="mb-8">
      <Section title={tr("title")} count={groups.length} tone="warn" help={tr("help")}>
        <ul className="divide-y divide-line">
          {groups.map((g) => <Group key={g.id} ids={g.patients} byId={byId} tr={tr} onDone={list.reload} onDismiss={() => dismiss(g.id)} />)}
        </ul>
      </Section>
    </div>
  );
}

function Group({ ids, byId, tr, onDone, onDismiss }: {
  ids: string[]; byId: Map<string, Item<PatientRes>>; tr: (k: keyof typeof S, v?: Record<string, string>) => string;
  onDone: () => void; onDismiss: () => void;
}) {
  const { lang } = useI18n();
  const fmt = useFormat();
  const { token } = useAuth();
  const best = [...ids].sort((a, b) => Number(!identifier(byId.get(a)?.resource, "urn:dz:nin")) - Number(!identifier(byId.get(b)?.resource, "urn:dz:nin")))[0];
  const [keep, setKeep] = useState(best);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const merge = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      for (const id of ids.filter((x) => x !== keep)) {
        await api.command(token, "patient.updated", {
          id, active: false, link: [{ other: { reference: `Patient/${keep}` }, type: "replaced-by" }],
        }, {}, `merge-${id}-${keep}`);
      }
      window.dispatchEvent(new Event("nabd:changed"));
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? explainRefusal(e.detail, lang) ?? e.detail : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="px-5 py-4">
      <fieldset>
        <legend className="sr-only">{tr("keep")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {ids.map((id) => {
            const p = byId.get(id)!.resource;
            const nin = identifier(p, "urn:dz:nin");
            return (
              <label key={id} className={`flex cursor-pointer gap-3 rounded-md border px-3 py-2.5 ${keep === id ? "border-sign bg-sign-tint/50" : "border-line hover:border-rule"}`}>
                <input type="radio" name={`keep-${ids.join()}`} checked={keep === id} onChange={() => setKeep(id)} className="mt-1 accent-[var(--color-sign)]" />
                <span className="min-w-0 text-sm">
                  <Link href={`/patient/?id=${encodeURIComponent(id)}`} className="font-semibold hover:text-sign hover:underline">{displayName(p)}</Link>
                  <span className="block text-ink-soft">
                    {[p.birthDate ? tr("born", { d: fmt.date(p.birthDate) }) : "", tr("from", { h: hospitalName(id.split("-pat-")[0], lang) })].filter(Boolean).join(" · ")}
                  </span>
                  <span className="mt-1 block">{nin ? <span className="num" dir="ltr">NIN {maskNin(nin)}</span> : <Tag tone="warn">{tr("provisional")}</Tag>}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={merge} disabled={busy}>{busy ? tr("merging") : tr("merge")}</Button>
        <Button size="sm" variant="quiet" onClick={onDismiss}>{tr("different")}</Button>
      </div>
      {error && <p role="alert" className="mt-2 rounded-md bg-alert-tint px-3 py-2 text-sm text-alert">{error}</p>}
    </li>
  );
}
