import { MongoClient, type Collection, type Db } from "mongodb";

const uri = process.env.MONGODB_URI?.trim() ?? "";

export function isMongoConfigured(): boolean {
  return uri.length > 0;
}

/** App-level docs use string ids (`store`, `occupations`), not ObjectId. */
export type AppDoc = {
  _id: string;
  updatedAt?: string;
  weekKey?: string;
  registrations?: unknown;
  registrationArchives?: unknown;
  rosters?: unknown;
  occupations?: string[];
  categories?: unknown;
  [key: string]: unknown;
};

declare global {
  // Reuse across Next.js hot reloads / serverless invocations in the same process.
  // eslint-disable-next-line no-var
  var __wwmMongoClientPromise: Promise<MongoClient> | undefined;
}

function getClientPromise(): Promise<MongoClient> {
  if (!uri) {
    throw new Error("MONGODB_URI is not set");
  }
  if (!globalThis.__wwmMongoClientPromise) {
    const client = new MongoClient(uri);
    globalThis.__wwmMongoClientPromise = client.connect();
  }
  return globalThis.__wwmMongoClientPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getClientPromise();
  const name = process.env.MONGODB_DB?.trim() || "wwm_guild";
  return client.db(name);
}

export async function getAppCollection(): Promise<Collection<AppDoc>> {
  const db = await getDb();
  return db.collection<AppDoc>("app");
}
