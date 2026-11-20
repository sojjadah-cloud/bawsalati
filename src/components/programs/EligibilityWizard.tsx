"use client";

// «اعرف تخصصك»
// الصفّ أولاً، ثم المواد، ثم النتيجة. طالب الحادي عشر والثاني عشر يدخل
// درجاته أيضاً فيُحتسب معدّله التنافسي لكل برنامج كما ينصّ الدليل.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Loader2, TriangleAlert } from "lucide-react";
import { api, messageOf } from "@/lib/client";
import { GENDERS, GRADES, SUBJECTS, SUBJECT_GROUPS, SUBJECT_PLAN } from "@/lib/constants";
import {
  OPEN_TO_ALL,
  SUPPORT_CATEGORIES,
  type Support,
  type SupportKey,
} from "@/features/programs/audience";
import { StepBack } from "@/components/ui/StepBack";
import { Alert, EmptyState } from "@/components/ui/primitives";

type Subject = (typeof SUBJECTS)[number];

interface SubjectRule {
  min: number;
  anyOf: Subject[];
  count: number;
  /** نسبةٌ خاصّة ببديلٍ بعينه حين يفرّق الدليل بين البدائل */
  mins?: Partial<Record<Subject, number>>;
}

interface ProgramMatch {
  id: string;
  code: string;
  name: string;
  field: string;
  programType: string;
  institution: string;
  country: string;
  guidePage: number | null;
  /** فئة الاستحقاق: تظهر شارةً على البرامج غير المفتوحة للجميع */
  eligibility: string;
  minOverall: number | null;
  competitive: number | null;
  unmetRules: SubjectRule[];
  overallMet: boolean;
  missingSubjects: Subject[];
  eligible: boolean;
}

interface MatchResult {
  eligible: ProgramMatch[];
  nearMisses: ProgramMatch[];
  needsSubjects: ProgramMatch[];
  fields: { field: string; count: number }[];
  overall: number | null;
  unchecked: number;
  /** برامج أُخفيت لأنها مقصورة على الجنس الآخر أو على فئة لم تخترها */
  filteredOut: number;
}

/** الصفّان الحادي عشر والثاني عشر يدخلان الدرجات، وما دونهما المواد فقط. */
const GRADES_WITH_MARKS = ["11", "12"];

const CORE = SUBJECT_GROUPS.core as readonly Subject[];
const MATHS = SUBJECT_GROUPS.math as readonly Subject[];
const SCIENCES = SUBJECT_GROUPS.science as readonly Subject[];
const ELECTIVES = [...SUBJECT_GROUPS.science, ...SUBJECT_GROUPS.elective] as readonly Subject[];

/**
 * ما يُحفظ بين الزيارات.
 *
 * الطالب يدخل درجاته، يرى التخصصات، يفتح برنامجاً ليقرأ شروطه، ثم
 * يرجع — فكان يجد النموذج فارغاً ويعيد كل شيء من أوّله. تُحفظ مدخلاته
 * في تخزين الجلسة (لا الدائم): تبقى ما دام التبويب مفتوحاً وتزول
 * بإغلاقه، فلا تبقى درجات طالبٍ على جهازٍ مشترك.
 *
 * المدخلات وحدها تُحفظ لا النتائج: النتائج تُحسب من جديد عند العودة،
 * فلا تُعرض قائمةٌ قديمة إن تغيّرت بيانات الدليل.
 */
const SAVED_KEY = "bawsalati:eligibility";

interface SavedState {
  step: 1 | 2 | 3;
  grade: string;
  gender: string;
  support: Support;
  noSupport: boolean;
  math: Subject | "";
  electives: Subject[];
  marks: Partial<Record<Subject, string>>;
}

function readSaved(): SavedState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SAVED_KEY);
    return raw ? (JSON.parse(raw) as SavedState) : null;
  } catch {
    // تخزين محجوب أو ممتلئ — المعالج يعمل بلا حفظ
    return null;
  }
}

