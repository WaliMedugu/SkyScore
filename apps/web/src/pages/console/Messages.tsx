import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { date, time } from "../../lib/format";
import type { Sms } from "../../lib/types";
import { Empty, Loading, Pill } from "../../components/chrome";
import { PageHead } from "./Layout";

const STATUS_TONE: Record<Sms["status"], string> = { SENT: "HEALTHY", QUEUED: "WATCH", FAILED: "STRESS" };

export function Messages() {
  const [phone, setPhone] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["sms", phone], queryFn: () => api<Sms[]>(`/sms?limit=300${phone ? `&phone=${phone}` : ""}`), refetchInterval: 10_000 });
  const failed = data?.filter((m) => m.status === "FAILED").length ?? 0;
  return (
    <div>
      <PageHead label="SMS log" title="Every message sent to a farmer, with its delivery status.">
        <input className="input" style={{ width: 220 }} placeholder="Filter by phone" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} aria-label="Filter by phone" />
      </PageHead>
      {failed > 0 && (
        <p className="pad-lg err" style={{ paddingBottom: 0 }}>
          {failed} of the messages below could not be delivered. Check the SMS provider settings and balance.
        </p>
      )}
      {isLoading ? (
        <Loading />
      ) : !data?.length ? (
        <Empty>No messages yet.</Empty>
      ) : (
        <div className="pad-lg stack gap-12" style={{ maxWidth: 860 }}>
          {data.map((m) => (
            <div key={m.id} className="row gap-16" style={{ alignItems: "flex-start" }}>
              <div className="stack gap-4" style={{ width: 150, flex: "none" }}>
                <span className="mono" style={{ fontSize: 13 }}>
                  {m.to_phone}
                </span>
                <span className="label faint">
                  {date(m.created_at)} {time(m.created_at)}
                </span>
              </div>
              <div className="bubble grow">
                {m.body}
                <div className="row gap-8 wrap" style={{ marginTop: 6 }}>
                  <Pill status={m.kind === "ALERT" ? "STRESS" : "HEALTHY"} label={m.kind} />
                  <Pill status={STATUS_TONE[m.status]} label={`${m.status.toLowerCase()}${m.provider ? ` · ${m.provider}` : ""}`} />
                </div>
                {m.error && (
                  <div className="label faint" style={{ marginTop: 6 }}>
                    {m.error}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
