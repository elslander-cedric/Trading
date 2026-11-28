// PROTOTYPE: layout variants for the Portfolio page. Throwaway; see ?variant=A|B|C on "/".
import "server-only";
import { loadYearToDate, type FlexResult } from "@/lib/flex/load-flex";
import { loadPortfolio, type PortfolioResult } from "@/lib/portfolio/load";
import { loadAllocation, loadPerformance, type Analytic } from "@/lib/portfolio/load-analytics";
import type { Allocation, Performance } from "@/lib/portfolio/analytics";

export type PrototypeData = {
  portfolio: PortfolioResult;
  performance: Performance | null;
  allocation: Allocation | null;
  ytd: FlexResult;
};

const valueOf = <T,>(a: Analytic<T>): T | null => (a && a !== "offline" ? a.value : null);

export async function loadEverything(): Promise<PrototypeData> {
  const [portfolio, performance, allocation, ytd] = await Promise.all([
    loadPortfolio(),
    loadPerformance(),
    loadAllocation(),
    loadYearToDate(),
  ]);
  return { portfolio, performance: valueOf(performance), allocation: valueOf(allocation), ytd };
}