export function EligibilityWizard() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [grade, setGrade] = useState("");
  /** الجنس يُخفي البرامج المقصورة على الجنس الآخر */
  const [gender, setGender] = useState("");
  /** الفئات الخاصة: تُضاف برامجها لمن قال إنه منها */
  const [support, setSupport] = useState<Support>({});
  /** «لا تنطبق عليّ أي فئة» — جوابٌ صريح، فلا يُمضى على سؤالٍ بلا إجابة */
  const [noSupport, setNoSupport] = useState(false);
  const [math, setMath] = useState<Subject | "">("");
  const [electives, setElectives] = useState<Subject[]>([]);
  const [marks, setMarks] = useState<Partial<Record<Subject, string>>>({});
  /** يُرفع عند محاولة المتابعة بدرجات ناقصة، فتُوسم الخانات الفارغة بوضوح */
  const [showMarkErrors, setShowMarkErrors] = useState(false);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * الاستعادة تجري مرةً واحدة بعد التركيب، ولا يُعاد البحث إلا إن كان
   * الطالب في النتائج.
   *
   * ولا تُقرأ الحالة المحفوظة أثناء الرسم: الخادم لا يرى تخزين المتصفّح،
   * فيرسم نموذجاً فارغاً ويرسم العميل المستعاد فيختلفان (hydration).
   * فالقراءة بعد التركيب، وضبط الحالة فيه مقصودٌ لا سهو.
   */
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const saved = readSaved();
    if (!saved || !saved.grade) return;
    /* eslint-disable react-hooks/set-state-in-effect -- استعادةٌ بعد التركيب، وقد شُرح سببها أعلاه */
    setGrade(saved.grade);
    setGender(saved.gender);
    setSupport(saved.support ?? {});
    setNoSupport(!!saved.noSupport);
    setMath(saved.math ?? "");
    setElectives(saved.electives ?? []);
    setMarks(saved.marks ?? {});
    // الخطوة الثالثة نتيجةٌ لا مدخلات، فتُعاد من الخادم لا من التخزين
    setStep(saved.step === 3 ? 2 : saved.step);
    if (saved.step === 3) setPendingSearch(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  /** طُلبت النتائج بعد استعادة المدخلات، فتُحسب حين تستقرّ الحالة. */
  const [pendingSearch, setPendingSearch] = useState(false);
  useEffect(() => {
    if (!pendingSearch) return;
    setPendingSearch(false);
    void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSearch]);

  /** يُحفظ ما يدخله الطالب أولاً بأول، فلا يضيع بمغادرة الصفحة. */
  useEffect(() => {
    if (!restored.current) return;
    try {
      if (!grade) {
        window.sessionStorage.removeItem(SAVED_KEY);
        return;
      }
      const state: SavedState = { step, grade, gender, support, noSupport, math, electives, marks };
      window.sessionStorage.setItem(SAVED_KEY, JSON.stringify(state));
    } catch {
      // التخزين ليس شرطاً لعمل المعالج
    }
  }, [step, grade, gender, support, noSupport, math, electives, marks]);

  const needsMarks = GRADES_WITH_MARKS.includes(grade);

  // الخطة الرسمية: الإلزامية للجميع، ومادة رياضيات، وثلاث اختيارية
  const chosen: Subject[] = [...CORE, ...(math ? [math] : []), ...electives];

  function pickMath(subject: Subject) {
    setMath((current) => {
      if (current && current !== subject) clearMark(current);
      return current === subject ? "" : subject;
    });
    if (math === subject) clearMark(subject);
  }

  function toggleElective(subject: Subject) {
    setElectives((list) => {
      if (list.includes(subject)) {
        clearMark(subject);
        return list.filter((s) => s !== subject);
      }
      if (list.length >= SUBJECT_PLAN.electiveCount) return list;
      return [...list, subject];
    });
  }

  function clearMark(subject: Subject) {
    setMarks((m) => {
      const next = { ...m };
      delete next[subject];
      return next;
    });
  }

  const scienceCount = electives.filter((s) => SCIENCES.includes(s)).length;
  const planComplete =
    math !== "" &&
    electives.length === SUBJECT_PLAN.electiveCount &&
    scienceCount >= SUBJECT_PLAN.minScience;

  const markMissing = (s: Subject) => {
    const value = marks[s];
    if (value === undefined || value.trim() === "") return true;
    const n = Number(value);
    return !Number.isFinite(n) || n < 0 || n > 100;
  };
  const missingMarks = needsMarks ? chosen.filter(markMissing) : [];
  const marksComplete = missingMarks.length === 0;

  const ready = planComplete && (!needsMarks || marksComplete);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      const audience = { gender: gender || undefined, support };
      const body = needsMarks
        ? {
            grade,
            ...audience,
            marks: chosen.map((s) => ({ subject: s, mark: Number(marks[s]) })),
          }
        : { grade, ...audience, subjects: chosen };
      const data = await api.post<MatchResult>("/api/eligibility", body);
      setResult(data);
      setStep(3);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }

  function restart() {
    setStep(1);
    setGrade("");
    setGender("");
    setSupport({});
    setNoSupport(false);
    setMath("");
    setElectives([]);
    setMarks({});
    setResult(null);
    setError(null);
  }

  const STEP_LABELS = ["", "بياناتك", needsMarks ? "المواد والدرجات" : "المواد"];
  const pickedSupport = SUPPORT_CATEGORIES.some((c) => support[c.key]);
  const answeredSupport = noSupport || pickedSupport;
  const canStart = grade !== "" && gender !== "" && answeredSupport;

  function toggleSupport(key: SupportKey) {
    setNoSupport(false);
    setSupport((s) => ({ ...s, [key]: !s[key] }));
  }

  /** الفئات يستثني بعضها بعضاً: من قال «لا تنطبق عليّ» لا فئة له. */
  function pickNoSupport() {
    setSupport({});
    setNoSupport(true);
  }

  return (
    <div className="space-y-6">
      <StepBack
        label={STEP_LABELS[step - 1] ?? ""}
        // لا يُعطَّل أثناء الحساب: كان يتحوّل حينها إلى «رجوع إلى الرئيسية»
        // فيخرج الطالب من المعالج ويفقد ما أدخله وهو يظنّه رجوعاً خطوة.
        onBack={step > 1 ? () => setStep(step === 3 ? 2 : 1) : undefined}
        exit={{ href: "/", label: "الرئيسية" }}
      />

      <ol className="flex flex-wrap items-center justify-center gap-2 text-sm">
        {[
          { n: 1, label: "بياناتك" },
          { n: 2, label: needsMarks ? "المواد والدرجات" : "المواد" },
          { n: 3, label: "التخصصات المتاحة" },
        ].map((s) => (
          <li
            key={s.n}
            aria-current={step === s.n ? "step" : undefined}
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 font-bold ${
              step === s.n ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-600"
            }`}
          >
            <span className="tabular-nums">{s.n}</span>
            {s.label}
          </li>
        ))}
      </ol>

      {error ? (
        <Alert tone="danger" title="تعذّر إظهار النتيجة">
          {error}
        </Alert>
      ) : null}

      {step === 1 ? (
        <section className="space-y-4">
          <div className="card card-pad">
            <h2 className="text-base font-bold text-slate-900">في أي صف أنت؟</h2>
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              طالب الحادي عشر والثاني عشر يدخل درجاته أيضاً، فيُحتسب معدّله التنافسي.
            </p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {GRADES.map((g) => (
                <li key={g.value}>
                  <Chip
                    label={g.label}
                    active={grade === g.value}
                    onClick={() => setGrade(g.value)}
                  />
                </li>
              ))}
            </ul>
          </div>

          <div className="card card-pad">
            <h2 className="text-base font-bold text-slate-900">ذكر أم أنثى؟</h2>
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              بعض برامج الدليل مقصورة على أحد الجنسين، فلا تُعرض عليك برامج لا تستطيع
              التقدّم لها.
            </p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {GENDERS.map((g) => (
                <li key={g.value}>
                  <Chip
                    label={g.label}
                    active={gender === g.value}
                    onClick={() => setGender(g.value)}
                  />
                </li>
              ))}
            </ul>
          </div>

          <div className="card card-pad">
            <h2 className="text-base font-bold text-slate-900">هل تنطبق عليك إحدى هذه الفئات؟</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-muted)]">
              للدليل برامج ومقاعد مخصّصة لهذه الفئات. اختر ما ينطبق عليك لتُضاف إلى نتيجتك،
              أو اختر «لا تنطبق عليّ أي فئة». لا تُخزَّن هذه الإجابة ولا تُرسل لأحد.
            </p>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {SUPPORT_CATEGORIES.map((c) => {
                const picked = support[c.key] === true;
                return (
                  <li
                    key={c.key}
                    className={`rounded-[var(--radius-md)] border p-2 ${
                      picked ? "border-brand-300 bg-brand-50/60" : "border-[var(--color-line)]"
                    }`}
                  >
                    <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={picked}
                        onChange={() => toggleSupport(c.key)}
                        className="mt-1 h-5 w-5 accent-[var(--color-brand-700)]"
                      />
                      <span>
                        {c.label}
                        <span className="mt-0.5 block text-xs font-normal text-[var(--color-muted)]">
                          {c.hint}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}

              <li
                className={`rounded-[var(--radius-md)] border p-2 ${
                  noSupport ? "border-brand-300 bg-brand-50/60" : "border-[var(--color-line)]"
                }`}
              >
                <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={noSupport}
                    onChange={() => (noSupport ? setNoSupport(false) : pickNoSupport())}
                    className="mt-1 h-5 w-5 accent-[var(--color-brand-700)]"
                  />
                  <span>
                    لا تنطبق عليّ أي فئة
                    <span className="mt-0.5 block text-xs font-normal text-[var(--color-muted)]">
                      تُعرض عليك البرامج المفتوحة لجميع الطلبة
                    </span>
                  </span>
                </label>
              </li>
            </ul>
          </div>

          <div className="card card-pad flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setStep(2)}
              disabled={!canStart}
              className="btn-primary"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              التالي — موادي
            </button>
            {!canStart ? (
              <span className="text-xs text-[var(--color-muted)]">
                {!grade
                  ? "اختر صفّك"
                  : !gender
                    ? "اختر ذكر أو أنثى"
                    : "أجب عن سؤال الفئات — ولو بـ«لا تنطبق عليّ أي فئة»"}
              </span>
            ) : null}
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="space-y-4">
          <div className="card card-pad">
            <h2 className="text-base font-bold text-slate-900">موادك في الخطة الدراسية</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-muted)]">
              الخطة الرسمية: أربع مواد إلزامية للجميع، ومادة رياضيات واحدة، وثلاث مواد
              اختيارية على أن تكون واحدة منها على الأقل مادة علمية.
              {needsMarks ? " وأدخل درجتك في كل مادة من 100." : ""}
            </p>
          </div>

          <SubjectGroup
            title="المواد الإلزامية"
            hint="تُدرَس للجميع"
            subjects={CORE}
            isPicked={() => true}
            locked
            needsMarks={needsMarks}
            marks={marks}
            setMark={(s, v) => setMarks((m) => ({ ...m, [s]: v }))}
            missingMarks={showMarkErrors ? missingMarks : []}
          />

          <SubjectGroup
            title="الرياضيات"
            hint={math ? "اخترت مادة" : "اختر واحدة"}
            subjects={MATHS}
            isPicked={(s) => math === s}
            onToggle={pickMath}
            needsMarks={needsMarks}
            marks={marks}
            setMark={(s, v) => setMarks((m) => ({ ...m, [s]: v }))}
            missingMarks={showMarkErrors ? missingMarks : []}
          />

          <SubjectGroup
            title="المواد الاختيارية"
            hint={`اخترت ${electives.length} من ${SUBJECT_PLAN.electiveCount}`}
            subjects={ELECTIVES}
            isPicked={(s) => electives.includes(s)}
            onToggle={toggleElective}
            disabledWhen={(s) =>
              !electives.includes(s) && electives.length >= SUBJECT_PLAN.electiveCount
            }
            scienceSet={SCIENCES}
            needsMarks={needsMarks}
            marks={marks}
            setMark={(s, v) => setMarks((m) => ({ ...m, [s]: v }))}
            missingMarks={showMarkErrors ? missingMarks : []}
          />

          {electives.length > 0 && scienceCount < SUBJECT_PLAN.minScience ? (
            <Alert tone="warning" title="ينقصك مادة علمية">
              يجب أن تكون واحدة من الثلاث على الأقل مادة علمية: الفيزياء أو الكيمياء أو
              الأحياء أو العلوم البيئية.
            </Alert>
          ) : null}

          {showMarkErrors && missingMarks.length > 0 ? (
            <Alert tone="danger" title="أدخل درجاتك أولاً">
              اكتب درجتك من 100 في {missingMarks.length === 1 ? "المادة" : "المواد"}:{" "}
              {missingMarks.join("، ")}.
            </Alert>
          ) : null}

          <div className="card card-pad flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setStep(1)} className="btn-outline">
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
              السابق
            </button>
            <button
              type="button"
              onClick={() => {
                if (needsMarks && !marksComplete) {
                  setShowMarkErrors(true);
                  document
                    .querySelector<HTMLInputElement>("[data-mark-missing='true']")
                    ?.focus();
                  return;
                }
                void submit();
              }}
              disabled={!planComplete || loading}
              className="btn-primary"
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              )}
              أظهر التخصصات المتاحة
            </button>
            {!ready ? (
              <span className="text-xs text-[var(--color-muted)]">
                {!math
                  ? "اختر مادة الرياضيات"
                  : electives.length < SUBJECT_PLAN.electiveCount
                    ? `اختر ${SUBJECT_PLAN.electiveCount - electives.length} مادة اختيارية`
                    : scienceCount < SUBJECT_PLAN.minScience
                      ? "اختر مادة علمية واحدة على الأقل"
                      : "أكمل درجات موادك"}
              </span>
            ) : null}
          </div>
        </section>
      ) : null}

      {step === 3 && result ? (
        <Results
          result={result}
          needsMarks={needsMarks}
          onRestart={restart}
          onBack={() => setStep(2)}
        />
      ) : null}
    </div>
  );
}

/** خيار واحد من مجموعة: الصف أو الجنس. */
function Chip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex min-h-12 cursor-pointer items-center rounded-[var(--radius-md)] border px-4 text-sm font-bold transition-colors ${
        active
          ? "border-brand-700 bg-brand-700 text-white"
          : "border-[var(--color-line)] bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50"
      }`}
    >
      {label}
    </button>
  );
}

/** مجموعة مواد من الخطة: إلزامية مقفلة، أو خيار واحد، أو اختيار محدود. */
function SubjectGroup({
  title,
  hint,
  subjects,
  isPicked,
  onToggle,
  disabledWhen,
  locked = false,
  scienceSet,
  needsMarks,
  marks,
  missingMarks = [],
  setMark,
}: {
  title: string;
  hint: string;
  subjects: readonly Subject[];
  isPicked: (subject: Subject) => boolean;
  onToggle?: (subject: Subject) => void;
  disabledWhen?: (subject: Subject) => boolean;
  locked?: boolean;
  scienceSet?: readonly Subject[];
  needsMarks: boolean;
  marks: Partial<Record<Subject, string>>;
  /** المواد التي لم تُكتب درجتها بعد محاولة المتابعة، تُوسم بالأحمر */
  missingMarks?: Subject[];
  setMark: (subject: Subject, value: string) => void;
}) {
  return (
    <section className="card card-pad">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        <span className="text-xs text-[var(--color-muted)]">{hint}</span>
      </div>

      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {subjects.map((subject) => {
          const picked = isPicked(subject);
          const disabled = !locked && (disabledWhen?.(subject) ?? false);
          const isScience = scienceSet?.includes(subject) ?? false;
          const missing = picked && missingMarks.includes(subject);

          return (
            <li
              key={subject}
              className={`flex items-center gap-3 rounded-[var(--radius-md)] border p-2 ${
                picked ? "border-brand-300 bg-brand-50/60" : "border-[var(--color-line)]"
              } ${disabled ? "opacity-50" : ""}`}
            >
              <label
                className={`flex min-h-11 flex-1 items-center gap-2 text-sm font-bold text-slate-700 ${
                  locked || disabled ? "cursor-default" : "cursor-pointer"
                }`}
              >
                <input
                  type="checkbox"
                  checked={picked}
                  disabled={locked || disabled}
                  onChange={() => onToggle?.(subject)}
                  className="h-5 w-5 accent-[var(--color-brand-700)]"
                />
                <span>{subject}</span>
                {isScience ? (
                  <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-500">
                    علمية
                  </span>
                ) : null}
              </label>

              {needsMarks && picked ? (
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="text-xs font-bold text-[var(--color-muted)]">الدرجة</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    inputMode="numeric"
                    placeholder="—"
                    value={marks[subject] ?? ""}
                    onChange={(e) => setMark(subject, e.target.value)}
                    aria-label={`درجتك في ${subject} من 100`}
                    aria-invalid={missing ? true : undefined}
                    data-mark-missing={missing ? "true" : undefined}
                    className={`input h-12 w-24 text-center text-base font-bold tabular-nums ${
                      missing
                        ? "border-2 border-danger-600 bg-danger-50 text-danger-700"
                        : "border-2 border-brand-300 bg-white"
                    }`}
                  />
                  <span className="text-sm font-bold text-[var(--color-muted)]">٪</span>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function MatchCard({ match, showCompetitive }: { match: ProgramMatch; showCompetitive: boolean }) {
  const place = [match.institution, match.country].filter(Boolean).join(" — ");
  return (
    <li className="card card-pad relative flex flex-col transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-[var(--radius-sm)] bg-brand-700 px-2 py-0.5 font-mono text-sm font-bold text-white">
          {match.code}
        </span>
        {showCompetitive && match.competitive !== null ? (
          <span className="badge-success tabular-nums">
            معدّلك التنافسي {match.competitive}٪
          </span>
        ) : null}
        {match.eligibility && match.eligibility !== OPEN_TO_ALL ? (
          <span className="badge-info">{match.eligibility}</span>
        ) : null}
      </div>

      <h3 className="mt-3 text-base leading-relaxed font-bold text-slate-900">
        {/* from=eligibility ليعرف البرنامج أنّ الرجوع إلى النتائج لا إلى الدليل */}
        <Link
          href={`/programs/${encodeURIComponent(match.code)}?from=eligibility`}
          className="after:absolute after:inset-0"
        >
          {match.name}
        </Link>
      </h3>

      <p className="mt-2 text-sm text-[var(--color-muted)]">{match.field}</p>
      {place ? <p className="mt-1 text-sm text-[var(--color-muted)]">{place}</p> : null}

      {!match.eligible ? (
        <p className="mt-3 text-xs leading-relaxed text-warning-700">
          ينقصك:{" "}
          {[
            match.missingSubjects.length > 0
              ? `دراسة ${match.missingSubjects.join(" أو ")}`
              : null,
            !match.overallMet && match.minOverall !== null
              ? `معدل عام ${match.minOverall}٪`
              : null,
            // نسبةٌ في مادة لا يدرسها الطالب مذكورةٌ في «دراسة …» قبلها، فلا تُكرَّر
            ...match.unmetRules
              .filter((r) => !r.anyOf.every((s) => match.missingSubjects.includes(s)))
              // شرط بلا نسبة في الدليل: دراسة المادة فقط
              .map((r) => {
                if (r.min === 0) return `دراسة ${r.anyOf.join(" أو ")}`;
                // نسبةٌ لكل بديل حين فرّق الدليل: «85٪ في المتقدمة أو 90٪ في الأساسية»
                if (r.mins && r.anyOf.some((s) => r.mins?.[s] !== undefined)) {
                  return r.anyOf.map((s) => `${r.mins?.[s] ?? r.min}٪ في ${s}`).join(" أو ");
                }
                return `${r.min}٪ في ${r.anyOf.join(" أو ")}`;
              }),
          ]
            .filter(Boolean)
            .join("، ")}
        </p>
      ) : null}
    </li>
  );
}

function Results({
  result,
  needsMarks,
  onRestart,
  onBack,
}: {
  result: MatchResult;
  needsMarks: boolean;
  onRestart: () => void;
  /** رجوعٌ خطوةً إلى المواد والدرجات، بلا فقدان ما أُدخل */
  onBack: () => void;
}) {
  /** مجال واحد مختار: تُعرض برامجه وحدها بدل تصفّح القائمة كلها. */
  const [field, setField] = useState<string>("");
  const eligible = field ? result.eligible.filter((m) => m.field === field) : result.eligible;

  return (
    <div className="space-y-6">
      {needsMarks && result.overall !== null ? (
        <div className="card card-pad text-center">
          <p className="text-sm text-[var(--color-muted)]">متوسّط درجاتك في المواد التي أدخلتها</p>
          <p className="mt-1 text-3xl font-extrabold tabular-nums text-brand-800">
            {result.overall}٪
          </p>
          <p className="mt-2 text-xs leading-relaxed text-[var(--color-muted)]">
            المعدل التنافسي يختلف من برنامج لآخر لأنه يجمع متوسّط كل موادك (0.4) مع متوسّط
            مواد البرنامج نفسه (0.6)، كما في صفحة 11 من الدليل.
          </p>
        </div>
      ) : null}

      {result.fields.length > 0 ? (
        <section className="card card-pad">
          <h2 className="text-base font-bold text-slate-900">المجالات المتاحة لك</h2>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            اضغط مجالاً لترى برامجه وحدها.
          </p>
          <ul className="mt-4 flex flex-wrap gap-2">
            <li>
              <button
                type="button"
                onClick={() => setField("")}
                aria-pressed={field === ""}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border px-3 text-sm font-bold transition-colors ${
                  field === ""
                    ? "border-brand-700 bg-brand-700 text-white"
                    : "border-[var(--color-line)] bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50"
                }`}
              >
                كل المجالات
                <span
                  className={`rounded-full px-1.5 text-xs tabular-nums ${
                    field === "" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {result.eligible.length}
                </span>
              </button>
            </li>
            {result.fields.map((f) => {
              const active = field === f.field;
              return (
                <li key={f.field}>
                  <button
                    type="button"
                    onClick={() => setField(active ? "" : f.field)}
                    aria-pressed={active}
                    className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border px-3 text-sm font-bold transition-colors ${
                      active
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-[var(--color-line)] bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50"
                    }`}
                  >
                    <Check
                      className={`h-4 w-4 ${active ? "text-white" : "text-brand-700"}`}
                      aria-hidden="true"
                    />
                    {f.field}
                    <span
                      className={`rounded-full px-1.5 text-xs tabular-nums ${
                        active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {f.count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className="text-center text-xl font-bold text-slate-900">
          {result.eligible.length === 0
            ? "لا يوجد برنامج تنطبق عليه شروطك"
            : field
              ? `${eligible.length} برنامجاً في ${field}`
              : `${result.eligible.length} برنامجاً تنطبق عليك شروطه`}
        </h2>
        {needsMarks && result.eligible.length > 0 ? (
          <p className="mt-2 text-center text-sm text-[var(--color-muted)]">
            مرتّبة بمعدّلك التنافسي في كل برنامج، من الأعلى إلى الأقل.
          </p>
        ) : null}

        {result.eligible.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={<TriangleAlert className="h-6 w-6" />}
              title="لم نجد برنامجاً مطابقاً"
              description="راجع موادك ودرجاتك، أو تصفّح الدليل كاملاً، وناقش خياراتك مع أخصائي التوجيه المهني."
              action={
                <Link href="/guide" className="btn-primary">
                  تصفّح الدليل
                </Link>
              }
            />
          </div>
        ) : (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {eligible.slice(0, 60).map((m) => (
              <MatchCard key={m.id} match={m} showCompetitive={needsMarks} />
            ))}
          </ul>
        )}
      </section>

      {result.nearMisses.length > 0 ? (
        <section>
          <h2 className="text-center text-lg font-bold text-slate-900">قريب منك</h2>
          <p className="mt-2 text-center text-sm text-[var(--color-muted)]">
            تدرس مواد هذه البرامج، لكن درجة أو أكثر دون الحدّ المطلوب.
          </p>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.nearMisses.map((m) => (
              <MatchCard key={m.id} match={m} showCompetitive={needsMarks} />
            ))}
          </ul>
        </section>
      ) : null}

      {result.needsSubjects.length > 0 ? (
        <section>
          <h2 className="text-center text-lg font-bold text-slate-900">تحتاج مواد أخرى</h2>
          <p className="mt-2 text-center text-sm text-[var(--color-muted)]">
            برامج تشترط مواد ليست ضمن خطتك. إن كنت في الحادي عشر فما زال بإمكانك تعديل
            اختيارك، وناقش ذلك مع أخصائي التوجيه المهني.
          </p>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.needsSubjects.map((m) => (
              <MatchCard key={m.id} match={m} showCompetitive={false} />
            ))}
          </ul>
        </section>
      ) : null}

      <div className="card card-pad bg-slate-50">
        <p className="text-sm leading-relaxed text-[var(--color-muted)]">
          هذه قراءة آلية لشروط الدليل تساعدك على تضييق خياراتك، وليست قراراً بالقبول. القبول
          يحدّده مركز القبول الموحد بحسب المقاعد وترتيب المتقدّمين.
          {result.unchecked > 0
            ? ` و${result.unchecked} برنامجاً لم تُقرأ شروطه آلياً، فراجعها في الدليل بنفسك.`
            : null}
          {result.filteredOut > 0
            ? ` وأُخفي ${result.filteredOut} برنامجاً مقصوراً على الجنس الآخر أو على فئة لم تخترها.`
            : null}
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          {/* الرجوع أولاً: صفحة النتائج طويلة، ومن أراد تعديل مادة أو درجة
              لا ينبغي أن يكون خياره الوحيد في آخرها «ابدأ من جديد». */}
          <button type="button" onClick={onBack} className="btn-outline">
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
            السابق — تعديل {needsMarks ? "المواد والدرجات" : "المواد"}
          </button>
          <button type="button" onClick={onRestart} className="btn-ghost">
            ابدأ من جديد
          </button>
          <Link href="/booking" className="btn-primary">
            ناقش خياراتك مع أخصائي
          </Link>
        </div>
      </div>
    </div>
  );
}
