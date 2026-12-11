// Department and hospital names in both languages. The department sign shows
// both at once (like the bilingual signs in Algerian hospitals), whatever the
// interface language, so these live outside the fr/ar dictionaries.

export const DEPARTMENT_NAMES: Record<string, { fr: string; ar: string }> = {
  admission: { fr: "Admission et urgences", ar: "الاستقبال والاستعجالات" },
  ward: { fr: "Cardiologie", ar: "أمراض القلب" },
  lab: { fr: "Laboratoire", ar: "المخبر" },
  pharmacy: { fr: "Pharmacie", ar: "الصيدلية" },
  surgery: { fr: "Bloc opératoire", ar: "غرفة العمليات" },
  radiology: { fr: "Radiologie", ar: "الأشعة" },
  maternity: { fr: "Maternité", ar: "الأمومة والتوليد" },
};

export const HOSPITAL_NAMES: Record<string, { fr: string; ar: string }> = {
  "H-A": { fr: "CHU A, Alger", ar: "المستشفى الجامعي أ، الجزائر" },
  "H-B": { fr: "CHU B", ar: "المستشفى الجامعي ب" },
  "H-C": { fr: "EHS C", ar: "المؤسسة الاستشفائية المتخصصة ج" },
};

// A hospital may name its departments itself (config/<hospital>.json, organisation.labels),
// e.g. "Urgences médico-chirurgicales" or "Médecine interne"; those names win.
let custom: Record<string, { fr?: string; ar?: string }> = {};
export function setDepartmentLabels(labels: Record<string, { fr?: string; ar?: string }> | undefined) {
  custom = labels ?? {};
}

export const deptName = (d: string, lang: "fr" | "ar") => custom[d]?.[lang] ?? DEPARTMENT_NAMES[d]?.[lang] ?? d;
export const hospitalName = (h: string, lang: "fr" | "ar") => HOSPITAL_NAMES[h]?.[lang] ?? h;

// Pools are named by the department that defines them (data, often English in
// the demo fixtures). Known ones are shown in the interface language.
export const POOL_NAMES: Record<string, { fr: string; ar: string }> = {
  "beds-cardio": { fr: "Lits de cardiologie", ar: "أسرة أمراض القلب" },
  "beds-maternity": { fr: "Lits de maternité", ar: "أسرة الأمومة" },
  "beds-surgery": { fr: "Lits de chirurgie", ar: "أسرة الجراحة" },
  "or-rooms": { fr: "Salles d'opération", ar: "قاعات العمليات" },
};
export const poolName = (id: string, label: string | null | undefined, lang: "fr" | "ar") => POOL_NAMES[id]?.[lang] ?? label ?? id;
