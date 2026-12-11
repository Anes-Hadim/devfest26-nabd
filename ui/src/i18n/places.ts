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
  "H-C": { fr: "CHU C", ar: "المستشفى الجامعي ج" },
};

export const deptName = (d: string, lang: "fr" | "ar") => DEPARTMENT_NAMES[d]?.[lang] ?? d;
export const hospitalName = (h: string, lang: "fr" | "ar") => HOSPITAL_NAMES[h]?.[lang] ?? h;
