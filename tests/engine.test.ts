import { describe, expect, it } from "vitest";
import { CLUBS, DIAMONDS, HEARTS, SPADES, makeCard, sortHand, suitOf, type Card } from "../src/engine/cards";
import {
  RuleError,
  blindNilAllowed,
  createGame,
  gameWinner,
  legalFromHand,
  legalPlays,
  nextHand,
  normalizeRules,
  placeBid,
  playCard,
  revealHand,
  scoreTeam,
  trickWinner,
  DEFAULT_RULES,
  type GameState,
  type Seat
} from "../src/engine/game";
import { viewFor } from "../src/engine/view";

const C = (r: number) => makeCard(CLUBS, r - 2);
const D = (r: number) => makeCard(DIAMONDS, r - 2);
const H = (r: number) => makeCard(HEARTS, r - 2);
const S = (r: number) => makeCard(SPADES, r - 2);

/** Bid for every seat in turn order. */
function bidAll(g: GameState, bids: Record<number, number>): GameState {
  for (let k = 0; k < 4; k++) g = placeBid(g, g.turn, bids[g.turn]);
  return g;
}

/** Score a team from per-seat bids and tricks (seats 0..3). */
function score(team: 0 | 1, bids: number[], won: number[], bagsBefore = 0, blind = [false, false, false, false]) {
  return scoreTeam(team, bids, blind, won, bagsBefore);
}

describe("deal and bidding", () => {
  it("deals 13 cards to each seat with no duplicates", () => {
    const g = createGame({}, 42);
    expect(g.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(g.hands.flat()).size).toBe(52);
    expect(g.phase).toBe("bidding");
  });

  it("bids clockwise from the left of the dealer, and the deal rotates", () => {
    let g = createGame({}, 1);
    expect(g.dealer).toBe(3);
    expect(g.turn).toBe(0);
    expect(() => placeBid(g, 1, 3)).toThrow(RuleError);
    g = placeBid(g, 0, 3);
    expect(g.turn).toBe(1);
    g = placeBid(g, 1, 4);
    g = placeBid(g, 2, 2);
    g = placeBid(g, 3, 1);
    expect(g.phase).toBe("playing");
    expect(g.leader).toBe(0);
    expect(g.turn).toBe(0);
    // Finish the hand by playing legal cards, then the next deal moves the dealer.
    while (g.phase === "playing") g = playCard(g, g.turn, legalPlays(g, g.turn)[0]);
    g = nextHand(g);
    expect(g.dealer).toBe(0);
    expect(g.turn).toBe(1);
    expect(g.leader).toBe(1);
  });

  it("rejects bids outside 0..13, and nil when nil is turned off", () => {
    const g = createGame({}, 3);
    expect(() => placeBid(g, 0, 14)).toThrow(RuleError);
    expect(() => placeBid(g, 0, -1)).toThrow(RuleError);
    expect(() => placeBid(g, 0, 2.5)).toThrow(RuleError);
    expect(placeBid(g, 0, 0).bids[0]).toBe(0);
    const noNil = createGame({ nil: false }, 3);
    expect(() => placeBid(noNil, 0, 0)).toThrow(/Nil/);
  });

  it("normalizes unknown rule input to the defaults", () => {
    expect(normalizeRules(null)).toEqual(DEFAULT_RULES);
    expect(normalizeRules({ targetScore: 777, blindNil: "sometimes", nil: "yes", mercy: 0 })).toEqual({ ...DEFAULT_RULES, mercy: true });
    expect(normalizeRules({ targetScore: 300, blindNil: "always", nil: false, mercy: false })).toEqual({ targetScore: 300, blindNil: "always", nil: false, mercy: false });
  });
});

