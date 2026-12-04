import { SPADES, rankOf, suitOf, type Card } from "../engine/cards";
import {
  beats,
  legalFromHand,
  otherTeam,
  partnerOf,
  placeBid,
  playCard,
  revealHand,
  scoreTeam,
  teamOf,
  type GameState,
  type Play,
  type Seat
} from "../engine/game";
import type { Rng } from "../engine/rng";
import { viewFor, type PlayerView } from "../engine/view";
import { heuristicPlay, type PlayContext } from "./heuristic";

export type Difficulty = "easy" | "normal" | "hard";
export const DIFFICULTIES: readonly Difficulty[] = ["easy", "normal", "hard"];

/** Hard's two refinements, switchable so simulations can measure each one. */
export const HARD_TUNING = { simulatedBids: true, bidInformedDeals: true };

export interface BotOptions {
  rng?: Rng;
  /** Hard only: number of sampled deals per decision. */
  samples?: number;
}

// ---------------------------------------------------------------- knowledge

function knownVoids(tricks: readonly Play[][]): boolean[][] {
  const voids = [0, 1, 2, 3].map(() => [false, false, false, false]);
  for (const plays of tricks) {
    if (!plays.length) continue;
    const led = suitOf(plays[0].card);
    for (const p of plays) if (suitOf(p.card) !== led) voids[p.seat][led] = true;
  }
  return voids;
}

export function contextFromView(view: PlayerView): PlayContext {
  const played = new Array<boolean>(52).fill(false);
  for (const t of view.tricks) for (const p of t.plays) played[p.card] = true;
  for (const p of view.trick) played[p.card] = true;
  return {
    seat: view.seat,
    hand: view.hand,
    legal: view.legal,
    trick: view.trick,
    played,
    bids: view.bids.map((b) => b ?? 0),
    won: view.won,
    tricksLeft: 13 - view.tricks.length,
    bags: view.bags,
    voids: knownVoids([...view.tricks.map((t) => t.plays), view.trick])
  };
}

// ---------------------------------------------------------------- bidding

/** Expected tricks for a hand, by honours, spade length and ruffing chances. */
export function estimateTricks(hand: readonly Card[]): number {
  const bySuit: number[][] = [[], [], [], []];
  for (const c of hand) bySuit[suitOf(c)].push(rankOf(c));
  for (const s of bySuit) s.sort((a, b) => b - a);
  let tricks = 0;

  for (let suit = 0; suit < 3; suit++) {
    const ranks = bySuit[suit];
    const n = ranks.length;
    const has = (r: number) => ranks.includes(r);
    if (has(12)) tricks += n >= 7 ? 0.7 : 1; // ace (a very long suit gets trumped)
    if (has(11)) tricks += n === 1 ? 0.15 : has(12) ? (n >= 6 ? 0.5 : 0.85) : n >= 6 ? 0.4 : 0.65;
    if (has(10) && n >= 3 && n <= 5) tricks += has(12) || has(11) ? 0.35 : 0.2;
  }

  const spades = bySuit[SPADES];
  const ns = spades.length;
  let spadeTricks = 0;
  let usedForHonours = 0;
  const honour = (rank: number, minLength: number, worth: number) => {
    if (spades.includes(rank) && ns >= minLength) {
      spadeTricks += worth;
      usedForHonours++;
    }
  };
  honour(12, 1, 1);
  honour(11, 2, 0.95);
  honour(10, 3, 0.8);
  honour(9, 4, 0.5);
  // Long spades win tricks once the others have run out.
  if (ns > 4) spadeTricks += (ns - 4) * 0.9;
  tricks += spadeTricks;

  // Short side suits let spareable spades trump.
  let spare = Math.max(0, ns - usedForHonours - Math.max(0, ns - 4));
  for (let suit = 0; suit < 3 && spare > 0; suit++) {
    const n = bySuit[suit].length;
    if (n === 0) {
      const use = Math.min(spare, 2);
      tricks += use * 0.75;
      spare -= use;
    } else if (n === 1) {
      tricks += 0.55;
      spare--;
    } else if (n === 2 && spare >= 2) {
      tricks += 0.25;
      spare--;
    }
  }
  return tricks;
}

