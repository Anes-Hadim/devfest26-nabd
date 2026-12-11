"use client";

import AppShell from "@/components/AppShell";
import { IconPlus } from "@/components/icons";
import { Lamp, PageHeader, Tag } from "@/components/ui";
import { useAuth } from "@/auth/AuthContext";
import { useI18n } from "@/i18n";
import { openAction } from "@/actions/open";
import { useAllowedSpecs } from "@/actions/open";
import { REFUSALS } from "@/i18n/refusals";

type L = { fr: string; ar: string };

const START: { title: L; body: L }[] = [
  {
    title: { fr: "Ouvrez « À faire »", ar: "افتحوا «المهام»" },
    body: {
      fr: "Tout ce que votre service doit faire maintenant, le plus urgent en haut. Un trait rouge : en retard. Le bouton vert sur une ligne fait l'étape suivante, déjà remplie pour ce patient.",
      ar: "كل ما يجب على مصلحتكم فعله الآن، الأكثر استعجالا في الأعلى. خط أحمر: متأخر. الزر الأخضر على السطر ينجز الخطوة التالية معبأة مسبقا لهذا المريض.",
    },
  },
  {
    title: { fr: "Tout le reste : « Nouvelle saisie »", ar: "كل الباقي: «إدخال جديد»" },
    body: {
      fr: "Le bouton vert en haut à gauche, ou la touche N. Il ne propose que ce que votre rôle peut faire sur ce poste : choisissez, remplissez deux ou trois champs, enregistrez.",
      ar: "الزر الأخضر في الأعلى، أو مفتاح N. لا يقترح إلا ما يمكن لدوركم فعله على هذا الجهاز: اختاروا، املؤوا حقلين أو ثلاثة، سجلوا.",
    },
  },
  {
    title: { fr: "Le dossier dit d'où vient chaque information", ar: "الملف يذكر مصدر كل معلومة" },
    body: {
      fr: "Sous chaque ligne : « de ce poste », ou « copie du laboratoire, il y a 3 min ». Une copie ancienne est signalée en orange : appelez le service avant une décision importante.",
      ar: "تحت كل سطر: «من هذا الجهاز» أو «نسخة من المخبر منذ 3 د». النسخة القديمة تظهر بالبرتقالي: اتصلوا بالمصلحة قبل قرار مهم.",
    },
  },
];

