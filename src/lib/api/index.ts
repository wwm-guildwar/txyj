import * as auth from "./auth";
import * as backup from "./backup";
import * as glossary from "./glossary";
import * as glossaryFile from "./glossary-file";
import * as glossaryLinks from "./glossary-links";
import * as glossaryUpload from "./glossary-upload";
import { json } from "./http";
import * as occupations from "./occupations";
import * as registrationById from "./registration-by-id";
import * as registrations from "./registrations";
import * as registrationsArchive from "./registrations-archive";
import * as rosters from "./rosters";
import * as rostersArchive from "./rosters-archive";
import * as rostersDuplicate from "./rosters-duplicate";

type Ctx = { params: Promise<{ id: string }> };
type Handler = (request: Request, ctx: Ctx) => Promise<Response>;
type Method = "GET" | "POST" | "PUT" | "DELETE";

const routes: Array<[RegExp, Partial<Record<Method, Handler>>]> = [
  [/^\/api\/auth\/login$/, { POST: auth.login }],
  [/^\/api\/auth\/logout$/, { POST: auth.logout }],
  [/^\/api\/auth\/session$/, { GET: auth.session }],
  [/^\/api\/registrations$/, registrations],
  [/^\/api\/registrations\/archive$/, registrationsArchive],
  [/^\/api\/registrations\/([^/]+)$/, registrationById],
  [/^\/api\/rosters$/, rosters],
  [/^\/api\/rosters\/archive$/, rostersArchive],
  [/^\/api\/rosters\/duplicate$/, rostersDuplicate],
  [/^\/api\/occupations$/, occupations],
  [/^\/api\/backup$/, backup],
  [/^\/api\/glossary$/, glossary],
  [/^\/api\/glossary\/upload$/, glossaryUpload],
  [/^\/api\/glossary\/links$/, glossaryLinks],
  [/^\/api\/glossary\/file$/, glossaryFile],
];

/**
 * Drop-in for `fetch("/api/...")`: runs the former Next.js route handlers in
 * the browser against Supabase, so the static site keeps the same API shapes.
 */
export async function apiFetch(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const request = new Request(new URL(path, window.location.origin), init);
  const pathname = new URL(request.url).pathname;
  const method = request.method.toUpperCase() as Method;

  for (const [pattern, handlers] of routes) {
    const match = pattern.exec(pathname);
    if (!match) continue;
    const handler = handlers[method];
    if (!handler) return json({ error: "method not allowed" }, { status: 405 });
    const id = decodeURIComponent(match[1] ?? "");
    try {
      return await handler(request, { params: Promise.resolve({ id }) });
    } catch (e) {
      return json(
        { error: e instanceof Error ? e.message : "请求失败" },
        { status: 500 },
      );
    }
  }
  return json({ error: "not found" }, { status: 404 });
}
