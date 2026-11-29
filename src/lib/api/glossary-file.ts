import { requireAdmin } from "@/lib/admin-guard";
import { json } from "@/lib/api/http";
import { sortGlossaryOccupations } from "@/lib/glossary";
import { deleteGlossaryItem, listGlossary } from "@/lib/glossary-store";
import { readOccupations } from "@/lib/store";

async function orderedList() {
  const [listed, config] = await Promise.all([
    listGlossary(),
    readOccupations().catch(() => ({ occupations: [] as string[] })),
  ]);
  return sortGlossaryOccupations(listed, config.occupations ?? []);
}

/** Delete a file (or any item) by id. Admin only. Files are served from Storage public URLs. */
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
    return json({ ok: true, occupations: await orderedList() });
  } catch (e) {
    return json(
      { error: e instanceof Error ? e.message : "删除失败" },
      { status: 400 },
    );
  }
}
