// The forms of the action panel. Each one builds the FHIR resource and body that
// POST /commands expects (docs/API.md, scripts/demo_journey.py), so the panel
// stays generic. Only operations with a form here are offered; the server still
// checks every rule (role, department, bed holder, consent, stock).

import type { Order, Pool } from "@/api/types";

type L = { fr: string; ar: string };
const ref = (type: string, id: string) => ({ reference: `${type}/${id}` });

export type Field =
  | { key: string; kind: "text" | "date" | "number" | "textarea"; label: L; required?: boolean; suggest?: string[]; hint?: L; dir?: "ltr" }
  | { key: string; kind: "select"; label: L; required?: boolean; options: { value: string; label: L }[] }
  | { key: string; kind: "order"; label: L; orderType: string; required: true }
  | { key: string; kind: "bed"; label: L; required: true }
  | { key: string; kind: "check"; label: L };

export interface Ctx {
  patient: string | null;
  encounter: string | null;
  orders: Order[];
  pools: Pool[];
  department: string;
}

export interface Spec {
  type: string;
  /** what the button says: a verb, not the name of the event */
  label: L;
  group: "patient" | "care" | "orders" | "lab" | "stay";
  needsPatient: boolean;
  needsEncounter?: boolean;
  fields: Field[];
  build: (v: Record<string, string>, c: Ctx) => { resource: Record<string, unknown>; body?: Record<string, unknown> };
}

