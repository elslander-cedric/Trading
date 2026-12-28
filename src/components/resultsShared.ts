/** Shared by the week and month views of the US results calendar. */

export const SESSION_GROUPS = [
  { session: "before", title: "Before open" },
  { session: "during", title: "During the day" },
  { session: "after", title: "After close" },
  { session: null, title: "Time not known" },
] as const;

export const dayLabel = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });
