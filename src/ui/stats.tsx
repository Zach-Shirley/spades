import { useState, useSyncExternalStore } from "react";
import type { Difficulty } from "../bots/bots";
import type { GameState } from "../engine/game";
import { Dialog } from "./panels";

// Your record against the bots: kept on this device, updated once when each solo game ends.
const KEY = "spades.record";
const LEVELS: readonly Difficulty[] = ["easy", "normal", "hard"];
const LEVEL_NAMES: Record<Difficulty, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };

export interface CareerRecord {
  version: 1;
  games: number;
  wins: number;
  byLevel: Record<Difficulty, { games: number; wins: number }>;
  streak: number;
  bestStreak: number;
  bestScore: number | null;
  bestHand: number | null;
  hands: number;
  bids: number;
  bidsMade: number;
  nils: number;
  nilsMade: number;
  blindNils: number;
  blindNilsMade: number;
  /** Cutthroat only: finishes in first, second and third place. */
  places: [number, number, number];
  lastGame: string | null;
}

/** What one finished game adds to the record. */
export interface GameSummary {
  id: string;
  level: Difficulty;
  won: boolean;
  place: number | null;
  score: number;
  hands: number;
  bids: number;
  bidsMade: number;
  nils: number;
  nilsMade: number;
  blindNils: number;
  blindNilsMade: number;
  bestHand: number | null;
}

/** What the game-over screen says about the game that just ended. */
export interface RecordNews {
  id: string;
  level: Difficulty;
  won: boolean;
  streak: number;
  newBestScore: boolean;
  newBestStreak: boolean;
  newBestHand: boolean;
  levelGames: number;
  levelWins: number;
}

function emptyRecord(): CareerRecord {
  return {
    version: 1,
    games: 0,
    wins: 0,
    byLevel: { easy: { games: 0, wins: 0 }, normal: { games: 0, wins: 0 }, hard: { games: 0, wins: 0 } },
    streak: 0,
    bestStreak: 0,
    bestScore: null,
    bestHand: null,
    hands: 0,
    bids: 0,
    bidsMade: 0,
    nils: 0,
    nilsMade: 0,
    blindNils: 0,
    blindNilsMade: 0,
    places: [0, 0, 0],
    lastGame: null
  };
}

function readRecord(): CareerRecord {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<CareerRecord> | null;
    if (!raw || raw.version !== 1) return emptyRecord();
    const base = emptyRecord();
    return { ...base, ...raw, byLevel: { ...base.byLevel, ...raw.byLevel }, places: raw.places ?? base.places };
  } catch {
    return emptyRecord();
  }
}

let current = readRecord();
let news: RecordNews | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function commit(next: CareerRecord) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: the record lasts until the page closes */
  }
  listeners.forEach((l) => l());
}

export function recordGame(g: GameSummary) {
  const r = current;
  if (r.lastGame === g.id || news?.id === g.id) return;
  const level = r.byLevel[g.level];
  const streak = g.won ? r.streak + 1 : 0;
  const newBestScore = r.games > 0 && (r.bestScore === null || g.score > r.bestScore);
  const newBestHand = r.games > 0 && g.bestHand !== null && (r.bestHand === null || g.bestHand > r.bestHand);
  const places: [number, number, number] = [...r.places];
  if (g.place !== null) places[g.place - 1] += 1;
  const next: CareerRecord = {
    ...r,
    games: r.games + 1,
    wins: r.wins + (g.won ? 1 : 0),
    byLevel: { ...r.byLevel, [g.level]: { games: level.games + 1, wins: level.wins + (g.won ? 1 : 0) } },
    streak,
    bestStreak: Math.max(r.bestStreak, streak),
    bestScore: r.bestScore === null ? g.score : Math.max(r.bestScore, g.score),
    bestHand: g.bestHand === null ? r.bestHand : r.bestHand === null ? g.bestHand : Math.max(r.bestHand, g.bestHand),
    hands: r.hands + g.hands,
    bids: r.bids + g.bids,
    bidsMade: r.bidsMade + g.bidsMade,
    nils: r.nils + g.nils,
    nilsMade: r.nilsMade + g.nilsMade,
    blindNils: r.blindNils + g.blindNils,
    blindNilsMade: r.blindNilsMade + g.blindNilsMade,
    places,
    lastGame: g.id
  };
  news = {
    id: g.id,
    level: g.level,
    won: g.won,
    streak,
    newBestScore,
    newBestStreak: g.won && streak > 1 && streak > r.bestStreak,
    newBestHand,
    levelGames: level.games + 1,
    levelWins: level.wins + (g.won ? 1 : 0)
  };
  commit(next);
}

export function resetRecord() {
  news = null;
  commit(emptyRecord());
}

export function getRecord(): CareerRecord {
  return current;
}

export function useRecord(): CareerRecord {
  return useSyncExternalStore(subscribe, getRecord);
}

