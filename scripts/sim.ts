// Bot-vs-bot simulation, team against team. Usage: npm run sim -- [games] [samples]
import { simulate } from "../src/bots/simulate";
import type { Difficulty } from "../src/bots/bots";

const games = Number(process.argv[2] ?? 40);
const samples = Number(process.argv[3] ?? 32);
const only = process.argv[4];
const matchups: [Difficulty, Difficulty][] = [
  ["normal", "easy"],
  ["hard", "easy"],
  ["hard", "normal"],
  ["normal", "normal"]
];

for (const teams of matchups) {
  if (only && teams.join("-") !== only) continue;
  const started = Date.now();
  const r = simulate(teams, games, { seed: 2026, samples });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\n${teams.join(" vs ")}  —  ${games} games, ${secs}s`);
  for (const [d, s] of Object.entries(r.stats)) {
    console.log(
      `  ${d.padEnd(9)} wins ${((s.wins / s.games) * 100).toFixed(1).padStart(5)}%   ${(s.points / s.hands).toFixed(1).padStart(6)} pts/hand   ` +
        `contracts made ${((s.bidsMade / Math.max(1, s.contracts)) * 100).toFixed(0)}%   nil ${s.nilsMade}/${s.nilsBid} (blind ${s.blindMade}/${s.blindNils})   ` +
        `${(s.bags / s.hands).toFixed(2)} bags/hand`
    );
  }
}
