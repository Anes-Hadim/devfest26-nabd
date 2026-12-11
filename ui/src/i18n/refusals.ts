// The server says why it refused, in English (it is also an API). The staff read it here in their language.
type L = { fr: string; ar: string };

export const REFUSALS: { match: RegExp; sample: string; say: L }[] = [
  {
    match: /is controlled by (\S+), not/, sample: "controlled by …",
    say: { fr: "Ce lit (ou ce créneau) est tenu par un autre service : lui seul peut le donner. Demandez-le à ce service.", ar: "هذا السرير (أو الموعد) تابع لمصلحة أخرى: وحدها يمكنها منحه. اطلبوه منها." },
  },
  { match: /already occupied/, sample: "already occupied", say: { fr: "Ce lit est déjà occupé.", ar: "هذا السرير مشغول." } },
  {
    match: /patient refused this procedure/, sample: "the patient refused",
    say: { fr: "Le patient a refusé par écrit : l'intervention ne peut pas être programmée (loi 18-11, art. 344).", ar: "رفض المريض كتابيا: لا يمكن برمجة العملية (القانون 18-11، المادة 344)." },
  },
  {
    match: /four-eyes/, sample: "four-eyes rule",
    say: { fr: "Vous avez saisi ce résultat : un autre biologiste doit le valider.", ar: "أدخلتم هذه النتيجة: يجب أن يصادق عليها بيولوجي آخر." },
  },
  {
    match: /emergency without consent needs/, sample: "emergency … needs reason",
    say: { fr: "Urgence sans consentement : le motif écrit est obligatoire (loi 18-11, art. 344).", ar: "استعجال دون موافقة: السبب الكتابي إجباري (القانون 18-11، المادة 344)." },
  },
  {
    match: /only (\d+) left|stock too low|not enough|insufficient/i, sample: "stock too low",
    say: { fr: "Stock insuffisant : rien n'a été retiré.", ar: "مخزون غير كاف: لم يسحب شيء." },
  },
  {
    match: /only the (pool owner|active holder)|issues from its own stock|does not control/, sample: "only the owner …",
    say: { fr: "Ce stock appartient à un autre service : lui seul peut en disposer.", ar: "هذا المخزون تابع لمصلحة أخرى: وحدها تتصرف فيه." },
  },
  {
    match: /works in .*, not on the/, sample: "works in …, not on this node",
    say: { fr: "Votre rôle ne travaille pas sur ce poste : connectez-vous sur le PC de votre service.", ar: "دوركم لا يعمل على هذا الجهاز: ادخلوا من جهاز مصلحتكم." },
  },
  {
    match: /may not perform/, sample: "may not perform …",
    say: { fr: "Votre rôle ne fait pas ce geste.", ar: "دوركم لا يقوم بهذا الإجراء." },
  },
  {
    match: /is owned by (\S+), not/, sample: "owned by …",
    say: { fr: "Ce dossier a été créé par un autre service : c'est lui qui peut le corriger.", ar: "أنشأت هذا الملف مصلحة أخرى: هي من يمكنها تصحيحه." },
  },
  {
    match: /not replicated yet|not here yet/, sample: "not replicated yet",
    say: { fr: "Ce poste n'a pas encore reçu l'information nécessaire d'un autre service. Réessayez dans un instant.", ar: "لم يستلم هذا الجهاز بعد المعلومة اللازمة من مصلحة أخرى. أعيدوا المحاولة بعد لحظة." },
  },
  { match: /pool exists/, sample: "pool exists", say: { fr: "Ce code est déjà utilisé : choisissez-en un autre.", ar: "هذا الرمز مستعمل: اختاروا غيره." } },
  {
    match: /stale update/, sample: "stale update",
    say: { fr: "Quelqu'un a modifié ce dossier entre-temps. Rouvrez-le et recommencez.", ar: "عدل شخص ما هذا الملف في الأثناء. أعيدوا فتحه وحاولوا مجددا." },
  },
  {
    match: /rebuild|recovering/i, sample: "recovering",
    say: { fr: "Ce poste se reconstruit auprès de ses voisins : les saisies reprennent dans un instant.", ar: "يعيد هذا الجهاز بناء نفسه من جيرانه: تستأنف الإدخالات بعد لحظة." },
  },
];

export function explainRefusal(detail: string, lang: "fr" | "ar"): string | null {
  return REFUSALS.find((r) => r.match.test(detail))?.say[lang] ?? null;
}
