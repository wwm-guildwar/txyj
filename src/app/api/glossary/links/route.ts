import { NextResponse } from "next/server";
import { addGlossaryLink, listGlossary } from "@/lib/glossary";
import { readOccupations } from "@/lib/store";

/** Add an external link under a glossary category. */
export async function POST(request: Request) {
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
    const [listed, config] = await Promise.all([
      listGlossary(),
      readOccupations().catch(() => ({ occupations: [] as string[] })),
    ]);
    const order = config.occupations ?? [];
    const rank = new Map(order.map((name, i) => [name, i]));
    const occupations = [...listed].sort((a, b) => {
      if (a.name === "通用" && b.name !== "通用") return -1;
      if (b.name === "通用" && a.name !== "通用") return 1;
      const ai = rank.has(a.name) ? (rank.get(a.name) as number) : 999;
      const bi = rank.has(b.name) ? (rank.get(b.name) as number) : 999;
      if (ai !== bi) return ai - bi;
      return a.name.localeCompare(b.name, "zh");
    });
    return NextResponse.json({ ok: true, occupations }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "添加失败" },
      { status: 400 },
    );
  }
}
