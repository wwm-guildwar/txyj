import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { resolveGlossaryPath } from "@/lib/glossary";

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Stream a file from glossary/<occupation>/… */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const relative = url.searchParams.get("path")?.trim();
  if (!relative) {
    return NextResponse.json({ error: "path required" }, { status: 400 });
  }

  const absolute = resolveGlossaryPath(relative);
  if (!absolute) {
    return NextResponse.json({ error: "invalid path" }, { status: 400 });
  }

  try {
    const data = await fs.readFile(absolute);
    const ext = path.extname(absolute).toLowerCase();
    const type = MIME[ext] ?? "application/octet-stream";
    const filename = path.basename(absolute);

    return new NextResponse(data, {
      headers: {
        "Content-Type": type,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return NextResponse.json({ error: "not found" }, { status: 404 });
    }
    console.error("glossary file error:", err);
    return NextResponse.json({ error: "failed to read file" }, { status: 500 });
  }
}