/** The news about the game with this id, once it has been recorded. */
export function useRecordNews(id: string | null): RecordNews | null {
  const n = useSyncExternalStore(subscribe, () => news);
  return n && n.id === id ? n : null;
}

export function gameId(state: GameState): string {
  return `${state.seed}:${state.history.length}:${state.scores.join(",")}`;
}

/** Your side of a finished game: your team's contracts and your own nils. */
export function summarize(state: GameState, level: Difficulty): GameSummary {
  const mine = state.history.map((h) => h.teams[0]);
  const nils = state.history.flatMap((h) => h.teams[0].nils.filter((n) => n.seat === 0));
  const open = nils.filter((n) => !n.blind);
  const blind = nils.filter((n) => n.blind);
  return {
    id: gameId(state),
    level,
    won: state.winner === 0,
    place: null,
    score: state.scores[0],
    hands: state.history.length,
    bids: mine.filter((t) => t.made !== null).length,
    bidsMade: mine.filter((t) => t.made === true).length,
    nils: open.length,
    nilsMade: open.filter((n) => n.made).length,
    blindNils: blind.length,
    blindNilsMade: blind.filter((n) => n.made).length,
    bestHand: mine.length ? Math.max(...mine.map((t) => t.points)) : null
  };
}

const pct = (a: number, b: number) => (b === 0 ? "–" : `${Math.round((100 * a) / b)}%`);

export function RecordDialog({ onClose }: { onClose: () => void }) {
  const r = useRecord();
  const [confirm, setConfirm] = useState(false);
  const tiles: [string, string, string?][] = [
    ["Games", String(r.games), r.hands ? `${r.hands} hands` : undefined],
    ["Wins", String(r.wins), r.games ? pct(r.wins, r.games) : undefined],
    ["Win streak", String(r.streak), `best ${r.bestStreak}`],
    ["Best final score", r.bestScore === null ? "–" : String(r.bestScore)],
    ["Best hand", r.bestHand === null ? "–" : `${r.bestHand > 0 ? "+" : ""}${r.bestHand}`],
    ["Team contracts made", `${r.bidsMade}/${r.bids}`, pct(r.bidsMade, r.bids)],
    ["Nils made", `${r.nilsMade}/${r.nils}`, r.nils ? pct(r.nilsMade, r.nils) : undefined],
    ["Blind nils made", `${r.blindNilsMade}/${r.blindNils}`, r.blindNils ? pct(r.blindNilsMade, r.blindNils) : undefined]
  ];
  return (
    <Dialog title="Your record" onClose={onClose} wide className="record-dialog">
      <p className="dialog-sub">Solo games against the bots, kept on this device. A game counts when it ends.</p>
      {r.games === 0 ? (
        <p className="center muted record-empty">No finished games yet. Finish one and it shows up here.</p>
      ) : (
        <>
          <div className="record-tiles">
            {tiles.map(([label, value, sub]) => (
              <div key={label} className="record-tile">
                <span className="record-label">{label}</span>
                <strong className="record-value">{value}</strong>
                {sub && <span className="record-sub">{sub}</span>}
              </div>
            ))}
          </div>
          <table className="summary-table record-levels">
            <thead>
              <tr>
                <th>Bot level</th>
                <th>Games</th>
                <th>Wins</th>
                <th>Win rate</th>
              </tr>
            </thead>
            <tbody>
              {LEVELS.map((l) => (
                <tr key={l}>
                  <td>{LEVEL_NAMES[l]}</td>
                  <td>{r.byLevel[l].games}</td>
                  <td>{r.byLevel[l].wins}</td>
                  <td>{pct(r.byLevel[l].wins, r.byLevel[l].games)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="dialog-actions">
        <button className="primary-btn" onClick={onClose}>Done</button>
        {r.games > 0 &&
          (confirm ? (
            <button className="secondary-btn danger" onClick={() => { resetRecord(); setConfirm(false); }}>Erase it: this can't be undone</button>
          ) : (
            <button className="secondary-btn" onClick={() => setConfirm(true)}>Reset record</button>
          ))}
      </div>
    </Dialog>
  );
}

/** Lines on the game-over screen: new bests, the streak and the record at this bot level. */
export function GameOverRecord({ id }: { id: string | null }) {
  const n = useRecordNews(id);
  if (!n) return null;
  const notes: string[] = [];
  if (n.newBestScore) notes.push("New best final score!");
  if (n.newBestHand) notes.push("New best single hand!");
  if (n.newBestStreak) notes.push(`New best win streak: ${n.streak}!`);
  else if (n.won && n.streak > 1) notes.push(`${n.streak} wins in a row.`);
  return (
    <div className="record-news">
      {notes.map((t) => (
        <span key={t} className="record-badge">{t}</span>
      ))}
      <span className="record-line">
        Against {LEVEL_NAMES[n.level]} bots: {n.levelWins} win{n.levelWins === 1 ? "" : "s"} in {n.levelGames} game{n.levelGames === 1 ? "" : "s"}
      </span>
    </div>
  );
}
