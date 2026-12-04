import { SPADES, fullDeck, isCard, rankOf, sortHand, suitOf, type Card, type Suit } from "./cards";
import { nextRandom } from "./rng";

export type Seat = 0 | 1 | 2 | 3;
export type Team = 0 | 1;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];
export const TEAMS: readonly Team[] = [0, 1];

/** Play moves clockwise: the player to a seat's left is seat + 1. Partners sit across. */
export const leftOf = (seat: Seat): Seat => ((seat + 1) % 4) as Seat;
export const partnerOf = (seat: Seat): Seat => ((seat + 2) % 4) as Seat;
export const teamOf = (seat: Seat): Team => (seat % 2) as Team;
export const otherTeam = (team: Team): Team => (1 - team) as Team;
export const teamSeats = (team: Team): [Seat, Seat] => [team as Seat, (team + 2) as Seat];

export type BlindNilRule = "off" | "behind100" | "always";

export interface HouseRules {
  /** Score that ends the game. */
  targetScore: number;
  /** Whether nil (bidding to take no tricks) is allowed. */
  nil: boolean;
  /** Blind nil: off, only for a team behind by 100 or more, or always. */
  blindNil: BlindNilRule;
  /** A team that falls to −200 loses at once. */
  mercy: boolean;
}

export const DEFAULT_RULES: HouseRules = {
  targetScore: 500,
  nil: true,
  blindNil: "behind100",
  mercy: true
};

export const TARGET_OPTIONS = [200, 300, 500] as const;
export const MERCY_SCORE = -200;
export const BAG_LIMIT = 10;
export const BAG_PENALTY = 100;
export const NIL_VALUE = 100;
export const BLIND_NIL_VALUE = 200;
/** In "behind100" mode a team needs to trail by this much to bid blind nil. */
export const BLIND_NIL_DEFICIT = 100;

export function normalizeRules(input: unknown): HouseRules {
  const raw = (typeof input === "object" && input ? input : {}) as Partial<HouseRules>;
  return {
    targetScore: TARGET_OPTIONS.includes(raw.targetScore as (typeof TARGET_OPTIONS)[number])
      ? (raw.targetScore as number)
      : DEFAULT_RULES.targetScore,
    nil: raw.nil !== false,
    blindNil: raw.blindNil === "off" || raw.blindNil === "always" ? raw.blindNil : "behind100",
    mercy: raw.mercy !== false
  };
}

export interface Play {
  seat: Seat;
  card: Card;
}

export interface CompletedTrick {
  leader: Seat;
  plays: Play[];
  winner: Seat;
}

export interface NilResult {
  seat: Seat;
  blind: boolean;
  made: boolean;
  points: number;
}

export interface TeamHandResult {
  /** Sum of the partners' bids, nil bids excluded. */
  contract: number;
  /** Tricks taken by the partners who did not bid nil. */
  contractTricks: number;
  /** null when both partners bid nil (no contract). */
  made: boolean | null;
  /** +10 per bid trick when made, −10 per bid trick when set. */
  contractPoints: number;
  nils: NilResult[];
  /** Overtricks plus any tricks a nil bidder took. Each is worth 1 point. */
  bags: number;
  /** −100 for each time the running bag count reached 10 this hand (0 or −100, rarely −200). */
  bagPenalty: number;
  points: number;
}

export interface HandResult {
  handNumber: number;
  dealer: Seat;
  bids: number[];
  blind: boolean[];
  won: number[];
  teams: [TeamHandResult, TeamHandResult];
  totals: [number, number];
  bagTotals: [number, number];
}

export type Phase = "bidding" | "playing" | "handOver" | "gameOver";

export interface GameState {
  rules: HouseRules;
  seed: number;
  phase: Phase;
  handNumber: number;
  dealer: Seat;
  /** Team scores: team 0 is seats 0 and 2, team 1 is seats 1 and 3. */
  scores: [number, number];
  /** Bags carried by each team, always 0..9 between hands. */
  bags: [number, number];
  hands: Card[][];
  /** Whether each seat has looked at its cards this hand. A seat that may bid blind nil starts unrevealed. */
  revealed: boolean[];
  bids: (number | null)[];
  blind: boolean[];
  leader: Seat;
  turn: Seat;
  trick: Play[];
  tricks: CompletedTrick[];
  /** Tricks each seat has won this hand. */
  won: number[];
  spadesBroken: boolean;
  history: HandResult[];
  winner: Team | null;
}

