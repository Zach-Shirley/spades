import { describe, expect, it } from "vitest";
import { CLUBS, DIAMONDS, HEARTS, SPADES, makeCard, sortHand, type Card } from "../src/engine/cards";
import { createGame, legalPlays, nextHand, placeBid, playCard, type GameState, type Seat } from "../src/engine/game";
import { makeRng } from "../src/engine/rng";
import { viewFor } from "../src/engine/view";
import { DIFFICULTIES, botAct, botBid, botPlay, estimateTricks, informedDeals, monteCarloBid, nilRisk, sampleDeal, strategicBid, wantsBlindNil } from "../src/bots/bots";
import { heuristicPlay, type PlayContext } from "../src/bots/heuristic";
import { contextFromView } from "../src/bots/bots";
import { simulate } from "../src/bots/simulate";

const C = (r: number) => makeCard(CLUBS, r - 2);
const D = (r: number) => makeCard(DIAMONDS, r - 2);
const H = (r: number) => makeCard(HEARTS, r - 2);
const S = (r: number) => makeCard(SPADES, r - 2);

/** A game in the play phase with rigged hands and bids, seat 0 to lead. */
function rigged(hands: Card[][], bids: number[]): GameState {
  let g = createGame({}, 3);
  g = { ...g, hands: hands.map(sortHand) };
  for (let k = 0; k < 4; k++) g = placeBid(g, g.turn, bids[g.turn]);
  return g;
}

// Four 13-card hands that use the whole deck, built per test from what matters.
function fillHands(fixed: Card[][]): Card[][] {
  const used = new Set(fixed.flat());
  const rest = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c));
  return fixed.map((h) => {
    const out = [...h];
    while (out.length < 13) out.push(rest.shift()!);
    return out;
  });
}

