import {
  INLINE_EXTENSIONS,
  MAX_GLOSSARY_FILE_BYTES,
  extFromFilename,
  mimeForExt,
  newItemId,
  sortItems,
  titleFromFilename,
  validateCategoryName,
  validateLinkUrl,
  type GlossaryItem,
  type GlossaryOccupation,
} from "./glossary";
import { readDoc, writeDoc } from "./store";
import { GLOSSARY_BUCKET, getSupabase } from "./supabase";

/** Stored meta shapes (files live in the Storage bucket). */
type StoredLinkItem = {
  id: string;
  kind: "link";
  title: string;
  href: string;
  createdAt: string;
};

type StoredFileItem = {
  id: string;
  kind: "file";
  title: string;
  filename: string;
  ext: string;
  contentType: string;
  /** Object key in the glossary bucket (ASCII-only; the display name is `filename`). */
  storagePath: string;
  size: number;
  createdAt: string;
};

type StoredItem = StoredLinkItem | StoredFileItem;

type StoredCategory = {
  name: string;
  items: StoredItem[];
};

type GlossaryDoc = { categories: StoredCategory[] };

function fileHref(item: StoredFileItem): string {
  const { data } = getSupabase()
    .storage.from(GLOSSARY_BUCKET)
    .getPublicUrl(
      item.storagePath,
      INLINE_EXTENSIONS.has(item.ext) ? undefined : { download: item.filename },
    );
  return data.publicUrl;
}

function toPublicItem(item: StoredItem): GlossaryItem {
  if (item.kind === "link") {
    return {
      id: item.id,
      kind: "link",
      title: item.title,
      href: item.href,
    };
  }
  return {
    id: item.id,
    kind: "file",
    title: item.title,
    filename: item.filename,
    ext: item.ext,
    size: item.size,
    href: fileHref(item),
  };
}

async function readCategories(): Promise<StoredCategory[]> {
  const row = await readDoc<Partial<GlossaryDoc>>("glossary");
  return Array.isArray(row?.data?.categories) ? row.data.categories : [];
}

async function writeCategories(categories: StoredCategory[]): Promise<void> {
  await writeDoc<GlossaryDoc>("glossary", { categories });
}

async function removeObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    await getSupabase().storage.from(GLOSSARY_BUCKET).remove(paths);
  } catch {
    /* already gone */
  }
}

export async function listGlossary(): Promise<GlossaryOccupation[]> {
  const categories = await readCategories();
  return categories.map((c) => ({
    name: c.name,
    items: sortItems(c.items.map(toPublicItem)),
  }));
}

export async function createGlossaryOccupation(
  rawName: string,
): Promise<{ name: string; created: boolean }> {
  const name = validateCategoryName(rawName);
  const categories = await readCategories();
  if (categories.some((c) => c.name === name)) {
    return { name, created: false };
  }
  categories.push({ name, items: [] });
  await writeCategories(categories);
  return { name, created: true };
}

export async function deleteGlossaryOccupation(rawName: string): Promise<void> {
  const name = validateCategoryName(rawName);
  const categories = await readCategories();
  const cat = categories.find((c) => c.name === name);
  if (!cat) throw new Error("找不到该分类");

  await writeCategories(categories.filter((c) => c.name !== name));
  await removeObjects(
    cat.items.flatMap((i) => (i.kind === "file" ? [i.storagePath] : [])),
  );
}

export async function addGlossaryLink(
  rawName: string,
  title: string,
  url: string,
): Promise<void> {
  const name = validateCategoryName(rawName);
  const href = validateLinkUrl(url);
  const label = title.trim() || href;

  await createGlossaryOccupation(name);
  const categories = await readCategories();
  const cat = categories.find((c) => c.name === name);
  if (!cat) throw new Error("找不到该分类");
  cat.items.push({
    id: newItemId("link"),
    kind: "link",
    title: label,
    href,
    createdAt: new Date().toISOString(),
  });
  await writeCategories(categories);
}

export async function deleteGlossaryItem(
  occupation: string,
  itemId: string,
): Promise<void> {
  const name = validateCategoryName(occupation);
  const id = itemId.trim();
  if (!id) throw new Error("缺少资料 id");

  const categories = await readCategories();
  const cat = categories.find((c) => c.name === name);
  if (!cat) throw new Error("找不到该分类");
  const idx = cat.items.findIndex((i) => i.id === id);
  if (idx < 0) throw new Error("找不到该资料");
  const [removed] = cat.items.splice(idx, 1);
  await writeCategories(categories);
  if (removed.kind === "file") await removeObjects([removed.storagePath]);
}

export async function uploadGlossaryFile(
  rawOccupation: string,
  file: File,
  title?: string,
): Promise<GlossaryItem> {
  const name = validateCategoryName(rawOccupation);
  const filename = (file.name || "upload.bin").split(/[/\\]/).pop()?.trim();
  if (!filename) throw new Error("文件名无效");
  if (file.size === 0) throw new Error("文件为空");
  if (file.size > MAX_GLOSSARY_FILE_BYTES) {
    throw new Error(`文件过大（上限 ${MAX_GLOSSARY_FILE_BYTES / (1024 * 1024)} MB）`);
  }

  const ext = extFromFilename(filename) || "bin";
  const contentType = file.type?.trim() || mimeForExt(ext);
  const label = (title ?? "").trim() || titleFromFilename(filename);
  const safeExt = ext.replace(/[^a-z0-9]/g, "") || "bin";
  const storagePath = `${crypto.randomUUID()}.${safeExt}`;

  await createGlossaryOccupation(name);
  const { error } = await getSupabase()
    .storage.from(GLOSSARY_BUCKET)
    .upload(storagePath, file, { contentType, upsert: false });
  if (error) throw new Error(`上传失败: ${error.message}`);

  const stored: StoredFileItem = {
    id: newItemId("file"),
    kind: "file",
    title: label,
    filename,
    ext,
    contentType,
    storagePath,
    size: file.size,
    createdAt: new Date().toISOString(),
  };

  const categories = await readCategories();
  const cat = categories.find((c) => c.name === name);
  if (!cat) {
    await removeObjects([storagePath]);
    throw new Error("找不到该分类");
  }
  cat.items.push(stored);
  await writeCategories(categories);
  return toPublicItem(stored);
}