const ROLE: Record<string, L[]> = {
  admission_officer: [
    { fr: "Enregistrer les patients, même sans NIN (dossier provisoire, rapproché plus tard).", ar: "تسجيل المرضى حتى دون رقم وطني (ملف مؤقت يربط لاحقا)." },
    { fr: "Déclarer naissances et décès à l'état civil : ils arrivent dans « À faire » avec leur délai légal.", ar: "التصريح بالولادات والوفيات: تصل إلى «المهام» مع أجلها القانوني." },
    { fr: "« Entre hôpitaux » : accueillir les patients transférés en un clic.", ar: "«بين المستشفيات»: استقبال المرضى المحولين بنقرة." },
  ],
  er_nurse: [
    { fr: "Enregistrer le patient, ouvrir le séjour, trier, relever les constantes.", ar: "تسجيل المريض، فتح الإقامة، الفرز، تسجيل العلامات الحيوية." },
    { fr: "Administrer les médicaments pris sur la réserve que la pharmacie a confiée aux urgences.", ar: "إعطاء الأدوية من المخزون الذي سلمته الصيدلية للاستعجالات." },
  ],
  er_physician: [
    { fr: "Demander analyses, imagerie, sang, intervention ; prescrire.", ar: "طلب التحاليل والأشعة والدم والعمليات؛ الوصف." },
    { fr: "Suivre ses demandes dans « Demandes envoyées » : chaque étape s'allume quand elle est faite.", ar: "متابعة الطلبات في «الطلبات المرسلة»: تضيء كل خطوة عند إنجازها." },
    { fr: "Transférer vers un autre hôpital ; ouvrir un dossier reçu dans « Entre hôpitaux ».", ar: "التحويل إلى مستشفى آخر؛ فتح ملف مستلم في «بين المستشفيات»." },
  ],
  ward_nurse: [
    { fr: "Constantes, notes, administration des médicaments, attribution des lits du service.", ar: "العلامات الحيوية، الملاحظات، إعطاء الأدوية، تخصيص أسرة المصلحة." },
  ],
  ward_physician: [
    { fr: "Prescrire, demander des examens, transférer, faire sortir le patient avec sa lettre de sortie.", ar: "الوصف، طلب الفحوص، التحويل، إخراج المريض مع رسالة الخروج." },
  ],
  lab_technician: [
    { fr: "Pour chaque demande : « Prélever », puis « Saisir le résultat ». La validation est faite par un biologiste.", ar: "لكل طلب: «أخذ عينة» ثم «إدخال النتيجة». المصادقة يقوم بها بيولوجي." },
    { fr: "Banque de sang : compatibilité, puis délivrance des poches.", ar: "بنك الدم: التوافق ثم تسليم الأكياس." },
  ],
  lab_biologist: [
    { fr: "Valider et publier les résultats saisis par quelqu'un d'autre (règle des quatre yeux).", ar: "المصادقة على النتائج التي أدخلها شخص آخر ونشرها (قاعدة العيون الأربع)." },
  ],
  pharmacist: [
    { fr: "Délivrer les prescriptions sur le stock de la pharmacie ; seul le pharmacien en dispose.", ar: "صرف الوصفات من مخزون الصيدلية؛ وحده الصيدلي يتصرف فيه." },
    { fr: "Confier une réserve aux services : ils pourront administrer même coupés du réseau.", ar: "منح مخزون للمصالح: يمكنها الإعطاء حتى دون شبكة." },
  ],
  surgeon: [
    { fr: "Recueillir le consentement (loi 18-11, art. 343) ; sans lui, le bloc ne peut pas programmer.", ar: "تسجيل الموافقة (القانون 18-11، المادة 343)؛ بدونها لا يمكن البرمجة." },
  ],
  or_coordinator: [
    { fr: "Réserver une salle, puis valider la check-list pré-opératoire.", ar: "حجز قاعة ثم المصادقة على قائمة ما قبل العملية." },
  ],
  radiographer: [{ fr: "Programmer les examens demandés.", ar: "برمجة الفحوص المطلوبة." }],
  radiologist: [{ fr: "Publier le compte rendu : il apparaît chez le médecin demandeur.", ar: "نشر التقرير: يظهر لدى الطبيب الطالب." }],
  midwife: [
    { fr: "Partogramme, accouchement, enregistrement du nouveau-né (lié à la mère).", ar: "مخطط المخاض، الولادة، تسجيل المولود (مرتبط بالأم)." },
    { fr: "La déclaration de naissance part aussitôt à l'admission, avec son délai.", ar: "ينتقل التصريح بالولادة فورا إلى القبول مع أجله." },
  ],
  obstetrician: [{ fr: "Mêmes saisies que la sage-femme, plus les demandes et prescriptions.", ar: "نفس إدخالات القابلة، مع الطلبات والوصفات." }],
  privacy_officer: [
    { fr: "« Accès d'urgence » : dire si chaque ouverture d'urgence d'un dossier de votre hôpital était justifiée.", ar: "«الدخول الاستعجالي»: تحديد ما إذا كان كل فتح استعجالي لملف من مستشفاكم مبررا." },
    { fr: "« Journal » : qui a lu ou écrit quoi, et ce qui a été refusé.", ar: "«السجل»: من قرأ أو كتب ماذا، وما تم رفضه." },
  ],
  hospital_manager: [{ fr: "« Activité » : admissions, sorties, lits, stock. Des chiffres, jamais de noms.", ar: "«النشاط»: القبول، الخروج، الأسرة، المخزون. أرقام دون أسماء." }],
};

const COLORS: { el: React.ReactNode; text: L }[] = [
  { el: <Lamp state="connected" />, text: { fr: "Vert : relié aux autres services, ou étape faite.", ar: "أخضر: متصل بالمصالح الأخرى، أو خطوة منجزة." } },
  { el: <Lamp state="offline" />, text: { fr: "Orange : coupé du réseau, ou information qui date. On continue de travailler.", ar: "برتقالي: منقطع عن الشبكة، أو معلومة قديمة. نواصل العمل." } },
  { el: <Tag tone="alert">!</Tag>, text: { fr: "Rouge : en retard, ou refusé.", ar: "أحمر: متأخر، أو مرفوض." } },
];