/** How safely a hand could bid nil: lower is safer. Infinity means never. */
export function nilRisk(hand: readonly Card[]): number {
  const bySuit: number[][] = [[], [], [], []];
  for (const c of hand) bySuit[suitOf(c)].push(rankOf(c));
  for (const s of bySuit) s.sort((a, b) => a - b);
  const spades = bySuit[SPADES];
  if (spades.length > 3 || spades.some((r) => r >= 10)) return Infinity;
  let risk = spades.reduce((sum, r) => sum + (r >= 8 ? 1 : r >= 5 ? 0.4 : 0.1), 0);
  for (let suit = 0; suit < 3; suit++) {
    const ranks = bySuit[suit];
    if (!ranks.length) continue;
    if (ranks.includes(12)) risk += ranks.length >= 4 ? 1.2 : 2;
    // A high card is covered when enough low cards sit under it.
    const low = ranks.filter((r) => r <= 4).length;
    for (const r of ranks) {
      if (r >= 9 && r < 12) risk += Math.max(0, (r - 7) * 0.25 - low * 0.3);
    }
    if (ranks[0] >= 6) risk += 0.4; // lowest card is not low
  }
  return risk;
}

function teamContract(view: PlayerView): number {
  const partner = partnerOf(view.seat);
  return view.bids[partner] ?? 0;
}

/** Normal and Hard: look at the hand, consider partner's bid and the score, then bid. */
export let BID_SHADE = -0.15;
export function setBidShade(v: number) {
  BID_SHADE = v;
}

export function strategicBid(view: PlayerView): number {
  const hand = view.hand;
  const partner = partnerOf(view.seat);
  const partnerBid = view.bids[partner];
  const est = estimateTricks(hand);

  if (view.rules.nil && partnerBid !== 0) {
    const risk = nilRisk(hand);
    // Nil is better with a partner who has bid a solid contract (they can cover).
    const threshold = partnerBid === null ? 1.1 : partnerBid >= 4 ? 1.6 : partnerBid <= 2 ? 0.8 : 1.2;
    if (risk <= threshold && est < 2.2) return 0;
  }

  let bid = Math.round(est + BID_SHADE);
  // Partner on nil: we have to cover, so bid a touch more conservatively than our raw count.
  if (partnerBid === 0) bid = Math.round(est - 0.4);
  // Bags matter: a team close to 10 bags shades its bid up, never down.
  const team = teamOf(view.seat);
  if (view.bags[team] >= 7 && est - bid > 0.3) bid += 1;
  bid = Math.max(1, Math.min(13, bid));
  // Don't let the team overreach past 13.
  const room = 13 - teamContract(view);
  return Math.max(1, Math.min(bid, room));
}

/** Whether a bot that has not looked should gamble on blind nil. */
export function wantsBlindNil(view: PlayerView): boolean {
  if (!view.canBlindNil) return false;
  const team = teamOf(view.seat);
  const partnerBid = view.bids[partnerOf(view.seat)];
  if (partnerBid === 0) return false;
  const deficit = view.scores[otherTeam(team)] - view.scores[team];
  const oppNearWin = view.scores[otherTeam(team)] >= view.rules.targetScore - 100;
  return deficit >= 300 || (deficit >= 200 && oppNearWin);
}

export function botBid(view: PlayerView, difficulty: Difficulty, options: BotOptions = {}): number {
  const rng = options.rng ?? Math.random;
  if (difficulty === "easy") {
    const est = estimateTricks(view.hand) + (rng() - 0.5) * 2.2;
    return Math.max(1, Math.min(13, Math.round(est)));
  }
  if (difficulty === "hard" && HARD_TUNING.simulatedBids) return monteCarloBid(view, rng, Math.max(16, Math.round((options.samples ?? 48) / 2)));
  return strategicBid(view);
}

/**
 * Hard bidding: try the formula's bid and its neighbours (and nil, when the hand is close to one)
 * on sampled deals. The seats still to bid answer with the formula, then everyone plays the hand
 * out with the heuristic, and the bid with the best average score difference wins.
 */
