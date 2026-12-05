import type { Difficulty } from "../bots/bots";
import type { Card } from "../engine/cards";
import type { PlayerView } from "../engine/view";

export interface SeatDisplay {
  name: string;
  kind: "you" | "human" | "bot";
  connected: boolean;
  /** Short status under the name, e.g. "reconnecting… 21s". */
  note?: string;
  ready?: boolean;
}

/** Everything the table needs, whether the game runs locally or on the server. */
export interface TableModel {
  mode: "solo" | "online";
  view: PlayerView;
  seats: SeatDisplay[];
  difficulty: Difficulty;
  /** Solo only: change the bots' level mid-game (takes effect from their next move). */
  setDifficulty?(d: Difficulty): void;
  /** Solo games: the id the finished game was recorded under, for the game-over record lines. */
  recordId?: string | null;
  nextHandAt: number | null;
  /** Online: the room code, for the header. */
  roomCode?: string;
  isHost: boolean;
  connection?: "online" | "reconnecting";
  bid(bid: number, blind: boolean): void;
  reveal(): void;
  play(card: Card): void;
  ready(): void;
  newGame(): void;
  leave(): void;
}

/** Table positions relative to the viewer: 0 bottom (you), 1 left, 2 top, 3 right. */
export function relativePosition(seat: number, you: number) {
  return (seat - you + 4) % 4;
}

export const POSITION_NAMES = ["bottom", "left", "top", "right"] as const;

/** "You & Juniper" style label for a team, from the viewer's side of the table. */
export function teamName(seats: SeatDisplay[], team: 0 | 1, you: number): string {
  const a = seats[team];
  const b = seats[team + 2];
  const name = (s: SeatDisplay, i: number) => (i === you ? "You" : s.name);
  return `${name(a, team)} & ${name(b, team + 2)}`;
}
