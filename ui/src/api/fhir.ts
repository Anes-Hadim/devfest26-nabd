import type { Resource } from "./types";

/** Hybrid logical clock "1796979643313.0000.H-A/admission" -> epoch ms. */
export function hlcMs(hlc: string | null | undefined): number | null {
  const n = Number(String(hlc ?? "").split(".")[0]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** "Patient/H-A-pat-123" -> "H-A-pat-123". */
export const refId = (ref: string | null | undefined) => (ref ?? "").split("/").pop() ?? "";

export interface PatientRes extends Resource {
  name?: { family?: string; given?: string[] }[];
  gender?: string;
  birthDate?: string;
  identifier?: { system: string; value: string }[];
  extension?: { url: string; valueReference?: { reference: string } }[];
}

export function names(p: PatientRes | undefined) {
  const n = p?.name?.[0];
  return { family: n?.family ?? "", given: (n?.given ?? []).join(" ") };
}

/** "BENALI Karim": family name in capitals, as on Algerian hospital records. */
export function displayName(p: PatientRes | undefined): string {
  const { family, given } = names(p);
  return [family.toLocaleUpperCase("fr"), given].filter(Boolean).join(" ");
}

export function ageParts(birthDate: string | undefined, now = new Date()) {
  if (!birthDate) return null;
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) return null;
  let years = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) years--;
  if (years >= 2) return { unit: "years" as const, n: years };
  const months = (now.getFullYear() - b.getFullYear()) * 12 + now.getMonth() - b.getMonth();
  if (months >= 1) return { unit: "months" as const, n: months };
  return { unit: "days" as const, n: Math.max(0, Math.floor((now.getTime() - b.getTime()) / 86400000)) };
}

export const identifier = (p: PatientRes | undefined, system: string) =>
  p?.identifier?.find((i) => i.system === system)?.value;

/** Show only the end of the national ID number (minimum necessary on a shared screen). */
export const maskNin = (nin: string | undefined) => (nin ? `•••• ${nin.slice(-4)}` : "");

/** Short human label for any resource (code.text, medication, type…). */
export function label(r: Resource): string {
  const pick = (v: unknown): string | undefined => {
    if (!v || typeof v !== "object") return undefined;
    const c = v as { text?: string; coding?: { display?: string }[] };
    return c.text ?? c.coding?.find((x) => x.display)?.display;
  };
  return (
    pick(r.code) ?? pick(r.medicationCodeableConcept) ?? pick(r.type) ??
    (Array.isArray(r.category) ? pick(r.category[0]) : undefined) ?? r.resourceType
  );
}

/** Value of an Observation as text: "104 /min", "158/94 mmHg". */
export function obsValue(r: Resource): string {
  const q = r.valueQuantity as { value?: number; unit?: string } | undefined;
  if (q?.value !== undefined) return `${q.value}${q.unit ? ` ${q.unit}` : ""}`;
  if (typeof r.valueString === "string") return r.valueString;
  return "";
}

export function author(r: Resource): string | undefined {
  return r.meta?.tag?.find((t) => t.system === "urn:nabd:author")?.code;
}

export const updatedMs = (r: Resource) => hlcMs(r.meta?.lastUpdated);