export const GROUPS: Record<Spec["group"], L> = {
  patient: { fr: "Identité", ar: "الهوية" },
  care: { fr: "Soins", ar: "العلاج" },
  orders: { fr: "Demandes et prescriptions", ar: "الطلبات والوصفات" },
  lab: { fr: "Laboratoire", ar: "المخبر" },
  stay: { fr: "Séjour et lits", ar: "الإقامة والأسرة" },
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

const DEPTS: { value: string; label: L }[] = [
  { value: "ward", label: { fr: "Cardiologie", ar: "أمراض القلب" } },
  { value: "surgery", label: { fr: "Bloc opératoire", ar: "غرفة العمليات" } },
  { value: "maternity", label: { fr: "Maternité", ar: "الأمومة والتوليد" } },
  { value: "admission", label: { fr: "Admission et urgences", ar: "الاستقبال والاستعجالات" } },
];

const subject = (c: Ctx) => ref("Patient", c.patient!);
const withEncounter = (c: Ctx) => (c.encounter ? { encounter: ref("Encounter", c.encounter) } : {});

export const SPECS: Spec[] = [
  {
    type: "patient.registered",
    label: { fr: "Enregistrer un patient", ar: "تسجيل مريض" },
    group: "patient",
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
        hint: { fr: "Facultatif. Sans NIN, le dossier reste provisoire et pourra être rapproché plus tard.", ar: "اختياري. بدونه يبقى الملف مؤقتا ويمكن ربطه لاحقا." },
      },
    ],
    build: (v) => ({
      resource: {
        name: [{ family: v.family.trim(), given: [v.given.trim()] }],
        gender: v.gender,
        ...(v.birthDate ? { birthDate: v.birthDate } : {}),
        ...(v.nin ? { identifier: [{ system: "urn:dz:nin", value: v.nin.replace(/\s/g, "") }] } : {}),
      },
    }),
  },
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
      return { resource: { subject: subject(c), code: { text: m.value }, valueQuantity: { value: Number(v.value), unit: m.unit }, ...withEncounter(c) } };
    },
  },
  {
    type: "note.added",
    label: { fr: "Écrire une note", ar: "كتابة ملاحظة" },
    group: "care",
    needsPatient: true,
    fields: [{ key: "text", kind: "textarea", label: { fr: "Note", ar: "ملاحظة" }, required: true }],
    build: (v, c) => ({ resource: { subject: subject(c), payload: [{ contentString: v.text.trim() }], ...withEncounter(c) } }),
  },
  {
    type: "lab.ordered",
    label: { fr: "Demander une analyse", ar: "طلب تحليل" },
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
      resource: { subject: subject(c), code: { text: v.test.trim() }, status: "active", intent: "order", priority: v.stat ? "stat" : "routine", ...withEncounter(c) },
    }),
  },
  {
    type: "imaging.requested",
    label: { fr: "Demander une imagerie", ar: "طلب تصوير" },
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
      resource: { subject: subject(c), code: { text: v.exam.trim() }, status: "active", intent: "order", priority: v.stat ? "stat" : "routine", ...withEncounter(c) },
    }),
  },
  {
    type: "medication.requested",
    label: { fr: "Prescrire un médicament", ar: "وصف دواء" },
    group: "orders",
    needsPatient: true,
    fields: [
      { key: "med", kind: "text", label: { fr: "Médicament", ar: "الدواء" }, required: true, suggest: ["Aspirin 100 mg", "Paracetamol 1 g", "Enoxaparin 4000 UI", "Furosemide 40 mg", "Amoxicillin 1 g"] },
      { key: "dose", kind: "text", label: { fr: "Posologie", ar: "الجرعة" }, hint: { fr: "Par exemple : 1 comprimé matin et soir", ar: "مثلا: قرص صباحا ومساء" } },
    ],
    build: (v, c) => ({
      resource: {
        subject: subject(c), medicationCodeableConcept: { text: v.med.trim() }, status: "active", intent: "order",
        ...(v.dose ? { dosageInstruction: [{ text: v.dose }] } : {}), ...withEncounter(c),
      },
    }),
  },
  {
    type: "specimen.collected",
    label: { fr: "Prélever un échantillon", ar: "أخذ عينة" },
    group: "lab",
    needsPatient: true,
    fields: [
      { key: "order", kind: "order", orderType: "lab.ordered", label: { fr: "Pour la demande", ar: "للطلب" }, required: true },
      { key: "type", kind: "text", label: { fr: "Prélèvement", ar: "العينة" }, required: true, suggest: ["Venous blood", "Arterial blood", "Urine", "Capillary blood"] },
    ],
    build: (v, c) => ({
      resource: { subject: subject(c), type: { text: v.type.trim() }, status: "available", request: [{ reference: v.order }] },
    }),
  },
  {
    type: "lab.result.entered",
    label: { fr: "Saisir un résultat", ar: "إدخال نتيجة" },
    group: "lab",
    needsPatient: true,
    fields: [
      { key: "order", kind: "order", orderType: "lab.ordered", label: { fr: "Pour la demande", ar: "للطلب" }, required: true },
      { key: "value", kind: "number", label: { fr: "Résultat", ar: "النتيجة" }, required: true, dir: "ltr" },
      { key: "unit", kind: "text", label: { fr: "Unité", ar: "الوحدة" }, required: true, dir: "ltr", suggest: ["ng/L", "g/L", "mmol/L", "mg/L", "G/L", "%"] },
    ],
    build: (v, c) => {
      const o = c.orders.find((x) => x.order.ref === v.order);
      return {
        resource: {
          subject: subject(c), code: { text: o?.order.what ?? "Result" }, status: "preliminary",
          valueQuantity: { value: Number(v.value), unit: v.unit.trim() }, basedOn: [{ reference: v.order }],
        },
      };
    },
  },
  {
    type: "bed.assigned",
    label: { fr: "Attribuer un lit", ar: "تخصيص سرير" },
    group: "stay",
    needsPatient: true,
    fields: [{ key: "bed", kind: "bed", label: { fr: "Lit", ar: "السرير" }, required: true }],
    build: (v, c) => {
      const [pool_id, unit] = v.bed.split("|");
      return { resource: {}, body: { pool_id, unit, patient_id: c.patient } };
    },
  },
  {
    type: "encounter.transferred",
    label: { fr: "Transférer vers un service", ar: "التحويل إلى مصلحة" },
    group: "stay",
    needsPatient: true,
    needsEncounter: true,
    fields: [
      { key: "to", kind: "select", label: { fr: "Vers le service", ar: "إلى المصلحة" }, required: true, options: DEPTS },
      { key: "note", kind: "textarea", label: { fr: "Note de transmission", ar: "ملاحظة التسليم" }, hint: { fr: "Ce que l'équipe suivante doit savoir.", ar: "ما يجب أن يعرفه الفريق التالي." } },
    ],
    build: (v, c) => ({
      resource: { id: c.encounter },
      body: { to_department: v.to, ...(v.note ? { handover_note: v.note.trim() } : {}) },
    }),
  },
  {
    type: "encounter.discharged",
    label: { fr: "Faire sortir le patient", ar: "إخراج المريض" },
    group: "stay",
    needsPatient: true,
    needsEncounter: true,
    fields: [],
    build: (_v, c) => {
      // free the patient's bed in the same transaction when this department holds it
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
];
