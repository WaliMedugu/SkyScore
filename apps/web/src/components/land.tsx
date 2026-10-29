// Land check: land use each year as stacked bars, and the report's findings.
import type { LandFlag, LandYear } from "@skyscore/engine";
import { pct } from "../lib/format";

/** Impact Observatory's own legend colours, so the bars match the source maps. */
const CLASS_COLOR: Record<string, string> = {
  "Built area": "#c4281b",
  Crops: "#e49635",
  Trees: "#397d49",
  Rangeland: "#e3e2c3",
  "Bare ground": "#a59b8f",
  Water: "#419bdf",
  "Flooded vegetation": "#7a87c6",
  "Snow and ice": "#a8ebff",
  Clouds: "#616161",
};
const ORDER = ["Built area", "Bare ground", "Crops", "Rangeland", "Trees", "Flooded vegetation", "Water", "Clouds", "Snow and ice"];

export function LandUseBars({ years }: { years: LandYear[] }) {
  if (!years.length) return <p className="muted">No yearly land-cover maps cover this plot.</p>;
  const seen = ORDER.filter((k) => years.some((y) => (y.classes[k] ?? 0) >= 0.01));
  return (
    <div className="stack gap-8">
      {years.map((y) => (
        <div key={y.year} className="row gap-12" style={{ alignItems: "center" }}>
          <span className="mono" style={{ width: 40 }}>
            {y.year}
          </span>
          <div
            role="img"
            aria-label={`${y.year}: ${seen.map((k) => `${k} ${pct(y.classes[k] ?? 0)}`).join(", ")}`}
            style={{ display: "flex", flex: 1, height: 18, borderRadius: 3, overflow: "hidden", background: "var(--bg-2)" }}
          >
            {seen.map((k) => (
              <span key={k} title={`${k}: ${pct(y.classes[k] ?? 0)}`} style={{ width: `${(y.classes[k] ?? 0) * 100}%`, background: CLASS_COLOR[k] }} />
            ))}
          </div>
          <span className="label faint" style={{ width: 110, textAlign: "right" }}>
            {y.main}
          </span>
        </div>
      ))}
      <div className="row wrap gap-12" style={{ marginTop: 4 }}>
        {seen.map((k) => (
          <span key={k} className="row gap-4 label faint" style={{ alignItems: "center" }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: CLASS_COLOR[k], display: "inline-block" }} />
            {k}
          </span>
        ))}
      </div>
    </div>
  );
}

const FLAG_COLOR: Record<LandFlag["level"], string> = { good: "var(--healthy)", info: "var(--sky)", warn: "var(--watch)" };

export function LandFlags({ flags }: { flags: LandFlag[] }) {
  return (
    <ul className="stack gap-8" style={{ listStyle: "none", padding: 0, margin: 0 }}>
      {flags.map((f) => (
        <li key={f.kind} className="row gap-8" style={{ alignItems: "baseline", fontSize: 14 }}>
          <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: FLAG_COLOR[f.level], flex: "none", transform: "translateY(-1px)" }} />
          <span>{f.text}</span>
        </li>
      ))}
    </ul>
  );
}
