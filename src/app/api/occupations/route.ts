import { NextResponse } from "next/server";
import { readOccupations, writeOccupations } from "@/lib/store";

export async function GET() {
  const config = await readOccupations();
  return NextResponse.json(config);
}

export async function PUT(request: Request) {
  const body = (await request.json()) as { occupations?: string[] };
  if (!Array.isArray(body.occupations)) {
    return NextResponse.json(
      { error: "occupations must be an array of strings" },
      { status: 400 },
    );
  }
  const occupations = body.occupations
    .map((o) => String(o).trim())
    .filter(Boolean);
  const unique = [...new Set(occupations)];
  await writeOccupations({ occupations: unique });
  return NextResponse.json({ occupations: unique });
}
