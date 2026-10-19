// Tiny API client: JSON in and out, the Supabase session as a bearer token, readable errors.
import { supabase } from "./supabase";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: { field: string; message: string }[],
  ) {
    super(message);
  }
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: "officer" | "agent" | "dealer" | "admin";
  dealerId: string | null;
  title: string | null;
  mustChangePassword: boolean;
}

async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function apiResponse(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const token = await accessToken();
  if (token) headers.authorization = `Bearer ${token}`;
  try {
    return await fetch(`/api/v1${path}`, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "Can't reach the SkyScore server. Check the connection.");
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await apiResponse(path, opts);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const err = (data as { error?: { message?: string; details?: { field: string; message: string }[] } } | null)?.error;
    if (res.status === 401) void supabase.auth.signOut();
    throw new ApiError(res.status, err?.message ?? `Request failed (${res.status}).`, err?.details);
  }
  return data as T;
}

export const post = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: "POST", body });
export const patch = <T = unknown>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body });

/** Download an authenticated file (CSV exports). */
export async function download(path: string, filename: string) {
  const res = await apiResponse(path);
  if (!res.ok) throw new ApiError(res.status, `Download failed (${res.status}).`);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

/** URL of one time-lapse frame. */
export function frameUrl(f: { sceneId: string; bbox: number[] }, kind: "rgb" | "ndvi" = "rgb", size = 256) {
  const q = new URLSearchParams({ bbox: f.bbox.join(","), kind, size: String(size) });
  return `/api/v1/scenes/${encodeURIComponent(f.sceneId)}/image?${q}`;
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.details?.length ? `${e.message} ${e.details.map((d) => d.message).join(" ")}` : e.message;
  return e instanceof Error ? e.message : String(e);
}