const OFFLINE: L[] = [
  { fr: "Chaque service a son propre poste avec ses données : une panne de réseau n'arrête pas les soins.", ar: "لكل مصلحة جهازها وبياناتها: انقطاع الشبكة لا يوقف العلاج." },
  { fr: "Ce que vous enregistrez coupé du réseau part tout seul au retour de la connexion, sans doublon.", ar: "ما تسجلونه دون شبكة ينطلق تلقائيا عند عودتها دون تكرار." },
  { fr: "Un lit ou un stock tenu par un autre service ne peut pas être donné ici : deux services ne donneront jamais le même lit.", ar: "لا يمكن منح سرير أو مخزون تابع لمصلحة أخرى هنا: لن تمنح مصلحتان نفس السرير أبدا." },
];


const T = {
  title: { fr: "Guide", ar: "الدليل" },
  intro: { fr: "Deux minutes pour savoir où cliquer. Rien ici n'est obligatoire à lire pour travailler.", ar: "دقيقتان لمعرفة أين تنقرون. لا شيء هنا إلزامي للعمل." },
  start: { fr: "Pour commencer", ar: "للبدء" },
  role: { fr: "Votre rôle", ar: "دوركم" },
  try: { fr: "Essayer « Nouvelle saisie »", ar: "جربوا «إدخال جديد»" },
  colors: { fr: "Les couleurs", ar: "الألوان" },
  offline: { fr: "Quand le réseau tombe", ar: "عند انقطاع الشبكة" },
  refused: { fr: "Quand le poste refuse", ar: "عندما يرفض الجهاز" },
  refusedHelp: { fr: "Le poste dit toujours pourquoi, en clair. Les cas les plus fréquents (à gauche, le texte technique affiché en petit) :", ar: "يقول الجهاز دائما السبب بوضوح. الحالات الأكثر تكرارا (على اليسار النص التقني المعروض بخط صغير):" },
};

export default function Guide() {
  const { lang, t } = useI18n();
  const { user } = useAuth();
  const allowed = useAllowedSpecs();
  const tips = user ? ROLE[user.role] ?? [] : [];

  return (
    <AppShell>
      <PageHeader title={T.title[lang]} intro={T.intro[lang]} />
      <div className="max-w-[72ch] space-y-12">
        <section>
          <h2 className="eyebrow mb-4">{T.start[lang]}</h2>
          <ol className="space-y-5">
            {START.map((s, i) => (
              <li key={i} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                <span className="num grid size-7 place-items-center rounded-full bg-sign-tint text-sm font-semibold text-sign">{i + 1}</span>
                <div>
                  <p className="text-base font-semibold">{s.title[lang]}</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-soft">{s.body[lang]}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {user && tips.length > 0 && (
          <section>
            <h2 className="eyebrow mb-1">{T.role[lang]}</h2>
            <p className="mb-3 text-lg font-semibold">{t.roles[user.role] ?? user.role}</p>
            <ul className="space-y-2 text-sm leading-relaxed">
              {tips.map((x, i) => (
                <li key={i} className="flex gap-2.5"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-sign" />{x[lang]}</li>
              ))}
            </ul>
            {allowed.length > 0 && (
              <button type="button" onClick={() => openAction()}
                className="mt-4 inline-flex h-9 items-center gap-2 rounded-md border border-rule bg-white px-3 text-sm font-medium hover:border-sign hover:text-sign">
                <IconPlus size={16} /> {T.try[lang]}
              </button>
            )}
          </section>
        )}

        <section>
          <h2 className="eyebrow mb-3">{T.colors[lang]}</h2>
          <ul className="space-y-2.5 text-sm">
            {COLORS.map((c, i) => (
              <li key={i} className="flex items-center gap-3"><span className="grid w-6 place-items-center">{c.el}</span>{c.text[lang]}</li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="eyebrow mb-3">{T.offline[lang]}</h2>
          <ul className="space-y-2 text-sm leading-relaxed">
            {OFFLINE.map((x, i) => (
              <li key={i} className="flex gap-2.5"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-lamp-warn" />{x[lang]}</li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="eyebrow mb-1">{T.refused[lang]}</h2>
          <p className="mb-3 text-sm text-ink-soft">{T.refusedHelp[lang]}</p>
          <dl className="divide-y divide-line overflow-hidden rounded-lg bg-white text-sm shadow-panel">
            {REFUSALS.slice(0, 9).map((r, i) => (
              <div key={i} className="grid gap-x-6 gap-y-0.5 px-4 py-2.5 sm:grid-cols-[13rem_minmax(0,1fr)]">
                <dt className="num text-ink-soft" dir="ltr">« {r.sample} »</dt>
                <dd>{r.say[lang]}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </AppShell>
  );
}
