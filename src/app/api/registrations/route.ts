import { NextResponse } from "next/server";
import { normalizeRegistration } from "@/lib/registration";
import {
  getRegistrationsForWeek,
  setRegistrationsForWeek,
  updateData,
} from "@/lib/store";
import type { Availability, Registration } from "@/lib/types";
import { getActiveWeekKey, weekendFromSaturday } from "@/lib/week";

function newId(): string {
  return crypto.randomUUID();
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const weekParam = url.searchParams.get("week")?.trim();

  const { data, result, rolled } = await updateData(
    (data) => {
      const week = weekParam || data.weekKey;
      const sheet = getRegistrationsForWeek(data, week);
      let dirty = false;
      const registrations = sheet.registrations.map((r) => {
        const normalized = normalizeRegistration(r);
        if (
          normalized.substituteSaturday !== Boolean(r.substituteSaturday) ||
          normalized.substituteSunday !== Boolean(r.substituteSunday) ||
          "isSubstitute" in r
        ) {
          dirty = true;
        }
        return normalized;
      });
      if (dirty) {
        setRegistrationsForWeek(data, week, registrations);
      }
      return { week, registrations, dirty };
    },
    { shouldWrite: (_d, r) => Boolean((r as { dirty: boolean }).dirty) },
  );

  const weekend = weekendFromSaturday(result.week);
  return NextResponse.json({
    weekKey: data.weekKey,
    week: weekend.saturday,
    saturday: weekend.saturday,
    sunday: weekend.sunday,
    isCurrent: result.week === data.weekKey,
    rolled,
    registrations: result.registrations,
    currentWeekend: weekendFromSaturday(data.weekKey),
  });
}

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<Registration> & {
    isSubstitute?: boolean;
    week?: string;
  };

  const availability = (body.availability ?? "both") as Availability;
  if (!["saturday", "sunday", "both"].includes(availability)) {
    return NextResponse.json({ error: "invalid availability" }, { status: 400 });
  }

  const { result } = await updateData((data) => {
    const week =
      (typeof body.week === "string" && body.week.trim()) || data.weekKey;
    const now = new Date().toISOString();
    const registration = normalizeRegistration({
      ...body,
      id: newId(),
      name: String(body.name ?? "").trim(),
      availability,
      occupation: String(body.occupation ?? "").trim(),
      notes: String(body.notes ?? "").trim(),
      createdAt: now,
      updatedAt: now,
    });
    const sheet = getRegistrationsForWeek(data, week);
    setRegistrationsForWeek(data, week, [
      ...sheet.registrations,
      registration,
    ]);
    return {
      registration,
      week,
      isCurrent: week === data.weekKey,
      weekKey: data.weekKey,
    };
  });

  return NextResponse.json(
    {
      ...result,
      activeWeekKey: getActiveWeekKey(),
    },
    { status: 201 },
  );
}
