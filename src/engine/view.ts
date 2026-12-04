import type { Card } from "./cards";
import { blindNilAllowed, legalPlays, type CompletedTrick, type GameState, type HandResult, type HouseRules, type Phase, type Play, type Seat, type Team } from "./game";

/** What one seat is allowed to know. Other hands are reduced to counts. */
export interface PlayerView {
  seat: Seat;
  rules: HouseRules;
  phase: Phase;
  handNumber: number;
  dealer: Seat;
  scores: [number, number];
  bags: [number, number];
  /** Empty while this seat has not looked at its cards (it may still bid blind nil). */
  hand: Card[];
  handCounts: number[];
  revealed: boolean;
  canBlindNil: boolean;
  bids: (number | null)[];
  blind: boolean[];
  leader: Seat;
  turn: Seat;
  trick: Play[];
  tricks: CompletedTrick[];
  won: number[];
  spadesBroken: boolean;
  history: HandResult[];
  winner: Team | null;
  legal: Card[];
}

export function viewFor(state: GameState, seat: Seat): PlayerView {
  const revealed = state.revealed[seat];
  return {
    seat,
    rules: state.rules,
    phase: state.phase,
    handNumber: state.handNumber,
    dealer: state.dealer,
    scores: [...state.scores],
    bags: [...state.bags],
    hand: revealed ? [...state.hands[seat]] : [],
    handCounts: state.hands.map((h) => h.length),
    revealed,
    canBlindNil: state.phase === "bidding" && blindNilAllowed(state, seat),
    bids: [...state.bids],
    blind: [...state.blind],
    leader: state.leader,
    turn: state.turn,
    trick: [...state.trick],
    tricks: [...state.tricks],
    won: [...state.won],
    spadesBroken: state.spadesBroken,
    history: [...state.history],
    winner: state.winner,
    legal: legalPlays(state, seat)
  };
}
