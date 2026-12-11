"use client";

import DetailDialog from "./DetailDialog";
import { Tab, Tabs } from "@/components/Tabs";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { api, ApiError } from "@/api/client";
import { displayName, identifier, maskNin, names, updatedMs, type PatientRes } from "@/api/fhir";
import type { Item } from "@/api/types";
import { usePoll } from "@/api/usePoll";
import { useAuth } from "@/auth/AuthContext";
import { Button, Tag } from "@/components/ui";
import { useI18n } from "@/i18n";
import { useFormat } from "@/i18n/format";
import { explainRefusal } from "@/i18n/refusals";
import { deptName, hospitalName } from "@/i18n/places";

const S = {
  title: { fr: "Doublons possibles", ar: "ملفات مكررة محتملة" },
  keep: { fr: "Garder", ar: "الإبقاء" },
  merge: { fr: "Même personne : fusionner", ar: "نفس الشخص: دمج" },
  different: { fr: "Personnes différentes", ar: "أشخاص مختلفون" },
  merging: { fr: "Fusion…", ar: "جار الدمج…" },
  provisional: { fr: "provisoire, sans NIN", ar: "مؤقت، دون رقم وطني" },
  compare: { fr: "Comparer", ar: "مقارنة" },
  given: { fr: "Prénom", ar: "الاسم" },
  family: { fr: "Nom", ar: "اللقب" },
  hospital: { fr: "Hôpital", ar: "المستشفى" },
  service: { fr: "Service", ar: "المصلحة" },
} as const;

const DISMISSED = "nabd.notDuplicates";

export default function PatientDirectory({ byId, children }: { byId: Map<string, Item<PatientRes>>; children: ReactNode }) {
  const { user } = useAuth();
  const check = user?.role === "admission_officer";
  const { t, lang } = useI18n();
  const tr = (k: keyof typeof S, v: Record<string, string> = {}) => S[k][lang].replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
  const list = usePoll(check ? (tok) => api.duplicates(tok) : null, [check], 20000);
  const [dismissed, setDismissed] = useState<string[]>([]);
  useEffect(() => setDismissed(JSON.parse(localStorage.getItem(DISMISSED) ?? "[]")), []);

  const groups = (list.data?.candidates ?? [])
    .map((g) => ({ ...g, id: g.patients.join("+") }))
    .filter((g, index, all) => all.findIndex((other) => other.id === g.id) === index)
    .filter((g) => !dismissed.includes(g.id) && g.patients.every((p) => byId.has(p)));

  const dismiss = (id: string) => {
    const next = [...dismissed, id];
    localStorage.setItem(DISMISSED, JSON.stringify(next));
    setDismissed(next);
  };

  return (
    <Tabs label={t.patients.title}>
      <Tab id="directory" label={groups.length ? (lang === "fr" ? "Tous les patients" : "كل المرضى") : t.patients.title}>
        {children}
      </Tab>
      {check && groups.length > 0 && (
        <Tab id="duplicates" label={tr("title")} count={groups.length} tone="warn" sheet>
          <ul className="divide-y divide-line">
            {groups.map((g) => (
              <Group key={g.id} ids={g.patients} byId={byId} tr={tr} onDone={list.reload} onDismiss={() => dismiss(g.id)} />
            ))}
          </ul>
        </Tab>
      )}
    </Tabs>
  );
}

function Group({
  ids,
  byId,
  tr,
  onDone,
  onDismiss,
}: {
  ids: string[];
  byId: Map<string, Item<PatientRes>>;
  tr: (k: keyof typeof S, v?: Record<string, string>) => string;
  onDone: () => void;
  onDismiss: () => void;
}) {
  const { lang, t } = useI18n();
  const [comparing, setComparing] = useState(false);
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
        await api.command(
          token,
          "patient.updated",
          {
            id,
            active: false,
            link: [{ other: { reference: `Patient/${keep}` }, type: "replaced-by" }],
          },
          {},
          `merge-${id}-${keep}`,
        );
      }
      window.dispatchEvent(new Event("nabd:changed"));
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? (explainRefusal(e.detail, lang) ?? e.detail) : String(e));
    } finally {
      setBusy(false);
    }
  };

  const title = [...new Set(ids.map((id) => displayName(byId.get(id)?.resource)))].join(" / ");
  return (
    <li className="flex items-center justify-between gap-4 px-5 py-2.5">
      <span className="text-sm font-semibold">{title}</span>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setComparing(true)}
        className="min-h-10 text-sm font-medium text-sign underline underline-offset-4"
      >
        {tr("compare")}
      </button>
      {comparing && (
        <DetailDialog wide title={tr("title")} onClose={() => setComparing(false)}>
          <fieldset disabled={busy}>
            <legend className="sr-only">{tr("keep")}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {ids.map((id) => {
                const { resource: p, freshness } = byId.get(id)!;
                const { given, family } = names(p);
                const nin = identifier(p, "urn:dz:nin");
                const sex = p.gender === "male" ? t.common.male : p.gender === "female" ? t.common.female : p.gender ? t.common.other : "";
                const time = updatedMs(p);
                const fields = [
                  [tr("family"), family],
                  [tr("given"), given],
                  [t.patients.colSex, sex],
                  [t.patients.colBorn, p.birthDate && fmt.date(p.birthDate)],
                  [t.patients.colNin, nin ? <bdi dir="ltr">{maskNin(nin)}</bdi> : <Tag tone="warn">{tr("provisional")}</Tag>],
                  [tr("hospital"), hospitalName(id.split("-pat-")[0], lang)],
                  [tr("service"), deptName(freshness.owner, lang)],
                  [t.patients.colUpdated, time && fmt.dateTime(time)],
                  [
                    t.file.localId,
                    <Link href={`/patient/?id=${encodeURIComponent(id)}`} className="text-sign underline">
                      {t.ui.openFile}
                    </Link>,
                  ],
                ] as const;
                return (
                  <div key={id} className={`min-w-0 rounded-lg border p-4 ${keep === id ? "border-sign bg-sign-tint/40" : "border-line"}`}>
                    <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm font-semibold">
                      <input type="radio" name="keep-record" checked={keep === id} onChange={() => setKeep(id)} className="size-4 accent-[var(--color-sign)]" />
                      {tr("keep")} · {displayName(p)}
                    </label>
                    <dl className="space-y-2 text-sm">
                      {fields.map(([key, value]) => (
                        <div key={key} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
                          <dt className="text-ink-soft">{key}</dt>
                          <dd>{value || "—"}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                );
              })}
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="mt-3 rounded-md bg-alert-tint px-3 py-2 text-sm text-alert">
              {error}
            </p>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="quiet" disabled={busy} onClick={onDismiss}>
              {tr("different")}
            </Button>
            <Button onClick={merge} disabled={busy}>
              {busy ? tr("merging") : tr("merge")}
            </Button>
          </div>
        </DetailDialog>
      )}
    </li>
  );
}