export function monteCarloBid(view: PlayerView, rng: Rng, samples: number): number {
  const base = strategicBid(view);
  const partnerBid = view.bids[partnerOf(view.seat)];
  const room = Math.max(1, 13 - teamContract(view));
  const est = Math.round(estimateTricks(view.hand));
  const candidates = new Set<number>();
  for (const b of [base - 1, base, base + 1, est]) if (b >= 1 && b <= room) candidates.add(b);
  const nilOk = view.rules.nil && partnerBid !== 0;
  if (nilOk && (base === 0 || nilRisk(view.hand) < 2.6)) candidates.add(0);
  if (base === 0) candidates.add(0);
  if (candidates.size <= 1) return base;

  const order = [1, 2, 3, 4].map((k) => ((view.dealer + k) % 4) as Seat);
  const later = order.slice(order.indexOf(view.seat) + 1);
  const leader = order[0];
  const totals = new Map<number, number>();
  for (const c of candidates) totals.set(c, 0);
  const noVoids = [0, 1, 2, 3].map(() => [false, false, false, false]);

  for (let i = 0; i < samples; i++) {
    const hands = sampleDeal(view, rng, noVoids, new Set());
    for (const mine of candidates) {
      const bids = view.bids.map((b) => b ?? 0);
      bids[view.seat] = mine;
      const asked = [...view.bids];
      asked[view.seat] = mine;
      for (const s of later) {
        const b = strategicBid({ ...view, seat: s, hand: hands[s], bids: asked, revealed: true });
        bids[s] = b;
        asked[s] = b;
      }
      const sim: SimState = {
        hands: hands.map((h) => [...h]),
        trick: [],
        tricksDone: 0,
        spadesBroken: false,
        played: new Array<boolean>(52).fill(false),
        won: [0, 0, 0, 0],
        voids: noVoids.map((v) => [...v]),
        turn: leader
      };
      while (sim.tricksDone < 13) simPlay(sim, heuristicPlay(simContext(sim, bids)));
      totals.set(mine, totals.get(mine)! + simUtility(view, sim.won, bids));
    }
  }
  // Ties (and near-ties) go to the formula's bid.
  let best = base;
  let bestValue = totals.get(base) ?? -Infinity;
  for (const [c, v] of totals) {
    if (v > bestValue + samples * 2) {
      best = c;
      bestValue = v;
    }
  }
  return best;
}

// ---------------------------------------------------------------- playing

function easyPlay(view: PlayerView, rng: Rng): Card {
  const legal = view.legal;
  if (legal.length === 1) return legal[0];
  if (rng() < 0.25) return legal[Math.floor(rng() * legal.length)];
  const byRank = [...legal].sort((a, b) => rankOf(a) - rankOf(b));
  if (view.trick.length === 0) return byRank[byRank.length - 1];
  const led = suitOf(view.trick[0].card);
  let best = view.trick[0];
  for (const p of view.trick) if (beats(p.card, best.card, led)) best = p;
  const winners = byRank.filter((c) => beats(c, best.card, led));
  // Take the trick when it can (no partner awareness), else throw the lowest card.
  return winners.length && rng() < 0.7 ? winners[0] : byRank[0];
}

export function botPlay(view: PlayerView, difficulty: Difficulty, options: BotOptions = {}): Card {
  const rng = options.rng ?? Math.random;
  if (view.legal.length === 0) throw new Error("No legal play.");
  if (difficulty === "easy") return easyPlay(view, rng);
  if (difficulty === "normal" || view.legal.length === 1) return heuristicPlay(contextFromView(view));
  return monteCarloPlay(view, rng, options.samples ?? 48);
}

// ---------------------------------------------------------------- Hard: Monte Carlo

