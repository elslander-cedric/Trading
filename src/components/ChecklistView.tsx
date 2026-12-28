"use client";

import { LineChart, type ChartSeries } from "@/components/LineChart";
import { earningsWarning } from "@/lib/ideas/checklist";
import type { EvidenceStep, EvidenceVersion } from "@/lib/ideas/model";

const STEPS: { step: EvidenceStep | "fundamentals"; title: string }[] = [
  { step: "results", title: "Upcoming results" },
  { step: "market", title: "Market context" },
  { step: "technicals", title: "Technicals" },
  { step: "fundamentals", title: "Fundamentals" },
  { step: "analysts", title: "Analyst Views" },
  { step: "news", title: "News" },
];

/**
 * The Research Checklist: facts, each with its source and time. The earnings warning
 * is the one item placed above everything else. No score and no verdict.
 */
export function ChecklistView({
  evidence,
  frozen,
  today,
  actBy,
  chart,
  currency,
}: {
  evidence: EvidenceVersion;
  /** False for a live preview that isn't saved yet. */
  frozen: boolean;
  today: string;
  actBy: string | null;
  chart: ChartSeries[] | null;
  currency: string;
}) {
  const warning = earningsWarning(evidence.facts.nextEarnings, today, actBy, evidence.facts.nextEarningsExpected);
  const at = new Date(evidence.gatheredAt).toLocaleString("nl-BE");
  return (
    <div className="space-y-4">
      <p className="text-xs opacity-60">
        {frozen ? `Evidence frozen on ${at}.` : `Live preview from ${at}. It is frozen when you save.`}
      </p>
      {warning && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm font-medium">{warning}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {STEPS.map(({ step, title }) => {
          const items = evidence.items.filter((i) => i.step === step);
          return (
            <section key={step} className="rounded-lg border border-current/10 p-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-70">{title}</h3>
              {items.length === 0 ? (
                <p className="text-sm opacity-50">Not covered yet.</p>
              ) : (
                <dl className="space-y-2 text-sm">
                  {items.map((i, n) => (
                    <div key={`${n}-${i.label}`}>
                      <dt className="text-xs opacity-60">{i.label}</dt>
                      <dd>
                        {i.url ? (
                          <a href={i.url} target="_blank" rel="noreferrer" className="underline decoration-current/30 underline-offset-2 hover:decoration-current">
                            {i.value}
                          </a>
                        ) : (
                          i.value
                        )}
                      </dd>
                      <dd className="text-xs opacity-40">
                        {i.source}
                        {i.asOf.length === 10 ? ` · ${new Date(`${i.asOf}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC" })}` : ""}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          );
        })}
      </div>
      {chart && chart[0]?.points.length > 0 && (
        <LineChart title="Daily close and moving averages, 1 year" series={chart} format={{ kind: "money", currency }} />
      )}
    </div>
  );
}
