import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarCheck, ChevronLeft, FileText, Layers, MapPin, Tag } from "lucide-react";
import { getProgramByCode, relatedPrograms } from "@/features/programs/service";
import { HeroBreadcrumb, PageHero } from "@/components/public/PageHero";
import { ProgramCard, placeOfStudy } from "@/components/programs/ProgramCard";
import { GUIDE_FIELD_PAGES } from "@/lib/constants";
import { Breadcrumbs, ProgramStructuredData } from "@/components/seo/StructuredData";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const program = await getProgramByCode(decodeURIComponent(code));
  if (!program) return { title: "البرنامج غير موجود", robots: { index: false } };

  const where = program.institution ? ` في ${program.institution}` : "";
  // وصفٌ يحمل ما يبحث عنه الطالب فعلاً: شروط القبول واسم المؤسسة والمجال
  const description = `شروط القبول في ${program.name}${where} — ${program.field} · ${
    program.programType
  }. رمز البرنامج ${program.code} في دليل الطالب لعام 2026.`;

  return {
    title: `${program.name} (${program.code}) — شروط القبول`,
    description: description.slice(0, 300),
    alternates: { canonical: `/programs/${encodeURIComponent(program.code)}` },
    openGraph: {
      type: "article",
      title: `${program.name} — شروط القبول`,
      description: description.slice(0, 300),
      url: `/programs/${encodeURIComponent(program.code)}`,
    },
  };
}

