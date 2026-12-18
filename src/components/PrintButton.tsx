"use client";

/** Opens the browser's print dialog; hidden on paper. */
export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-md border border-current/20 px-3 py-1 text-sm font-medium hover:bg-current/5 print:hidden"
    >
      Print
    </button>
  );
}
