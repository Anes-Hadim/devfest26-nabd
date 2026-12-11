// The forms of the action panel. Each one builds the FHIR resource and body that
// POST /commands expects (docs/API.md, scripts/demo_journey.py), so the panel
// stays generic. Only operations with a form here are offered; the server still
// checks every rule (role, department, bed holder, consent, stock, four eyes).

import { refId } from "@/api/fhir";
import type { Grant, Order, Pool } from "@/api/types";

type L = { fr: string; ar: string };
const ref = (type: string, id: string) => ({ reference: `${type}/${id}` });

type When = { when?: (v: Record<string, string>, c: Ctx) => boolean };
export type Field = When & (
  | { key: string; kind: "text" | "date" | "datetime" | "number" | "textarea"; label: L; required?: boolean; suggest?: string[]; hint?: L; dir?: "ltr"; initial?: () => string }
  | { key: string; kind: "select"; label: L; required?: boolean; options: { value: string; label: L }[]; hint?: L }
  /** one of this patient's open orders of these types (pre-filled when opened from a worklist row) */
  | { key: "order"; kind: "order"; label: L; orderTypes: string[]; required: boolean }
  /** a free unit this department controls: a bed, or an operating-room slot */
  | { key: string; kind: "unit"; label: L; pools: "beds" | "rooms"; required: true }
  /** a counted stock this department owns (pharmacy, blood bank) */
  | { key: string; kind: "stock"; label: L; required: true }
  /** a quota of stock another department entrusted to this one */
  | { key: string; kind: "grant"; label: L; required: true; any?: boolean }
  /** a pool this department owns (to lend from) */
  | { key: string; kind: "pool"; label: L; required: true }
  /** several free units of the chosen pool that this department holds, to lend */
  | { key: string; kind: "units"; label: L; required: true; pool: string }
  /** an occupied unit this department controls (to free) */
  | { key: string; kind: "occupied"; label: L; required: true }
  | { key: string; kind: "hospital"; label: L; required: true }
  | { key: string; kind: "check"; label: L; hint?: L }
);

export interface Ctx {
  patient: string | null;
  patientName: string;
  /** the patient as this PC has it (for corrections) */
  patientRes?: Record<string, unknown>;
  encounter: string | null;
  orders: Order[];
  pools: Pool[];
  grants: Grant[];
  department: string;
  hospital: string;
  reports: string[];
}

export type Group = "admin" | "care" | "orders" | "lab" | "pharmacy" | "surgery" | "maternity" | "stay" | "stock";

export interface Spec {
  type: string;
  /** what the button says: a verb, not the name of the event */
  label: L;
  /** one line under the title: what happens when you press "Enregistrer" */
  help?: L;
  /** Keep essential warnings visible on the form as well as in the guide. */
  showWarning?: boolean;
  group: Group;
  needsPatient: boolean;
  needsEncounter?: boolean;
  fields: Field[];
  /** starting values taken from the current patient record */
  prefill?: (p: Record<string, unknown>) => Record<string, string>;
  build: (v: Record<string, string>, c: Ctx) => { resource: Record<string, unknown>; body?: Record<string, unknown> };
}

export const GROUPS: Record<Group, L> = {
  admin: { fr: "Admission et état civil", ar: "القبول والحالة المدنية" },
  care: { fr: "Soins", ar: "العلاج" },
  orders: { fr: "Demandes et prescriptions", ar: "الطلبات والوصفات" },
  lab: { fr: "Laboratoire et banque de sang", ar: "المخبر وبنك الدم" },
  pharmacy: { fr: "Médicaments", ar: "الأدوية" },
  surgery: { fr: "Bloc opératoire", ar: "غرفة العمليات" },
  maternity: { fr: "Maternité", ar: "الأمومة" },
  stay: { fr: "Séjour, lits et transferts", ar: "الإقامة والأسرة والتحويل" },
  stock: { fr: "Lits, salles et stock du service", ar: "أسرة وقاعات ومخزون المصلحة" },
};

/** The worklist's next step (nabd/core/worklist.py FLOWS) → the operation that completes it. */
export const NEXT_STEP: Record<string, string> = {
  "specimen collected": "specimen.collected",
  "result entered": "lab.result.entered",
  "result verified and released": "lab.result.verified",
  "exam scheduled": "imaging.scheduled",
  "report released": "imaging.report.released",
  "consent signed": "consent.recorded",
  "consent: the patient refused (signed declaration on file)": "consent.recorded",
  "operating room booked": "surgery.scheduled",
  "readiness recorded": "surgery.readiness.recorded",
  "cross-match done": "blood.crossmatched",
  "blood units issued": "blood.issued",
  "birth declared to the civil registrar": "birth.declared",
  "death declared to the civil registrar": "death.declared",
  "dispensed by the pharmacy": "medication.dispensed",
  "given to the patient": "medication.administered",
};

const VITALS: { value: string; unit: string; label: L }[] = [
  { value: "Heart rate", unit: "/min", label: { fr: "Fréquence cardiaque (/min)", ar: "نبض القلب (/د)" } },
  { value: "Systolic blood pressure", unit: "mmHg", label: { fr: "Tension systolique (mmHg)", ar: "الضغط الانقباضي (ملم زئبق)" } },
  { value: "Diastolic blood pressure", unit: "mmHg", label: { fr: "Tension diastolique (mmHg)", ar: "الضغط الانبساطي (ملم زئبق)" } },
  { value: "Body temperature", unit: "°C", label: { fr: "Température (°C)", ar: "درجة الحرارة (°م)" } },
  { value: "Oxygen saturation", unit: "%", label: { fr: "Saturation SpO₂ (%)", ar: "تشبع الأكسجين (%)" } },
  { value: "Respiratory rate", unit: "/min", label: { fr: "Fréquence respiratoire (/min)", ar: "معدل التنفس (/د)" } },
  { value: "Capillary glucose", unit: "g/L", label: { fr: "Glycémie capillaire (g/L)", ar: "سكر الدم الشعيري (غ/ل)" } },
];

const PARTOGRAM: { value: string; unit: string; label: L }[] = [
  { value: "Cervical dilatation", unit: "cm", label: { fr: "Dilatation du col (cm)", ar: "اتساع عنق الرحم (سم)" } },
  { value: "Fetal heart rate", unit: "/min", label: { fr: "Rythme cardiaque fœtal (/min)", ar: "نبض الجنين (/د)" } },
  { value: "Contractions per 10 min", unit: "/10 min", label: { fr: "Contractions (/10 min)", ar: "التقلصات (/10 د)" } },
  { value: "Fetal head descent", unit: "/5", label: { fr: "Descente de la tête (/5)", ar: "نزول الرأس (/5)" } },
];