/** نصّ الدليل يأتي أسطراً، فيُعرض أسطراً بدل فقرة واحدة ملتصقة. */
function Lines({ text }: { text: string }) {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  return (
    <ul className="space-y-1.5 text-sm leading-relaxed text-slate-700">
      {lines.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-3 border-b border-[var(--color-line)] py-2 last:border-0">
      <dt className="text-[var(--color-muted)]">{label}</dt>
      <dd className="font-semibold text-slate-800">{value}</dd>
    </div>
  );
}

export default async function ProgramPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { code } = await params;
  const { from } = await searchParams;
  const program = await getProgramByCode(decodeURIComponent(code));
  if (!program) notFound();

  /*
   * الرجوع إلى حيث أتى الطالب لا إلى الدليل دائماً.
   *
   * من فتح البرنامج من نتائج «اعرف تخصصك» — بعد أن أدخل صفّه ومواده
   * ودرجاته — كان يُردّ إلى دليل الطالب، فيفقد نتائجه ويعيد كل شيء.
   * والمعالج يحفظ مدخلاته في تخزين الجلسة، فالعودة إليه تُرجعه إلى
   * تخصّصاته كما تركها.
   */
  const cameFromEligibility = from === "eligibility";
  const back = cameFromEligibility
    ? { href: "/eligibility", label: "رجوع إلى التخصصات المتاحة لك" }
    : { href: "/guide", label: "رجوع إلى دليل الطالب" };

  const related = await relatedPrograms(program.code, program.field, program.programType);

  return (
    <>
      <ProgramStructuredData
        name={program.name}
        description={`${program.field} · ${program.programType}${
          program.requirements ? ` — ${program.requirements.replace(/\s+/gu, " ").slice(0, 400)}` : ""
        }`}
        institution={program.institution || undefined}
        path={`/programs/${encodeURIComponent(program.code)}`}
      />
      <Breadcrumbs
        trail={[
          { name: "الرئيسة", path: "/" },
          { name: "دليل الطالب", path: "/guide" },
          { name: program.name, path: `/programs/${encodeURIComponent(program.code)}` },
        ]}
      />
      <PageHero
        back={back}
        title={program.name}
        description={`رمز البرنامج ${program.code}`}
        breadcrumb={
          <HeroBreadcrumb>
            <li>
              <Link href="/guide" className="transition-colors hover:text-white">
                دليل الطالب
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronLeft className="h-4 w-4" />
            </li>
            <li>
              <Link
                href={`/guide?field=${encodeURIComponent(program.field)}`}
                className="transition-colors hover:text-white"
              >
                {program.field}
              </Link>
            </li>
          </HeroBreadcrumb>
        }
      />

      <div className="container-x py-10 sm:py-14">
        {/* البيانات الأساسية نفسها التي رآها الطالب في البطاقة، ليتأكّد أنه فتح ما أراد */}
        <ul className="mb-8 flex flex-wrap items-center justify-center gap-2 text-sm">
          <li className="inline-flex items-center gap-1.5 rounded-full bg-brand-700 px-3 py-1 font-mono font-bold text-white">
            {program.code}
          </li>
          <li className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-700">
            <Layers className="h-4 w-4" aria-hidden="true" />
            {program.field}
          </li>
          <li className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-700">
            <Tag className="h-4 w-4" aria-hidden="true" />
            {program.programType}
          </li>
          {placeOfStudy(program) ? (
            <li className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-700">
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {placeOfStudy(program)}
            </li>
          ) : null}
        </ul>

        <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
          <div className="min-w-0 space-y-6">
            {program.requirements ? (
              <section className="card card-pad">
                <h2 className="text-base font-bold text-slate-900">
                  المواد والدرجات المطلوبة للتقدم
                </h2>
                <p className="mt-2 text-sm text-[var(--color-muted)]">
                  الحد الأدنى كما ورد في الدليل. النسب على درجات دبلوم التعليم العام.
                </p>
                <div className="mt-3">
                  <Lines text={program.requirements} />
                </div>
              </section>
            ) : null}

            {program.tieBreakers ? (
              <section className="card card-pad">
                <h2 className="text-base font-bold text-slate-900">مواد المفاضلة وحسم التعادل</h2>
                <p className="mt-2 text-sm text-[var(--color-muted)]">
                  تُستخدم عند تساوي المعدّل التنافسي بين المتقدّمين.
                </p>
                <div className="mt-3">
                  <Lines text={program.tieBreakers} />
                </div>
              </section>
            ) : null}

            {program.notes ? (
              <section className="card card-pad">
                <h2 className="text-base font-bold text-slate-900">اشتراطات وملاحظات أخرى</h2>
                <div className="mt-3">
                  <Lines text={program.notes} />
                </div>
              </section>
            ) : null}

            <section className="card card-pad bg-slate-50">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <FileText className="h-5 w-5 text-brand-700" aria-hidden="true" />
                تحقّق من المصدر
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-muted)]">
                {program.guidePage
                  ? `هذا البرنامج مذكور في صفحة ${program.guidePage} من دليل الطالب`
                  : "هذا البرنامج مأخوذ من دليل الطالب"}
                {GUIDE_FIELD_PAGES[program.field]
                  ? `، ضمن «${program.field}» في الصفحات ${GUIDE_FIELD_PAGES[program.field].from}–${GUIDE_FIELD_PAGES[program.field].to}`
                  : ""}
                .{" "}
                الشروط والمواعيد تتغيّر سنوياً، فافتح الدليل وتأكّد قبل التقديم.
              </p>
              <a
                href="/api/files/guide"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-outline btn-sm mt-4"
              >
                افتح الدليل الرسمي
              </a>
            </section>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <div className="card card-pad">
              <h2 className="text-sm font-bold text-slate-900">بيانات البرنامج</h2>
              <dl className="mt-3 text-sm">
                <Detail label="رمز البرنامج" value={program.code} />
                <Detail label="المجال الأكاديمي" value={program.field} />
                <Detail label="نوع البرنامج" value={program.programType} />
                <Detail label="فئة الاستحقاق" value={program.eligibility} />
                <Detail label="المؤسسة التعليمية" value={program.institution} />
                <Detail label="بلد الدراسة" value={program.country} />
                <Detail label="لغة الدراسة" value={program.language} />
                <Detail label="المؤهل" value={program.qualification} />
                <Detail
                  label="صفحة الدليل"
                  value={program.guidePage ? String(program.guidePage) : ""}
                />
              </dl>
            </div>

            <div className="card card-pad">
              <h2 className="text-sm font-bold text-slate-900">تحتاج رأياً؟</h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-muted)]">
                ناقش هذا البرنامج مع أخصائي التوجيه المهني قبل أن ترتّب رغباتك.
              </p>
              <Link href="/booking" className="btn-primary btn-block mt-4">
                <CalendarCheck className="h-5 w-5" aria-hidden="true" />
                احجز موعداً
              </Link>
            </div>
          </aside>
        </div>

        {related.length > 0 ? (
          <section className="mt-12">
            <h2 className="text-center text-xl font-bold text-slate-900">برامج قريبة</h2>
            <p className="mt-2 text-center text-sm text-[var(--color-muted)]">
              {program.field} · {program.programType}
            </p>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((p) => (
                <ProgramCard key={p.id} program={p} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}
