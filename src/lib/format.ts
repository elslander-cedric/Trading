export function money(value: number, currency: string, digits = 2): string {
  return new Intl.NumberFormat("nl-BE", {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function signedMoney(value: number, currency: string): string {
  return new Intl.NumberFormat("nl-BE", {
    style: "currency",
    currency,
    signDisplay: "exceptZero",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function num(value: number, digits = 2): string {
  return new Intl.NumberFormat("nl-BE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function pnlClass(value: number | null): string {
  if (value === null || value === 0) return "";
  return value > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400";
}

export function pct(value: number, digits = 1, signed = false): string {
  return new Intl.NumberFormat("nl-BE", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(value);
}