describe("bots", () => {
  it("every difficulty only makes legal moves through full games", () => {
    for (const d of DIFFICULTIES) {
      const rng = makeRng(5);
      let g: GameState = createGame({ targetScore: 200, blindNil: "always" }, 17);
      let guard = 0;
      while (g.phase !== "gameOver" && guard++ < 3000) {
        if (g.phase === "handOver") {
          g = nextHand(g);
          continue;
        }
        // botAct goes through placeBid / playCard, which throw on anything illegal.
        g = botAct(g, g.turn, d, { rng, samples: 8 });
      }
      expect(g.phase).toBe("gameOver");
    }
  });

  it("bids a whole number between 0 and 13", () => {
    for (let seed = 1; seed < 40; seed++) {
      const g = createGame({}, seed);
      for (const d of DIFFICULTIES) {
        const b = botBid(viewFor(g, 0), d, { rng: makeRng(seed) });
        expect(Number.isInteger(b)).toBe(true);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(13);
      }
    }
  });

  it("counts tricks sensibly", () => {
    const monster = [S(14), S(13), S(12), S(11), S(10), S(9), H(14), H(13), D(14), D(13), C(14), C(13), C(12)];
    expect(estimateTricks(monster)).toBeGreaterThan(10);
    const junk = [S(2), S(3), H(2), H(3), H(4), H(5), D(2), D(3), D(4), C(2), C(3), C(4), C(5)];
    expect(estimateTricks(junk)).toBeLessThan(0.5);
    const middling = [S(14), S(7), S(4), H(13), H(9), H(3), D(14), D(8), D(2), C(11), C(6), C(4), C(3)];
    const est = estimateTricks(middling);
    expect(est).toBeGreaterThan(2);
    expect(est).toBeLessThan(5);
  });

  it("bids nil on a low hand and never on a hand with high spades", () => {
    const low = [S(2), S(4), H(2), H(3), H(6), H(8), D(2), D(3), D(5), C(2), C(3), C(7), C(9)];
    expect(nilRisk(low)).toBeLessThan(1);
    const g = createGame({}, 1);
    const view = { ...viewFor(g, 0), hand: low };
    expect(strategicBid(view)).toBe(0);
    expect(nilRisk([S(14), ...low.slice(1)])).toBe(Infinity);
    // Never two nils on one team from a bot: partner already nil means bid tricks.
    const afterPartnerNil = { ...view, bids: [null, 3, 0, null] as (number | null)[] };
    expect(strategicBid(afterPartnerNil)).toBeGreaterThanOrEqual(1);
    // Nil turned off at the table.
    expect(strategicBid({ ...view, rules: { ...view.rules, nil: false } })).toBeGreaterThanOrEqual(1);
  });

  it("only gambles on blind nil when far behind and allowed", () => {
    const g = createGame({}, 2);
    const v = viewFor(g, 0);
    expect(wantsBlindNil({ ...v, canBlindNil: true, scores: [0, 100] })).toBe(false);
    expect(wantsBlindNil({ ...v, canBlindNil: true, scores: [0, 320] })).toBe(true);
    expect(wantsBlindNil({ ...v, canBlindNil: true, scores: [200, 420] })).toBe(true);
    expect(wantsBlindNil({ ...v, canBlindNil: false, scores: [0, 400] })).toBe(false);
    expect(wantsBlindNil({ ...v, canBlindNil: true, scores: [0, 400], bids: [null, null, 0, null] })).toBe(false);
  });

  it("a nil bidder ducks under the winning card", () => {
    // Seat 1 bid nil. Seat 0 leads the 10♥; seat 1 holds K♥ and 9♥ and must keep under.
    const hands = fillHands([[H(10), C(2)], [H(13), H(9), H(2)], [H(14)], [H(3)]]);
    let g = rigged(hands, [3, 0, 4, 3]);
    g = playCard(g, 0, H(10));
    const card = botPlay(viewFor(g, 1), "normal");
    expect(card).toBe(H(9));
    // Hard also stays under the 10♥ (either heart that loses is fine for it).
    expect([H(9), H(2)]).toContain(botPlay(viewFor(g, 1), "hard", { rng: makeRng(1), samples: 24 }));
  });

  it("covers a nil partner by playing high before them", () => {
    // Seat 2 bid nil and plays after seat 1. Seat 0 leads... seat 1 leads instead: rig seat 0 to lead low.
    const hands = fillHands([[D(3), D(14), C(2)], [D(9)], [D(13), D(12)], [D(2)]]);
    let g = rigged(hands, [4, 3, 0, 4]);
    // Seat 0 is the nil bidder's partner. Leading: it cashes its top diamond to protect seat 2.
    const lead = heuristicPlay(contextFromView(viewFor(g, 0)));
    expect(lead).toBe(D(14));
    g = playCard(g, 0, D(3));
    g = playCard(g, 1, D(9));
    // Seat 2 (nil) must play a diamond below the 9 if it can... it holds only Q, K: it will win.
    expect(legalPlays(g, 2).every((c) => c > D(9))).toBe(true);
  });

  it("does not overtake a partner who is winning with a sure card", () => {
    // Seat 0 leads A♣; seat 1 follows; seat 2 (partner) holds K♣ and 3♣ and should play the 3.
    const hands = fillHands([[C(14)], [C(5)], [C(13), C(3)], [C(6)]]);
    let g = rigged(hands, [3, 3, 3, 3]);
    g = playCard(g, 0, C(14));
    g = playCard(g, 1, C(5));
    expect(botPlay(viewFor(g, 2), "normal")).toBe(C(3));
  });

  it("takes a trick its team needs with the cheapest winner as last to play", () => {
    const hands = fillHands([[H(4)], [H(5)], [H(10)], [H(11), H(14), H(2)]]);
    let g = rigged(hands, [3, 3, 3, 3]);
    g = playCard(g, 0, H(4));
    g = playCard(g, 1, H(5));
    g = playCard(g, 2, H(10));
    expect(botPlay(viewFor(g, 3), "normal")).toBe(H(11));
  });

  it("samples deals consistent with known voids", () => {
    const hands = fillHands([[H(4), C(9)], [S(2)], [H(5)], [H(11)]]);
    let g = rigged(hands, [3, 3, 3, 3]);
    g = playCard(g, 0, H(4));
    // Seat 1 is void in hearts only if it has none; force the condition by using its legal play.
    const v1 = legalPlays(g, 1)[0];
    g = playCard(g, 1, v1);
    const view = viewFor(g, 2);
    const ctx = contextFromView(view);
    const played = new Set<Card>([H(4), v1]);
    for (let i = 0; i < 20; i++) {
      const deal = sampleDeal(view, makeRng(i), ctx.voids as boolean[][], played);
      expect(deal[2]).toEqual(view.hand);
      expect(deal.map((h) => h.length)).toEqual(view.handCounts);
      expect(new Set(deal.flat()).size).toBe(52 - 2);
      if (ctx.voids[1][HEARTS]) expect(deal[1].some((c) => c >= 26 && c < 39)).toBe(false);
    }
  });

  it("Hard bids by simulation, inside what its team has left", () => {
    for (let seed = 1; seed < 12; seed++) {
      let g = createGame({}, seed);
      // Seat 0 bids first; give the partner (seat 2) a big bid by bidding round to it.
      g = placeBid(g, 0, 10);
      g = placeBid(g, 1, 2);
      const b = monteCarloBid(viewFor(g, 2), makeRng(seed), 12);
      expect(Number.isInteger(b)).toBe(true);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(3);
    }
  });

  it("reads the bids when it imagines the hidden hands", () => {
    // Seat 1 bid nil: the deals Hard imagines should give seat 1 fewer top spades than blind sampling does.
    let g = createGame({}, 21);
    g = placeBid(g, 0, 3);
    g = placeBid(g, 1, 0);
    g = placeBid(g, 2, 3);
    g = placeBid(g, 3, 4);
    const view = viewFor(g, 0);
    const voids = [0, 1, 2, 3].map(() => [false, false, false, false]);
    const topSpades = (hands: Card[][][]) => hands.reduce((n, h) => n + h[1].filter((c) => c >= S(12)).length, 0) / hands.length;
    const rng = makeRng(4);
    const informed = informedDeals(view, rng, voids, new Set(), 300);
    const blind = Array.from({ length: 300 }, () => sampleDeal(view, rng, voids, new Set()));
    expect(informed).toHaveLength(300);
    expect(topSpades(informed)).toBeLessThan(topSpades(blind) * 0.6);
  });

  it("stops chasing a set the opponents will make anyway once its own bid is in", () => {
    const ctx = (oppWon: number): PlayContext => {
      const hand = [D(14), D(2), C(3), C(4), H(5)];
      return {
        seat: 0,
        hand,
        legal: [D(14), D(2)],
        trick: [{ seat: 3, card: D(9) }],
        played: Array.from({ length: 52 }, (_, c) => c === D(9)),
        bids: [2, 4, 2, 4],
        won: [2, oppWon, 2, 0],
        tricksLeft: 9,
        voids: [0, 1, 2, 3].map(() => [false, false, false, false])
      };
    };
    // Opponents need 8 of the last 9: worth trying to set them, so win with the ace.
    expect(heuristicPlay(ctx(0))).toBe(D(14));
    // Opponents need 4 of 9: they will make it, so a win only adds a bag. Duck.
    expect(heuristicPlay(ctx(4))).toBe(D(2));
  });

  it("Normal beats Easy as a team", () => {
    const r = simulate(["normal", "easy"], 30, { seed: 11 });
    expect(r.stats.normal.wins).toBeGreaterThan(r.stats.easy.wins * 3);
  });
});

export type { Seat };
