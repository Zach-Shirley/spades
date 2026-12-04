import { simulate } from "../src/bots/simulate";
import { setBidShade } from "../src/bots/bots";
for (const shade of [-0.15, 0.1, 0.3]) { setBidShade(shade); const r = simulate(["normal","normal"], 300, { seed: 7 });
 const s=r.stats["normal#0"]; console.log(shade, (s.points/s.hands).toFixed(1), "made", (s.bidsMade/s.contracts).toFixed(2), "bags", (s.bags/s.hands).toFixed(2), "nil", s.nilsMade, s.nilsBid, "blind", s.blindMade, s.blindNils); }
