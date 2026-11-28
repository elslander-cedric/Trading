/** The periods the Performance comparison and the Trades tab can show. Pure. */

export type Period = { id: string; label: string; from: string; to: string };

/** YTD, 1Y, All, then each earlier calendar year in `dates`, newest first. Dates are ISO. */
export function periods(dates: string[], today: string): Period[] {
  const year = today.slice(0, 4);
  const yearAgo = `${Number(year) - 1}${today.slice(4)}`;
  const first = dates.reduce((min, d) => (d < min ? d : min), today);
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))].sort().reverse();
  return [
    { id: "ytd", label: "YTD", from: `${year}-01-01`, to: today },
    { id: "1y", label: "1Y", from: yearAgo, to: today },
    { id: "all", label: "All", from: first, to: today },
    ...years.filter((y) => y !== year).map((y) => ({ id: y, label: y, from: `${y}-01-01`, to: `${y}-12-31` })),
  ];
}
