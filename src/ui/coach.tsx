import { useCallback, useSyncExternalStore } from "react";

// First-game coaching: each tip shows once, at the moment it's useful, then never again
// (unless the player asks for the tips back from the menu).
const KEY = "spades.tipsSeen";

function readSeen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeSeen(seen: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(seen));
  } catch {
    /* storage unavailable */
  }
}

let seenNow = readSeen();
const listeners = new Set<() => void>();
function setSeenNow(next: string[]) {
  seenNow = next;
  writeSeen(next);
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function resetTips() {
  setSeenNow([]);
}

export function useCoach() {
  const seen = useSyncExternalStore(subscribe, () => seenNow);
  const dismiss = useCallback((id: string) => {
    if (!seenNow.includes(id)) setSeenNow([...seenNow, id]);
  }, []);
  const dismissAll = useCallback(() => setSeenNow([...new Set([...seenNow, ...ALL_TIPS])]), []);
  return { isSeen: (id: string) => seen.includes(id), dismiss, dismissAll };
}

const ALL_TIPS = ["bid", "play", "scores"];

export function CoachTip({ title, children, onDismiss, onSkipAll, step }: { title: string; children: React.ReactNode; onDismiss: () => void; onSkipAll: () => void; step: string }) {
  return (
    <div className="coach-tip" role="note" aria-label={title}>
      <div className="coach-head">
        <span className="coach-step">{step}</span>
        <strong>{title}</strong>
      </div>
      <p>{children}</p>
      <div className="coach-actions">
        <button className="link-btn" onClick={onSkipAll}>Skip tips</button>
        <button className="pill-btn" onClick={onDismiss}>Got it</button>
      </div>
    </div>
  );
}
