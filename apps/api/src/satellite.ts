// Satellite access for the API: archive responses and image frames cached in Postgres, shared by every instance.
import { Http, imageUrl, type Cache } from "@skyscore/satellite";
import { now, one, run } from "./db.ts";

class PostgresCache implements Cache {
  async get(key: string) {
    return (await one<{ value: string }>("SELECT value FROM http_cache WHERE key = ?", key))?.value ?? null;
  }
  async set(key: string, value: string) {
    await run(
      "INSERT INTO http_cache(key, value, created_at) VALUES(?,?,?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, created_at = excluded.created_at",
      key,
      value,
      now(),
    );
  }
}

export const http = new Http({ cache: new PostgresCache(), concurrency: 8, retries: 4 });

const SCENE_RE = /^[A-Za-z0-9_.-]{10,120}$/;
/** Frames are rendered once at this size and scaled by the client: one cache entry per frame. */
export const FRAME_SIZE = 256;

/** One time-lapse frame as PNG (true colour or greenness), from the cache or the Planetary Computer. */
export async function sceneImage(sceneId: string, bbox: [number, number, number, number], kind: "rgb" | "ndvi") {
  if (!SCENE_RE.test(sceneId)) throw new Error("Bad scene id");
  if (bbox.some((v) => !Number.isFinite(v)) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3] || bbox[2] - bbox[0] > 0.2) throw new Error("Bad bbox");
  const img = await http.bytes(imageUrl(sceneId, bbox, kind, FRAME_SIZE));
  return { data: Buffer.from(img.data), type: img.type };
}