describe("blind nil", () => {
  it("is only offered to a team trailing by 100 or more, and only before looking", () => {
    const base = createGame({}, 9);
    // Equal scores: nobody may bid blind, and every hand starts face up.
    expect(base.revealed).toEqual([true, true, true, true]);
    expect(() => placeBid(base, 0, 0, true)).toThrow(RuleError);

    // Team 0 (seats 0 and 2) trails by 120: its seats start face down and may bid blind nil.
    const g = nextHand({ ...base, scores: [10, 130], phase: "handOver" });
    expect(g.revealed).toEqual([false, true, false, true]);
    expect(blindNilAllowed(g, 0)).toBe(true);
    expect(blindNilAllowed(g, 1)).toBe(false);
    // Trailing by 99 is not enough.
    const close = nextHand({ ...base, scores: [31, 130], phase: "handOver" });
    expect(close.revealed).toEqual([true, true, true, true]);
  });

  it("hides the cards of a seat that may still bid blind nil", () => {
    const base = createGame({}, 9);
    const g = nextHand({ ...base, scores: [0, 150], phase: "handOver" });
    // Hand two: dealer 0, seat 1 bids first. Team 0 (seats 0 and 2) trails by 150.
    expect(g.revealed).toEqual([false, true, false, true]);
    const v0 = viewFor(g, 0);
    expect(v0.hand).toEqual([]);
    expect(v0.handCounts[0]).toBe(13);
    expect(v0.revealed).toBe(false);
    expect(v0.canBlindNil).toBe(true);
    expect(viewFor(g, 1).canBlindNil).toBe(false);
    expect(viewFor(g, 1).hand.length).toBe(13);

    // Looking ends the option; seat 2 bids blind nil on its turn instead.
    const looked = revealHand(g, 0);
    expect(viewFor(looked, 0).hand).toEqual(g.hands[0]);
    expect(blindNilAllowed(looked, 0)).toBe(false);
    let h = placeBid(looked, 1, 3);
    expect(() => placeBid(h, 2, 2, true)).toThrow(/nil/);
    h = placeBid(h, 2, 0, true);
    expect(h.bids[2]).toBe(0);
    expect(h.blind[2]).toBe(true);
    h = placeBid(h, 3, 4);
    // Seat 0 already looked, so it cannot go blind any more.
    expect(() => placeBid(h, 0, 0, true)).toThrow(/looked/);
    h = placeBid(h, 0, 5);
    expect(h.phase).toBe("playing");
    expect(h.revealed).toEqual([true, true, true, true]);
    expect(viewFor(h, 2).hand.length).toBe(13);
  });

  it("can be turned off, or allowed at any score", () => {
    const off = nextHand({ ...createGame({ blindNil: "off" }, 4), scores: [0, 300], phase: "handOver" });
    expect(off.revealed).toEqual([true, true, true, true]);
    const always = createGame({ blindNil: "always" }, 4);
    expect(always.revealed).toEqual([false, false, false, false]);
    expect(placeBid(always, 0, 0, true).blind[0]).toBe(true);
    const noNil = nextHand({ ...createGame({ nil: false, blindNil: "always" }, 4), phase: "handOver" });
    expect(noNil.revealed).toEqual([true, true, true, true]);
  });
});