/** Deal the unseen cards to the other seats consistently with the voids they have shown. */
export function sampleDeal(view: PlayerView, rng: Rng, voids: boolean[][], played: Set<Card>): Card[][] {
  const mine = new Set(view.hand);
  const unknown: Card[] = [];
  for (let c = 0; c < 52; c++) if (!played.has(c) && !mine.has(c)) unknown.push(c);

  for (let attempt = 0; attempt < 30; attempt++) {
    const hands: Card[][] = [[], [], [], []];
    const capacity = view.handCounts.map((n, s) => (s === view.seat ? 0 : n));
    hands[view.seat] = [...view.hand];
    const ignoreVoids = attempt >= 25;
    const order = unknown
      .map((card) => ({ card, key: rng(), eligible: [0, 1, 2, 3].filter((s) => s !== view.seat && (ignoreVoids || !voids[s][suitOf(card)])).length }))
      .sort((a, b) => a.eligible - b.eligible || a.key - b.key);
    let ok = true;
    for (const { card } of order) {
      const options: number[] = [];
      for (let s = 0; s < 4; s++) {
        if (s !== view.seat && capacity[s] > 0 && (ignoreVoids || !voids[s][suitOf(card)])) {
          for (let k = 0; k < capacity[s]; k++) options.push(s);
        }
      }
      if (!options.length) {
        ok = false;
        break;
      }
      const s = options[Math.floor(rng() * options.length)];
      hands[s].push(card);
      capacity[s]--;
    }
    if (ok) return hands.map((h) => h.sort((a, b) => a - b));
  }
  throw new Error("Could not sample a deal.");
}

/**
 * Sample deals, then keep the ones that fit the bids: a seat that bid 5 probably holds about five
 * tricks, and a nil bidder probably holds a nil-shaped hand. Draws three times as many deals as
 * needed and resamples them by that likelihood, so the bids shape what the bot expects to see.
 */
export function informedDeals(view: PlayerView, rng: Rng, voids: boolean[][], played: Set<Card>, samples: number): Card[][][] {
  const playedBy: Card[][] = [[], [], [], []];
  for (const t of view.tricks) for (const p of t.plays) playedBy[p.seat].push(p.card);
  for (const p of view.trick) playedBy[p.seat].push(p.card);
  const pool: { hands: Card[][]; w: number }[] = [];
  let total = 0;
  for (let i = 0; i < samples * 3; i++) {
    const hands = sampleDeal(view, rng, voids, played);
    let w = 1;
    for (let s = 0; s < 4; s++) {
      const bid = view.bids[s];
      if (s === view.seat || bid === null || view.blind[s]) continue;
      const full = [...hands[s], ...playedBy[s]];
      if (bid === 0) {
        const risk = nilRisk(full);
        w *= risk === Infinity ? 0.08 : Math.exp(-risk / 2);
      } else {
        const d = estimateTricks(full) - bid;
        w *= Math.exp(-(d * d) / (2 * 1.7 * 1.7));
      }
    }
    pool.push({ hands, w });
    total += w;
  }
  // Systematic resampling.
  const out: Card[][][] = [];
  const step = total / samples;
  let u = rng() * step;
  let acc = 0;
  let k = 0;
  for (const p of pool) {
    acc += p.w;
    while (k < samples && u < acc) {
      out.push(p.hands);
      u += step;
      k++;
    }
  }
  while (out.length < samples) out.push(pool[out.length % pool.length].hands);
  return out;
}

interface SimState {
  hands: Card[][];
  trick: Play[];
  tricksDone: number;
  spadesBroken: boolean;
  played: boolean[];
  won: number[];
  voids: boolean[][];
  turn: Seat;
}

function simPlay(sim: SimState, card: Card) {
  const seat = sim.turn;
  const hand = sim.hands[seat];
  hand.splice(hand.indexOf(card), 1);
  if (sim.trick.length && suitOf(card) !== suitOf(sim.trick[0].card)) sim.voids[seat][suitOf(sim.trick[0].card)] = true;
  sim.trick.push({ seat, card });
  sim.played[card] = true;
  if (suitOf(card) === SPADES) sim.spadesBroken = true;
  if (sim.trick.length < 4) {
    sim.turn = ((seat + 1) % 4) as Seat;
    return;
  }
  const led = suitOf(sim.trick[0].card);
  let best = sim.trick[0];
  for (const p of sim.trick) if (beats(p.card, best.card, led)) best = p;
  sim.won[best.seat]++;
  sim.trick = [];
  sim.tricksDone++;
  sim.turn = best.seat;
}

