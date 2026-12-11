// Labels for every operation in /catalog (docs/OPERATIONS.md), French and Arabic.
// The backend has English descriptions only (TEAM-CORE.md, "what to add next" 8).
type L = { fr: string; ar: string };

export const OPERATIONS: Record<string, L> = {
  "appointment.scheduled": { fr: "Rendez-vous programmé", ar: "برمجة موعد" },
  "coverage.recorded": { fr: "Couverture sociale enregistrée", ar: "تسجيل التغطية الاجتماعية" },
  "death.declared": { fr: "Décès déclaré à l'état civil", ar: "التصريح بالوفاة للحالة المدنية" },
  "encounter.arrived": { fr: "Arrivée du patient", ar: "وصول المريض" },
  "hold.resolved": { fr: "Opération en attente finalisée", ar: "إنهاء عملية معلقة" },
  "identity.merge.proposed": { fr: "Doublon possible signalé", ar: "الإبلاغ عن ملف مكرر محتمل" },
  "patient.updated": { fr: "Identité corrigée", ar: "تصحيح الهوية" },
  "triage.recorded": { fr: "Tri enregistré", ar: "تسجيل الفرز" },
  "note.added": { fr: "Note clinique", ar: "ملاحظة سريرية" },
  "specimen.collected": { fr: "Prélèvement effectué", ar: "أخذ عينة" },
  "birth.declared": { fr: "Naissance déclarée à l'état civil", ar: "التصريح بالولادة للحالة المدنية" },
  "encounter.opened": { fr: "Admission ouverte", ar: "فتح الدخول" },
  "patient.registered": { fr: "Patient enregistré", ar: "تسجيل المريض" },
  "blood.requested": { fr: "Demande de sang", ar: "طلب دم" },
  "consent.recorded": { fr: "Consentement recueilli", ar: "تسجيل الموافقة" },
  "consent.refused": { fr: "Refus de soins enregistré", ar: "تسجيل رفض العلاج" },
  "death.certified": { fr: "Décès constaté", ar: "معاينة الوفاة" },
  "discharge.summary.issued": { fr: "Compte rendu de sortie", ar: "تقرير الخروج" },
  "encounter.transferred": { fr: "Transfert vers un autre service", ar: "التحويل إلى مصلحة أخرى" },
  "escrow.returned": { fr: "Réserve rendue", ar: "إرجاع الحصة المحجوزة" },
  "imaging.requested": { fr: "Demande d'imagerie", ar: "طلب تصوير" },
  "lab.ordered": { fr: "Demande d'analyse", ar: "طلب تحليل" },
  "medication.requested": { fr: "Prescription", ar: "وصفة طبية" },
  "referral.requested": { fr: "Orientation vers un autre hôpital", ar: "التوجيه إلى مستشفى آخر" },
  "surgery.requested": { fr: "Demande d'intervention", ar: "طلب عملية جراحية" },
  "vitals.recorded": { fr: "Constantes relevées", ar: "تسجيل العلامات الحيوية" },
  "bed.assigned": { fr: "Lit attribué", ar: "تخصيص سرير" },
  "bed.released": { fr: "Lit libéré", ar: "تحرير سرير" },
  "encounter.discharged": { fr: "Sortie du patient", ar: "خروج المريض" },
  "transport.departed": { fr: "Départ en ambulance", ar: "انطلاق سيارة الإسعاف" },
  "medication.administered": { fr: "Médicament administré", ar: "إعطاء الدواء" },
  "specimen.sent": { fr: "Prélèvement envoyé au labo", ar: "إرسال العينة إلى المخبر" },
  "blood.crossmatched": { fr: "Compatibilité sanguine", ar: "اختبار التوافق الدموي" },
  "blood.issued": { fr: "Sang délivré", ar: "تسليم الدم" },
  "lab.result.entered": { fr: "Résultat saisi", ar: "إدخال النتيجة" },
  "lab.result.verified": { fr: "Résultat validé", ar: "المصادقة على النتيجة" },
  "specimen.status.updated": { fr: "Statut du prélèvement", ar: "حالة العينة" },
  "pool.defined": { fr: "Ressource définie", ar: "تعريف مورد" },
  "stock.received": { fr: "Stock reçu", ar: "استلام المخزون" },
  "delivery.recorded": { fr: "Accouchement", ar: "الولادة" },
  "newborn.registered": { fr: "Nouveau-né enregistré", ar: "تسجيل المولود" },
  "partogram.recorded": { fr: "Partogramme", ar: "مخطط المخاض" },
  "escrow.granted": { fr: "Réserve confiée", ar: "منح حصة محجوزة" },
  "medication.dispensed": { fr: "Médicament délivré", ar: "صرف الدواء" },
  "imaging.report.released": { fr: "Compte rendu d'imagerie", ar: "تقرير التصوير" },
  "imaging.scheduled": { fr: "Examen programmé", ar: "برمجة الفحص" },
  "imaging.status.updated": { fr: "Statut de l'examen", ar: "حالة الفحص" },
  "surgery.readiness.recorded": { fr: "Check-list préopératoire", ar: "قائمة التحقق قبل العملية" },
  "surgery.scheduled": { fr: "Créneau de bloc réservé", ar: "حجز موعد غرفة العمليات" },
};

