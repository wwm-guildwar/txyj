import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import {
  contentDispositionHeader,
  sortGlossaryOccupations,
} from "@/lib/glossary";
import {
  deleteGlossaryItem,
  listGlossary,
  readGlossaryFile,
} from "@/lib/glossary-store";
import { readOccupations } from "@/lib/store";

async function orderedList() {
  const [listed, config] = await Promise.all([
    listGlossary(),
    readOccupations().catch(() => ({ occupations: [] as string[] })),
  ]);
  return sortGlossaryOccupations(listed, config.occupations ?? []);
}

/** Stream a glossary file (Mongo GridFS by id, or legacy filesystem path). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const relative = url.searchParams.get("path");

  if (!id?.trim() && !relative?.trim()) {
    return NextResponse.json(
      { error: "id or path required" },
      { status: 400 },
    );
  }

  try {
    const file = await readGlossaryFile({ id, path: relative });
    if (!file) {
      return NextResponse.json({ error: "not found" }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(file.data), {
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": contentDispositionHeader(file.filename),
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (err) {
    console.error("glossary file error:", err);
    return NextResponse.json({ error: "failed to read file" }, { status: 500 });
  }
}

/** Delete a file (or any item) by id. Admin only. */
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
