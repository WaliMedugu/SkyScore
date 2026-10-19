// Staff accounts: an administrator creates them (there is no public sign-up). Identity lives in Supabase
// Auth; role, dealer link and status live in `profiles`. New accounts get a one-time password that must be
// changed at first sign-in.
import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { ProfileRow, Role } from "./auth.ts";
import { config } from "./config.ts";
import { all, logEvent, now, one, run, tx } from "./db.ts";
import { ApiError, conflict, notFound } from "./util.ts";

/** The parts of the Supabase Auth admin API SkyScore uses. */
export interface AuthAdmin {
  createUser(email: string, password: string, fullName: string): Promise<{ id: string }>;
  setPassword(userId: string, password: string): Promise<void>;
  setBanned(userId: string, banned: boolean): Promise<void>;
}

class SupabaseAuthAdmin implements AuthAdmin {
  private client = createClient(config.supabaseUrl, config.supabaseSecretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  async createUser(email: string, password: string, fullName: string) {
    const { data, error } = await this.client.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
    if (error || !data.user) {
      if (/already/i.test(error?.message ?? "")) throw conflict("An account with this email already exists.");
      throw new ApiError(502, `Supabase Auth refused the account: ${error?.message ?? "no user returned"}`);
    }
    return { id: data.user.id };
  }
  async setPassword(userId: string, password: string) {
    const { error } = await this.client.auth.admin.updateUserById(userId, { password });
    if (error) throw new ApiError(502, `Supabase Auth refused the password change: ${error.message}`);
  }
  async setBanned(userId: string, banned: boolean) {
    // A deactivated account can't obtain new sessions either.
    const { error } = await this.client.auth.admin.updateUserById(userId, { ban_duration: banned ? "876000h" : "none" });
    if (error) throw new ApiError(502, `Supabase Auth refused the change: ${error.message}`);
  }
}

let admin: AuthAdmin | null = null;
/** Swap the admin client (the tests use a fake). */
export function useAuthAdmin(a: AuthAdmin) {
  admin = a;
}
function authAdmin(): AuthAdmin {
  if (!admin) {
    if (!config.supabaseUrl || !config.supabaseSecretKey) throw new ApiError(503, "Staff administration needs SUPABASE_URL and SUPABASE_SECRET_KEY on the server.");
    admin = new SupabaseAuthAdmin();
  }
  return admin;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
/** A one-time password in readable groups, e.g. "k7Qm-Xp3a-9WtR-4". */
export function temporaryPassword() {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${group()}-${group()}-${group()}-${randomInt(10)}`;
}

export function profileDto(p: ProfileRow & { dealer_name?: string | null }) {
  return {
    id: p.id,
    email: p.email,
    name: p.full_name,
    phone: p.phone,
    role: p.role,
    dealerId: p.dealer_id,
    dealerName: p.dealer_name ?? null,
    title: p.title,
    active: p.active,
    mustChangePassword: p.must_change_password,
    createdAt: p.created_at,
  };
}

export async function listStaff() {
  const rows = await all<ProfileRow & { dealer_name: string | null }>(
    "SELECT p.*, d.name AS dealer_name FROM profiles p LEFT JOIN dealers d ON d.id = p.dealer_id ORDER BY p.active DESC, p.role, p.full_name",
  );
  return rows.map(profileDto);
}

async function getProfile(id: string) {
  const p = await one<ProfileRow>("SELECT * FROM profiles WHERE id = ?", id);
  if (!p) throw notFound("Staff member");
  return p;
}

async function checkDealer(role: Role, dealerId: string | null | undefined) {
  if (role !== "dealer") return null;
  if (!dealerId) throw new ApiError(422, "Choose the agro-dealer this account belongs to.");
  if (!(await one("SELECT 1 FROM dealers WHERE id = ? AND active", dealerId))) throw new ApiError(422, "That agro-dealer doesn't exist or is inactive.");
  return dealerId;
}

export interface StaffInput {
  email: string;
  fullName: string;
  role: Role;
  phone?: string;
  title?: string;
  dealerId?: string | null;
}

/** Create a staff account. The one-time password is returned once, for the administrator to hand over. */
export async function createStaff(input: StaffInput, actorId: string | null) {
  const email = input.email.trim().toLowerCase();
  if (await one("SELECT 1 FROM profiles WHERE email = ?", email)) throw conflict("An account with this email already exists.");
  const dealerId = await checkDealer(input.role, input.dealerId);
  const password = temporaryPassword();
  const { id } = await authAdmin().createUser(email, password, input.fullName);
  await tx(async () => {
    await run(
      "INSERT INTO profiles(id, full_name, email, phone, role, dealer_id, title, active, must_change_password, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      id,
      input.fullName.trim(),
      email,
      input.phone ?? null,
      input.role,
      dealerId,
      input.title ?? null,
      true,
      true,
      now(),
      now(),
    );
    await logEvent("staff", id, "CREATED", `${input.fullName} added as ${input.role}.`, actorId);
  });
  return { staff: profileDto(await getProfile(id)), temporaryPassword: password };
}

export interface StaffPatch {
  fullName?: string;
  phone?: string | null;
  title?: string | null;
  role?: Role;
  dealerId?: string | null;
  active?: boolean;
}

export async function updateStaff(id: string, patch: StaffPatch, actorId: string) {
  const p = await getProfile(id);
  if (id === actorId && (patch.active === false || (patch.role && patch.role !== p.role))) throw conflict("You can't deactivate yourself or change your own role.");
  const role = patch.role ?? p.role;
  const dealerId = role === "dealer" ? await checkDealer(role, patch.dealerId === undefined ? p.dealer_id : patch.dealerId) : null;
  if (patch.active !== undefined && patch.active !== p.active) await authAdmin().setBanned(id, !patch.active);
  await run(
    "UPDATE profiles SET full_name = ?, phone = ?, title = ?, role = ?, dealer_id = ?, active = ?, updated_at = ? WHERE id = ?",
    patch.fullName?.trim() ?? p.full_name,
    patch.phone === undefined ? p.phone : patch.phone,
    patch.title === undefined ? p.title : patch.title,
    role,
    dealerId,
    patch.active ?? p.active,
    now(),
    id,
  );
  const changes = Object.keys(patch).join(", ");
  await logEvent("staff", id, patch.active === false ? "DEACTIVATED" : "UPDATED", `${p.full_name}: ${changes} changed.`, actorId, patch);
  return profileDto(await getProfile(id));
}

/** Issue a new one-time password (the old one stops working). */
export async function resetStaffPassword(id: string, actorId: string) {
  const p = await getProfile(id);
  const password = temporaryPassword();
  await authAdmin().setPassword(id, password);
  await run("UPDATE profiles SET must_change_password = true, updated_at = ? WHERE id = ?", now(), id);
  await logEvent("staff", id, "PASSWORD_RESET", `One-time password issued for ${p.full_name}.`, actorId);
  return { staff: profileDto(await getProfile(id)), temporaryPassword: password };
}

/** The signed-in user replaced their one-time password. */
export async function passwordChanged(id: string) {
  await run("UPDATE profiles SET must_change_password = false, updated_at = ? WHERE id = ?", now(), id);
}