// Step labels as /worklist and /orders/status send them (nabd/core/worklist.py FLOWS).
export const STEPS: Record<string, L> = {
  "specimen collected": { fr: "Prélèvement", ar: "العينة" },
  "result entered": { fr: "Résultat", ar: "النتيجة" },
  "result verified and released": { fr: "Validation", ar: "المصادقة" },
  "exam scheduled": { fr: "Rendez-vous", ar: "الموعد" },
  "report released": { fr: "Compte rendu", ar: "التقرير" },
  "consent signed": { fr: "Consentement", ar: "الموافقة" },
  "operating room booked": { fr: "Bloc réservé", ar: "حجز القاعة" },
  "readiness recorded": { fr: "Check-list", ar: "قائمة التحقق" },
  "cross-match done": { fr: "Compatibilité", ar: "التوافق" },
  "blood units issued": { fr: "Délivrance", ar: "التسليم" },
  "birth declared to the civil registrar": { fr: "Déclaration de naissance", ar: "التصريح بالولادة" },
  "death declared to the civil registrar": { fr: "Déclaration de décès", ar: "التصريح بالوفاة" },
  "dispensed by the pharmacy": { fr: "Délivrance", ar: "الصرف" },
  "given to the patient": { fr: "Administration", ar: "الإعطاء" },
  "consent: the patient refused (signed declaration on file)": { fr: "Refus du patient (déclaration signée)", ar: "رفض المريض (تصريح موقع)" },
};

// Order types as the worklist names them.
export const ORDER_KINDS: Record<string, L> = {
  "lab.ordered": { fr: "Analyse", ar: "تحليل" },
  "imaging.requested": { fr: "Imagerie", ar: "تصوير" },
  "surgery.requested": { fr: "Intervention", ar: "عملية" },
  "blood.requested": { fr: "Sang", ar: "دم" },
  "newborn.registered": { fr: "Naissance à déclarer", ar: "ولادة للتصريح" },
  "death.certified": { fr: "Décès à déclarer", ar: "وفاة للتصريح" },
  "medication.requested": { fr: "Prescription", ar: "وصفة" },
};