describe("trick play", () => {
  it("does not let spades be led until broken, unless the hand is all spades", () => {
    const hand = [C(5), H(9), S(3), S(14)];
    expect(legalFromHand(hand, null, false)).toEqual([C(5), H(9)]);
    expect(legalFromHand(hand, null, true)).toEqual(hand);
    expect(legalFromHand([S(3), S(14)], null, false)).toEqual([S(3), S(14)]);
  });

  it("requires following suit, and allows a spade (or anything) when void", () => {
    const hand = [C(5), C(9), D(4), S(2)];
    expect(legalFromHand(hand, CLUBS, false)).toEqual([C(5), C(9)]);
    expect(legalFromHand(hand, HEARTS, false)).toEqual(hand);
  });

  it("the highest spade wins; with no spade, the highest card of the suit led", () => {
    const plays = (cards: Card[]) => cards.map((card, i) => ({ seat: i as Seat, card }));
    expect(trickWinner(plays([H(5), H(14), D(14), H(2)]))).toBe(1);
    expect(trickWinner(plays([H(5), H(14), S(2), H(2)]))).toBe(2);
    expect(trickWinner(plays([H(5), S(3), S(2), S(10)]))).toBe(3);
    expect(trickWinner(plays([S(4), S(3), H(14), S(5)]))).toBe(3);
  });

  it("breaks spades when one is played off-suit, then allows spade leads", () => {
    let g = createGame({}, 5);
    // Rig the hands: seat 0 leads hearts; seat 1 is void in hearts and trumps.
    g = {
      ...g,
      hands: [
        sortHand([H(2), S(3), ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(C)]),
        sortHand([S(14), S(4), ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(D)]),
        sortHand([H(3), H(4), H(5), H(6), H(7), H(8), H(9), H(10), H(11), H(12), H(13), C(2), C(14)]),
        sortHand([H(14), D(13), D(14), S(2), S(5), S(6), S(7), S(8), S(9), S(10), S(11), S(12), S(13)])
      ]
    };
    g = bidAll(g, { 0: 1, 1: 3, 2: 1, 3: 6 });
    expect(() => playCard(g, 0, S(3))).toThrow(/broken/);
    g = playCard(g, 0, H(2));
    expect(g.spadesBroken).toBe(false);
    g = playCard(g, 1, S(4));
    expect(g.spadesBroken).toBe(true);
    g = playCard(g, 2, H(13));
    g = playCard(g, 3, H(14));
    expect(g.tricks[0].winner).toBe(1);
    expect(g.won).toEqual([0, 1, 0, 0]);
    expect(g.turn).toBe(1);
    expect(legalPlays(g, 1)).toContain(S(14));
  });
});

describe("scoring", () => {
  it("made contract: 10 per bid trick, 1 per overtrick (bag)", () => {
    // Team 0 is seats 0 and 2: bid 4 + 3 = 7, took 5 + 3 = 8.
    const { result, bagsAfter } = score(0, [4, 2, 3, 2], [5, 2, 3, 3]);
    expect(result).toMatchObject({ contract: 7, contractTricks: 8, made: true, contractPoints: 70, bags: 1, bagPenalty: 0, points: 71 });
    expect(bagsAfter).toBe(1);
  });

  it("exact contract scores no bags", () => {
    expect(score(1, [4, 3, 3, 3], [4, 3, 3, 3]).result).toMatchObject({ contract: 6, made: true, points: 60, bags: 0 });
  });

  it("set contract: −10 per bid trick and no bags", () => {
    const { result, bagsAfter } = score(0, [5, 2, 4, 2], [4, 4, 3, 2], 6);
    expect(result).toMatchObject({ contract: 9, contractTricks: 7, made: false, contractPoints: -90, bags: 0, points: -90 });
    expect(bagsAfter).toBe(6);
  });

  it("reaching 10 bags costs 100 and the count wraps", () => {
    // 8 bags carried, 3 more this hand: 11 → penalty, 1 left.
    const { result, bagsAfter } = score(0, [3, 1, 2, 1], [5, 1, 3, 4], 8);
    expect(result).toMatchObject({ made: true, contractPoints: 50, bags: 3, bagPenalty: -100, points: 50 + 3 - 100 });
    expect(bagsAfter).toBe(1);
    // Exactly 10 also triggers it.
    const exact = score(1, [1, 2, 1, 2], [1, 4, 1, 4], 6);
    expect(exact.result.bagPenalty).toBe(-100);
    expect(exact.bagsAfter).toBe(0);
  });

  it("can take two bag penalties in one hand from a big overtrick count", () => {
    const { result, bagsAfter } = score(0, [1, 0, 1, 0], [7, 0, 6, 0].map((n, i) => (i % 2 ? 0 : n)), 9);
    // Contract 2, took 13: 11 bags + 9 carried = 20 → −200, 0 left.
    expect(result.bags).toBe(11);
    expect(result.bagPenalty).toBe(-200);
    expect(bagsAfter).toBe(0);
  });

  it("nil made: +100 on top of the partner's contract", () => {
    const { result } = score(0, [0, 3, 4, 3], [0, 4, 5, 4]);
    expect(result.nils).toEqual([{ seat: 0, blind: false, made: true, points: 100 }]);
    expect(result).toMatchObject({ contract: 4, contractTricks: 5, made: true, contractPoints: 40, bags: 1, points: 141 });
  });

  it("nil broken: −100, and the nil bidder's tricks count as bags, not toward the contract", () => {
    // Seat 2 bid nil and took 2; seat 0 bid 5 and took 4. Seat 2's tricks do not rescue the contract.
    const { result, bagsAfter } = score(0, [5, 3, 0, 3], [4, 4, 2, 3], 0);
    expect(result.nils).toEqual([{ seat: 2, blind: false, made: false, points: -100 }]);
    expect(result).toMatchObject({ contract: 5, contractTricks: 4, made: false, contractPoints: -50, bags: 2 });
    expect(result.points).toBe(-50 - 100 + 2);
    expect(bagsAfter).toBe(2);
  });

  it("blind nil scores ±200", () => {
    const blind = [true, false, false, false];
    expect(score(0, [0, 3, 4, 3], [0, 4, 5, 4], 0, blind).result.nils[0]).toEqual({ seat: 0, blind: true, made: true, points: 200 });
    expect(score(0, [0, 3, 4, 3], [1, 4, 4, 4], 0, blind).result.nils[0]).toMatchObject({ made: false, points: -200 });
  });

  it("double nil: no contract, each nil scored on its own", () => {
    const { result } = score(1, [6, 0, 7, 0], [6, 0, 7, 0]);
    expect(result).toMatchObject({ contract: 0, made: null, contractPoints: 0, bags: 0, points: 200 });
    const failed = score(1, [6, 0, 6, 0], [6, 1, 6, 0]).result;
    expect(failed.points).toBe(-100 + 100 + 1);
  });

  it("a full hand updates scores, bags and history consistently", () => {
    let g = createGame({}, 77);
    g = bidAll(g, { 0: 3, 1: 0, 2: 3, 3: 4 });
    while (g.phase === "playing") g = playCard(g, g.turn, legalPlays(g, g.turn)[0]);
    expect(g.phase).toBe("handOver");
    const h = g.history[0];
    expect(h.won.reduce((a, b) => a + b, 0)).toBe(13);
    expect(h.totals).toEqual(g.scores);
    expect(h.teams[0].points).toBe(g.scores[0]);
    expect(h.teams[1].points).toBe(g.scores[1]);
    expect(h.bagTotals).toEqual(g.bags);
    expect(h.teams[1].nils[0].seat).toBe(1);
    expect(h.teams[1].nils[0].made).toBe(g.won[1] === 0);
  });
});

