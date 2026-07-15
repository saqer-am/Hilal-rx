import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "en" | "ar";

const dict = {
  en: {
    brand: "HILAL Rx",
    tagline: "Fasting-aware medication scheduling",
    nav_calibrate: "Calibrate",
    nav_medicines: "Medicines",
    nav_intelligence: "Intelligence",
    set_once: "Set this once.",
    set_once_sub:
      "HILAL works out your eating window for every day of the fast. You will never enter a prayer time.",
    city: "City",
    method: "Calculation method",
    mosque_differ: "Does your mosque differ?",
    fajr_offset: "Fajr offset (minutes)",
    maghrib_offset: "Maghrib offset (minutes)",
    start_date: "Start date",
    days: "Days",
    continue: "Continue",
    live_preview: "Live preview",
    first_iftar: "First iftar (maghrib)",
    first_suhoor: "First suhoor cutoff (fajr)",
    window_length: "Eating window (day 1)",
    shrinks_by: "Your eating window SHRINKS by {n} minutes across the fast.",
    minutes: "minutes",
    min: "min",
    what_taking: "What are you taking?",
    what_taking_sub: "Enter exactly what you were prescribed. HILAL never changes a dose.",
    search_placeholder: "Search medicines…",
    verified: "VERIFIED",
    source_reviewed: "SOURCE REVIEWED",
    pharmacist_verify: "PHARMACIST VERIFY",
    solver_ok: "Schedulable",
    solver_no: "Reference only — not yet pharmacist-verified for scheduling",
    ref_note: "Reference information from the manufacturer's SmPC. Not personal advice.",
    view_source: "eMC SmPC source",
    reviewed: "Reviewed",
    add_to_list: "Add to my list",
    add_dialog_title: "What did your doctor tell you?",
    add_dialog_sub: "HILAL is recording your prescription, not generating one.",
    times_per_day: "How many times a day",
    instructions: "Any instructions (with food, empty stomach, at night…)",
    cancel: "Cancel",
    save: "Save to my list",
    my_list: "My list",
    empty_list: "No medicines added yet.",
    check_my_fast: "Check my fast",
    remove: "Remove",
    loading: "Loading…",
    no_results: "No matches.",
    back: "Back",
    lang_toggle: "العربية",

    result_a_title: "Your regimen fits the fast.",
    result_a_sub: "All {n} days are schedulable with no change to your prescription.",
    result_tightest: "Tightest day",
    result_window: "Eating window",
    result_draft_banner:
      "DRAFT — NOT APPROVED. No medication times are released until a pharmacist has reviewed this.",
    result_constraints: "Constraints per medicine",

    result_b_title: "Your regimen does not cover the whole fast.",
    result_b_coverage: "Feasible days",
    result_b_first_fail: "First failure",
    result_b_requires: "TO COVER EVERY DAY, THE ARITHMETIC REQUIRES:",
    result_b_notice:
      "This is what the arithmetic REQUIRES. It is NOT a recommendation. HILAL does not judge whether it is clinically acceptable. A pharmacist decides.",

    result_c_title: "This regimen cannot be taken while fasting.",
    result_c_body:
      "No relaxation of a permitted constraint can cover the whole fast. A formulation, frequency or treatment-plan review is required. HILAL proposes no clinical change.",
    result_c_quiet: "This needs your prescriber, not a timing change.",

    result_calendar: "Day-by-day feasibility",
    result_escalations: "Escalations",
    send_to_pharmacist: "Send to a pharmacist",
    sending: "Sending…",
    review_url_label: "Pharmacist review link",
    open_review: "Open review",
    result_error: "Could not scan this regimen.",
    result_empty: "No medicines added. Go back and add your prescription.",
    times_per_day_short: "×/day",
    result_fits_title: "Your proposed schedule",
    result_tight_title: "Closest-fit schedule",
    result_tight_breaks: "Breaks on",
    result_impossible_title: "This regimen cannot be taken while fasting.",
    result_impossible_body: "This can't be fixed by timing. Talk to your prescriber.",
    result_schedule_none: "No per-dose schedule was returned by the scheduler.",
    result_advisory: "Advisory",
    result_day: "Day",
    demo_section_label: "Try a demo patient",
    demo_section_sub: "Load a preset regimen the scheduler already knows.",
    demo_clean: "Clean fit",
    demo_pharmacist: "Needs a pharmacist",
    demo_impossible: "Cannot fit while fasting",
    ref_only_no_schedule: "Reference only — not yet available for scheduling.",
  },
  ar: {
    brand: "هلال Rx",
    tagline: "جدولة الأدوية أثناء الصيام",
    nav_calibrate: "المعايرة",
    nav_medicines: "الأدوية",
    nav_intelligence: "الذكاء",
    set_once: "اضبط هذا مرة واحدة.",
    set_once_sub: "يحسب هلال نافذة الإفطار لكل يوم من الصيام. لن تُدخل وقت صلاة أبداً.",
    city: "المدينة",
    method: "طريقة الحساب",
    mosque_differ: "هل يختلف مسجدك؟",
    fajr_offset: "فارق الفجر (دقائق)",
    maghrib_offset: "فارق المغرب (دقائق)",
    start_date: "تاريخ البدء",
    days: "عدد الأيام",
    continue: "متابعة",
    live_preview: "معاينة مباشرة",
    first_iftar: "أول إفطار (المغرب)",
    first_suhoor: "أول إمساك (الفجر)",
    window_length: "نافذة الأكل (اليوم الأول)",
    shrinks_by: "نافذة الأكل تتقلص بمقدار {n} دقيقة خلال الصيام.",
    minutes: "دقيقة",
    min: "د",
    what_taking: "ماذا تتناول؟",
    what_taking_sub: "أدخل ما وُصف لك بالضبط. هلال لا يغيّر أي جرعة.",
    search_placeholder: "ابحث عن دواء…",
    verified: "مُعتمد",
    source_reviewed: "تمت مراجعة المصدر",
    pharmacist_verify: "يحتاج مراجعة صيدلي",
    solver_ok: "قابل للجدولة",
    solver_no: "مرجعي فقط — لم يُعتمد بعد من صيدلي للجدولة",
    ref_note: "معلومات مرجعية من نشرة الشركة المصنّعة (SmPC). ليست نصيحة شخصية.",
    view_source: "مصدر eMC SmPC",
    reviewed: "تاريخ المراجعة",
    add_to_list: "أضف إلى قائمتي",
    add_dialog_title: "ماذا قال لك طبيبك؟",
    add_dialog_sub: "هلال يسجّل وصفتك، لا يُنشئها.",
    times_per_day: "كم مرة في اليوم",
    instructions: "أي تعليمات (مع الطعام، على معدة فارغة، ليلاً…)",
    cancel: "إلغاء",
    save: "احفظ في قائمتي",
    my_list: "قائمتي",
    empty_list: "لم تُضِف أدوية بعد.",
    check_my_fast: "افحص صيامي",
    remove: "احذف",
    loading: "جارٍ التحميل…",
    no_results: "لا نتائج.",
    back: "رجوع",
    lang_toggle: "English",

    result_a_title: "وصفتك تتوافق مع الصيام.",
    result_a_sub: "جميع الأيام الـ{n} قابلة للجدولة دون أي تغيير في وصفتك.",
    result_tightest: "أقصر يوم",
    result_window: "نافذة الأكل",
    result_draft_banner: "مسودة — لم تُعتمد. لن تُعرض أي أوقات دواء إلا بعد مراجعة صيدلي.",
    result_constraints: "قيود كل دواء",

    result_b_title: "وصفتك لا تغطي كامل أيام الصيام.",
    result_b_coverage: "الأيام الممكنة",
    result_b_first_fail: "أول يوم متعذّر",
    result_b_requires: "لتغطية كل يوم، تقتضي الحسابات ما يلي:",
    result_b_notice:
      "هذا ما تقتضيه الحسابات. ليست توصية. هلال لا يحكم على القبول السريري. الصيدلي يقرّر.",

    result_c_title: "لا يمكن أخذ هذه الوصفة أثناء الصيام.",
    result_c_body:
      "لا يمكن لأي تخفيف مسموح به من القيود أن يغطي كامل الصيام. تلزم مراجعة الصيغة أو التكرار أو الخطة العلاجية. هلال لا يقترح تغييراً سريرياً.",
    result_c_quiet: "هذا يحتاج إلى الطبيب الواصف، وليس تعديل توقيت.",

    result_calendar: "الجدوى يوماً بيوم",
    result_escalations: "تنبيهات",
    send_to_pharmacist: "إرسال إلى صيدلي",
    sending: "جارٍ الإرسال…",
    review_url_label: "رابط مراجعة الصيدلي",
    open_review: "فتح المراجعة",
    result_error: "تعذّر فحص هذه الوصفة.",
    result_empty: "لم تُضَف أدوية. ارجع وأضف وصفتك.",
    times_per_day_short: "×/يوم",
    result_fits_title: "الجدول المقترح",
    result_tight_title: "أقرب جدول ممكن",
    result_tight_breaks: "يتعذّر في",
    result_impossible_title: "لا يمكن أخذ هذه الوصفة أثناء الصيام.",
    result_impossible_body: "لا يمكن حلّ هذا بتعديل التوقيت. تحدّث إلى الطبيب الواصف.",
    result_schedule_none: "لم يُرجع المجدول أي جدول جرعات.",
    result_advisory: "ملاحظة",
    result_day: "اليوم",
    demo_section_label: "جرّب مريضاً تجريبياً",
    demo_section_sub: "حمّل وصفة جاهزة يعرفها المجدول.",
    demo_clean: "توافق تام",
    demo_pharmacist: "يحتاج صيدلي",
    demo_impossible: "لا يمكن مع الصيام",
    ref_only_no_schedule: "مرجعي فقط — غير متاح للجدولة بعد.",
  },
} as const;

type Key = keyof typeof dict.en;

const Ctx = createContext<{
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: Key, vars?: Record<string, string | number>) => string;
}>({ lang: "en", setLang: () => {}, t: (k) => k });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    const saved =
      (typeof window !== "undefined" && (localStorage.getItem("hilal.lang") as Lang | null)) ||
      null;
    if (saved === "ar" || saved === "en") setLangState(saved);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("hilal.lang", l);
    } catch {
      // Language still changes for this session when browser storage is unavailable.
    }
  };

  const t = (k: Key, vars?: Record<string, string | number>) => {
    let s: string =
      (dict[lang] as Record<string, string>)[k] ?? (dict.en as Record<string, string>)[k] ?? k;
    if (vars) for (const [key, val] of Object.entries(vars)) s = s.replace(`{${key}}`, String(val));
    return s;
  };

  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