export class RuleError extends Error {}

export function createGame(rules: Partial<HouseRules> = {}, seed = 1): GameState {
  const state: GameState = {
    rules: normalizeRules({ ...DEFAULT_RULES, ...rules }),
    seed: seed >>> 0,
    phase: "bidding",
    handNumber: 0,
    dealer: 3,
    scores: [0, 0],
    bags: [0, 0],
    hands: [[], [], [], []],
    revealed: [true, true, true, true],
    bids: [null, null, null, null],
    blind: [false, false, false, false],
    leader: 0,
    turn: 0,
    trick: [],
    tricks: [],
    won: [0, 0, 0, 0],
    spadesBroken: false,
    history: [],
    winner: null
  };
  return dealHand(state, 0);
}

export function cloneState(state: GameState): GameState {
  return {
    ...state,
    scores: [...state.scores],
    bags: [...state.bags],
    hands: state.hands.map((h) => [...h]),
    revealed: [...state.revealed],
    bids: [...state.bids],
    blind: [...state.blind],
    trick: [...state.trick],
    tricks: [...state.tricks],
    won: [...state.won],
    history: [...state.history]
  };
}

/** Whether `seat` may still choose blind nil (rules allow it, it trails enough, and it has not looked). */
export function blindNilAllowed(state: Pick<GameState, "rules" | "scores" | "revealed">, seat: Seat): boolean {
  if (!state.rules.nil || state.rules.blindNil === "off" || state.revealed[seat]) return false;
  return blindNilEligible(state, seat);
}

/** The score condition for blind nil, ignoring whether the seat has looked at its cards. */
export function blindNilEligible(state: Pick<GameState, "rules" | "scores">, seat: Seat): boolean {
  if (!state.rules.nil || state.rules.blindNil === "off") return false;
  if (state.rules.blindNil === "always") return true;
  const team = teamOf(seat);
  return state.scores[otherTeam(team)] - state.scores[team] >= BLIND_NIL_DEFICIT;
}