describe("game end", () => {
  const rules = DEFAULT_RULES;
  it("ends when a team reaches the target; the higher score wins", () => {
    expect(gameWinner([499, 300], rules)).toBeNull();
    expect(gameWinner([500, 300], rules)).toBe(0);
    expect(gameWinner([510, 530], rules)).toBe(1);
  });

  it("a tie past the target plays on", () => {
    expect(gameWinner([520, 520], rules)).toBeNull();
  });

  it("the mercy rule ends the game at −200", () => {
    expect(gameWinner([-200, 150], rules)).toBe(1);
    expect(gameWinner([-199, 150], rules)).toBeNull();
    expect(gameWinner([-250, 150], { ...rules, mercy: false })).toBeNull();
  });

  it("the game reaches gameOver and refuses further play", () => {
    let g = createGame({ targetScore: 200 }, 12);
    let guard = 0;
    while (g.phase !== "gameOver" && guard++ < 100) {
      if (g.phase === "handOver") g = nextHand(g);
      g = bidAll(g, { 0: 3, 1: 3, 2: 3, 3: 3 });
      while (g.phase === "playing") g = playCard(g, g.turn, legalPlays(g, g.turn)[0]);
    }
    expect(g.phase).toBe("gameOver");
    expect(g.winner).not.toBeNull();
    expect(() => nextHand(g)).toThrow(RuleError);
    expect(() => placeBid(g, g.turn, 3)).toThrow(RuleError);
    expect(suitOf(0)).toBe(CLUBS);
  });
});
