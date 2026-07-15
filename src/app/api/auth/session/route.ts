import { NextResponse } from "next/server";
import {
  adminUsername,
  isAdminAuthEnabled,
  isAdminSession,
} from "@/lib/auth";

export async function GET() {
  const adminRequired = isAdminAuthEnabled();
  const authenticated = adminRequired ? await isAdminSession() : false;

  return NextResponse.json({
    adminRequired,
    authenticated,
    username: adminRequired ? adminUsername() : null,
  });
}