const ALL_DEPTS: { value: string; label: L }[] = [
  { value: "admission", label: { fr: "Admission et urgences", ar: "الاستقبال والاستعجالات" } },
  { value: "ward", label: { fr: "Cardiologie", ar: "أمراض القلب" } },
  { value: "lab", label: { fr: "Laboratoire", ar: "المخبر" } },
  { value: "pharmacy", label: { fr: "Pharmacie", ar: "الصيدلية" } },
  { value: "surgery", label: { fr: "Bloc opératoire", ar: "غرفة العمليات" } },
  { value: "radiology", label: { fr: "Radiologie", ar: "الأشعة" } },
  { value: "maternity", label: { fr: "Maternité", ar: "الأمومة والتوليد" } },
];

const DEPTS: { value: string; label: L }[] = [
  { value: "ward", label: { fr: "Cardiologie", ar: "أمراض القلب" } },
  { value: "surgery", label: { fr: "Bloc opératoire", ar: "غرفة العمليات" } },
  { value: "maternity", label: { fr: "Maternité", ar: "الأمومة والتوليد" } },
  { value: "admission", label: { fr: "Admission et urgences", ar: "الاستقبال والاستعجالات" } },
];

const ORDER: Field = { key: "order", kind: "order", orderTypes: [], label: { fr: "Demande concernée", ar: "الطلب المعني" }, required: true };
const order = (...types: string[]): Field => ({ ...ORDER, orderTypes: types } as Field);
const nowLocal = () => {
  const d = new Date(Date.now() + 3600_000);
  d.setMinutes(0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const subject = (c: Ctx) => ref("Patient", c.patient!);
const withEncounter = (c: Ctx) => (c.encounter ? { encounter: ref("Encounter", c.encounter) } : {});
const theOrder = (v: Record<string, string>, c: Ctx) => c.orders.find((o) => o.order.ref === v.order);
const what = (v: Record<string, string>, c: Ctx, fallback: string) => theOrder(v, c)?.order.what ?? fallback;
const free = (s: string) => s.trim();

export const SPECS: Spec[] = [
  // ------------------------------------------------------------- admission
  {
    type: "patient.registered",
    label: { fr: "Enregistrer un patient", ar: "تسجيل مريض" },
    help: { fr: "Fonctionne même sans réseau : le dossier est créé sur ce poste et partagé ensuite.", ar: "يعمل حتى دون شبكة: ينشأ الملف على هذا الجهاز ثم يشارك." },
    group: "admin",
    needsPatient: false,
    fields: [
      { key: "family", kind: "text", label: { fr: "Nom", ar: "اللقب" }, required: true },
      { key: "given", kind: "text", label: { fr: "Prénom", ar: "الاسم" }, required: true },
      {
        key: "gender", kind: "select", label: { fr: "Sexe", ar: "الجنس" }, required: true,
        options: [
          { value: "female", label: { fr: "Femme", ar: "أنثى" } },
          { value: "male", label: { fr: "Homme", ar: "ذكر" } },
        ],
      },
      { key: "birthDate", kind: "date", label: { fr: "Date de naissance", ar: "تاريخ الميلاد" } },
      {
        key: "nin", kind: "text", dir: "ltr", label: { fr: "NIN (numéro d'identification national)", ar: "رقم التعريف الوطني" },
        hint: { fr: "Sans NIN, le dossier reste provisoire ; il pourra être rapproché plus tard.", ar: "بدونه يبقى الملف مؤقتا ويمكن ربطه لاحقا." },
      },
    ],
    build: (v) => ({
      resource: {
        name: [{ family: free(v.family), given: [free(v.given)] }],
        gender: v.gender,
        ...(v.birthDate ? { birthDate: v.birthDate } : {}),
        ...(v.nin ? { identifier: [{ system: "urn:dz:nin", value: v.nin.replace(/\s/g, "") }] } : {}),
      },
    }),
  },
  {
    type: "patient.updated",
    label: { fr: "Corriger l'identité", ar: "تصحيح الهوية" },
    help: {
      fr: "Pour ajouter le NIN d'un dossier provisoire ou corriger une faute. Le NIN ajouté permet de retrouver les doublons.",
      ar: "لإضافة الرقم الوطني لملف مؤقت أو تصحيح خطأ. يسمح الرقم المضاف بإيجاد الملفات المكررة.",
    },
    group: "admin",
    needsPatient: true,
    prefill: (r) => {
      const n = (r.name as { family?: string; given?: string[] }[] | undefined)?.[0];
      const nin = (r.identifier as { system?: string; value?: string }[] | undefined)?.find((i) => i.system === "urn:dz:nin")?.value;
      return { family: n?.family ?? "", given: (n?.given ?? []).join(" "), birthDate: String(r.birthDate ?? ""), nin: nin ?? "" };
    },
    fields: [
      { key: "family", kind: "text", label: { fr: "Nom", ar: "اللقب" }, required: true },
      { key: "given", kind: "text", label: { fr: "Prénom", ar: "الاسم" }, required: true },
      { key: "birthDate", kind: "date", label: { fr: "Date de naissance", ar: "تاريخ الميلاد" } },
      { key: "nin", kind: "text", dir: "ltr", label: { fr: "NIN", ar: "رقم التعريف الوطني" } },
    ],
    build: (v, c) => {
      const kept = ((c.patientRes?.identifier as { system?: string }[] | undefined) ?? []).filter((i) => i.system !== "urn:dz:nin" && i.system !== "urn:nabd:match");
      return {
        resource: {
          id: c.patient,
          name: [{ family: free(v.family), given: [free(v.given)] }],
          ...(v.birthDate ? { birthDate: v.birthDate } : {}),
          identifier: [...kept, ...(v.nin?.trim() ? [{ system: "urn:dz:nin", value: v.nin.replace(/\s/g, "") }] : [])],
        },
      };
    },
  },
  {
    type: "coverage.recorded",
    label: { fr: "Enregistrer la couverture sociale", ar: "تسجيل التغطية الاجتماعية" },
    help: { fr: "Les soins n'attendent pas : la couverture peut être saisie après.", ar: "العلاج لا ينتظر: يمكن إدخال التغطية لاحقا." },
    group: "admin",
    needsPatient: true,
    fields: [
      {
        key: "payor", kind: "select", label: { fr: "Organisme", ar: "الهيئة" }, required: true,
        options: [
          { value: "CNAS", label: { fr: "CNAS (salariés)", ar: "CNAS (الأجراء)" } },
          { value: "CASNOS", label: { fr: "CASNOS (non-salariés)", ar: "CASNOS (غير الأجراء)" } },
          { value: "Démuni (prise en charge État)", label: { fr: "Démuni : prise en charge de l'État", ar: "معوز: تكفل الدولة" } },
          { value: "Militaire", label: { fr: "Militaire", ar: "عسكري" } },
          { value: "Aucune", label: { fr: "Aucune : payant", ar: "لا شيء: يدفع" } },
        ],
      },
      { key: "number", kind: "text", dir: "ltr", label: { fr: "Numéro d'assuré (carte Chifa)", ar: "رقم المؤمن (بطاقة الشفاء)" } },
    ],
    build: (v, c) => ({
      resource: { beneficiary: subject(c), status: "active", payor: [{ display: v.payor }], ...(v.number ? { subscriberId: free(v.number) } : {}) },
    }),
  },
  {
    type: "birth.declared",
    showWarning: true,
    label: { fr: "Déclarer la naissance", ar: "التصريح بالولادة" },
    help: { fr: "Délai légal : 5 jours après l'accouchement (20 dans les wilayas du Sud), jour de l'accouchement non compté.", ar: "الأجل القانوني: 5 أيام بعد الولادة (20 في ولايات الجنوب)، دون احتساب يوم الولادة." },
    group: "admin",
    needsPatient: true,
    fields: [
      order("newborn.registered"),
      { key: "commune", kind: "text", label: { fr: "Commune de l'état civil", ar: "بلدية الحالة المدنية" }, required: true },
    ],
    build: (v, c) => ({ resource: { subject: subject(c), description: `Declared to the civil registrar of ${free(v.commune)}` } }),
  },
  {
    type: "death.declared",
    showWarning: true,
    label: { fr: "Déclarer le décès", ar: "التصريح بالوفاة" },
    help: { fr: "Délai légal : 24 heures.", ar: "الأجل القانوني: 24 ساعة." },
    group: "admin",
    needsPatient: true,
    fields: [
      order("death.certified"),
      { key: "commune", kind: "text", label: { fr: "Commune de l'état civil", ar: "بلدية الحالة المدنية" }, required: true },
    ],
    // the declaration cites the certificate, which is what closes the item on the worklist
    build: (v, c) => ({
      resource: { subject: subject(c), description: `Declared to the civil registrar of ${free(v.commune)}`, relatesTo: [{ code: "appends", target: { reference: v.order } }] },
    }),
  },
  {
    type: "encounter.arrived",
    label: { fr: "Accueillir un patient transféré", ar: "استقبال مريض محول" },
    help: { fr: "Le séjour prévu à l'acceptation du transfert devient un séjour en cours.", ar: "الإقامة المبرمجة عند قبول التحويل تصبح إقامة جارية." },
    group: "admin",
    needsPatient: true,
    needsEncounter: true,
    fields: [],
    build: (_v, c) => ({ resource: { id: c.encounter } }),
  },

  // ------------------------------------------------------------- care
  {
    type: "triage.recorded",
    label: { fr: "Trier aux urgences", ar: "الفرز في الاستعجالات" },
    group: "care",
    needsPatient: true,
    fields: [
      {
        key: "level", kind: "select", label: { fr: "Niveau de tri", ar: "مستوى الفرز" }, required: true,
        options: [
          { value: "1 - immediate", label: { fr: "1 · Immédiat", ar: "1 · فوري" } },
          { value: "2 - very urgent", label: { fr: "2 · Très urgent", ar: "2 · مستعجل جدا" } },
          { value: "3 - urgent", label: { fr: "3 · Urgent", ar: "3 · مستعجل" } },
          { value: "4 - standard", label: { fr: "4 · Standard", ar: "4 · عادي" } },
          { value: "5 - non urgent", label: { fr: "5 · Non urgent", ar: "5 · غير مستعجل" } },
        ],
      },
    ],
    build: (v, c) => ({ resource: { subject: subject(c), code: { text: "Triage level" }, valueString: v.level } }),
  },
  {
    type: "vitals.recorded",
    label: { fr: "Relever une constante", ar: "تسجيل علامة حيوية" },
    group: "care",
    needsPatient: true,
    fields: [
      { key: "measure", kind: "select", label: { fr: "Mesure", ar: "القياس" }, required: true, options: VITALS.map(({ value, label }) => ({ value, label })) },
      { key: "value", kind: "number", label: { fr: "Valeur", ar: "القيمة" }, required: true, dir: "ltr" },
    ],
    build: (v, c) => {
      const m = VITALS.find((x) => x.value === v.measure)!;
      return { resource: { subject: subject(c), code: { text: m.value }, valueQuantity: { value: Number(v.value.replace(",", ".")), unit: m.unit }, ...withEncounter(c) } };
    },
  },
  {
    type: "note.added",
    label: { fr: "Écrire une note", ar: "كتابة ملاحظة" },
    group: "care",
    needsPatient: true,
    fields: [{ key: "text", kind: "textarea", label: { fr: "Note", ar: "ملاحظة" }, required: true }],
    build: (v, c) => ({ resource: { subject: subject(c), payload: [{ contentString: free(v.text) }], ...withEncounter(c) } }),
  },
  {
    type: "medication.administered",
    label: { fr: "Administrer un médicament", ar: "إعطاء دواء" },
    help: { fr: "Pris sur la réserve confiée à ce service par la pharmacie : fonctionne même coupé du réseau.", ar: "من المخزون الذي سلمته الصيدلية لهذه المصلحة: يعمل حتى دون شبكة." },
    group: "care",
    needsPatient: true,
    fields: [
      { key: "grant", kind: "grant", label: { fr: "Réserve du service", ar: "مخزون المصلحة" }, required: true },
      { key: "dose", kind: "text", label: { fr: "Dose donnée", ar: "الجرعة المعطاة" }, suggest: ["1 comprimé", "1 ampoule IV", "1 sachet"] },
    ],
    build: (v, c) => {
      const g = c.grants.find((x) => x.grant_id === v.grant);
      const med = c.pools.find((p) => p.pool_id === g?.pool_id)?.label ?? g?.pool_id ?? "medication";
      const rx = c.orders.find((o) => o.order.type === "medication.requested" && (o.order.what ?? "").toLowerCase().includes(med.toLowerCase().split(" ")[0]));
      return {
        resource: {
          subject: subject(c), medicationCodeableConcept: { text: med }, status: "completed",
          ...(v.dose ? { dosage: { text: v.dose } } : {}), ...(rx ? { request: { reference: rx.order.ref } } : {}),
        },
        body: { grant_id: v.grant, quantity: 1 },
      };
    },
  },

  // ------------------------------------------------------------- orders
  {
    type: "lab.ordered",
    label: { fr: "Demander une analyse", ar: "طلب تحليل" },
    help: { fr: "La demande arrive dans la liste « À faire » du laboratoire.", ar: "يصل الطلب إلى قائمة مهام المخبر." },
    group: "orders",
    needsPatient: true,
    fields: [
      {
        key: "test", kind: "text", label: { fr: "Analyse", ar: "التحليل" }, required: true,
        suggest: ["Troponin I (hs)", "Complete blood count", "Ionogram", "Creatinine", "CRP", "Blood glucose", "Blood group and Rh", "Prothrombin time", "Beta-hCG"],
      },
      { key: "stat", kind: "check", label: { fr: "Urgent", ar: "مستعجل" } },
    ],
    build: (v, c) => ({
      resource: { subject: subject(c), code: { text: free(v.test) }, status: "active", intent: "order", priority: v.stat ? "stat" : "routine", ...withEncounter(c) },
    }),
  },
  {
    type: "imaging.requested",
    label: { fr: "Demander une imagerie", ar: "طلب تصوير" },
    help: { fr: "La demande arrive dans la liste « À faire » de la radiologie.", ar: "يصل الطلب إلى قائمة مهام الأشعة." },
    group: "orders",
    needsPatient: true,
    fields: [
      {
        key: "exam", kind: "text", label: { fr: "Examen", ar: "الفحص" }, required: true,
        suggest: ["Chest X-ray", "Abdominal ultrasound", "Obstetric ultrasound", "Brain CT", "Echocardiography"],
      },
      { key: "stat", kind: "check", label: { fr: "Urgent", ar: "مستعجل" } },
    ],
    build: (v, c) => ({
      resource: { subject: subject(c), code: { text: free(v.exam) }, status: "active", intent: "order", priority: v.stat ? "stat" : "routine", ...withEncounter(c) },
    }),
  },
  {
    type: "medication.requested",
    label: { fr: "Prescrire un médicament", ar: "وصف دواء" },
    help: { fr: "La prescription arrive à la pharmacie.", ar: "تصل الوصفة إلى الصيدلية." },
    group: "orders",
    needsPatient: true,
    fields: [
      { key: "med", kind: "text", label: { fr: "Médicament", ar: "الدواء" }, required: true, suggest: ["Aspirin 100 mg", "Paracetamol 1 g", "Enoxaparin 4000 UI", "Furosemide 40 mg", "Amoxicillin 1 g"] },
      { key: "dose", kind: "text", label: { fr: "Posologie", ar: "الجرعة" }, hint: { fr: "Par exemple : 1 comprimé matin et soir", ar: "مثلا: قرص صباحا ومساء" } },
    ],
    build: (v, c) => ({
      resource: {
        subject: subject(c), medicationCodeableConcept: { text: free(v.med) }, status: "active", intent: "order",
        ...(v.dose ? { dosageInstruction: [{ text: v.dose }] } : {}), ...withEncounter(c),
      },
    }),
  },
  {
    type: "blood.requested",
    label: { fr: "Demander du sang", ar: "طلب دم" },
    help: { fr: "La banque de sang fait la compatibilité puis délivre les poches.", ar: "يقوم بنك الدم بالتوافق ثم يسلم الأكياس." },
    group: "orders",
    needsPatient: true,
    fields: [{ key: "product", kind: "text", label: { fr: "Produit et quantité", ar: "المنتج والكمية" }, required: true, suggest: ["Red cells O negative x2", "Red cells A positive x2", "Fresh frozen plasma x2", "Platelets x1"] }],
    build: (v, c) => ({ resource: { subject: subject(c), code: { text: free(v.product) }, status: "active", intent: "order", ...withEncounter(c) } }),
  },
  {
    type: "surgery.requested",
    label: { fr: "Demander une intervention", ar: "طلب عملية جراحية" },
    help: { fr: "Le bloc ne pourra programmer qu'après le consentement du patient (loi 18-11, art. 343).", ar: "لا يمكن برمجة العملية إلا بعد موافقة المريض (القانون 18-11، المادة 343)." },
    group: "orders",
    needsPatient: true,
    fields: [{ key: "proc", kind: "text", label: { fr: "Intervention", ar: "العملية" }, required: true, suggest: ["Coronary artery bypass graft", "Caesarean section", "Appendectomy", "Hip fracture fixation"] }],
    build: (v, c) => ({ resource: { subject: subject(c), code: { text: free(v.proc) }, status: "active", intent: "order", ...withEncounter(c) } }),
  },
  {
    type: "referral.requested",
    label: { fr: "Transférer vers un autre hôpital", ar: "التحويل إلى مستشفى آخر" },
    help: {
      fr: "Le dossier est chiffré et partagé quand la majorité des hôpitaux l'a validé. Coupé du réseau, il part au retour de la connexion.",
      ar: "يشفر الملف ويشارك بعد مصادقة أغلبية المستشفيات. إذا انقطعت الشبكة ينطلق عند عودتها.",
    },
    group: "stay",
    needsPatient: true,
    fields: [
      { key: "to", kind: "hospital", label: { fr: "Vers", ar: "إلى" }, required: true },
      { key: "why", kind: "text", label: { fr: "Motif du transfert", ar: "سبب التحويل" }, required: true, suggest: ["Transfer for urgent coronary angiography", "Transfer for neurosurgery", "Transfer to intensive care"] },
      { key: "summary", kind: "textarea", label: { fr: "Résumé clinique", ar: "الملخص السريري" }, required: true },
    ],
    build: (v, c) => ({
      resource: { for: subject(c), intent: "order", description: free(v.why) },
      body: {
        to_org: v.to, purpose: "referral", summary: free(v.summary),
        include: [...(c.encounter ? [`Encounter/${c.encounter}`] : []), ...c.reports.map((r) => `DiagnosticReport/${r}`)],
      },
    }),
  },

  // ------------------------------------------------------------- lab and blood bank
  {
    type: "specimen.collected",
    label: { fr: "Prélever un échantillon", ar: "أخذ عينة" },
    group: "lab",
    needsPatient: true,
    fields: [
      order("lab.ordered"),
      { key: "type", kind: "text", label: { fr: "Prélèvement", ar: "العينة" }, required: true, suggest: ["Venous blood", "Arterial blood", "Urine", "Capillary blood"] },
    ],
    build: (v, c) => ({ resource: { subject: subject(c), type: { text: free(v.type) }, status: "available", request: [{ reference: v.order }] } }),
  },
  {
    type: "lab.result.entered",
    label: { fr: "Saisir un résultat", ar: "إدخال نتيجة" },
    help: { fr: "Le résultat reste provisoire jusqu'à la validation par un biologiste (une autre personne).", ar: "تبقى النتيجة مؤقتة حتى يصادق عليها بيولوجي (شخص آخر)." },
    group: "lab",
    needsPatient: true,
    fields: [
      order("lab.ordered"),
      { key: "value", kind: "number", label: { fr: "Résultat", ar: "النتيجة" }, required: true, dir: "ltr" },
      { key: "unit", kind: "text", label: { fr: "Unité", ar: "الوحدة" }, required: true, dir: "ltr", suggest: ["ng/L", "g/L", "mmol/L", "mg/L", "G/L", "%"] },
    ],
    build: (v, c) => ({
      resource: {
        subject: subject(c), code: { text: what(v, c, "Result") }, status: "preliminary",
        valueQuantity: { value: Number(v.value.replace(",", ".")), unit: free(v.unit) }, basedOn: [{ reference: v.order }],
      },
    }),
  },
  {
    type: "lab.result.verified",
    label: { fr: "Valider et publier le résultat", ar: "المصادقة على النتيجة ونشرها" },
    help: { fr: "Règle des quatre yeux : la personne qui a saisi le résultat ne peut pas le valider.", ar: "قاعدة العيون الأربع: من أدخل النتيجة لا يمكنه المصادقة عليها." },
    group: "lab",
    needsPatient: true,
    fields: [order("lab.ordered"), { key: "conclusion", kind: "textarea", label: { fr: "Conclusion", ar: "الخلاصة" }, required: true }],
    build: (v, c) => {
      const o = theOrder(v, c);
      const obs = (o?.progress.find((s) => s.step === "result entered")?.items ?? []).map((i) => refId(i.ref));
      return {
        resource: { subject: subject(c), code: { text: o?.order.what ?? "Result" }, basedOn: [{ reference: v.order }], conclusion: free(v.conclusion) },
        body: { observation_ids: obs },
      };
    },
  },
  {
    type: "blood.crossmatched",
    label: { fr: "Enregistrer la compatibilité", ar: "تسجيل التوافق" },
    group: "lab",
    needsPatient: true,
    fields: [
      order("blood.requested"),
      {
        key: "result", kind: "select", label: { fr: "Résultat", ar: "النتيجة" }, required: true,
        options: [
          { value: "compatible", label: { fr: "Compatible", ar: "متوافق" } },
          { value: "incompatible", label: { fr: "Incompatible", ar: "غير متوافق" } },
        ],
      },
    ],
    build: (v, c) => ({ resource: { subject: subject(c), code: { text: "Cross-match" }, valueString: v.result, basedOn: [{ reference: v.order }] } }),
  },
  {
    type: "blood.issued",
    label: { fr: "Délivrer des poches de sang", ar: "تسليم أكياس الدم" },
    help: { fr: "Refusé au-delà du stock : une poche ne peut pas être délivrée deux fois.", ar: "يرفض إذا تجاوز المخزون: لا يمكن تسليم الكيس مرتين." },
    group: "lab",
    needsPatient: true,
    fields: [
      order("blood.requested"),
      { key: "stock", kind: "stock", label: { fr: "Stock", ar: "المخزون" }, required: true },
      { key: "qty", kind: "number", label: { fr: "Nombre de poches", ar: "عدد الأكياس" }, required: true, dir: "ltr", initial: () => "2" },
    ],
    build: (v, c) => ({
      resource: { patient: subject(c), status: "completed", basedOn: [{ reference: v.order }], suppliedItem: { quantity: { value: Number(v.qty) } } },
      body: { pool_id: v.stock, quantity: Number(v.qty) },
    }),
  },

  // ------------------------------------------------------------- pharmacy
  {
    type: "medication.dispensed",
    label: { fr: "Délivrer une prescription", ar: "صرف وصفة" },
    group: "pharmacy",
    needsPatient: true,
    fields: [
      order("medication.requested"),
      { key: "stock", kind: "stock", label: { fr: "Pris sur le stock", ar: "من المخزون" }, required: true },
      { key: "qty", kind: "number", label: { fr: "Quantité", ar: "الكمية" }, required: true, dir: "ltr", initial: () => "1" },
    ],
    build: (v, c) => ({
      resource: {
        subject: subject(c), medicationCodeableConcept: { text: what(v, c, "medication") }, status: "completed",
        authorizingPrescription: [{ reference: v.order }], quantity: { value: Number(v.qty) },
      },
      body: { pool_id: v.stock, quantity: Number(v.qty) },
    }),
  },

  // ------------------------------------------------------------- imaging (radiology)
  {
    type: "imaging.scheduled",
    label: { fr: "Programmer l'examen", ar: "برمجة الفحص" },
    group: "orders",
    needsPatient: true,
    fields: [order("imaging.requested"), { key: "start", kind: "datetime", label: { fr: "Date et heure", ar: "التاريخ والساعة" }, required: true, initial: nowLocal }],
    build: (v, c) => ({
      resource: { participant: [{ actor: subject(c) }], status: "booked", basedOn: [{ reference: v.order }], start: new Date(v.start).toISOString() },
    }),
  },
  {
    type: "imaging.report.released",
    label: { fr: "Publier le compte rendu", ar: "نشر التقرير" },
    group: "orders",
    needsPatient: true,
    fields: [order("imaging.requested"), { key: "conclusion", kind: "textarea", label: { fr: "Conclusion", ar: "الخلاصة" }, required: true }],
    build: (v, c) => ({
      resource: { subject: subject(c), code: { text: what(v, c, "Imaging") }, basedOn: [{ reference: v.order }], conclusion: free(v.conclusion), status: "final" },
    }),
  },

  // ------------------------------------------------------------- surgery
  {
    type: "consent.recorded",
    showWarning: true,
    label: { fr: "Recueillir le consentement", ar: "تسجيل الموافقة" },
    help: {
      fr: "Loi 18-11, art. 343 : aucun acte sans consentement libre et éclairé. En urgence vitale sans consentement possible (art. 344), le motif écrit est obligatoire.",
      ar: "القانون 18-11، المادة 343: لا عمل طبي دون موافقة حرة ومستنيرة. في حالة الاستعجال (المادة 344) يجب ذكر السبب كتابيا.",
    },
    group: "surgery",
    needsPatient: true,
    fields: [
      order("surgery.requested"),
      { key: "form", kind: "text", label: { fr: "Référence du formulaire signé", ar: "مرجع الاستمارة الموقعة" }, dir: "ltr" },
      { key: "emergency", kind: "check", label: { fr: "Urgence vitale : patient incapable de consentir", ar: "استعجال حيوي: المريض غير قادر على الموافقة" } },
      { key: "reason", kind: "text", required: true, when: (v) => !!v.emergency, label: { fr: "Motif de l'urgence", ar: "سبب الاستعجال" }, hint: { fr: "Écrit dans le dossier (loi 18-11, art. 344).", ar: "يكتب في الملف (القانون 18-11، المادة 344)." } },
    ],
    build: (v, c) => ({
      resource: {
        patient: subject(c), status: "active", scope: { text: "treatment" },
        category: [{ text: v.emergency ? "Emergency without consent (Law 18-11 art. 344)" : `Consent to surgery${v.form ? `: signed form ${free(v.form)}` : ""}` }],
        sourceReference: { reference: v.order },
      },
      body: v.emergency ? { emergency: true, reason: free(v.reason ?? "") } : {},
    }),
  },
  {
    type: "consent.refused",
    showWarning: true,
    label: { fr: "Enregistrer un refus de soins", ar: "تسجيل رفض العلاج" },
    help: { fr: "Le refus écrit bloque la programmation au bloc (loi 18-11, art. 344).", ar: "الرفض الكتابي يمنع البرمجة في غرفة العمليات (القانون 18-11، المادة 344)." },
    group: "surgery",
    needsPatient: true,
    fields: [order("surgery.requested"), { key: "note", kind: "text", label: { fr: "Référence de la déclaration signée", ar: "مرجع التصريح الموقع" } }],
    build: (v, c) => ({
      resource: { patient: subject(c), scope: { text: "treatment" }, category: [{ text: `Signed refusal${v.note ? `: ${free(v.note)}` : ""}` }], sourceReference: { reference: v.order } },
    }),
  },
  {
    type: "surgery.scheduled",
    label: { fr: "Réserver une salle d'opération", ar: "حجز قاعة عمليات" },
    help: { fr: "Impossible si le patient a refusé l'intervention.", ar: "غير ممكن إذا رفض المريض العملية." },
    group: "surgery",
    needsPatient: true,
    fields: [order("surgery.requested"), { key: "room", kind: "unit", pools: "rooms", label: { fr: "Créneau", ar: "الموعد" }, required: true }],
    build: (v, c) => {
      const [pool_id, unit] = v.room.split("|");
      return {
        resource: { participant: [{ actor: subject(c) }], status: "booked", basedOn: [{ reference: v.order }] },
        body: { pool_id, unit, patient_id: c.patient },
      };
    },
  },
  {
    type: "surgery.readiness.recorded",
    label: { fr: "Valider la check-list pré-opératoire", ar: "المصادقة على قائمة ما قبل العملية" },
    group: "surgery",
    needsPatient: true,
    fields: [
      order("surgery.requested"),
      { key: "list", kind: "textarea", label: { fr: "Points vérifiés", ar: "النقاط المراجعة" }, required: true, initial: () => "Consentement, sang prêt, à jeun, site marqué" },
    ],
    build: (v, c) => ({
      resource: { for: subject(c), status: "completed", intent: "order", basedOn: [{ reference: v.order }], description: free(v.list) },
    }),
  },

  // ------------------------------------------------------------- maternity
  {
    type: "partogram.recorded",
    label: { fr: "Noter le partogramme", ar: "تسجيل مخطط المخاض" },
    group: "maternity",
    needsPatient: true,
    fields: [
      { key: "measure", kind: "select", label: { fr: "Mesure", ar: "القياس" }, required: true, options: PARTOGRAM.map(({ value, label }) => ({ value, label })) },
      { key: "value", kind: "number", label: { fr: "Valeur", ar: "القيمة" }, required: true, dir: "ltr" },
    ],
    build: (v, c) => {
      const m = PARTOGRAM.find((x) => x.value === v.measure)!;
      return { resource: { subject: subject(c), code: { text: m.value }, valueQuantity: { value: Number(v.value.replace(",", ".")), unit: m.unit }, ...withEncounter(c) } };
    },
  },
  {
    type: "delivery.recorded",
    label: { fr: "Enregistrer l'accouchement", ar: "تسجيل الولادة" },
    group: "maternity",
    needsPatient: true,
    fields: [
      {
        key: "mode", kind: "select", label: { fr: "Mode", ar: "الطريقة" }, required: true,
        options: [
          { value: "Spontaneous vaginal delivery", label: { fr: "Voie basse spontanée", ar: "ولادة طبيعية" } },
          { value: "Assisted vaginal delivery", label: { fr: "Voie basse instrumentale", ar: "ولادة طبيعية بمساعدة" } },
          { value: "Caesarean section", label: { fr: "Césarienne", ar: "عملية قيصرية" } },
        ],
      },
      { key: "at", kind: "datetime", label: { fr: "Date et heure", ar: "التاريخ والساعة" }, required: true, initial: () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) },
    ],
    build: (v, c) => ({ resource: { subject: subject(c), status: "completed", code: { text: v.mode }, performedDateTime: v.at } }),
  },
  {
    type: "newborn.registered",
    label: { fr: "Enregistrer le nouveau-né", ar: "تسجيل المولود" },
    help: {
      fr: "Le dossier du bébé est lié à celui de la mère. La déclaration de naissance apparaît aussitôt chez l'admission, avec son délai légal.",
      ar: "يربط ملف المولود بملف الأم. يظهر التصريح بالولادة فورا لدى القبول مع أجله القانوني.",
    },
    group: "maternity",
    needsPatient: true,
    fields: [
      { key: "given", kind: "text", label: { fr: "Prénom", ar: "الاسم" }, required: true },
      {
        key: "gender", kind: "select", label: { fr: "Sexe", ar: "الجنس" }, required: true,
        options: [
          { value: "female", label: { fr: "Fille", ar: "أنثى" } },
          { value: "male", label: { fr: "Garçon", ar: "ذكر" } },
        ],
      },
      { key: "born", kind: "date", label: { fr: "Né(e) le", ar: "تاريخ الميلاد" }, required: true, initial: () => new Date().toISOString().slice(0, 10) },
    ],
    build: (v, c) => ({
      resource: {
        name: [{ family: c.patientName.split(" ")[0] || "", given: [free(v.given)] }], gender: v.gender, birthDate: v.born,
        extension: [{ url: "urn:nabd:mother", valueReference: subject(c) }],
      },
    }),
  },

  // ------------------------------------------------------------- stay
  {
    type: "encounter.opened",
    label: { fr: "Ouvrir un séjour", ar: "فتح إقامة" },
    group: "stay",
    needsPatient: true,
    fields: [
      {
        key: "class", kind: "select", label: { fr: "Type de prise en charge", ar: "نوع التكفل" }, required: true,
        options: [
          { value: "EMER", label: { fr: "Urgence", ar: "استعجال" } },
          { value: "IMP", label: { fr: "Hospitalisation", ar: "استشفاء" } },
          { value: "AMB", label: { fr: "Consultation", ar: "فحص" } },
        ],
      },
      { key: "reason", kind: "text", label: { fr: "Motif", ar: "السبب" } },
    ],
    build: (v, c) => ({
      resource: { subject: subject(c), status: "in-progress", class: { code: v.class }, ...(v.reason ? { reasonCode: [{ text: v.reason }] } : {}) },
    }),
  },
  {
    type: "bed.assigned",
    label: { fr: "Attribuer un lit", ar: "تخصيص سرير" },
    help: { fr: "Seuls les lits que ce service tient sont proposés : deux services ne peuvent pas donner le même lit, même hors réseau.", ar: "تقترح فقط الأسرة التي تتحكم فيها هذه المصلحة: لا يمكن لمصلحتين منح نفس السرير حتى دون شبكة." },
    group: "stay",
    needsPatient: true,
    fields: [{ key: "bed", kind: "unit", pools: "beds", label: { fr: "Lit", ar: "السرير" }, required: true }],
    build: (v, c) => {
      const [pool_id, unit] = v.bed.split("|");
      return { resource: {}, body: { pool_id, unit, patient_id: c.patient } };
    },
  },
  {
    type: "encounter.transferred",
    label: { fr: "Transférer vers un service", ar: "التحويل إلى مصلحة" },
    help: { fr: "Le service d'accueil devient responsable du séjour et reçoit la note.", ar: "تصبح المصلحة المستقبلة مسؤولة عن الإقامة وتستلم الملاحظة." },
    group: "stay",
    needsPatient: true,
    needsEncounter: true,
    fields: [
      { key: "to", kind: "select", label: { fr: "Vers le service", ar: "إلى المصلحة" }, required: true, options: DEPTS },
      { key: "note", kind: "textarea", label: { fr: "Note de transmission", ar: "ملاحظة التسليم" }, hint: { fr: "Ce que l'équipe suivante doit savoir.", ar: "ما يجب أن يعرفه الفريق التالي." } },
    ],
    build: (v, c) => ({ resource: { id: c.encounter }, body: { to_department: v.to, ...(v.note ? { handover_note: free(v.note) } : {}) } }),
  },
  {
    type: "transport.departed",
    label: { fr: "Enregistrer le départ en ambulance", ar: "تسجيل الانطلاق بالإسعاف" },
    group: "stay",
    needsPatient: true,
    fields: [{ key: "desc", kind: "text", label: { fr: "Transport", ar: "النقل" }, required: true, suggest: ["SAMU ambulance, nurse escort", "Hospital ambulance"] }],
    build: (v, c) => ({ resource: { for: subject(c), intent: "order", description: free(v.desc) } }),
  },
  {
    type: "discharge.summary.issued",
    label: { fr: "Rédiger la lettre de sortie", ar: "تحرير رسالة الخروج" },
    group: "stay",
    needsPatient: true,
    fields: [{ key: "followup", kind: "textarea", label: { fr: "Suivi", ar: "المتابعة" }, required: true, hint: { fr: "Par exemple : consultation de cardiologie dans 1 mois", ar: "مثلا: فحص أمراض القلب بعد شهر" } }],
    build: (v, c) => ({
      resource: {
        subject: subject(c), status: "final", title: "Discharge letter", type: { text: "discharge summary" },
        section: [{ title: "Follow-up", text: { div: free(v.followup) } }],
      },
    }),
  },
  {
    type: "encounter.discharged",
    showWarning: true,
    label: { fr: "Faire sortir le patient", ar: "إخراج المريض" },
    help: { fr: "Le séjour est clôturé ; si le lit est tenu par ce service, il est libéré en même temps.", ar: "تغلق الإقامة؛ وإذا كان السرير تابعا لهذه المصلحة فسيحرر في نفس الوقت." },
    group: "stay",
    needsPatient: true,
    needsEncounter: true,
    fields: [],
    build: (_v, c) => {
      for (const p of c.pools) {
        for (const [unit, u] of Object.entries(p.units)) {
          if (u.patient === c.patient && u.state === "occupied" && (u.holder ?? p.owner) === c.department) {
            return { resource: { id: c.encounter, status: "finished" }, body: { pool_id: p.pool_id, unit } };
          }
        }
      }
      return { resource: { id: c.encounter, status: "finished" } };
    },
  },
  {
    type: "death.certified",
    label: { fr: "Certifier un décès", ar: "إثبات وفاة" },
    help: { fr: "La déclaration à l'état civil apparaît chez l'admission, à faire sous 24 heures.", ar: "يظهر التصريح للحالة المدنية لدى القبول، في أجل 24 ساعة." },
    group: "stay",
    needsPatient: true,
    fields: [
      { key: "at", kind: "datetime", label: { fr: "Date et heure du décès", ar: "تاريخ وساعة الوفاة" }, required: true, initial: () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) },
      { key: "cause", kind: "text", label: { fr: "Cause", ar: "السبب" }, required: true },
    ],
    build: (v, c) => ({ resource: { subject: subject(c), description: `Death at ${v.at}: ${free(v.cause)}` } }),
  },
  // ------------------------------------------------------------- beds, rooms and stock of this department
  {
    type: "pool.defined",
    label: { fr: "Déclarer des lits, des salles ou un stock", ar: "التصريح بأسرة أو قاعات أو مخزون" },
    help: {
      fr: "Ce service en devient le seul gestionnaire : personne d'autre ne peut les attribuer, sauf ce que vous lui confiez.",
      ar: "تصبح هذه المصلحة المسير الوحيد لها: لا يمكن لأحد آخر تخصيصها إلا ما تسلمونه له.",
    },
    group: "stock",
    needsPatient: false,
    fields: [
      {
        key: "kind", kind: "select", label: { fr: "Type", ar: "النوع" }, required: true,
        options: [
          { value: "units", label: { fr: "Lits ou créneaux de salle (un nom chacun)", ar: "أسرة أو مواعيد قاعة (اسم لكل واحد)" } },
          { value: "count", label: { fr: "Stock compté (médicament, poches de sang)", ar: "مخزون معدود (دواء، أكياس دم)" } },
        ],
      },
      { key: "label", kind: "text", label: { fr: "Nom", ar: "الاسم" }, required: true, suggest: ["Operating rooms", "Red cells O negative", "Paracetamol 1 g", "ICU beds"] },
      { key: "id", kind: "text", dir: "ltr", label: { fr: "Code court", ar: "رمز قصير" }, required: true, hint: { fr: "Lettres et tirets, par exemple : or-a, rbc-o-neg", ar: "حروف وشرطات، مثلا: or-a" } },
      {
        key: "units", kind: "text", dir: "ltr", required: true, when: (v) => v.kind !== "count",
        label: { fr: "Noms des lits ou créneaux, séparés par des virgules", ar: "أسماء الأسرة أو المواعيد مفصولة بفواصل" }, hint: { fr: "Par exemple : room-1-08h, room-1-13h", ar: "مثلا: room-1-08h, room-1-13h" },
      },
      { key: "quantity", kind: "number", dir: "ltr", required: true, when: (v) => v.kind === "count", label: { fr: "Quantité en réserve", ar: "الكمية في المخزن" } },
    ],
    build: (v) => ({
      resource: {
        id: free(v.id), label: free(v.label), kind: v.kind,
        ...(v.kind === "count" ? { quantity: Number(v.quantity) } : { units: v.units.split(/[,;\s]+/).map((u) => u.trim()).filter(Boolean) }),
      },
    }),
  },
  {
    type: "stock.received",
    label: { fr: "Recevoir une livraison", ar: "استلام شحنة" },
    group: "stock",
    needsPatient: false,
    fields: [
      { key: "stock", kind: "stock", label: { fr: "Stock", ar: "المخزون" }, required: true },
      { key: "qty", kind: "number", dir: "ltr", label: { fr: "Quantité reçue", ar: "الكمية المستلمة" }, required: true },
    ],
    build: (v) => ({ resource: {}, body: { pool_id: v.stock, quantity: Number(v.qty) } }),
  },
  {
    type: "escrow.granted",
    showWarning: true,
    label: { fr: "Confier des lits ou du stock à un service", ar: "تسليم أسرة أو مخزون لمصلحة" },
    help: {
      fr: "Le service qui reçoit peut les utiliser seul, même coupé du réseau. Vous ne pouvez plus les donner tant qu'il ne les a pas rendus.",
      ar: "يمكن للمصلحة المستلمة استعمالها وحدها حتى دون شبكة. لا يمكنكم منحها ما لم تعدها.",
    },
    group: "stock",
    needsPatient: false,
    fields: [
      { key: "pool", kind: "pool", label: { fr: "Quoi", ar: "ماذا" }, required: true },
      { key: "holder", kind: "select", label: { fr: "À quel service", ar: "لأي مصلحة" }, required: true, options: ALL_DEPTS },
      { key: "units", kind: "units", pool: "pool", required: true, when: (v, c) => c.pools.find((p) => p.pool_id === v.pool)?.kind === "units", label: { fr: "Lesquels", ar: "أيها" } },
      { key: "qty", kind: "number", dir: "ltr", required: true, when: (v, c) => c.pools.find((p) => p.pool_id === v.pool)?.kind === "count", label: { fr: "Quantité", ar: "الكمية" } },
    ],
    build: (v, c) => {
      const kind = c.pools.find((p) => p.pool_id === v.pool)?.kind;
      return { resource: {}, body: { pool_id: v.pool, holder: v.holder, ...(kind === "count" ? { quantity: Number(v.qty) } : { units: v.units.split(",") }) } };
    },
  },
  {
    type: "escrow.returned",
    label: { fr: "Rendre ce qu'on nous a confié", ar: "إعادة ما سلم إلينا" },
    help: { fr: "Les lits libres et le reste du stock retournent au service propriétaire.", ar: "تعود الأسرة الشاغرة وباقي المخزون إلى المصلحة المالكة." },
    group: "stock",
    needsPatient: false,
    fields: [{ key: "grant", kind: "grant", any: true, label: { fr: "Réserve", ar: "المخزون" }, required: true }],
    build: (v) => ({ resource: {}, body: { grant_id: v.grant } }),
  },
  {
    type: "bed.released",
    label: { fr: "Libérer un lit", ar: "تحرير سرير" },
    help: { fr: "Pour un lit resté occupé (la sortie libère déjà le lit automatiquement).", ar: "لسرير بقي مشغولا (الخروج يحرر السرير تلقائيا)." },
    group: "stock",
    needsPatient: false,
    fields: [{ key: "bed", kind: "occupied", label: { fr: "Lit", ar: "السرير" }, required: true }],
    build: (v) => {
      const [pool_id, unit] = v.bed.split("|");
      return { resource: {}, body: { pool_id, unit } };
    },
  },
];

export const specOf = (type: string) => SPECS.find((s) => s.type === type);
