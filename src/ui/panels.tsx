import { useEffect, useState, type ReactNode } from "react";
import { BAG_LIMIT, BAG_PENALTY, teamOf, type CompletedTrick, type HandResult, type Seat, type Team } from "../engine/game";
import type { PlayerView } from "../engine/view";
import { PlayingCard, SuitIcon } from "./Card";
import { ScoreChart } from "./ScoreChart";
import { GameOverRecord } from "./stats";
import { POSITION_NAMES, relativePosition, teamName, type SeatDisplay, type TableModel } from "./model";

export function Dialog({ title, onClose, children, wide, className = "" }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean; className?: string }) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className={`dialog ${wide ? "is-wide" : ""} ${className}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>{title}</h2>
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** "4+3" style team bid, with nil bids spelled out. */
function teamBidText(h: Pick<HandResult, "bids" | "blind">, team: Team): string {
  return [team, team + 2].map((s) => (h.bids[s] === 0 ? (h.blind[s] ? "BN" : "N") : String(h.bids[s]))).join("+");
}

export function ScoreSheet({ view, seats, onClose }: { view: PlayerView; seats: SeatDisplay[]; onClose: () => void }) {
  const mine = teamOf(view.seat);
  const order: Team[] = [mine, (1 - mine) as Team];
  return (
    <Dialog title="Scoreboard" onClose={onClose} wide>
      <p className="dialog-sub">
        First team to {view.rules.targetScore} wins{view.rules.mercy ? "; a team at −200 loses" : ""}. Every {BAG_LIMIT} bags cost {BAG_PENALTY}.
      </p>
      <ScoreChart
        target={view.rules.targetScore}
        floor={view.rules.mercy ? -200 : undefined}
        series={order.map((t) => ({ label: teamName(seats, t, view.seat), totals: view.history.map((h) => h.totals[t]), you: t === mine }))}
      />
      <div className="score-scroll">
        <table className="score-table">
          <thead>
            <tr>
              <th>Hand</th>
              {order.map((t) => (
                <th key={t} className={t === mine ? "is-you" : ""}>{teamName(seats, t, view.seat)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.history.map((h) => (
              <tr key={h.handNumber}>
                <td className="hand-cell">{h.handNumber + 1}</td>
                {order.map((t) => {
                  const r = h.teams[t];
                  const tricks = [t, t + 2].reduce((sum, s) => sum + h.won[s], 0);
                  return (
                    <td key={t}>
                      <span className="score-bid">
                        {teamBidText(h, t)} · took {tricks}
                        {r.made === false && <span className="set-tag">set</span>}
                        {r.bagPenalty < 0 && <span className="set-tag">bags {r.bagPenalty}</span>}
                      </span>
                      <span className={`score-delta ${r.points < 0 ? "pts-bad" : ""}`}>{fmt(r.points)}</span>
                      <span className="score-total">{h.totals[t]}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
            {view.history.length === 0 && (
              <tr>
                <td colSpan={3} className="muted center">No hands finished yet.</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              {order.map((t) => (
                <td key={t}>
                  <strong>{view.scores[t]}</strong> <span className="muted">· {view.bags[t]} bag{view.bags[t] === 1 ? "" : "s"}</span>
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </Dialog>
  );
}

function MiniTrick({ trick, seats, you }: { trick: CompletedTrick; seats: SeatDisplay[]; you: Seat }) {
  return (
    <div className="mini-trick">
      {trick.plays.map((p) => (
        <div key={p.card} className={`mini-play ${p.seat === trick.winner ? "is-winner" : ""}`}>
          <PlayingCard card={p.card} className="mini-card" />
          <span>{p.seat === you ? "You" : seats[p.seat].name}</span>
        </div>
      ))}
    </div>
  );
}

export function TrickLog({ view, seats, onClose }: { view: PlayerView; seats: SeatDisplay[]; onClose: () => void }) {
  return (
    <Dialog title={`Tricks this hand (${view.tricks.length}/13)`} onClose={onClose} wide>
      {view.tricks.length === 0 && <p className="muted">No tricks yet.</p>}
      <ol className="trick-log">
        {[...view.tricks].reverse().map((t, i) => (
          <li key={view.tricks.length - i}>
            <div className="trick-log-head">
              <span>Trick {view.tricks.length - i}</span>
              <span>{t.winner === view.seat ? "You" : seats[t.winner].name} took it</span>
            </div>
            <MiniTrick trick={t} seats={seats} you={view.seat} />
          </li>
        ))}
      </ol>
    </Dialog>
  );
}

export function LastTrickDialog({ trick, seats, you, onClose, onAll }: { trick: CompletedTrick; seats: SeatDisplay[]; you: Seat; onClose: () => void; onAll?: () => void }) {
  return (
    <Dialog title="Last trick" onClose={onClose}>
      <div className="last-trick-grid">
        {trick.plays.map((p) => (
          <div key={p.card} className={`last-slot slot-${POSITION_NAMES[relativePosition(p.seat, you)]} ${p.seat === trick.winner ? "is-winner" : ""}`}>
            <PlayingCard card={p.card} className="last-card" />
            <span>{p.seat === you ? "You" : seats[p.seat].name}{p.seat === trick.leader ? " · led" : ""}</span>
          </div>
        ))}
      </div>
      <p className="last-trick-caption">
        {trick.winner === you ? "You" : seats[trick.winner].name} took the trick
      </p>
      {onAll && (
        <p className="center">
          <button className="link-btn" onClick={onAll}>Every trick this hand</button>
        </p>
      )}
    </Dialog>
  );
}

/** One team's hand, line by line, the way it was scored. */
function TeamBreakdown({ h, team, seats, you }: { h: HandResult; team: Team; seats: SeatDisplay[]; you: Seat }) {
  const r = h.teams[team];
  const name = (s: Seat) => (s === you ? "You" : seats[s].name);
  const rows: [string, number | null, string?][] = [];
  if (r.made !== null) {
    const extra = r.made ? (r.contractTricks > r.contract ? ` (+${r.contractTricks - r.contract} over)` : "") : "";
    rows.push([`Bid ${r.contract}, took ${r.contractTricks}${extra}: ${r.made ? "made" : "set"}`, r.contractPoints, r.made ? "pts-good" : "pts-bad"]);
  }
  for (const n of r.nils) {
    rows.push([`${name(n.seat)}: ${n.blind ? "blind nil" : "nil"} ${n.made ? "made" : `broken (${h.won[n.seat]} trick${h.won[n.seat] === 1 ? "" : "s"})`}`, n.points, n.made ? "pts-good" : "pts-bad"]);
  }
  if (r.bags) rows.push([`${r.bags} bag${r.bags === 1 ? "" : "s"}`, r.bags]);
  if (r.bagPenalty) rows.push([`Reached ${BAG_LIMIT} bags`, r.bagPenalty, "pts-bad"]);
  return (
    <section className={`breakdown ${team === teamOf(you) ? "is-us" : ""}`}>
      <h3>{teamName(seats, team, you)}</h3>
      <table className="summary-table">
        <tbody>
          {rows.map(([label, pts, cls], i) => (
            <tr key={i}>
              <td>{label}</td>
              <td className={cls ?? ""}>{pts === null ? "" : fmt(pts)}</td>
            </tr>
          ))}
          <tr className="breakdown-total">
            <td>This hand</td>
            <td className={r.points < 0 ? "pts-bad" : ""}>{fmt(r.points)}</td>
          </tr>
          <tr>
            <td>Score · bags</td>
            <td>
              <strong>{h.totals[team]}</strong> <span className="muted">· {h.bagTotals[team]}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

export function HandSummaryDialog({ model, now }: { model: TableModel; now: number }) {
  const { view, seats } = model;
  const h = view.history[view.history.length - 1];
  if (!h) return null;
  const you = view.seat;
  const mine = teamOf(you);
  const youReady = seats[you].ready;
  const countdown = model.nextHandAt ? Math.max(0, Math.ceil((model.nextHandAt - now) / 1000)) : null;
  return (
    <Dialog title={`Hand ${h.handNumber + 1} done`} wide>
      <div className="breakdowns">
        <TeamBreakdown h={h} team={mine} seats={seats} you={you} />
        <TeamBreakdown h={h} team={(1 - mine) as Team} seats={seats} you={you} />
      </div>
      <p className="dialog-sub center">
        Game to {view.rules.targetScore}.{" "}
        {view.scores[0] === view.scores[1] && view.scores.some((s) => s >= view.rules.targetScore) ? "Tied past the target: one more hand. " : ""}
        Next to deal: {seats[(h.dealer + 1) % 4].name}.
      </p>
      <button className="primary-btn wide" onClick={model.ready} disabled={model.mode === "online" && youReady} autoFocus>
        {model.mode === "online" && youReady ? "Waiting for the others…" : "Deal next hand"}
        {model.mode === "online" && countdown !== null && <small>auto in {countdown}s</small>}
      </button>
    </Dialog>
  );
}

const CONFETTI = Array.from({ length: 36 }, (_, i) => ({
  suit: (i % 4) as 0 | 1 | 2 | 3,
  x: (i * 37) % 100,
  delay: ((i * 53) % 90) / 100,
  dur: 2.2 + ((i * 29) % 12) / 10,
  spin: ((i * 71) % 2 ? 1 : -1) * (180 + ((i * 17) % 360)),
  size: 12 + ((i * 13) % 14)
}));

/** Falling suit symbols behind the win dialog. */
function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {CONFETTI.map((c, i) => (
        <span
          key={i}
          className={c.suit === 1 || c.suit === 2 ? "is-red" : ""}
          style={{ left: `${c.x}%`, animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s`, "--spin": `${c.spin}deg` } as React.CSSProperties}
        >
          <SuitIcon suit={c.suit} size={c.size} />
        </span>
      ))}
    </div>
  );
}

