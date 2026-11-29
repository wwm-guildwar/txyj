import { json } from "@/lib/api/http";
import { normalizeRegistration } from "@/lib/registration";
import {
  getRegistrationsForWeek,
  setRegistrationsForWeek,
  syncRosterSlots,
  updateData,
} from "@/lib/store";
import type { Availability, Registration } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

function weekFromRequest(
  request: Request,
  bodyWeek: unknown,
  fallback: string,
): string {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("week")?.trim();
  if (fromQuery) return fromQuery;
  if (typeof bodyWeek === "string" && bodyWeek.trim()) return bodyWeek.trim();
  return fallback;
}

export async function PUT(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await request.json()) as Partial<Registration> & {
    isSubstitute?: boolean;
    week?: string;
  };

  try {
    const { result } = await updateData((data) => {
      const week = weekFromRequest(request, body.week, data.weekKey);
      const sheet = getRegistrationsForWeek(data, week);
      const index = sheet.registrations.findIndex((r) => r.id === id);
      if (index < 0) {
        throw Object.assign(new Error("not found"), { status: 404 });
      }

      const current = normalizeRegistration(sheet.registrations[index]);
      const availability = (body.availability ??
        current.availability) as Availability;
      if (!["saturday", "sunday", "both"].includes(availability)) {
        throw Object.assign(new Error("invalid availability"), { status: 400 });
      }

      const updated = normalizeRegistration({
        ...current,
        ...body,
        id: current.id,
        name:
          body.name !== undefined ? String(body.name).trim() : current.name,
        availability,
        occupation:
          body.occupation !== undefined
            ? String(body.occupation).trim()
            : current.occupation,
        substituteSaturday:
          body.substituteSaturday !== undefined
            ? Boolean(body.substituteSaturday)
            : current.substituteSaturday,
        substituteSunday:
          body.substituteSunday !== undefined
            ? Boolean(body.substituteSunday)
            : current.substituteSunday,
        notes:
          body.notes !== undefined ? String(body.notes).trim() : current.notes,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      });

      const next = [...sheet.registrations];
      next[index] = updated;
      setRegistrationsForWeek(data, week, next);
      return {
        registration: updated,
        previous: current,
        week,
        isCurrent: week === data.weekKey,
      };
    });

    await syncRosterSlots(result.week, result.previous, result.registration);
    return json({
      registration: result.registration,
      week: result.week,
      isCurrent: result.isCurrent,
    });
  } catch (e) {
    const status =
      e instanceof Error && "status" in e
        ? Number((e as { status: number }).status)
        : 500;
    return json(
      { error: e instanceof Error ? e.message : "update failed" },
      { status: status >= 400 && status < 600 ? status : 500 },
    );
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;

  try {
    const { result } = await updateData((data) => {
      const week = weekFromRequest(request, undefined, data.weekKey);
      const sheet = getRegistrationsForWeek(data, week);
      const index = sheet.registrations.findIndex((r) => r.id === id);
      if (index < 0) {
        throw Object.assign(new Error("not found"), { status: 404 });
      }

      const removed = normalizeRegistration(sheet.registrations[index]);
      const next = sheet.registrations.filter((r) => r.id !== id);
      setRegistrationsForWeek(data, week, next);
      return { ok: true as const, week, removed };
    });

    await syncRosterSlots(result.week, result.removed, null);
    return json({ ok: result.ok, week: result.week });
  } catch (e) {
    const status =
      e instanceof Error && "status" in e
        ? Number((e as { status: number }).status)
        : 500;
    return json(
      { error: e instanceof Error ? e.message : "delete failed" },
      { status: status >= 400 && status < 600 ? status : 500 },
    );
  }
}
