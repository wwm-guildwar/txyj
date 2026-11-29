import { requireAdmin } from "@/lib/admin-guard";
import { json } from "@/lib/api/http";
import { readOccupations, writeOccupations } from "@/lib/store";

export async function GET() {
  const config = await readOccupations();
  return json(config);
}

export async function PUT(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const body = (await request.json()) as { occupations?: string[] };
  if (!Array.isArray(body.occupations)) {
    return json(
      { error: "occupations must be an array of strings" },
      { status: 400 },
    );
  }
  const occupations = body.occupations
    .map((o) => String(o).trim())
    .filter(Boolean);
  const unique = [...new Set(occupations)];
  await writeOccupations({ occupations: unique });
  return json({ occupations: unique });
}
