import path from "path";

export const GLOSSARY_ROOT = path.join(process.cwd(), "glossary");

/** Max upload size (10 MB). */
export const MAX_GLOSSARY_FILE_BYTES = 10 * 1024 * 1024;

export const GLOSSARY_MIME: Record<string, string> = {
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

/** Known tip-file extensions (others still allowed as octet-stream). */
export const KNOWN_FILE_EXTENSIONS = new Set(Object.keys(GLOSSARY_MIME));

export type GlossaryFileItem = {
  id: string;
  kind: "file";
  title: string;
  filename: string;
  /** API URL to open/download */
  href: string;
  ext: string;
  size?: number;
};

export type GlossaryLinkItem = {
  id: string;
  kind: "link";
  title: string;
  href: string;
};

export type GlossaryItem = GlossaryFileItem | GlossaryLinkItem;

export type GlossaryOccupation = {
  name: string;
  items: GlossaryItem[];
};

export type LinksFile = {
  items?: Array<{ title?: string; url?: string; href?: string }>;
};

export function titleFromFilename(filename: string): string {
  return filename.replace(/\.[^.]+$/, "");
}

export function mimeForExt(ext: string): string {
  const key = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  return GLOSSARY_MIME[key] ?? "application/octet-stream";
}

export function fileApiHref(params: { id?: string; path?: string }): string {
  const base = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/glossary/file`;
  if (params.id) {
    return `${base}?id=${encodeURIComponent(params.id)}`;
  }
  if (params.path) {
    return `${base}?path=${encodeURIComponent(params.path)}`;
  }
  return base;
}

/**
 * Safari rejects some `filename*` values (Chinese / fullwidth punctuation)
 * with "The string did not match the expected pattern." Always include a
 * plain ASCII `filename=` fallback.
 */
export function contentDispositionHeader(
  filename: string,
  disposition: "inline" | "attachment" = "inline",
): string {
  const base =
    filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_").trim() ||
    "download";
  const encoded = encodeURIComponent(filename)
    .replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${base}"; filename*=UTF-8''${encoded}`;
}

/** Decode once if percent-encoded; leave literal `%` (e.g. in filenames) alone. */
export function safeDecodePath(relativePath: string): string {
  // Filenames may contain a literal `%` (e.g. `+5%.pdf`). Only decode when
  // the string looks like it actually contains %XX escape sequences.
  if (!/%[0-9A-Fa-f]{2}/.test(relativePath)) {
    return relativePath;
  }
  try {
    return decodeURIComponent(relativePath);
  } catch {
    return relativePath;
  }
}

/** Resolve a relative glossary path and ensure it stays inside the root. */
export function resolveGlossaryPath(relativePath: string): string | null {
  const decoded = safeDecodePath(relativePath);
  const normalized = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, "");
  const absolute = path.resolve(GLOSSARY_ROOT, normalized);
  const root = path.resolve(GLOSSARY_ROOT);
  if (absolute !== root && !absolute.startsWith(root + path.sep)) {
    return null;
  }
  return absolute;
}

const NAME_OK = /^[^\\/:*?"<>|\0]+$/;

export function validateCategoryName(rawName: string): string {
  const name = rawName.trim();
  if (!name || name === "." || name === ".." || name.startsWith(".")) {
    throw new Error("分类名无效");
  }
  if (!NAME_OK.test(name) || name.includes("..")) {
    throw new Error("分类名不能包含特殊字符");
  }
  return name;
}

export function validateLinkUrl(url: string): string {
  const href = url.trim();
  if (!href) throw new Error("链接不能为空");
  if (!/^https?:\/\//i.test(href)) {
    throw new Error("链接需以 http:// 或 https:// 开头");
  }
  return href;
}

export function sortGlossaryOccupations(
  listed: GlossaryOccupation[],
  order: string[] = [],
): GlossaryOccupation[] {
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

export function sortItems(items: GlossaryItem[]): GlossaryItem[] {
  return [...items].sort((a, b) => a.title.localeCompare(b.title, "zh"));
}

export function newItemId(prefix: string): string {
  return `${prefix}:${crypto.randomUUID()}`;
}
