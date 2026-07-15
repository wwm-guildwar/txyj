import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { sortGlossaryOccupations } from "@/lib/glossary";
import {
  createGlossaryOccupation,
  deleteGlossaryOccupation,
  listGlossary,
} from "@/lib/glossary-store";
import { readOccupations } from "@/lib/store";

async function orderedList() {
  const [listed, config] = await Promise.all([
    listGlossary(),
    readOccupations().catch(() => ({ occupations: [] as string[] })),
  ]);
  return sortGlossaryOccupations(listed, config.occupations ?? []);
}

/** List occupation tip archives (Mongo or glossary/). */
export async function GET() {
  try {
    return NextResponse.json({ occupations: await orderedList() });
  } catch (e) {
    console.error("glossary list error:", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "加载失败" },
      { status: 500 },
    );
  }
}

/** Create a new glossary category. Admin only. */
export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const body = (await request.json()) as { name?: string };
  try {
    const result = await createGlossaryOccupation(String(body.name ?? ""));
    return NextResponse.json(
      {
        ...result,
        occupations: await orderedList(),
      },
      { status: result.created ? 201 : 200 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "创建失败" },
      { status: 400 },
    );
  }
}

/** Delete a glossary category and its files. Admin only. */
export async function DELETE(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const body = (await request.json()) as { name?: string };
  try {
    await deleteGlossaryOccupation(String(body.name ?? ""));
    return NextResponse.json({ ok: true, occupations: await orderedList() });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "删除失败" },
      { status: 400 },
    );
  }
}
