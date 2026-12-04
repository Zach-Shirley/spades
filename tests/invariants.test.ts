import { describe, expect, it } from "vitest";
import { SPADES, suitOf } from "../src/engine/cards";
import { SEATS, BAG_LIMIT, createGame, legalPlays, nextHand, placeBid, playCard, revealHand, scoreTeam, type GameState, type HouseRules } from "../src/engine/game";
import { makeRng, type Rng } from "../src/engine/rng";
import { viewFor } from "../src/engine/view";

/** Random bids (sometimes nil, sometimes blind nil when allowed) and random legal plays. */
function randomGame(seed: number, rules: Partial<HouseRules>, rng: Rng, check: (g: GameState, prev: GameState) => void) {
  let g = createGame(rules, seed);
  let guard = 0;
  // Random bidding with no mercy rule can sink both teams for ever: stop those after 60 hands.
  const maxHands = g.rules.mercy ? Infinity : 60;
  while (g.phase !== "gameOver" && g.history.length < maxHands && guard++ < 60000) {
    const prev = g;
    if (g.phase === "bidding") {
      const s = g.turn;
      const roll = rng();
      if (!g.revealed[s] && roll < 0.3) {
        g = placeBid(g, s, 0, true);
      } else {
        if (!g.revealed[s]) g = revealHand(g, s);
        const bid = g.rules.nil && roll < 0.15 ? 0 : 1 + Math.floor(rng() * 3);
        g = placeBid(g, s, bid);
      }
    } else if (g.phase === "playing") {
      const legal = legalPlays(g, g.turn);
      expect(legal.length).toBeGreaterThan(0);
      g = playCard(g, g.turn, legal[Math.floor(rng() * legal.length)]);
    } else if (g.phase === "handOver") {
      g = nextHand(g);
    }
    check(g, prev);
  }
  return g;
}

const RULESETS: Partial<HouseRules>[] = [
  {},
  { blindNil: "always" },
  { nil: false, targetScore: 200 },
  { mercy: false, targetScore: 300 },
  { blindNil: "off", mercy: false }
];

describe("random-play invariants", () => {
  it("every random game keeps the rules' invariants and terminates", () => {
    let games = 0;
    for (const rules of RULESETS) {
      for (let seed = 1; seed <= 20; seed++) {
        const rng = makeRng(seed * 7919);
        const final = randomGame(seed, rules, rng, (g, prev) => {
          // 52 cards are always accounted for.
          if (g.phase === "playing" || g.phase === "bidding") {
            const all = [...g.hands.flat(), ...g.tricks.flatMap((t) => t.plays.map((p) => p.card)), ...g.trick.map((p) => p.card)];
            expect(all.length).toBe(52);
            expect(new Set(all).size).toBe(52);
          }
          // Spades are never led before being broken unless the leader had only spades.
          if (prev.phase === "playing" && prev.trick.length === 0 && g.trick.length === 1) {
            const led = g.trick[0];
            if (suitOf(led.card) === SPADES && !prev.spadesBroken) {
              expect(prev.hands[led.seat].every((c) => suitOf(c) === SPADES)).toBe(true);
            }
          }
          // Follow suit whenever possible.
          if (prev.phase === "playing" && prev.trick.length > 0) {
            const play = g.phase === "playing" && g.trick.length > prev.trick.length ? g.trick[g.trick.length - 1] : g.tricks.length > prev.tricks.length || g.phase !== "playing" ? (g.tricks[g.tricks.length - 1] ?? prev.tricks[prev.tricks.length - 1])?.plays[3] : undefined;
            if (play) {
              const led = suitOf(prev.trick[0].card);
              if (prev.hands[play.seat].some((c) => suitOf(c) === led)) expect(suitOf(play.card)).toBe(led);
            }
          }
          // When a hand is scored: 13 tricks, bags stay in 0..9, totals add up.
          if (g.history.length > prev.history.length) {
            const h = g.history[g.history.length - 1];
            expect(h.won.reduce((a, b) => a + b, 0)).toBe(13);
            for (const t of [0, 1] as const) {
              expect(g.bags[t]).toBeGreaterThanOrEqual(0);
              expect(g.bags[t]).toBeLessThan(BAG_LIMIT);
              expect(g.scores[t]).toBe(prev.scores[t] + h.teams[t].points);
              const again = scoreTeam(t, h.bids, h.blind, h.won, prev.bags[t]);
              expect(again.result).toEqual(h.teams[t]);
              expect(again.bagsAfter).toBe(g.bags[t]);
              // Points are always congruent: contract tens plus bags plus nil hundreds plus penalties.
              const r = h.teams[t];
              expect(r.points).toBe(r.contractPoints + r.bags + r.nils.reduce((s, n) => s + n.points, 0) + r.bagPenalty);
            }
          }
          // No view ever leaks another seat's cards, or this seat's own before it looks.
          if (g.phase === "bidding") {
            for (const s of SEATS) {
              const v = viewFor(g, s);
              expect(v.hand.length).toBe(g.revealed[s] ? 13 : 0);
              expect(JSON.stringify(v)).not.toContain('"hands"');
            }
          }
        });
        games++;
        if (!final.rules.mercy && final.phase !== "gameOver") continue;
        expect(final.phase).toBe("gameOver");
        expect(final.winner).not.toBeNull();
        const [a, b] = final.scores;
        expect(a).not.toBe(b);
        const over = Math.max(a, b) >= final.rules.targetScore || (final.rules.mercy && Math.min(a, b) <= -200);
        expect(over).toBe(true);
        expect(final.scores[final.winner!]).toBe(Math.max(a, b));
      }
    }
    expect(games).toBe(RULESETS.length * 20);
  }, 120_000);
});