function dealHand(base: GameState, handNumber: number): GameState {
  const state = cloneState(base);
  const deck = fullDeck();
  let seed = state.seed;
  for (let i = deck.length - 1; i > 0; i--) {
    const [r, next] = nextRandom(seed);
    seed = next;
    const j = Math.floor(r * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  state.seed = seed;
  state.handNumber = handNumber;
  // Seat 0 bids first in the first hand; the deal moves one seat clockwise each hand.
  state.dealer = ((3 + handNumber) % 4) as Seat;
  state.hands = SEATS.map((s) => sortHand(deck.slice(s * 13, s * 13 + 13)));
  state.revealed = SEATS.map((s) => !blindNilEligible(state, s));
  state.bids = [null, null, null, null];
  state.blind = [false, false, false, false];
  state.trick = [];
  state.tricks = [];
  state.won = [0, 0, 0, 0];
  state.spadesBroken = false;
  state.phase = "bidding";
  state.leader = leftOf(state.dealer);
  state.turn = state.leader;
  return state;
}

/** Look at your cards. After this the seat can no longer bid blind nil. */
export function revealHand(base: GameState, seat: Seat): GameState {
  if (base.phase !== "bidding") throw new RuleError("Cards are already showing.");
  if (base.revealed[seat]) return base;
  const state = cloneState(base);
  state.revealed[seat] = true;
  return state;
}

/** Bid 0 (nil) to 13 tricks. `blind` marks a blind nil, which must be bid before looking. */
export function placeBid(base: GameState, seat: Seat, bid: number, blind = false): GameState {
  if (base.phase !== "bidding") throw new RuleError("Bidding is over.");
  if (base.turn !== seat) throw new RuleError("It is not your turn to bid.");
  if (!Number.isInteger(bid) || bid < 0 || bid > 13) throw new RuleError("Bid between 0 and 13 tricks.");
  if (bid === 0 && !base.rules.nil) throw new RuleError("Nil bids are turned off at this table.");
  if (blind) {
    if (bid !== 0) throw new RuleError("Only nil can be bid blind.");
    if (!blindNilAllowed(base, seat)) {
      throw new RuleError(base.revealed[seat] ? "You have already looked at your cards." : "Blind nil is not allowed right now.");
    }
  }
  const state = cloneState(base);
  state.bids[seat] = bid;
  state.blind[seat] = blind;
  if (!blind) state.revealed[seat] = true;
  if (state.bids.every((b) => b !== null)) {
    state.phase = "playing";
    state.revealed = [true, true, true, true];
    state.leader = leftOf(state.dealer);
    state.turn = state.leader;
  } else {
    state.turn = leftOf(seat);
  }
  return state;
}

/** Cards `seat` may legally play right now (empty if it is not their turn). */
export function legalPlays(state: GameState, seat: Seat): Card[] {
  if (state.phase !== "playing" || state.turn !== seat) return [];
  return legalFromHand(state.hands[seat], state.trick.length ? suitOf(state.trick[0].card) : null, state.spadesBroken);
}

/** Pure legality used by the engine and by the bots' simulations. */
export function legalFromHand(hand: readonly Card[], ledSuit: Suit | null, spadesBroken: boolean): Card[] {
  if (hand.length === 0) return [];
  if (ledSuit === null) {
    if (spadesBroken) return [...hand];
    const others = hand.filter((c) => suitOf(c) !== SPADES);
    return others.length ? others : [...hand];
  }
  const following = hand.filter((c) => suitOf(c) === ledSuit);
  return following.length ? following : [...hand];
}

/** The highest spade wins; with no spade, the highest card of the suit led. */
export function trickWinner(plays: readonly Play[]): Seat {
  return winningPlay(plays).seat;
}

export function winningPlay(plays: readonly Play[]): Play {
  const led = suitOf(plays[0].card);
  let best = plays[0];
  for (const play of plays) {
    if (beats(play.card, best.card, led)) best = play;
  }
  return best;
}

/** Whether `a` beats `b` in a trick where `led` was led. */
export function beats(a: Card, b: Card, led: Suit): boolean {
  const sa = suitOf(a);
  const sb = suitOf(b);
  if (sa === sb) return rankOf(a) > rankOf(b);
  if (sa === SPADES) return true;
  if (sb === SPADES) return false;
  return sa === led;
}

export function playCard(base: GameState, seat: Seat, card: Card): GameState {
  if (base.phase !== "playing") throw new RuleError("Cards are not being played right now.");
  if (base.turn !== seat) throw new RuleError("It is not your turn.");
  if (!isCard(card) || !base.hands[seat].includes(card)) throw new RuleError("That card is not in your hand.");
  if (!legalPlays(base, seat).includes(card)) throw new RuleError(illegalReason(base, seat, card));

  const state = cloneState(base);
  state.hands[seat] = state.hands[seat].filter((c) => c !== card);
  state.trick.push({ seat, card });
  if (suitOf(card) === SPADES) state.spadesBroken = true;

  if (state.trick.length < 4) {
    state.turn = leftOf(seat);
    return state;
  }

  const winner = trickWinner(state.trick);
  state.tricks.push({ leader: state.leader, plays: state.trick, winner });
  state.won[winner]++;
  state.trick = [];
  state.leader = winner;
  state.turn = winner;

  if (state.tricks.length === 13) scoreHand(state);
  return state;
}

export function illegalReason(state: Pick<GameState, "trick" | "hands" | "spadesBroken">, seat: Seat, card: Card): string {
  if (state.trick.length === 0) {
    if (suitOf(card) === SPADES && !state.spadesBroken) return "Spades haven't been broken yet.";
  } else {
    const led = suitOf(state.trick[0].card);
    if (suitOf(card) !== led && state.hands[seat].some((c) => suitOf(c) === led)) return "You must follow suit.";
  }
  return "That card cannot be played now.";
}

/**
 * Score one team's hand.
 *
 * - Nil: +100 if the nil bidder takes no tricks, −100 if they take any (blind nil ±200).
 * - Contract: the non-nil partners' bids added together. Made: +10 per bid trick and +1 per
 *   overtrick (a bag). Set: −10 per bid trick.
 * - Tricks a nil bidder takes never count toward the contract; they count as bags.
 * - Every time a team's running bag count reaches 10 it loses 100 and the count drops by 10.
 */
export function scoreTeam(
  team: Team,
  bids: readonly number[],
  blind: readonly boolean[],
  won: readonly number[],
  bagsBefore: number
): { result: TeamHandResult; bagsAfter: number } {
  let contract = 0;
  let contractTricks = 0;
  let nilTricks = 0;
  const nils: NilResult[] = [];
  for (const s of teamSeats(team)) {
    if (bids[s] === 0) {
      const made = won[s] === 0;
      const value = blind[s] ? BLIND_NIL_VALUE : NIL_VALUE;
      nils.push({ seat: s, blind: blind[s], made, points: made ? value : -value });
      nilTricks += won[s];
    } else {
      contract += bids[s];
      contractTricks += won[s];
    }
  }
  let made: boolean | null = null;
  let contractPoints = 0;
  let overtricks = 0;
  if (contract > 0) {
    made = contractTricks >= contract;
    contractPoints = made ? 10 * contract : -10 * contract;
    overtricks = made ? contractTricks - contract : 0;
  }
  const bags = overtricks + nilTricks;
  let running = bagsBefore + bags;
  let bagPenalty = 0;
  while (running >= BAG_LIMIT) {
    running -= BAG_LIMIT;
    bagPenalty -= BAG_PENALTY;
  }
  const nilPoints = nils.reduce((sum, n) => sum + n.points, 0);
  return {
    result: { contract, contractTricks, made, contractPoints, nils, bags, bagPenalty, points: contractPoints + bags + nilPoints + bagPenalty },
    bagsAfter: running
  };
}

function scoreHand(state: GameState) {
  const bids = state.bids.map((b) => b ?? 0);
  const teams = TEAMS.map((t) => scoreTeam(t, bids, state.blind, state.won, state.bags[t]));
  state.scores = [state.scores[0] + teams[0].result.points, state.scores[1] + teams[1].result.points];
  state.bags = [teams[0].bagsAfter, teams[1].bagsAfter];
  state.history.push({
    handNumber: state.handNumber,
    dealer: state.dealer,
    bids,
    blind: [...state.blind],
    won: [...state.won],
    teams: [teams[0].result, teams[1].result],
    totals: [...state.scores],
    bagTotals: [...state.bags]
  });
  const winner = gameWinner(state.scores, state.rules);
  if (winner !== null) {
    state.winner = winner;
    state.phase = "gameOver";
  } else {
    state.phase = "handOver";
  }
}

/**
 * The game ends when a team reaches the target (or, with the mercy rule, falls to −200).
 * The higher score wins; if the scores are tied, play goes on.
 */
export function gameWinner(scores: readonly number[], rules: HouseRules): Team | null {
  const over = scores.some((s) => s >= rules.targetScore) || (rules.mercy && scores.some((s) => s <= MERCY_SCORE));
  if (!over || scores[0] === scores[1]) return null;
  return scores[0] > scores[1] ? 0 : 1;
}

export function nextHand(base: GameState): GameState {
  if (base.phase !== "handOver") throw new RuleError("The hand is not over.");
  return dealHand(base, base.handNumber + 1);
}

/** Seats that owe an action, for "who is to act" displays and server timers. */
export function seatsToAct(state: GameState): Seat[] {
  if (state.phase === "bidding" || state.phase === "playing") return [state.turn];
  return [];
}

export function cardsPlayed(state: Pick<GameState, "tricks" | "trick">): Card[] {
  return [...state.tricks.flatMap((t) => t.plays.map((p) => p.card)), ...state.trick.map((p) => p.card)];
}
