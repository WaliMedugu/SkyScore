// BVN checks through Dojah's Validate BVN endpoint: it confirms the number exists and that the farmer's
// names match, without returning the holder's record. The BVN itself is never stored, only a keyed hash.
import { createHmac } from "node:crypto";
import { config } from "../config.ts";
import { ApiError } from "../util.ts";

export interface BvnResult {
  verified: boolean;
  nameMatch: boolean;
  provider: string;
  reference: string | null;
  message: string;
}

export interface BvnChecker {
  validate(bvn: string, firstName: string, lastName: string): Promise<BvnResult>;
}

/** Names must match at least this well (0–100) for the check to pass. */
const MIN_CONFIDENCE = 80;

class DojahChecker implements BvnChecker {
  async validate(bvn: string, firstName: string, lastName: string): Promise<BvnResult> {
    const q = new URLSearchParams({ bvn, first_name: firstName, last_name: lastName });
    const res = await fetch(`${config.bvn.dojahBaseUrl}/api/v1/kyc/bvn?${q}`, {
      headers: { AppId: config.bvn.dojahAppId, Authorization: config.bvn.dojahSecretKey, accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      entity?: { bvn?: { status: boolean }; first_name?: { status: boolean; confidence_value?: number }; last_name?: { status: boolean; confidence_value?: number } };
    };
    if (res.status === 400 || res.status === 404) return { verified: false, nameMatch: false, provider: "dojah", reference: null, message: data.error ?? "BVN not found." };
    if (res.status === 402) throw new ApiError(503, "The BVN service wallet is empty. Ask an administrator to fund it.");
    if (!res.ok || !data.entity) throw new ApiError(502, "The BVN service didn't answer. Try again shortly.");
    const e = data.entity;
    const nameOk = (f?: { status: boolean; confidence_value?: number }) => !!f?.status && (f.confidence_value ?? 100) >= MIN_CONFIDENCE;
    const nameMatch = nameOk(e.first_name) && nameOk(e.last_name);
    const exists = !!e.bvn?.status;
    return {
      verified: exists && nameMatch,
      nameMatch,
      provider: "dojah",
      reference: null,
      message: !exists ? "BVN not found." : nameMatch ? `BVN matches ${firstName} ${lastName}.` : `The name on this BVN doesn't match ${firstName} ${lastName}.`,
    };
  }
}

let checker: BvnChecker | null | undefined;
/** Swap the checker (the tests use a fake). */
export function useBvnChecker(c: BvnChecker | null) {
  checker = c;
}
export function bvnChecker(): BvnChecker {
  if (checker === undefined) checker = config.bvn.dojahAppId && config.bvn.dojahSecretKey ? new DojahChecker() : null;
  if (!checker) throw new ApiError(503, "BVN checks aren't configured on this server yet.");
  return checker;
}

/** Keyed hash used to stop one BVN being registered to two farmers. */
export const bvnHash = (bvn: string) => createHmac("sha256", `skyscore-bvn:${config.bvnPepper}`).update(bvn).digest("hex");
