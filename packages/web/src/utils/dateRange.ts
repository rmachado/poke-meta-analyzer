export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Compute a rolling ISO date window ending at `now` (e.g. `"2026-12-04 to 2027-01-01"`).
 * Always called dynamically inside component initialization rather than at module load.
 */
export function computeDefaultDateRange(days = 28, now: Date = new Date()): string {
  const end = formatIsoDate(now);
  const start = formatIsoDate(new Date(now.getTime() - days * 86_400_000));
  return `${start} to ${end}`;
}
