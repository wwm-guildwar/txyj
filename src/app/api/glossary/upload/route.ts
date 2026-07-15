import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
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
      return NextResponse.json({ error: "请选择文件" }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const item = await uploadGlossaryFile(
      occupation,
      {
        buffer,
        filename: file.name || "upload.bin",
        contentType: file.type || undefined,
      },
      title || undefined,
    );

    return NextResponse.json(
      { ok: true, item, occupations: await orderedList() },
      { status: 201 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "上传失败" },
      { status: 400 },
    );
  }
}
