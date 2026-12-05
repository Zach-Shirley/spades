import { describe, expect, it } from "vitest";
import { botAct } from "../src/bots/bots";
import { createGame, nextHand, type GameState } from "../src/engine/game";
import { getRecord, recordGame, resetRecord, summarize } from "../src/ui/stats";

function finishedGame(seed: number): GameState {
  let g: GameState = createGame({ targetScore: 200 }, seed);
  let guard = 0;
  while (g.phase !== "gameOver" && guard++ < 4000) {
    g = g.phase === "handOver" ? nextHand(g) : botAct(g, g.turn, "easy");
  }
  expect(g.phase).toBe("gameOver");
  return g;
}

describe("your record", () => {
  it("counts each finished game once and adds up its hands", () => {
    resetRecord();
    const a = finishedGame(3);
    const sa = summarize(a, "normal");
    recordGame(sa);
    recordGame(sa); // a remount or a second render must not count it again
    const b = finishedGame(4);
    const sb = summarize(b, "hard");
    recordGame(sb);
    const r = getRecord();
    expect(r.games).toBe(2);
    expect(r.wins).toBe(Number(sa.won) + Number(sb.won));
    expect(r.byLevel.normal.games).toBe(1);
    expect(r.byLevel.hard.games).toBe(1);
    expect(r.hands).toBe(a.history.length + b.history.length);
    expect(r.bestScore).toBe(Math.max(sa.score, sb.score));
    expect(r.bidsMade).toBeLessThanOrEqual(r.bids);
    expect(r.nilsMade).toBeLessThanOrEqual(r.nils);
    expect(r.streak).toBe(sb.won ? (sa.won ? 2 : 1) : 0);
  });
});