export function GameOverDialog({ model }: { model: TableModel }) {
  const { view, seats } = model;
  const you = view.seat;
  const mine = teamOf(you);
  const won = view.winner === mine;
  const winner = (view.winner ?? 0) as Team;
  const loser = (1 - winner) as Team;
  const mercy = view.rules.mercy && view.scores[loser] <= -200 && view.scores[winner] < view.rules.targetScore;
  const nils = view.history.flatMap((h) => h.teams.flatMap((t) => t.nils));
  const last = view.history[view.history.length - 1];
  const [sheet, setSheet] = useState(false);
  // The full scoreboard replaces this dialog rather than stacking on top of it; closing it comes back here.
  if (sheet) return <ScoreSheet view={view} seats={seats} onClose={() => setSheet(false)} />;
  return (
    <Dialog title={won ? "Your team wins!" : "Game over"} className="gameover-dialog" wide>
      {won && <Confetti />}
      <p className="center big">
        {won ? `You and ${seats[(you + 2) % 4].name} win` : `${teamName(seats, winner, you)} win`}
        {mercy ? " (the other team fell to −200)." : "."}
      </p>
      <ol className="podium">
        {[winner, loser].map((t, i) => (
          <li key={t} className={`${i === 0 ? "is-winner" : ""} ${t === mine ? "is-you" : ""}`}>
            <span className="podium-rank">{i + 1}</span>
            <span className="podium-name">{teamName(seats, t, you)}</span>
            <strong>{view.scores[t]}</strong>
          </li>
        ))}
      </ol>
      <GameOverRecord id={model.recordId ?? null} />
      {last && (
        <details className="final-hand" open>
          <summary>Last hand ({last.handNumber + 1}) scored</summary>
          <div className="breakdowns">
            <TeamBreakdown h={last} team={mine} seats={seats} you={you} />
            <TeamBreakdown h={last} team={(1 - mine) as Team} seats={seats} you={you} />
          </div>
        </details>
      )}
      <p className="dialog-sub center">
        {view.history.length} hand{view.history.length === 1 ? "" : "s"} · {nils.filter((n) => n.made).length}/{nils.length} nils made ·{" "}
        <button className="link-btn" onClick={() => setSheet(true)}>Full scoreboard</button>
      </p>
      <div className="dialog-actions">
        {(model.mode === "solo" || model.isHost) && <button className="primary-btn" onClick={model.newGame}>Play again</button>}
        {model.mode === "online" && !model.isHost && <p className="muted">Waiting for the host to start a rematch…</p>}
        <button className="secondary-btn" onClick={model.leave}>Main menu</button>
      </div>
    </Dialog>
  );
}
