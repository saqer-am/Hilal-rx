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
    ref_note: "Reference information from the manufacturer's SmPC. Not personal advice.",
    view_source: "eMC SmPC source",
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
    medicine_information: "Official medicine information",
    timing_available: "Timing available",
    information_only: "Information only",
    view_details: "View details",
    timing_unavailable: "HILAL does not yet have a timing rule for this exact product.",
    document_updated: "Document updated",
    timeline_24h_title: "24-hour constraint cycle",
    timeline_24h_sub:
      "Minutes-from-iftar dosing domain across eating, meal cushion, and fasting arcs.",
    timeline_fast_arc: "Fasting arc (Suhoor -> Iftar)",
    timeline_eating_window: "Eating window",
    timeline_iftar_meal: "Iftar meal",
    timeline_suhoor_meal: "Suhoor meal",
    timeline_empty_stomach: "Empty-stomach cushion",
    timeline_dose_pins: "Scheduled dose pins",
    timeline_iftar: "Iftar",
    timeline_suhoor: "Suhoor",
    mus_title: "Minimal Unsatisfiable Subset (MUS) proof",
    mus_sub: "Every constraint node below is arithmetically load-bearing for this conflict.",
    mus_blocking_constraints: "Blocking constraint groups",
    mus_arithmetic_proof: "Arithmetic inequality proof",
    mus_bound_window: "Eating window bound",
    mus_bound_interval: "Dosing interval bound",
    mus_bound_food: "Meal / food cushion",
    mus_bound_spacing: "Drug separation bound",
    mus_no_auto_relax:
      "CP-SAT never silently drops a clinical constraint; pharmacist review required.",
    mus_deadlock_title: "Plain-English arithmetic deadlock",
    mus_deadlock_sub:
      "Why no clock-time shuffle can satisfy both fasting hours and safe dose spacing.",
    mus_available_label: "Available Eating Window (Maghrib → Fajr)",
    mus_required_label: "Minimum Required Dose Span",
    mus_shortfall_note: "{diff} short — doses physically cannot fit without breaking safe spacing.",
    mus_node_window_title: "Fasting Eating-Window Rule",
    mus_node_window_desc: "Oral doses allowed only between Maghrib and Fajr",
    mus_node_min_interval_title: "Minimum Inter-Dose Interval",
    mus_node_min_interval_desc: "Safety floor requires ≥ {hours} between consecutive doses",
    mus_node_min_interval_desc_generic:
      "Safety floor requires minimum spacing between consecutive doses",
    mus_node_max_interval_title: "Maximum Inter-Dose Interval",
    mus_node_max_interval_desc: "Clinical ceiling limits the overnight fasting gap between doses",
    mus_node_food_title: "Meal & Empty-Stomach Cushion",
    mus_node_food_desc: "Absorption requires separation or co-timing with Iftar / Suhoor meals",
    mus_node_spacing_title: "Drug-Drug Separation Rule",
    mus_node_spacing_desc: "Minimum hours required between interacting medications",
    mus_unsat_title: "Proven Unsatisfiable (CP-SAT MUS)",
    mus_unsat_desc: "Pharmacist or prescriber review required",
    sensitivity_title: "Multi-latitude 30-day sensitivity",
    sensitivity_sub: "Compare fasting compression and phase transitions across six latitude bands.",
    sensitivity_run: "Run sensitivity matrix",
    sensitivity_running: "Solving 6 latitudes x 30 days…",
    sensitivity_preset: "Scenario",
    sensitivity_city: "City (Lat)",
    sensitivity_phase: "Phase",
    sensitivity_feasible_days: "Feasible",
    sensitivity_first_failure: "First break",
    sensitivity_window_range: "Window range",
    sensitivity_min_slack: "Min slack",
    sensitivity_heatmap: "30-day phase strip",
    sensitivity_current_regimen: "Current Regimen",
    sensitivity_takeaway_all:
      "All 6 latitude bands stay feasible across {days} nights — highest latitude tightens to {tightest}.",
    sensitivity_takeaway_mixed:
      "Phase transition detected: {feasibleCount}/6 latitudes cover all {days} nights while {failingCities} break as eating windows compress.",
    sensitivity_takeaway_none:
      "Arithmetically infeasible across all 6 latitudes ({days} nights) — prescriber frequency or formulation review needed.",
    sandbox_title: "Interactive Clinical Scenarios",
    sandbox_sub:
      "Click a real-world Ramadan regimen to inspect the live CP-SAT schedule, 24h cycle, and proof.",
    sandbox_preset_clean: "Clean BID Fit",
    sandbox_preset_spacing: "Levothyroxine + Calcium 4h Spacing",
    sandbox_preset_conflict: "Q8H Fasting Conflict -> MUS Proof",
    sandbox_card_clean_badge: "✓ 30/30 Feasible",
    sandbox_card_clean_title: "Metformin BD + Atorvastatin OD in Riyadh",
    sandbox_card_clean_tension:
      "Fits all 30 nights as Iftar-to-Fajr shrinks — zero prescription changes needed.",
    sandbox_card_spacing_badge: "⚡ 4h Gap Solved",
    sandbox_card_spacing_title: "Levothyroxine + Calceos in Riyadh",
    sandbox_card_spacing_tension:
      "Avoids calcium chelation with ≥4h separation and an empty-stomach pre-Suhoor cushion.",
    sandbox_card_conflict_badge: "✗ MUS Proof Triggered",
    sandbox_card_conflict_title: "Cefalexin q8h in London",
    sandbox_card_conflict_tension:
      "Three q8h doses require a 16h 00m span inside an 11h 54m night — arithmetic deadlock proven.",
    sandbox_cta_inspect: "Inspect live solve",
    sandbox_cta_active: "Active scenario",
    hero_eyebrow: "Kanz AI Hackathon · 7th Place Globally / 4,500+ · Built by Saqer Al-Dathan",
    hero_title:
      "Safe Ramadan medication schedules—proven by constraint math, never guessed by a chatbot.",
    hero_story_1:
      "As Ramadan advances and nights shrink to 10–12 hours, generic LLM timetables silently violate meal cushions, drug separation rules, or minimum dose intervals.",
    hero_story_2:
      "HILAL Rx uses Google OR-Tools CP-SAT to compute either a verified 30-night schedule or a Minimal Unsatisfiable Subset (MUS) arithmetic proof your pharmacist can audit in seconds.",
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
    ref_note: "معلومات مرجعية من نشرة الشركة المصنّعة (SmPC). ليست نصيحة شخصية.",
    view_source: "مصدر eMC SmPC",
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
    medicine_information: "معلومات دوائية رسمية",
    timing_available: "التوقيت متاح",
    information_only: "للمعلومات فقط",
    view_details: "عرض التفاصيل",
    timing_unavailable: "لا تتوفر لدى هلال حتى الآن قاعدة توقيت لهذا المنتج المحدد.",
    document_updated: "آخر تحديث للمستند",
    timeline_24h_title: "دورة القيود على مدار ٢٤ ساعة",
    timeline_24h_sub: "نطاق الدقائق من الإفطار عبر نافذة الأكل والوجبات وقوس الصيام.",
    timeline_fast_arc: "قوس الصيام (السحور -> الإفطار)",
    timeline_eating_window: "نافذة الأكل",
    timeline_iftar_meal: "وجبة الإفطار",
    timeline_suhoor_meal: "وجبة السحور",
    timeline_empty_stomach: "فترة المعدة الفارغة",
    timeline_dose_pins: "مواقع الجرعات المجدولة",
    timeline_iftar: "الإفطار",
    timeline_suhoor: "السحور",
    mus_title: "برهان المجموعة غير القابلة للحل الدنيا (MUS)",
    mus_sub: "كل عقدة قيد أدناه أساسية حسابياً في هذا التعارض.",
    mus_blocking_constraints: "مجموعات القيود المانعة",
    mus_arithmetic_proof: "برهان المتباينة الحسابية",
    mus_bound_window: "حد نافذة الأكل",
    mus_bound_interval: "حد الفاصل الزمني للجرعات",
    mus_bound_food: "هامش الوجبة / الطعام",
    mus_bound_spacing: "حد التباعد الدوائي",
    mus_no_auto_relax: "لا يُسقط المحلل أي قيد سريري تلقائياً؛ تلزم مراجعة الصيدلي.",
    mus_deadlock_title: "التعارض الحسابي بلغة واضحة",
    mus_deadlock_sub:
      "لماذا لا يمكن لأي إعادة ترتيب للوقت الجمع بين ساعات الصيام والتباعد الدوائي الآمن.",
    mus_available_label: "نافذة الأكل المتاحة (المغرب ← الفجر)",
    mus_required_label: "المدى الزمني الأدنى المطلوب للجرعات",
    mus_shortfall_note: "نقص بمقدار {diff} — لا تتسع النافذة للجرعات دون كسر التباعد الآمن.",
    mus_node_window_title: "قاعدة نافذة الإفطار",
    mus_node_window_desc: "تُؤخذ الجرعات الفموية بين المغرب والفجر فقط",
    mus_node_min_interval_title: "الحد الأدنى للفاصل بين الجرعات",
    mus_node_min_interval_desc: "حد الأمان يتطلب {hours} على الأقل بين كل جرعتين متتاليتين",
    mus_node_min_interval_desc_generic: "حد الأمان يتطلب فاصلاً زمنياً أدنى بين الجرعات المتتالية",
    mus_node_max_interval_title: "الحد الأقصى للفاصل بين الجرعات",
    mus_node_max_interval_desc: "السقف السريري يقيّد طول فجوة الصيام الليلية بين الجرعات",
    mus_node_food_title: "هامش الوجبة والمعدة الفارغة",
    mus_node_food_desc: "يتطلب الامتصاص فاصلاً زمنياً أو تزامناً مع وجبتي الإفطار والسحور",
    mus_node_spacing_title: "قاعدة التباعد بين الأدوية",
    mus_node_spacing_desc: "ساعات فصل إلزامية بين الأدوية المتداخلة امتصاصياً",
    mus_unsat_title: "ثابت الاستحالة حسابياً (CP-SAT MUS)",
    mus_unsat_desc: "يلزم مراجعة الصيدلي أو الطبيب الواصف",
    sensitivity_title: "تحليل الحساسية متعدد خطوط العرض (٣٠ يوماً)",
    sensitivity_sub: "قارن تقلص نافذة الصيام وانتقالات الطور عبر ست مناطق جغرافية.",
    sensitivity_run: "تشغيل مصفوفة الحساسية",
    sensitivity_running: "جارٍ حل ٦ مدن × ٣٠ يوماً…",
    sensitivity_preset: "السيناريو",
    sensitivity_city: "المدينة (العرض)",
    sensitivity_phase: "الطور",
    sensitivity_feasible_days: "الأيام المتاحة",
    sensitivity_first_failure: "أول تعارض",
    sensitivity_window_range: "مدى النافذة",
    sensitivity_min_slack: "أقل هامش",
    sensitivity_heatmap: "شريط الطور لـ ٣٠ يوماً",
    sensitivity_current_regimen: "الوصفة الحالية",
    sensitivity_takeaway_all:
      "تبقى جميع خطوط العرض الستة متوافقة طوال {days} ليلة — وتضيق النافذة في أقصى الشمال إلى {tightest}.",
    sensitivity_takeaway_mixed:
      "انتقال طور جغرافي: {feasibleCount}/٦ مدن تغطي {days} ليلة كاملة بينما يتعذّر الصيام في {failingCities} مع ضيق الليل.",
    sensitivity_takeaway_none:
      "غير قابل للجدولة حسابياً عبر جميع خطوط العرض الستة ({days} ليلة) — تلزم مراجعة التكرار أو الصيغة الدوائية.",
    sandbox_title: "سيناريوهات سريرية تفاعلية",
    sandbox_sub:
      "اختر نظاماً علاجياً حقيقياً لمعاينة جدول CP-SAT ودورة ٢٤ ساعة والبرهان الحسابي فوراً.",
    sandbox_preset_clean: "توافق ثنائي يومياً",
    sandbox_preset_spacing: "ليفوثيروكسين + كالسيوم (٤ ساعات)",
    sandbox_preset_conflict: "تعارض كل ٨ ساعات -> برهان MUS",
    sandbox_card_clean_badge: "✓ ٣٠/٣٠ متوافق",
    sandbox_card_clean_title: "ميتفورمين مرتين + أتورفاستاتين في الرياض",
    sandbox_card_clean_tension: "يتسع لجميع الليالي الـ ٣٠ رغم تقلص الليل دون أي تغيير في الوصفة.",
    sandbox_card_spacing_badge: "⚡ حُلّ فاصل ٤ ساعات",
    sandbox_card_spacing_title: "ليفوثيروكسين + كالسيوس في الرياض",
    sandbox_card_spacing_tension: "يمنع تداخل الكالسيوم بفصل ٤ ساعات وهامش معدة فارغة قبل السحور.",
    sandbox_card_conflict_badge: "✗ إثبات تعارض MUS",
    sandbox_card_conflict_title: "سيفاليكسين كل ٨ ساعات في لندن",
    sandbox_card_conflict_tension:
      "٣ جرعات كل ٨ ساعات تتطلب ١٦ ساعة داخل ليل طوله ١١س ٥٤د — استحالة حسابية مُثبتة.",
    sandbox_cta_inspect: "معاينة الحل المباشر",
    sandbox_cta_active: "السيناريو النشط",
    hero_eyebrow:
      "هاكاثون كنز للذكاء الاصطناعي · المركز السابع عالمياً من +٤,٥٠٠ · تطوير صقر الدثان",
    hero_title: "جداول دوائية آمنة في رمضان — مُثبتة برياضيات القيود، لا بتخمينات روبوتات الدردشة.",
    hero_story_1:
      "مع تقلص ساعات الليل إلى ١٠–١٢ ساعة، تخفق التخمينات اللغوية العامة في احترام هوامش الوجبات والتباعد الدوائي والحد الأدنى بين الجرعات.",
    hero_story_2:
      "يستخدم هلال Rx محرك Google OR-Tools CP-SAT لإنتاج جدول موثّق لـ ٣٠ ليلة أو برهان استحالة حسابي (MUS) يراجعه الصيدلي في ثوانٍ.",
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