function simContext(sim: SimState, bids: number[]): PlayContext {
  const seat = sim.turn;
  const hand = sim.hands[seat];
  return {
    seat,
    hand,
    legal: legalFromHand(hand, sim.trick.length ? suitOf(sim.trick[0].card) : null, sim.spadesBroken),
    trick: sim.trick,
    played: sim.played,
    bids,
    won: sim.won,
    tricksLeft: 13 - sim.tricksDone,
    voids: sim.voids
  };
}

function cloneSim(sim: SimState): SimState {
  return {
    hands: sim.hands.map((h) => [...h]),
    trick: [...sim.trick],
    tricksDone: sim.tricksDone,
    spadesBroken: sim.spadesBroken,
    played: [...sim.played],
    won: [...sim.won],
    voids: sim.voids.map((v) => [...v]),
    turn: sim.turn
  };
}

/** Hand score difference (my team minus theirs), counting bags and the bag penalty exactly. */
function simUtility(view: PlayerView, won: number[], bids: number[]): number {
  const team = teamOf(view.seat);
  const mine = scoreTeam(team, bids, view.blind, won, view.bags[team]).result.points;
  const theirs = scoreTeam(otherTeam(team), bids, view.blind, won, view.bags[otherTeam(team)]).result.points;
  return mine - theirs;
}

export function monteCarloPlay(view: PlayerView, rng: Rng, samples: number): Card {
  const legal = view.legal;
  if (legal.length === 1) return legal[0];
  const ctx = contextFromView(view);
  const bids = ctx.bids as number[];
  const played = new Set<Card>();
  for (let c = 0; c < 52; c++) if (ctx.played[c]) played.add(c);
  const voids = ctx.voids as boolean[][];
  const totals = new Map<Card, number>();
  for (const c of legal) totals.set(c, 0);

  const deals = HARD_TUNING.bidInformedDeals ? informedDeals(view, rng, voids, played, samples) : Array.from({ length: samples }, () => sampleDeal(view, rng, voids, played));
  for (const hands of deals) {
    const base: SimState = {
      hands,
      trick: [...view.trick],
      tricksDone: view.tricks.length,
      spadesBroken: view.spadesBroken,
      played: [...(ctx.played as boolean[])],
      won: [...view.won],
      voids: voids.map((v) => [...v]),
      turn: view.turn
    };
    for (const card of legal) {
      const sim = cloneSim(base);
      simPlay(sim, card);
      while (sim.tricksDone < 13) simPlay(sim, heuristicPlay(simContext(sim, bids)));
      totals.set(card, totals.get(card)! + simUtility(view, sim.won, bids));
    }
  }

  // Ties go to the heuristic's choice, so equal-valued lines are played the natural way.
  const preferred = heuristicPlay(ctx);
  let best = preferred;
  let bestValue = totals.get(preferred)!;
  for (const card of legal) {
    const v = totals.get(card)!;
    if (v > bestValue + 1e-9) {
      bestValue = v;
      best = card;
    }
  }
  return best;
}

// ---------------------------------------------------------------- driver

/** Perform whatever action `seat` owes in `state` (look, bid or play). */
export function botAct(state: GameState, seat: Seat, difficulty: Difficulty, options: BotOptions = {}): GameState {
  if (state.phase === "bidding" && state.turn === seat) {
    let view = viewFor(state, seat);
    if (!view.revealed) {
      if (difficulty !== "easy" && wantsBlindNil(view)) return placeBid(state, seat, 0, true);
      state = revealHand(state, seat);
      view = viewFor(state, seat);
    }
    return placeBid(state, seat, botBid(view, difficulty, options));
  }
  if (state.phase === "playing" && state.turn === seat) return playCard(state, seat, botPlay(viewFor(state, seat), difficulty, options));
  return state;
}
