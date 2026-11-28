import { useEffect, useState, type ReactNode } from 'react';

/**
 * Animation clock: `Date.now()`, refreshed every `ms` while `active`.
 * Use it in a small leaf component so only that leaf re-renders per frame, not a whole screen.
 */
export function useClock(active: boolean, ms = 38) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    // The first value can be up to one frame stale; callers clamp elapsed times at 0.
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}

/** Render-prop form of `useClock`, for inline per-frame bits (timers, progress). */
export function Clock({ active, ms, children }: { active: boolean; ms?: number; children: (now: number) => ReactNode }) {
  return children(useClock(active, ms));
}
