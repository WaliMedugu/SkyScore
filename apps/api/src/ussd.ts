// USSD menu for farmers on any phone. Africa's Talking request/response format:
// in: sessionId, serviceCode, phoneNumber, text ("1*2" = choices so far); out: "CON …" (continue) or "END …".
import type { MonitorResult } from "@skyscore/engine";
import { checkPin } from "./auth.ts";
import { all, json, one } from "./db.ts";
import { payHow, requestCallback } from "./lending.ts";
import { naira } from "./util.ts";
import { moneyOf, type FarmerRow, type LoanRow, type VoucherRow } from "./views.ts";

const OPEN = "('ACTIVE','T2_RELEASED','T2_HELD','RESTRUCTURED','DEFAULTED','ACCEPTED')";
const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Normalise +234 / 234 / 0 prefixes so lookups match the stored 0-prefixed number. */
export function normalisePhone(p: string): string {
  const d = p.replace(/[^\d]/g, "");
  if (d.startsWith("234")) return `0${d.slice(3)}`;
  return d.startsWith("0") ? d : `0${d}`;
}

export async function ussdReply(phoneNumber: string, text: string): Promise<string> {
  const phone = normalisePhone(phoneNumber);
  const farmer = await one<FarmerRow>("SELECT * FROM farmers WHERE phone = ?", phone);
  if (!farmer) return "END This number isn't registered with SkyScore. Visit an Ecobank agent or a SkyScore youth hub to apply.";
  const loan = await one<LoanRow>(`SELECT * FROM loans WHERE farmer_id = ? AND state IN ${OPEN} ORDER BY created_at DESC LIMIT 1`, farmer.id);
  const parts = text ? text.split("*") : [];

  if (parts.length === 0) {
    return `CON SkyScore by Ecobank\nWelcome ${farmer.first_name}\n1. My loan\n2. How to repay\n3. Farm health\n4. My vouchers\n5. Call me back`;
  }
  // Loan details need the farmer's USSD PIN once one is set (someone else may be holding the phone).
  if (["1", "2", "3", "4"].includes(parts[0]) && farmer.ussd_pin_hash) {
    if (parts.length === 1) return "CON Enter your 4-digit SkyScore PIN:";
    if (!checkPin(parts[1], farmer.ussd_pin_hash)) return "END Wrong PIN. For your safety, dial again.";
  }
  switch (parts[0]) {
    case "1": {
      if (!loan) return "END You have no active SkyScore loan. Ask your agent about this season's inputs.";
      const { outstanding } = await moneyOf(loan.id);
      return `END ${loan.crop[0].toUpperCase()}${loan.crop.slice(1)} input loan\nOwed: ${naira(outstanding)}\nDue: ${fmt(loan.due_date)}\nStatus: ${loan.state.replace("_", " ").toLowerCase()}`;
    }
    case "2": {
      if (!loan) return "END You have no loan to repay.";
      const { outstanding } = await moneyOf(loan.id);
      return `END You owe ${naira(outstanding)}.\n${payHow(loan)}\nYou will get an SMS when it is received.`;
    }
    case "3": {
      if (!loan) return "END Farm health is shown for active loans.";
      const m = json<MonitorResult>(loan.monitor);
      if (!m) return "END We haven't checked your farm from space yet. Try again tomorrow.";
      const ndvi = m.latestNdvi !== null ? ` Greenness ${m.latestNdvi.toFixed(2)}.` : "";
      return `END Farm health: ${m.health.toLowerCase().replace("_", " ")}.${ndvi}\n${m.summary}`;
    }
    case "4": {
      if (!loan) return "END You have no vouchers.";
      const vs = await all<VoucherRow>("SELECT * FROM vouchers WHERE loan_id = ? ORDER BY tranche", loan.id);
      const lines = vs.map((v) => `${v.code} (${v.status === "HELD" ? "on hold" : v.status.toLowerCase()}): ${naira(v.amount)}`);
      return `END ${lines.join("\n") || "No vouchers."}`;
    }
    case "5":
      await requestCallback(farmer, loan?.id ?? null);
      return "END Thank you. Your SkyScore agent will call you back.";
    default:
      return "END Invalid choice. Dial again.";
  }
}
