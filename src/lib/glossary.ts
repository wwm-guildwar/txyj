import { promises as fs } from "fs";
import path from "path";

export const GLOSSARY_ROOT = path.join(process.cwd(), "glossary");

const FILE_EXTENSIONS = new Set([
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".txt",
  ".md",
  ".doc",
  ".docx",
]);

export type GlossaryItem =
  | {
      id: string;
      kind: "file";
      title: string;
      filename: string;
      /** Relative path under glossary/, URL-encoded for the file API */
      href: string;
      ext: string;
    }
  | {
      id: string;
      kind: "link";
      title: string;
      href: string;
    };

export type GlossaryOccupation = {
  name: string;
  items: GlossaryItem[];
};

type LinksFile = {
  items?: Array<{ title?: string; url?: string; href?: string }>;
};

function titleFromFilename(filename: string): string {
  return filename.replace(/\.[^.]+$/, "");
}

/** Decode once if percent-encoded; leave literal `%` (e.g. in filenames) alone. */
function safeDecodePath(relativePath: string): string {
  try {
    return decodeURIComponent(relativePath);
  } catch {
    return relativePath;
  }
}

/** Resolve a relative glossary path and ensure it stays inside the root. */
export function resolveGlossaryPath(relativePath: string): string | null {
  // URLSearchParams already decodes once; a second decodeURIComponent throws
  // on filenames with literal `%` (e.g. 治疗存活概率+5%.pdf) → HTTP 500.
  const decoded = safeDecodePath(relativePath);
  const normalized = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, "");
  const absolute = path.resolve(GLOSSARY_ROOT, normalized);
  const root = path.resolve(GLOSSARY_ROOT);
  if (absolute !== root && !absolute.startsWith(root + path.sep)) {
    return null;
  }
  return absolute;
}

export async function listGlossary(): Promise<GlossaryOccupation[]> {
  let dirents;
  try {
    dirents = await fs.readdir(GLOSSARY_ROOT, { withFileTypes: true });
  } catch {
    return [];
  }

  const occupations: GlossaryOccupation[] = [];

  for (const dirent of dirents) {
    if (!dirent.isDirectory()) continue;
    if (dirent.name.startsWith(".")) continue;

    const folder = path.join(GLOSSARY_ROOT, dirent.name);
    const items: GlossaryItem[] = [];

    let files;
    try {
      files = await fs.readdir(folder, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const file of files) {
      if (!file.isFile()) continue;
      if (file.name === "links.json" || file.name === "README.md") continue;
      if (file.name.startsWith(".")) continue;

      const ext = path.extname(file.name).toLowerCase();
      if (!FILE_EXTENSIONS.has(ext)) continue;

      const relative = path.join(dirent.name, file.name);
      items.push({
        id: `file:${relative}`,
        kind: "file",
        title: titleFromFilename(file.name),
        filename: file.name,
        href: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/glossary/file?path=${encodeURIComponent(relative)}`,
        ext: ext.slice(1),
      });
    }

    try {
      const raw = await fs.readFile(path.join(folder, "links.json"), "utf8");
      const parsed = JSON.parse(raw) as LinksFile;
      for (const [i, entry] of (parsed.items ?? []).entries()) {
        const href = (entry.url ?? entry.href ?? "").trim();
        const title = (entry.title ?? "").trim() || href;
        if (!href) continue;
        items.push({
          id: `link:${dirent.name}:${i}:${href}`,
          kind: "link",
          title,
          href,
        });
      }
    } catch {
      /* no links.json or invalid — fine */
    }

    items.sort((a, b) => a.title.localeCompare(b.title, "zh"));
    occupations.push({ name: dirent.name, items });
  }

  // Prefer 通用 near the top, then config order, then name
  occupations.sort((a, b) => {
    if (a.name === "通用" && b.name !== "通用") return -1;
    if (b.name === "通用" && a.name !== "通用") return 1;
    return a.name.localeCompare(b.name, "zh");
  });
  return occupations;
}

const NAME_OK = /^[^\\/:*?"<>|\0]+$/;

/** Create glossary/<name>/ with an empty links.json (idempotent if folder exists). */
export async function createGlossaryOccupation(
  rawName: string,
): Promise<{ name: string; created: boolean }> {
  const name = rawName.trim();
  if (!name || name === "." || name === ".." || name.startsWith(".")) {
    throw new Error("分类名无效");
  }
  if (!NAME_OK.test(name) || name.includes("..")) {
    throw new Error("分类名不能包含特殊字符");
  }

  await fs.mkdir(GLOSSARY_ROOT, { recursive: true });
  const folder = path.join(GLOSSARY_ROOT, name);
  const absolute = resolveGlossaryPath(name);
  if (!absolute || absolute === path.resolve(GLOSSARY_ROOT)) {
    throw new Error("分类名无效");
  }

  let created = false;
  try {
    await fs.mkdir(folder, { recursive: false });
    created = true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "EEXIST") throw err;
  }

  const linksPath = path.join(folder, "links.json");
  try {
    await fs.access(linksPath);
  } catch {
    await fs.writeFile(
      linksPath,
      JSON.stringify({ items: [] }, null, 2) + "\n",
      "utf8",
    );
  }

  return { name, created };
}

/** Append an external link under glossary/<name>/links.json. */
export async function addGlossaryLink(
  rawName: string,
  title: string,
  url: string,
): Promise<void> {
  const name = rawName.trim();
  const href = url.trim();
  const label = title.trim() || href;
  if (!name || !href) throw new Error("分类与链接都不能为空");
  if (!/^https?:\/\//i.test(href)) {
    throw new Error("链接需以 http:// 或 https:// 开头");
  }

  await createGlossaryOccupation(name);
  const linksPath = path.join(GLOSSARY_ROOT, name, "links.json");
  let items: Array<{ title: string; url: string }> = [];
  try {
    const raw = await fs.readFile(linksPath, "utf8");
    const parsed = JSON.parse(raw) as LinksFile;
    items = (parsed.items ?? [])
      .map((e) => ({
        title: (e.title ?? "").trim(),
        url: (e.url ?? e.href ?? "").trim(),
      }))
      .filter((e) => e.url);
  } catch {
    items = [];
  }
  items.push({ title: label, url: href });
  await fs.writeFile(
    linksPath,
    JSON.stringify({ items }, null, 2) + "\n",
    "utf8",
  );
}
