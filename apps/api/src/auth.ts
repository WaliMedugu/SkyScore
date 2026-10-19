// Staff authentication: Supabase Auth access tokens, verified against the project's signing keys,
// and the staff profile that carries the role. Farmers never sign in; they use USSD with a PIN.
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JSONWebKeySet, type JWTVerifyGetKey } from "jose";
import { config } from "./config.ts";
import { one } from "./db.ts";
import { ApiError } from "./util.ts";

export type Role = "officer" | "agent" | "dealer" | "admin";
export const ROLES: Role[] = ["officer", "agent", "dealer", "admin"];

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  dealerId: string | null;
  title: string | null;
  mustChangePassword: boolean;
}

export interface ProfileRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: Role;
  dealer_id: string | null;
  title: string | null;
  active: boolean;
  must_change_password: boolean;
  created_at: string;
  updated_at: string;
}

export const toAuthUser = (p: ProfileRow): AuthUser => ({
  id: p.id,
  email: p.email,
  name: p.full_name,
  role: p.role,
  dealerId: p.dealer_id,
  title: p.title,
  mustChangePassword: p.must_change_password,
});

/** scrypt hash of a farmer's USSD PIN or a one-time code: "salt:hash" in hex. */
export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(pin, salt, 32).toString("hex")}`;
}
export function checkPin(pin: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const [s, h] = stored.split(":");
  const got = scryptSync(pin, Buffer.from(s, "hex"), 32);
  const want = Buffer.from(h, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

let keys: JWTVerifyGetKey | null = null;
/** Verify against a fixed key set instead of the project's published keys (used by the tests). */
export function useSigningKeys(jwks: JSONWebKeySet) {
  keys = createLocalJWKSet(jwks);
}
function signingKeys(): JWTVerifyGetKey {
  if (!keys) {
    if (!config.supabaseUrl) throw new ApiError(503, "Sign-in isn't configured on this server (SUPABASE_URL).");
    keys = createRemoteJWKSet(new URL(`${config.supabaseUrl}/auth/v1/.well-known/jwks.json`));
  }
  return keys;
}

/** The staff member behind a Supabase access token. */
export async function userFromToken(token: string): Promise<AuthUser> {
  let sub: string;
  try {
    const { payload } = await jwtVerify(token, signingKeys(), { issuer: `${config.supabaseUrl}/auth/v1`, audience: "authenticated" });
    sub = String(payload.sub);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(401, "Your session has expired. Sign in again.");
  }
  const p = await one<ProfileRow>("SELECT * FROM profiles WHERE id = ?", sub);
  if (!p || !p.active) throw new ApiError(403, "This account isn't set up for SkyScore. Ask your administrator.");
  return toAuthUser(p);
}

type Vars = { Variables: { user: AuthUser } };
export type AppEnv = Vars;

/** Require a signed-in staff member; optionally restrict to roles (admin always passes). */
export function requireAuth(...roles: Role[]): MiddlewareHandler<Vars> {
  return async (c, next) => {
    const h = c.req.header("authorization") ?? "";
    const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
    if (!token) throw new ApiError(401, "Sign in first.");
    const u = await userFromToken(token);
    if (roles.length && u.role !== "admin" && !roles.includes(u.role)) throw new ApiError(403, "Your role can't do this.");
    c.set("user", u);
    await next();
  };
}

/** Narrow an already-authenticated route to some roles (admin always passes). */
export function requireRole(...roles: Role[]): MiddlewareHandler<Vars> {
  return async (c, next) => {
    const u = c.get("user");
    if (!u) throw new ApiError(401, "Sign in first.");
    if (u.role !== "admin" && !roles.includes(u.role)) throw new ApiError(403, "Your role can't do this.");
    await next();
  };
}
