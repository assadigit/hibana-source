// P&T pack (Session 3): the project check-in reminder's domain rule — pure, shared,
// and unit-tested at the boundaries. UTC epoch math only (timestamps are stored as
// UTC ISO strings, rule 3 — calendar/TZ conversion happens at render time, never in
// comparisons), so the due check is timezone-safe by construction.
export const CHECK_IN_INTERVAL_DAYS = 14
const INTERVAL_MS = CHECK_IN_INTERVAL_DAYS * 24 * 3600 * 1000

// The due cutoff as a UTC ISO string — the SQL twin (dashboard.ts's due query)
// compares against this, so the interval has exactly ONE definition.
export const checkInDueCutoffIso = (now: Date = new Date()): string =>
  new Date(now.getTime() - INTERVAL_MS).toISOString()

// isDue = now >= last_checked_at + interval (pack §03.4).
// NULL last_checked_at was never opened since the feature shipped — the reminder
// then reads creation as the implicit first check-in (a project created yesterday is
// not "due"; the owner obviously knows its state). A project row with NEITHER stamp
// is malformed and reads as due (a missing stamp can never prove a check-in).
export const isCheckInDue = (
  lastCheckedAt: string | null | undefined,
  createdAt: string | null | undefined,
  now: Date = new Date(),
): boolean => {
  const stamp = lastCheckedAt ?? createdAt
  if (!stamp) return true
  const ts = Date.parse(stamp)
  if (Number.isNaN(ts)) return true
  return now.getTime() >= ts + INTERVAL_MS
}
