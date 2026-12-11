type L = { fr: string; ar: string };

export interface Scenario {
  id: string;
  title: L;
  what: L;
  watch: L;
  pick?: "department" | "hospital";
  start: { label: L; run: (target: string) => [string, string][] | "drill" };
  undo?: { label: L; run: (target: string) => [string, string][] };
  initial: string;
}

export const SCENARIOS: Scenario[] = [
  {
    id: "isolate",
    title: { fr: "Couper un service du réseau", ar: "عزل مصلحة عن الشبكة" },
    what: { fr: "Comme un câble réseau arraché : le PC du service reste allumé mais ne joint plus personne.", ar: "مثل كابل شبكة مقطوع: يبقى جهاز المصلحة شغالا لكنه لا يتصل بأحد." },
    watch: {
      fr: "Le service continue de travailler (bandeau orange). Les autres services affichent ses données comme « copie de il y a … ». À la reconnexion, tout se rejoint seul, sans doublon.",
      ar: "تواصل المصلحة العمل (شريط برتقالي). تعرض المصالح الأخرى بياناتها كـ«نسخة منذ…». عند إعادة الربط يتزامن كل شيء تلقائيا دون تكرار.",
    },
    pick: "department",
    initial: "H-A/lab",
    start: { label: { fr: "Couper", ar: "قطع" }, run: (t) => [["isolate", t]] },
    undo: { label: { fr: "Reconnecter", ar: "إعادة الربط" }, run: (t) => [["reconnect", t]] },
  },
  {
    id: "power",
    title: { fr: "Éteindre le PC d'un service", ar: "إطفاء جهاز مصلحة" },
    what: { fr: "Une coupure de courant sur un poste.", ar: "انقطاع الكهرباء عن جهاز." },
    watch: {
      fr: "Les lits et le stock que ce service tient restent à lui : personne d'autre ne peut les donner. Au redémarrage, il rattrape ce qu'il a manqué.",
      ar: "تبقى الأسرة والمخزون التي تتحكم فيها المصلحة لها: لا يمكن لأحد آخر منحها. عند إعادة التشغيل تستدرك ما فاتها.",
    },
    pick: "department",
    initial: "H-A/ward",
    start: { label: { fr: "Éteindre", ar: "إطفاء" }, run: (t) => [["stop", t]] },
    undo: { label: { fr: "Rallumer", ar: "إعادة التشغيل" }, run: (t) => [["start", t]] },
  },
  {
    id: "hospital",
    title: { fr: "Perdre un hôpital entier", ar: "فقدان مستشفى كامل" },
    what: { fr: "La passerelle d'un hôpital s'arrête : il disparaît du réseau entre hôpitaux.", ar: "تتوقف بوابة مستشفى: يختفي من الشبكة بين المستشفيات." },
    watch: {
      fr: "Les deux autres hôpitaux restent majoritaires : transferts et lectures de dossiers continuent. Dans l'hôpital arrêté, les services soignent normalement.",
      ar: "يبقى المستشفيان الآخران أغلبية: تستمر التحويلات وقراءة الملفات. في المستشفى المتوقف تعالج المصالح بشكل عادي.",
    },
    pick: "hospital",
    initial: "H-C",
    start: { label: { fr: "Arrêter", ar: "إيقاف" }, run: (h) => [["kill", `gw:${h}`]] },
    undo: { label: { fr: "Relancer", ar: "إعادة التشغيل" }, run: (h) => [["start", `gw:${h}`]] },
  },
  {
    id: "majority",
    title: { fr: "Perdre la majorité", ar: "فقدان الأغلبية" },
    what: { fr: "Deux hôpitaux sur trois s'arrêtent en même temps.", ar: "يتوقف مستشفيان من ثلاثة في نفس الوقت." },
    watch: {
      fr: "Aucune décision commune n'est possible : un transfert est enregistré mais attend (Réseau → file d'envoi). Les soins locaux ne s'arrêtent pas. Au retour, la file part seule.",
      ar: "لا قرار مشترك ممكن: يسجل التحويل لكنه ينتظر (الشبكة ← قائمة الإرسال). العلاج المحلي لا يتوقف. عند العودة تنطلق القائمة تلقائيا.",
    },
    initial: "",
    start: { label: { fr: "Arrêter H-B et H-C", ar: "إيقاف H-B و H-C" }, run: () => [["kill", "gw:H-B"], ["kill", "gw:H-C"]] },
    undo: { label: { fr: "Relancer", ar: "إعادة التشغيل" }, run: () => [["start", "gw:H-B"], ["start", "gw:H-C"]] },
  },
  {
    id: "rebuild",
    title: { fr: "Remplacer un PC détruit", ar: "تعويض جهاز متلف" },
    what: { fr: "Le disque d'un service est perdu. Un PC neuf est installé à sa place.", ar: "ضاع قرص مصلحة. يركب جهاز جديد مكانه." },
    watch: {
      fr: "Le PC neuf part vide et récupère tout auprès de ses voisins, avec la même empreinte de données (écran Réseau). Pendant ce temps il refuse les saisies.",
      ar: "ينطلق الجهاز الجديد فارغا ويسترجع كل شيء من جيرانه بنفس بصمة البيانات (شاشة الشبكة). خلال ذلك يرفض الإدخالات.",
    },
    pick: "department",
    initial: "H-A/ward",
    start: { label: { fr: "Détruire et reconstruire", ar: "إتلاف وإعادة البناء" }, run: (t) => [["rebuild", t]] },
  },
  {
    id: "drill",
    title: { fr: "Perdre le disque d'un hôpital et restaurer", ar: "فقدان قرص مستشفى واسترجاعه" },
    what: {
      fr: "Sauvegarde chiffrée, puis tout l'hôpital s'arrête et ses données sont effacées. On restaure la sauvegarde et il rattrape ce que les autres ont fait entre-temps.",
      ar: "نسخة احتياطية مشفرة، ثم يتوقف المستشفى كله وتمحى بياناته. تسترجع النسخة ويستدرك ما فعله الآخرون خلال ذلك.",
    },
    watch: {
      fr: "Pendant la panne, les deux autres hôpitaux continuent. Le rapport compare les événements avant et après, et mesure le temps de retour au service (écran Réseau).",
      ar: "خلال العطل يستمر المستشفيان الآخران. يقارن التقرير الأحداث قبل وبعد ويقيس مدة العودة للخدمة (شاشة الشبكة).",
    },
    pick: "hospital",
    initial: "H-A",
    start: { label: { fr: "Lancer l'exercice", ar: "بدء التمرين" }, run: () => "drill" },
  },
];
