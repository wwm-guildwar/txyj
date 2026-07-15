import { promises as fs } from "fs";
import path from "path";
import { GridFSBucket, ObjectId, type Db } from "mongodb";
import { getAppCollection, getDb, isMongoConfigured } from "./mongo";
import {
  GLOSSARY_ROOT,
  MAX_GLOSSARY_FILE_BYTES,
  fileApiHref,
  mimeForExt,
  newItemId,
  resolveGlossaryPath,
  sortItems,
  titleFromFilename,
  validateCategoryName,
  validateLinkUrl,
  type GlossaryItem,
  type GlossaryOccupation,
  type LinksFile,
} from "./glossary";

/** Internal Mongo meta shapes (GridFS-backed files). */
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
  gridFsId: string;
  size: number;
  createdAt: string;
};

type StoredItem = StoredLinkItem | StoredFileItem;

type StoredCategory = {
  name: string;
  items: StoredItem[];
};

type GlossaryMetaDoc = {
  _id: "glossary";
  categories: StoredCategory[];
  updatedAt: string;
};

function getBucket(db: Db): GridFSBucket {
  return new GridFSBucket(db, { bucketName: "glossary" });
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
    href: fileApiHref({ id: item.id }),
  };
}

function toPublicList(categories: StoredCategory[]): GlossaryOccupation[] {
  return categories.map((c) => ({
    name: c.name,
    items: sortItems(c.items.map(toPublicItem)),
  }));
}

async function readMeta(): Promise<GlossaryMetaDoc | null> {
  const col = await getAppCollection();
  const doc = await col.findOne({ _id: "glossary" as const });
  if (!doc) return null;
  const categories = Array.isArray(doc.categories)
    ? (doc.categories as StoredCategory[])
    : [];
  return {
    _id: "glossary",
    categories,
    updatedAt:
      typeof doc.updatedAt === "string"
        ? doc.updatedAt
        : new Date().toISOString(),
  };
}

async function writeMeta(categories: StoredCategory[]): Promise<void> {
  const col = await getAppCollection();
  await col.replaceOne(
    { _id: "glossary" },
    {
      _id: "glossary",
      categories,
      updatedAt: new Date().toISOString(),
    },
    { upsert: true },
  );
}

async function listFromFilesystem(): Promise<GlossaryOccupation[]> {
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
      // Accept any file; known types get nicer MIME via mimeForExt

      let size: number | undefined;
      try {
        const st = await fs.stat(path.join(folder, file.name));
        size = st.size;
      } catch {
        /* ignore */
      }

      const relative = path.join(dirent.name, file.name);
      const id = `file:${relative}`;
      items.push({
        id,
        kind: "file",
        title: titleFromFilename(file.name),
        filename: file.name,
        // Prefer id= so special chars in filenames stay out of path=
        href: fileApiHref({ id }),
        ext: ext ? ext.slice(1) : "bin",
        size,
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
      /* no links.json or invalid */
    }

    occupations.push({ name: dirent.name, items: sortItems(items) });
  }

  return occupations;
}

async function seedMongoFromFilesystem(): Promise<StoredCategory[]> {
  const listed = await listFromFilesystem();
  if (listed.length === 0) return [];

  const db = await getDb();
  const bucket = getBucket(db);
  const categories: StoredCategory[] = [];

  for (const occ of listed) {
    const items: StoredItem[] = [];
    for (const item of occ.items) {
      if (item.kind === "link") {
        items.push({
          id: newItemId("link"),
          kind: "link",
          title: item.title,
          href: item.href,
          createdAt: new Date().toISOString(),
        });
        continue;
      }

      const relative = item.id.startsWith("file:")
        ? item.id.slice("file:".length)
        : path.join(occ.name, item.filename);
      const absolute = resolveGlossaryPath(relative);
      if (!absolute) continue;

      let data: Buffer;
      try {
        data = await fs.readFile(absolute);
      } catch {
        continue;
      }

      const contentType = mimeForExt(`.${item.ext}`);
      const uploadId = await new Promise<ObjectId>((resolve, reject) => {
        const stream = bucket.openUploadStream(item.filename, {
          metadata: {
            occupation: occ.name,
            title: item.title,
            contentType,
          },
        });
        stream.on("error", reject);
        stream.on("finish", () => resolve(stream.id as ObjectId));
        stream.end(data);
      });

      items.push({
        id: newItemId("file"),
        kind: "file",
        title: item.title,
        filename: item.filename,
        ext: item.ext,
        contentType,
        gridFsId: String(uploadId),
        size: data.length,
        createdAt: new Date().toISOString(),
      });
    }
    categories.push({ name: occ.name, items });
  }

  await writeMeta(categories);
  return categories;
}

