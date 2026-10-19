// Outgoing SMS through Termii or Africa's Talking. Every message is logged with its delivery status;
// one-time codes are stored masked. Without a configured provider nothing is sent and the caller is told so.
import { config } from "../config.ts";
import { afterCommit, all, now, one, run } from "../db.ts";
import { ApiError } from "../util.ts";

export type SmsKind = "OTP" | "APPROVED" | "DECLINED" | "VOUCHER" | "REDEEMED" | "TRANCHE" | "ALERT" | "REMINDER" | "RECEIPT" | "INFO" | "COLLECTIVE";

export interface SmsResult {
  provider: string;
  messageId: string | null;
}

/** A gateway that delivers one message to a Nigerian number (local 0-format in, international out). */
export interface SmsGateway {
  readonly name: string;
  send(to: string, body: string): Promise<SmsResult>;
}

const international = (phone: string) => (phone.startsWith("0") ? `234${phone.slice(1)}` : phone.replace(/^\+/, ""));

class TermiiGateway implements SmsGateway {
  readonly name = "termii";
  async send(to: string, body: string): Promise<SmsResult> {
    const res = await fetch(`${config.sms.termiiBaseUrl}/api/sms/send`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        api_key: config.sms.termiiApiKey,
        to: international(to),
        from: config.sms.senderId,
        sms: body,
        type: "plain",
        channel: config.sms.termiiChannel,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { message_id?: string; message?: string };
    if (!res.ok || !data.message_id) throw new Error(data.message ?? `Termii answered ${res.status}`);
    return { provider: this.name, messageId: String(data.message_id) };
  }
}

class AfricasTalkingGateway implements SmsGateway {
  readonly name = "africastalking";
  async send(to: string, body: string): Promise<SmsResult> {
    const form = new URLSearchParams({ username: config.sms.atUsername, to: `+${international(to)}`, message: body });
    if (config.sms.senderId) form.set("from", config.sms.senderId);
    const res = await fetch("https://api.africastalking.com/version1/messaging", {
      method: "POST",
      headers: { apiKey: config.sms.atApiKey, accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { SMSMessageData?: { Message?: string; Recipients?: { statusCode: number; status: string; messageId: string }[] } };
    const r = data.SMSMessageData?.Recipients?.[0];
    // 100 Processed, 101 Sent, 102 Queued; anything else was rejected.
    if (!res.ok || !r || ![100, 101, 102].includes(r.statusCode)) throw new Error(r?.status ?? data.SMSMessageData?.Message ?? `Africa's Talking answered ${res.status}`);
    return { provider: this.name, messageId: r.messageId };
  }
}

let gateway: SmsGateway | null | undefined;
/** Swap the gateway (the tests record messages instead of sending them). */
export function useSmsGateway(g: SmsGateway | null) {
  gateway = g;
}
function configured(): SmsGateway | null {
  if (gateway !== undefined) return gateway;
  const s = config.sms;
  if (s.provider === "termii" && s.termiiApiKey) return (gateway = new TermiiGateway());
  if (s.provider === "africastalking" && s.atUsername && s.atApiKey) return (gateway = new AfricasTalkingGateway());
  return (gateway = null);
}
export const smsConfigured = () => configured() !== null;

/** One-time codes never sit in the log in clear text. */
const redact = (body: string, kind: SmsKind) => (kind === "OTP" ? body.replace(/\b\d{6}\b/g, "••••••") : body);

async function deliver(id: number, to: string, body: string) {
  const g = configured();
  if (!g) {
    await run("UPDATE sms SET status = 'FAILED', error = ? WHERE id = ?", "No SMS provider is configured.", id);
    return false;
  }
  try {
    const r = await g.send(to, body);
    await run("UPDATE sms SET status = 'SENT', provider = ?, provider_message_id = ? WHERE id = ?", r.provider, r.messageId, id);
    return true;
  } catch (e) {
    await run("UPDATE sms SET status = 'FAILED', provider = ?, error = ? WHERE id = ?", g.name, e instanceof Error ? e.message.slice(0, 300) : String(e), id);
    return false;
  }
}

/** A farmer who asked for no SMS. */
const smsOff = async (to: string) => !!(await one("SELECT 1 FROM farmers WHERE phone = ? AND NOT sms_ok", to));

/**
 * Queue a notification. It is logged now and sent once the surrounding transaction commits, so a slow
 * gateway never holds a database connection. Delivery failures are recorded, not thrown.
 */
export async function sendSms(to: string, body: string, kind: SmsKind) {
  if (await smsOff(to)) {
    await run("INSERT INTO sms(to_phone, kind, body, status, error, created_at) VALUES(?,?,?,?,?,?)", to, kind, redact(body, kind), "FAILED", "SMS is switched off for this farmer.", now());
    return;
  }
  const row = await one<{ id: number }>("INSERT INTO sms(to_phone, kind, body, status, created_at) VALUES(?,?,?,?,?) RETURNING id", to, kind, redact(body, kind), "QUEUED", now());
  await afterCommit(async () => {
    await deliver(row!.id, to, body);
  });
}

/** Send a message that must arrive (a consent code): fails loudly if it can't be sent. */
export async function sendSmsNow(to: string, body: string, kind: SmsKind) {
  if (await smsOff(to)) throw new ApiError(409, "SMS is switched off for this farmer. Record a signed consent form instead.");
  if (!smsConfigured()) throw new ApiError(503, "SMS isn't configured on this server yet, so the code can't be sent.");
  const row = await one<{ id: number }>("INSERT INTO sms(to_phone, kind, body, status, created_at) VALUES(?,?,?,?,?) RETURNING id", to, kind, redact(body, kind), "QUEUED", now());
  if (!(await deliver(row!.id, to, body))) throw new ApiError(502, "The SMS provider didn't accept the message. Try again in a minute.");
}

export async function smsFor(phone?: string, limit = 50) {
  return phone
    ? all("SELECT id, to_phone, kind, body, provider, status, error, created_at FROM sms WHERE to_phone = ? ORDER BY id DESC LIMIT ?", phone, limit)
    : all("SELECT id, to_phone, kind, body, provider, status, error, created_at FROM sms ORDER BY id DESC LIMIT ?", limit);
}