export const RESOURCE_TYPES: Record<string, L> = {
  Patient: { fr: "Identité", ar: "الهوية" },
  Encounter: { fr: "Séjour", ar: "الإقامة" },
  Observation: { fr: "Observation", ar: "ملاحظة" },
  Communication: { fr: "Note", ar: "ملاحظة" },
  ServiceRequest: { fr: "Demande", ar: "طلب" },
  DiagnosticReport: { fr: "Compte rendu", ar: "تقرير" },
  MedicationRequest: { fr: "Prescription", ar: "وصفة" },
  MedicationAdministration: { fr: "Administration", ar: "إعطاء دواء" },
  MedicationDispense: { fr: "Délivrance", ar: "صرف" },
  Specimen: { fr: "Prélèvement", ar: "عينة" },
  Coverage: { fr: "Couverture", ar: "التغطية" },
  Consent: { fr: "Consentement", ar: "الموافقة" },
  Procedure: { fr: "Acte", ar: "إجراء" },
  Appointment: { fr: "Rendez-vous", ar: "موعد" },
  Task: { fr: "Tâche", ar: "مهمة" },
  DocumentReference: { fr: "Document", ar: "وثيقة" },
  Composition: { fr: "Compte rendu de sortie", ar: "تقرير الخروج" },
  SupplyDelivery: { fr: "Délivrance de sang", ar: "تسليم الدم" },
};

export const opLabel = (t: string, lang: "fr" | "ar") => OPERATIONS[t]?.[lang] ?? t;
export const stepLabel = (s: string, lang: "fr" | "ar") => STEPS[s]?.[lang] ?? s;
export const orderKind = (t: string, lang: "fr" | "ar") => ORDER_KINDS[t]?.[lang] ?? t;
export const typeLabel = (t: string, lang: "fr" | "ar") => RESOURCE_TYPES[t]?.[lang] ?? t;

// Clinical terms the demo and the action panel write in English (the coded
// text stays in the record as entered; only the display is translated).
export const CLINICAL: Record<string, L> = {
  "Heart rate": { fr: "Fréquence cardiaque", ar: "نبض القلب" },
  "Systolic blood pressure": { fr: "Tension systolique", ar: "الضغط الانقباضي" },
  "Diastolic blood pressure": { fr: "Tension diastolique", ar: "الضغط الانبساطي" },
  "Body temperature": { fr: "Température", ar: "درجة الحرارة" },
  "Oxygen saturation": { fr: "Saturation SpO₂", ar: "تشبع الأكسجين" },
  "Respiratory rate": { fr: "Fréquence respiratoire", ar: "معدل التنفس" },
  "Capillary glucose": { fr: "Glycémie capillaire", ar: "سكر الدم الشعيري" },
  "Triage level": { fr: "Niveau de tri", ar: "مستوى الفرز" },
  "Troponin I (hs)": { fr: "Troponine I (us)", ar: "التروبونين I" },
  "Complete blood count": { fr: "Numération formule sanguine", ar: "تعداد الدم الكامل" },
  "Ionogram": { fr: "Ionogramme", ar: "الشوارد" },
  "Creatinine": { fr: "Créatinine", ar: "الكرياتينين" },
  "Blood glucose": { fr: "Glycémie", ar: "سكر الدم" },
  "Blood group and Rh": { fr: "Groupe sanguin et Rhésus", ar: "فصيلة الدم والريزوس" },
  "Prothrombin time": { fr: "Taux de prothrombine", ar: "زمن البروثرومبين" },
  "Chest X-ray": { fr: "Radiographie thoracique", ar: "أشعة الصدر" },
  "Abdominal ultrasound": { fr: "Échographie abdominale", ar: "إيكوغرافيا البطن" },
  "Obstetric ultrasound": { fr: "Échographie obstétricale", ar: "إيكوغرافيا الحمل" },
  "Brain CT": { fr: "Scanner cérébral", ar: "سكانير الدماغ" },
  "Echocardiography": { fr: "Échocardiographie", ar: "إيكوغرافيا القلب" },
  "Venous blood": { fr: "Sang veineux", ar: "دم وريدي" },
  "Arterial blood": { fr: "Sang artériel", ar: "دم شرياني" },
  "Urine": { fr: "Urines", ar: "بول" },
  "Capillary blood": { fr: "Sang capillaire", ar: "دم شعيري" },
};
export const term = (text: string | null | undefined, lang: "fr" | "ar") => (text ? CLINICAL[text]?.[lang] ?? text : "");
