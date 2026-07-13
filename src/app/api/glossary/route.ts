import { NextResponse } from "next/server";
import { createGlossaryOccupation, listGlossary } from "@/lib/glossary";
import { readOccupations } from "@/lib/store";

function sortOccupations<T extends { name: string }>(
  listed: T[],
  order: string[],
): T[] {
  const rank = new Map(order.map((name, i) => [name, i]));
  return [...listed].sort((a, b) => {
    if (a.name === "通用" && b.name !== "通用") return -1;
    if (b.name === "通用" && a.name !== "通用") return 1;
    const ai = rank.has(a.name) ? (rank.get(a.name) as number) : 999;
    const bi = rank.has(b.name) ? (rank.get(b.name) as number) : 999;
    if (ai !== bi) return ai - bi;
    return a.name.localeCompare(b.name, "zh");
  });
}

/** List occupation tip archives under glossary/. */
export async function GET() {
  const [listed, config] = await Promise.all([
    listGlossary(),
    readOccupations().catch(() => ({ occupations: [] as string[] })),
  ]);

  return NextResponse.json({
    occupations: sortOccupations(listed, config.occupations ?? []),
  });
}

/** Create a new glossary category folder (e.g. 通用 / 霖霖). */
export async function POST(request: Request) {
  const body = (await request.json()) as { name?: string };
  try {
    const result = await createGlossaryOccupation(String(body.name ?? ""));
    const listed = await listGlossary();
    const config = await readOccupations().catch(() => ({
      occupations: [] as string[],
    }));
    return NextResponse.json(
      {
        ...result,
        occupations: sortOccupations(listed, config.occupations ?? []),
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
