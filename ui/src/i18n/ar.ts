import type { Dict } from "./fr";

const ar: Dict = {
  langName: "العربية",
  switchTo: "Français",
  switchLabel: "Afficher en français",
  appName: "نبض",
  pcOf: "جهاز مصلحة",
  listSep: "، ",

  status: {
    checking: "جارٍ البحث عن خادم هذا الجهاز…",
    connected: "متصل بشبكة المستشفى",
    connectedSome: "متصل. بعض المصالح لا تستجيب",
    offline: "خارج الشبكة. الدخول يعمل رغم ذلك",
    offlineHelp: "أنت تعمل على بيانات هذا الجهاز. ستتم مشاركتها عند عودة الشبكة.",
    rebuilding: "جارٍ إعادة بناء البيانات",
    rebuildingHelp: "سيعود الدخول بعد نسخ بيانات المصالح الأخرى.",
    waitingFor: "في انتظار: {list}",
    unreachable: "خادم هذا الجهاز لا يستجيب",
    unreachableHelp: "تأكد من تشغيل نبض على هذا الجهاز، ثم أعد المحاولة.",
    reachable: "المصالح المتصلة",
    reachableNone: "لا توجد مصلحة أخرى متصلة",
    peerOk: "متصلة",
    peerDown: "غير متصلة",
  },

  form: {
    title: "تسجيل الدخول",
    intro: "أدخل اسم المستخدم وكلمة المرور.",
    username: "اسم المستخدم",
    usernameHint: "مثلاً H-A-er_nurse",
    password: "كلمة المرور",
    show: "إظهار كلمة المرور",
    hide: "إخفاء كلمة المرور",
    submit: "دخول",
    submitting: "جارٍ الدخول…",
    blockedRebuild: "الدخول متوقف مؤقتاً",
  },

  errors: {
    missing: "أدخل اسم المستخدم وكلمة المرور.",
    wrongPassword: "اسم المستخدم أو كلمة المرور غير صحيحة. تحقق من الأحرف الكبيرة وأعد المحاولة.",
    locked: "محاولات كثيرة. الحساب مقفل على هذا الجهاز لمدة {s} ثانية.",
    lockedOver: "يمكنك إعادة المحاولة الآن.",
    unreachable: "خادم هذا الجهاز لا يستجيب. تأكد من تشغيل نبض، ثم أعد المحاولة.",
    wrongDept: "دورك يعمل في مصلحة {dept}، وليس هنا. افتح جهاز مصلحة {dept}.",
    rebuilding: "هذا الجهاز يعيد بناء بياناته. انتظر حتى ينتهي، أو استعمل جهاز مصلحة أخرى.",
    other: "تم رفض الدخول: {detail}",
  },

  demo: {
    title: "حسابات العرض",
    note: "تظهر في وضع التطوير فقط. كلمة المرور: nabd\u2011demo",
    here: "هذا الجهاز",
    fill: "ملء البيانات بحساب {name}",
  },

  home: {
    hello: "مرحباً {name}",
    signedInAs: "متصل باسم",
    role: "الدور",
    department: "المصلحة",
    id: "اسم المستخدم",
    placeholder: "شاشات المصلحة ستظهر هنا.",
    logout: "تسجيل الخروج",
    loading: "جارٍ تحميل جلستك…",
  },

  roles: {
    admission_officer: "عون الاستقبال",
    er_nurse: "ممرض الاستعجالات",
    er_physician: "طبيب الاستعجالات",
    ward_nurse: "ممرض المصلحة",
    ward_physician: "طبيب المصلحة",
    lab_technician: "تقني المخبر",
    lab_biologist: "طبيب بيولوجي",
    pharmacist: "صيدلي",
    surgeon: "جرّاح",
    or_coordinator: "منسق غرفة العمليات",
    radiographer: "تقني الأشعة",
    radiologist: "طبيب الأشعة",
    midwife: "قابلة",
    obstetrician: "طبيب أمراض النساء والتوليد",
    privacy_officer: "مسؤول حماية المعطيات",
    hospital_manager: "إدارة المستشفى",
  },
};

export default ar;