async function ensureMongoMeta(): Promise<GlossaryMetaDoc> {
  const existing = await readMeta();
  if (existing) return existing;

  // Missing doc — seed from glossary/ once (same pattern as store/occupations).
  const seeded = await seedMongoFromFilesystem();
  if (seeded.length === 0) {
    await writeMeta([]);
    return {
      _id: "glossary",
      categories: [],
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    _id: "glossary",
    categories: seeded,
    updatedAt: new Date().toISOString(),
  };
}

export async function listGlossary(): Promise<GlossaryOccupation[]> {
  if (!isMongoConfigured()) {
    return listFromFilesystem();
  }
  const meta = await ensureMongoMeta();
  return toPublicList(meta.categories);
}

export async function createGlossaryOccupation(
  rawName: string,
): Promise<{ name: string; created: boolean }> {
  const name = validateCategoryName(rawName);

  if (!isMongoConfigured()) {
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

  const meta = await ensureMongoMeta();
  if (meta.categories.some((c) => c.name === name)) {
    return { name, created: false };
  }
  meta.categories.push({ name, items: [] });
  await writeMeta(meta.categories);
  return { name, created: true };
}

export async function deleteGlossaryOccupation(rawName: string): Promise<void> {
  const name = validateCategoryName(rawName);

  if (!isMongoConfigured()) {
    const folder = path.join(GLOSSARY_ROOT, name);
    const absolute = resolveGlossaryPath(name);
    if (!absolute) throw new Error("分类名无效");
    await fs.rm(folder, { recursive: true, force: true });
    return;
  }

  const meta = await ensureMongoMeta();
  const cat = meta.categories.find((c) => c.name === name);
  if (!cat) throw new Error("找不到该分类");

  const db = await getDb();
  const bucket = getBucket(db);
  for (const item of cat.items) {
    if (item.kind === "file" && item.gridFsId) {
      try {
        await bucket.delete(new ObjectId(item.gridFsId));
      } catch {
        /* already gone */
      }
    }
  }

  await writeMeta(meta.categories.filter((c) => c.name !== name));
}

export async function addGlossaryLink(
  rawName: string,
  title: string,
  url: string,
): Promise<void> {
  const name = validateCategoryName(rawName);
  const href = validateLinkUrl(url);
  const label = title.trim() || href;

  if (!isMongoConfigured()) {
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
    return;
  }

  await createGlossaryOccupation(name);
  const meta = await ensureMongoMeta();
  const cat = meta.categories.find((c) => c.name === name);
  if (!cat) throw new Error("找不到该分类");
  cat.items.push({
    id: newItemId("link"),
    kind: "link",
    title: label,
    href,
    createdAt: new Date().toISOString(),
  });
  await writeMeta(meta.categories);
}

export async function deleteGlossaryItem(
  occupation: string,
  itemId: string,
): Promise<void> {
  const name = validateCategoryName(occupation);
  const id = itemId.trim();
  if (!id) throw new Error("缺少资料 id");

  if (!isMongoConfigured()) {
    if (id.startsWith("file:")) {
      const relative = id.slice("file:".length);
      const absolute = resolveGlossaryPath(relative);
      if (!absolute) throw new Error("无效路径");
      await fs.unlink(absolute);
      return;
    }
    if (id.startsWith("link:")) {
      const linksPath = path.join(GLOSSARY_ROOT, name, "links.json");
      const raw = await fs.readFile(linksPath, "utf8");
      const parsed = JSON.parse(raw) as LinksFile;
      // id format: link:<occupation>:<index>:<href>
      const parts = id.split(":");
      const hrefPart = parts.slice(3).join(":");
      const filtered = (parsed.items ?? [])
        .map((e) => ({
          title: (e.title ?? "").trim(),
          url: (e.url ?? e.href ?? "").trim(),
        }))
        .filter((e) => e.url && e.url !== hrefPart);
      await fs.writeFile(
        linksPath,
        JSON.stringify({ items: filtered }, null, 2) + "\n",
        "utf8",
      );
      return;
    }
    throw new Error("无法删除该条目");
  }

  const meta = await ensureMongoMeta();
  const cat = meta.categories.find((c) => c.name === name);
  if (!cat) throw new Error("找不到该分类");
  const idx = cat.items.findIndex((i) => i.id === id);
  if (idx < 0) throw new Error("找不到该资料");
  const [removed] = cat.items.splice(idx, 1);
  if (removed.kind === "file" && removed.gridFsId) {
    const db = await getDb();
    const bucket = getBucket(db);
    try {
      await bucket.delete(new ObjectId(removed.gridFsId));
    } catch {
      /* already gone */
    }
  }
  await writeMeta(meta.categories);
}

export async function uploadGlossaryFile(
  rawOccupation: string,
  file: {
    buffer: Buffer;
    filename: string;
    contentType?: string;
  },
  title?: string,
): Promise<GlossaryItem> {
  const name = validateCategoryName(rawOccupation);
  const filename = path.basename(file.filename.trim());
  if (!filename) throw new Error("文件名无效");
  if (file.buffer.length === 0) throw new Error("文件为空");
  if (file.buffer.length > MAX_GLOSSARY_FILE_BYTES) {
    throw new Error(`文件过大（上限 ${MAX_GLOSSARY_FILE_BYTES / (1024 * 1024)} MB）`);
  }

  const extWithDot = path.extname(filename).toLowerCase();
  const ext = extWithDot ? extWithDot.slice(1) : "bin";
  const contentType =
    file.contentType?.trim() || mimeForExt(extWithDot || `.${ext}`);
  const label = (title ?? "").trim() || titleFromFilename(filename);

  if (!isMongoConfigured()) {
    await createGlossaryOccupation(name);
    const folder = path.join(GLOSSARY_ROOT, name);
    // Avoid path traversal in filename
    const safeName = filename.replace(/[/\\]/g, "_");
    let dest = path.join(folder, safeName);
    let n = 1;
    while (true) {
      try {
        await fs.access(dest);
        const stem = titleFromFilename(safeName);
        const e = path.extname(safeName);
        dest = path.join(folder, `${stem}-${n}${e}`);
        n += 1;
      } catch {
        break;
      }
    }
    await fs.writeFile(dest, file.buffer);
    const finalName = path.basename(dest);
    const relative = path.join(name, finalName);
    return {
      id: `file:${relative}`,
      kind: "file",
      title: label,
      filename: finalName,
      href: fileApiHref({ id: `file:${relative}` }),
      ext,
      size: file.buffer.length,
    };
  }

  await createGlossaryOccupation(name);
  const db = await getDb();
  const bucket = getBucket(db);
  const uploadId = await new Promise<ObjectId>((resolve, reject) => {
    const stream = bucket.openUploadStream(filename, {
      metadata: { occupation: name, title: label, contentType },
    });
    stream.on("error", reject);
    stream.on("finish", () => resolve(stream.id as ObjectId));
    stream.end(file.buffer);
  });

  const stored: StoredFileItem = {
    id: newItemId("file"),
    kind: "file",
    title: label,
    filename,
    ext,
    contentType,
    gridFsId: String(uploadId),
    size: file.buffer.length,
    createdAt: new Date().toISOString(),
  };

  const meta = await ensureMongoMeta();
  const cat = meta.categories.find((c) => c.name === name);
  if (!cat) throw new Error("找不到该分类");
  cat.items.push(stored);
  await writeMeta(meta.categories);
  return toPublicItem(stored);
}

export type GlossaryFilePayload = {
  data: Buffer;
  filename: string;
  contentType: string;
};

/** Resolve a file for download by Mongo item id or legacy FS path / file: id. */
export async function readGlossaryFile(params: {
  id?: string | null;
  path?: string | null;
}): Promise<GlossaryFilePayload | null> {
  const id = params.id?.trim();
  const rel = params.path?.trim();

  // Mongo item ids look like `file:<uuid>` (same prefix as legacy FS `file:<path>`).
  // Always try the glossary meta → GridFS lookup first when Mongo is configured.
  if (id && isMongoConfigured()) {
    const meta = await ensureMongoMeta();
    for (const cat of meta.categories) {
      const item = cat.items.find((i) => i.id === id && i.kind === "file");
      if (item && item.kind === "file") {
        const db = await getDb();
        const bucket = getBucket(db);
        const chunks: Buffer[] = [];
        await new Promise<void>((resolve, reject) => {
          const stream = bucket.openDownloadStream(new ObjectId(item.gridFsId));
          stream.on("data", (c: Buffer) => chunks.push(c));
          stream.on("error", reject);
          stream.on("end", () => resolve());
        });
        return {
          data: Buffer.concat(chunks),
          filename: item.filename,
          contentType: item.contentType || mimeForExt(`.${item.ext}`),
        };
      }
    }
    // Not in meta — fall through to filesystem for legacy file:<relative/path> ids.
  }

  const fsRelative =
    rel || (id?.startsWith("file:") ? id.slice("file:".length) : null);
  if (fsRelative) {
    // UUID-style Mongo ids are not filesystem paths
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fsRelative)) {
      return null;
    }
    const absolute = resolveGlossaryPath(fsRelative);
    if (!absolute) return null;
    try {
      const data = await fs.readFile(absolute);
      const ext = path.extname(absolute).toLowerCase();
      return {
        data,
        filename: path.basename(absolute),
        contentType: mimeForExt(ext),
      };
    } catch {
      return null;
    }
  }

  return null;
}
