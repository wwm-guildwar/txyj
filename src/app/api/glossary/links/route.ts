import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { sortGlossaryOccupations } from "@/lib/glossary";
import {
  addGlossaryLink,
  deleteGlossaryItem,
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

/** Add an external link under a glossary category. Admin only. */
export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const body = (await request.json()) as {
    occupation?: string;
    title?: string;
    url?: string;
  };
  try {
    await addGlossaryLink(
      String(body.occupation ?? ""),
      String(body.title ?? ""),
      String(body.url ?? ""),
    );
    return NextResponse.json(
      { ok: true, occupations: await orderedList() },
      { status: 201 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "添加失败" },
      { status: 400 },
    );
  }
}

/** Delete a link (or any item) by id. Admin only. */
export async function DELETE(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const body = (await request.json()) as {
    occupation?: string;
    id?: string;
  };
  try {
    await deleteGlossaryItem(
      String(body.occupation ?? ""),
      String(body.id ?? ""),
    );
    return NextResponse.json({ ok: true, occupations: await orderedList() });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "删除失败" },
      { status: 400 },
    );
  }
}
