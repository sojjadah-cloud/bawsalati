/**
 * فحص حياة الخدمة.
 *
 * بلا وسائط: لا يلمس قاعدة البيانات ولا يقرأ جلسة، فهو أرخص مسار يوقظ الخدمة
 * على خطة Render المجانية التي تُنيم الخادم بعد ربع ساعة من السكون، ويُنادى
 * من خدمة فحص خارجية كل عشر دقائق ليبقى الموقع مستيقظاً.
 *
 * مع ‎?db=1: يسأل قاعدة البيانات سؤالاً واحداً. الخادم قد يكون حيّاً وقاعدته
 * بعيدة — انتهاء صلاحية قاعدة الخطة المجانية مثلاً — فتصير كل صفحة تعتمد
 * عليها خطأً بينما يقول الفحص إنّ كل شيء بخير. يبقى الردّ 200 في الحالتين
 * كي لا تُعيد الاستضافة تشغيل خدمةٍ سليمة، والحالة في الحقل `db`.
 */
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * شكل عنوان القاعدة بلا سرّه.
 *
 * أكثر أسباب سقوط القاعدة في الإنتاج ليست القاعدة بل عنوانها: قيمةٌ لُصقت
 * ناقصةً في لوحة الاستضافة، أو بقيت فيها علامات التنصيص، أو انكسر السطر في
 * منتصفها. ورسالة Prisma تذكر المضيف وحده فلا تكفي لمعرفة أين انقطع. فيُعاد
 * هنا المخطّط وحده — المضيف والمنفذ واسم القاعدة وأسماء الوسائط — ويُحجب
 * المستخدم وكلمة المرور، فلا يخرج سرٌّ في ردٍّ عامّ.
 */
function urlShape(raw: string | undefined): string {
  if (!raw) return "missing";

  const flags: string[] = [];
  if (raw !== raw.trim()) flags.push("whitespace-around");
  if (/[\r\n]/u.test(raw)) flags.push("line-break-inside");
  const bare = raw.trim().replace(/^["']|["']$/gu, "");
  if (bare !== raw.trim()) flags.push("quoted");
  if (/\s/u.test(bare)) flags.push("space-inside");
  if (/^[A-Z_]+=/u.test(bare)) flags.push("has-name-prefix");

  let shape: string;
  try {
    const u = new URL(bare);
    const params = [...new URLSearchParams(u.search).keys()].join(",");
    shape =
      `${u.protocol}//***@${u.hostname}${u.port ? `:${u.port}` : ""}` +
      `${u.pathname}${params ? `?${params}` : ""}`;
  } catch {
    shape = "unparsable";
  }

  return `${shape} (len=${raw.length}${flags.length ? `, ${flags.join(", ")}` : ""})`;
}

export async function GET(req: Request) {
  const checkDb = new URL(req.url).searchParams.has("db");

  let db: "up" | "down" | "skipped" = "skipped";
  let detail: Record<string, string> = {};

  if (checkDb) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      db = "up";
    } catch (e) {
      db = "down";
      // رسالة الخطأ قد تأتي فارغة، ورمز Prisma وحده يكفي للتشخيص:
      // P1001 القاعدة بعيدة · P1000 بيانات دخول خاطئة · P1017 أغلقت الاتصال
      // P2010 يلفّ خطأ المحرّك الحقيقي في meta، وفيه الجواب: قاعدة غير موجودة،
      // أو كلمة مرور خاطئة، أو اتصالات ممتلئة، أو شهادة SSL مطلوبة.
      const err = e as {
        message?: string;
        name?: string;
        code?: string;
        meta?: Record<string, unknown>;
        cause?: { message?: string; code?: string };
      };
      const meta = err.meta ? JSON.stringify(err.meta).slice(0, 300) : "";
      const cause = err.cause?.message || err.cause?.code || "";
      detail = {
        code: err.code ?? "",
        name: err.name ?? "",
        error: (err.message ?? "").split("\n")[0].slice(0, 200),
        meta,
        cause: String(cause).slice(0, 200),
        url: urlShape(process.env.DATABASE_URL),
      };
      for (const key of Object.keys(detail)) if (!detail[key]) delete detail[key];
    }
  }

  return new Response(
    JSON.stringify({ ok: true, db, at: new Date().toISOString(), ...detail }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }
  );
}
