import { Suspense } from "react";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Tabs } from "@/components/Tabs";
import { AllocationSection, PerformanceSection, TypeComparisonSection, YearToDateSection } from "./AnalyticsSections";
import { IdeasSection } from "./IdeasSection";
import { OptionsSection } from "./OptionsSection";
import { OrdersSection } from "./OrdersSection";
import { TradesSection } from "./TradesSection";
import { PositionsSection, StatusLine, TotalsSection } from "./PortfolioSections";
import { RebalanceSection } from "./RebalanceSection";
import { YearStatementsSection } from "./TaxSection";
import { BackendStatusLine } from "./BackendStatus";
import { CostsSection } from "./CostsSection";
import { ExportSection } from "./ExportSection";
import { DividendProjectionSection } from "./DividendProjectionSection";
import { ResultsCalendar } from "@/components/ResultsCalendar";
import { ResultsSection } from "./ResultsSection";
import { TradingModeHeader } from "./TradingModeHeader";

const REFRESH_SECONDS = 15;

const loading = (what: string) => <p className="opacity-60">Loading {what}…</p>;

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-8">
      <header className="mb-4 flex items-start justify-between gap-4">
        <h1 className="text-2xl font-semibold">Portfolio</h1>
        <Suspense
          fallback={
            <span className="rounded-full border border-current/20 px-3 py-1 text-xs font-medium uppercase tracking-wide opacity-70">Read-only</span>
          }
        >
          <TradingModeHeader />
        </Suspense>
      </header>
      <div className="mb-6">
        <Suspense fallback={loading("the Account")}>
          <StatusLine refreshSeconds={REFRESH_SECONDS} />
        </Suspense>
        <Suspense fallback={null}>
          <BackendStatusLine />
        </Suspense>
      </div>
      <Tabs
        tabs={[
          {
            id: "overview",
            label: "Overview",
            content: (
              <div className="space-y-10">
                <Suspense fallback={loading("totals")}>
                  <TotalsSection />
                </Suspense>
                <Suspense fallback={loading("allocation")}>
                  <AllocationSection />
                </Suspense>
                <Suspense fallback={loading("upcoming results")}>
                  <ResultsSection />
                </Suspense>
              </div>
            ),
          },
          {
            id: "positions",
            label: "Positions",
            content: (
              <Suspense fallback={loading("positions")}>
                <PositionsSection />
              </Suspense>
            ),
          },
          {
            id: "performance",
            label: "Performance",
            content: (
              <div className="space-y-10">
                <Suspense fallback={loading("performance")}>
                  <PerformanceSection />
                </Suspense>
                <Suspense fallback={loading("P&L per type")}>
                  <TypeComparisonSection />
                </Suspense>
                <Suspense fallback={loading("costs and charges")}>
                  <CostsSection />
                </Suspense>
              </div>
            ),
          },
          {
            id: "trades",
            label: "Trades",
            content: (
              <Suspense fallback={loading("trades")}>
                <TradesSection />
              </Suspense>
            ),
          },
          {
            id: "ideas",
            label: "Ideas",
            content: (
              <Suspense fallback={loading("Trade Ideas")}>
                <IdeasSection />
              </Suspense>
            ),
          },
          {
            id: "results",
            label: "Results",
            content: <ResultsCalendar />,
          },
          {
            id: "options",
            label: "Options",
            content: (
              <Suspense fallback={loading("the Option Chain")}>
                <OptionsSection />
              </Suspense>
            ),
          },
          {
            id: "orders",
            label: "Orders",
            content: (
              <Suspense fallback={loading("orders")}>
                <OrdersSection />
              </Suspense>
            ),
          },
          {
            id: "rebalance",
            label: "Rebalance",
            content: (
              <Suspense fallback={loading("rebalancing")}>
                <RebalanceSection />
              </Suspense>
            ),
          },
          {
            id: "income",
            label: "Income",
            content: (
              <div className="space-y-10">
                <Suspense fallback={loading("this year's Flex report")}>
                  <YearToDateSection />
                </Suspense>
                <Suspense fallback={loading("Year Statements")}>
                  <YearStatementsSection />
                </Suspense>
                <Suspense fallback={null}>
                  <ExportSection kinds={["cash-movements"]} />
                </Suspense>
                <Suspense fallback={loading("projected dividends")}>
                  <DividendProjectionSection />
                </Suspense>
              </div>
            ),
          },
        ]}
      />
      <AutoRefresh seconds={REFRESH_SECONDS} />
    </main>
  );
}
