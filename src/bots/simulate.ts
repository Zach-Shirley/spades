import { SEATS, createGame, nextHand, teamOf, type GameState, type HouseRules } from "../engine/game";
import { makeRng } from "../engine/rng";
import { botAct, type Difficulty } from "./bots";

export interface TeamStats {
  games: number;
  wins: number;
  hands: number;
  points: number;
  bidsMade: number;
  contracts: number;
  nilsBid: number;
  nilsMade: number;
  blindNils: number;
  blindMade: number;
  bags: number;
}

export interface MatchResult {
  teams: [Difficulty, Difficulty];
  games: number;
  stats: Record<string, TeamStats>;
}

const empty = (): TeamStats => ({ games: 0, wins: 0, hands: 0, points: 0, bidsMade: 0, contracts: 0, nilsBid: 0, nilsMade: 0, blindNils: 0, blindMade: 0, bags: 0 });

/**
 * Play `games` full games of one difficulty pair against another. The teams swap seats every
 * game so the first-bid advantage does not favour anyone.
 */
export function simulate(teams: [Difficulty, Difficulty], games: number, options: { seed?: number; samples?: number; rules?: Partial<HouseRules> } = {}): MatchResult {
  const rng = makeRng(options.seed ?? 1);
  const stats: Record<string, TeamStats> = {};
  const key = (i: number) => (teams[0] === teams[1] ? `${teams[i]}#${i}` : teams[i]);
  stats[key(0)] = empty();
  stats[key(1)] = empty();
  for (let g = 0; g < games; g++) {
    const flip = g % 2;
    // Which side (0 or 1 of `teams`) sits in engine team t this game.
    const sideOf = (t: number) => (t + flip) % 2;
    let state: GameState = createGame(options.rules ?? {}, (options.seed ?? 1) * 1000 + g);
    let guard = 0;
    while (state.phase !== "gameOver" && guard++ < 5000) {
      if (state.phase === "handOver") {
        state = nextHand(state);
        continue;
      }
      const seat = state.turn;
      state = botAct(state, seat, teams[sideOf(teamOf(seat))], { rng, samples: options.samples });
    }
    for (const t of [0, 1]) {
      const s = stats[key(sideOf(t))];
      s.games++;
      if (state.winner === t) s.wins++;
      for (const h of state.history) {
        const r = h.teams[t];
        s.hands++;
        s.points += r.points;
        s.bags += r.bags;
        if (r.made !== null) {
          s.contracts++;
          if (r.made) s.bidsMade++;
        }
        for (const n of r.nils) {
          s.nilsBid++;
          if (n.made) s.nilsMade++;
          if (n.blind) s.blindNils++;
          if (n.blind && n.made) s.blindMade++;
        }
      }
    }
  }
  return { teams, games, stats };
}

export { SEATS };
