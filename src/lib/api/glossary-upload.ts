import { requireAdmin } from "@/lib/admin-guard";
import { json } from "@/lib/api/http";
import { sortGlossaryOccupations } from "@/lib/glossary";
import { listGlossary, uploadGlossaryFile } from "@/lib/glossary-store";
import { readOccupations } from "@/lib/store";

async function orderedList() {
  const [listed, config] = await Promise.all([
    listGlossary(),
    readOccupations().catch(() => ({ occupations: [] as string[] })),
  ]);
  return sortGlossaryOccupations(listed, config.occupations ?? []);
}

/** Upload a file into a glossary category. Admin only. */
export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const form = await request.formData();
    const occupation = String(form.get("occupation") ?? "");
    const title = String(form.get("title") ?? "");
    const file = form.get("file");

    if (!(file instanceof File)) {
      return json({ error: "请选择文件" }, { status: 400 });
    }

    const item = await uploadGlossaryFile(occupation, file, title || undefined);

    return json(
      { ok: true, item, occupations: await orderedList() },
      { status: 201 },
    );
  } catch (e) {
    return json(
      { error: e instanceof Error ? e.message : "上传失败" },
      { status: 400 },
    );
  }
}
