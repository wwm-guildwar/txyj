/** Max upload size (10 MB). Must match the bucket limit in supabase/schema.sql. */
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

/** Types browsers can show inline; everything else is served as a download. */
export const INLINE_EXTENSIONS = new Set([
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "txt",
]);

export type GlossaryFileItem = {
  id: string;
  kind: "file";
  title: string;
  filename: string;
  /** Public URL to open/download */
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

export function titleFromFilename(filename: string): string {
  return filename.replace(/\.[^.]+$/, "");
}

export function extFromFilename(filename: string): string {
  const match = /\.([^./\\]+)$/.exec(filename);
  return match ? match[1].toLowerCase() : "";
}

export function mimeForExt(ext: string): string {
  const key = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  return GLOSSARY_MIME[key] ?? "application/octet-stream";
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
