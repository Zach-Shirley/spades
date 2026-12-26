import { useEffect, useMemo, useRef, useState } from "react";
import { strategicBid } from "../bots/bots";
import { SPADES, SUIT_SYMBOLS, cardName, rankOf, suitOf, type Card } from "../engine/cards";
import { NIL_VALUE, BLIND_NIL_VALUE, partnerOf, teamOf, type CompletedTrick, type Play, type Seat } from "../engine/game";
import type { PlayerView } from "../engine/view";
import { PlayingCard, SuitIcon } from "./Card";
import { POSITION_NAMES, relativePosition, teamName, type SeatDisplay, type TableModel } from "./model";
import { GameOverDialog, HandSummaryDialog, LastTrickDialog, ScoreSheet, TrickLog } from "./panels";
import { CoachTip, useCoach } from "./coach";
import { isMuted, onSoundChange, setMuted, sfx } from "./sound";
import { TRICK_PAUSE_MS } from "./useLocalGame";

const COLLECT_AFTER_MS = 820;

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Touch screens get tap-to-select, tap-again-to-play; a mouse plays on the first click. */
function useCoarsePointer() {
  const query = "(pointer: coarse)";
  const [coarse, setCoarse] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setCoarse(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return coarse;
}

/** Hand order on screen: suits alternate colour (♦ ♣ ♥ ♠), spades on the right. */
const SUIT_ORDER = [1, 0, 2, 3];
const displayOrder = (a: Card, b: Card) => SUIT_ORDER.indexOf(suitOf(a)) - SUIT_ORDER.indexOf(suitOf(b)) || rankOf(a) - rankOf(b);

/** Why a card the player tapped cannot be played. */
function illegalHint(view: PlayerView, card: Card): string {
  if (view.phase !== "playing") return "";
  if (view.turn !== view.seat) return "Wait for your turn.";
  if (view.trick.length === 0) {
    if (suitOf(card) === SPADES && !view.spadesBroken) return "Spades haven't been broken yet. Lead another suit.";
  } else {
    const led = suitOf(view.trick[0].card);
    if (suitOf(card) !== led && view.hand.some((c) => suitOf(c) === led)) return `You must follow suit: play a ${SUIT_SYMBOLS[led]}.`;
  }
  return "That card can't be played now.";
}

export function bidLabel(bid: number | null, blind: boolean): string {
  if (bid === null) return "";
  if (bid === 0) return blind ? "Blind nil" : "Nil";
  return `Bid ${bid}`;
}

/** First-game tips, in the order they come up. */
const TIPS = {
  bid: {
    title: "Your bid",
    text: "Count the tricks you expect to take: aces, guarded kings and spades win them. Your bid adds to your partner's, and your team must make the total. The marked number is what a bot would bid."
  },
  play: {
    title: "Playing a card",
    text: "Follow the suit led if you can; spades beat every other suit. Click a bright card to play it (on a phone: tap to pick, tap again or swipe up). Tap a dimmed card to see why it's blocked."
  },
  scores: {
    title: "Keeping score",
    text: "Scores opens the scoreboard: a chart of the running totals and every hand's bids, tricks and points. Menu has the full rules, the bot level and the volume."
  }
} as const;

export function Table({ model, onMenu }: { model: TableModel; onMenu: () => void }) {
  const { view, seats } = model;
  const you = view.seat;
  const [hold, setHold] = useState<{ trick: CompletedTrick; index: number; collecting: boolean } | null>(null);
  const [panel, setPanel] = useState<null | "scores" | "tricks" | "last">(null);
  const [hint, setHint] = useState<string | null>(null);
  const [muted, setMutedState] = useState(isMuted());
  useEffect(() => onSoundChange(() => setMutedState(isMuted())), []);
  const [dealing, setDealing] = useState(true);
  const [moment, setMoment] = useState<{ id: number; text: string; tone: "good" | "bad" | "info"; spade?: boolean } | null>(null);
  const momentTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const prev = useRef<PlayerView | null>(null);
  const holdTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const now = useNow(model.nextHandAt !== null || seats.some((s) => s.note));
  const coarse = useCoarsePointer();
  const [selected, setSelected] = useState<Card | null>(null);
  const scrub = useRef<{ x: number; y: number; moved: boolean; card: Card | null } | null>(null);
  const suppressClick = useRef(false);

  const handKey = `${view.handNumber}-${view.history.length}`;
  const coach = useCoach();

  // ---- reactions to state changes: animation holds and sounds
  useEffect(() => {
    const before = prev.current;
    prev.current = view;
    if (!before) {
      sfx.deal();
      return;
    }
    const newHand = before.handNumber !== view.handNumber || before.history.length > view.history.length;
    if (newHand) {
      clearHold();
      setDealing(true);
      sfx.deal();
      return;
    }
    if (!before.revealed && view.revealed) setDealing(true);
    const playedBefore = before.tricks.length * 4 + before.trick.length;
    const playedNow = view.tricks.length * 4 + view.trick.length;
    if (playedNow > playedBefore) {
      const lastPlay = view.trick.length ? view.trick[view.trick.length - 1] : view.tricks[view.tricks.length - 1]?.plays.slice(-1)[0];
      sfx.card(lastPlay ? panFor(lastPlay.seat) : 0);
      if (!before.spadesBroken && view.spadesBroken) {
        sfx.broken();
        flash("Spades are broken", "info", 0, true);
      }
    }
    if (before.bids[you] === null && view.bids[you] !== null) coach.dismiss("bid");
    if (playedNow > playedBefore && before.turn === you && before.phase === "playing") coach.dismiss("play");
    const bidsBefore = before.bids.filter((b) => b !== null).length;
    if (view.bids.filter((b) => b !== null).length > bidsBefore) sfx.select();
    if (view.tricks.length > before.tricks.length) {
      const index = view.tricks.length - 1;
      startHold(view.tricks[index], index);
      const t = view.tricks[index];
      // A nil bidder just took a trick: that nil is broken.
      if (view.bids[t.winner] === 0 && view.won[t.winner] === 1) {
        setTimeout(() => sfx.nilBroken(), 400);
        const good = teamOf(t.winner) !== teamOf(you);
        flash(t.winner === you ? "Your nil is broken" : `${seats[t.winner].name}'s nil is broken`, good ? "good" : "bad", 400);
      } else {
        // A team just reached its bid, or can no longer reach it.
        // One call-out per trick, your own team's news first.
        const left = 13 - view.tricks.length;
        for (const team of [teamOf(you), 1 - teamOf(you)]) {
          const need = (v: PlayerView) => [team, team + 2].reduce((n, s) => n + (v.bids[s] ? v.bids[s]! - v.won[s] : 0), 0);
          const us = team === teamOf(you);
          if (need(before) > 0 && need(view) === 0) {
            flash(us ? "Bid made!" : "They made their bid", us ? "good" : "bad", 450);
            if (us) setTimeout(() => sfx.made(), 450);
            break;
          } else if (need(before) > 0 && need(before) <= left + 1 && need(view) > left) {
            flash(us ? "Your team is set" : "They're set!", us ? "bad" : "good", 450);
            setTimeout(() => sfx.set(), 450);
            break;
          }
        }
      }
    } else if (view.trick.length > 0 && hold) {
      clearHold();
    }
    const myTurn = (view.phase === "playing" || view.phase === "bidding") && view.turn === you;
    const wasMyTurn = (before.phase === "playing" || before.phase === "bidding") && before.turn === you && before.phase === view.phase;
    if (myTurn && !wasMyTurn) {
      setTimeout(() => sfx.turn(), view.phase === "playing" && view.trick.length === 0 && view.tricks.length ? TRICK_PAUSE_MS : 150);
    }
    if (before.phase === "playing" && (view.phase === "handOver" || view.phase === "gameOver")) {
      const last = view.history[view.history.length - 1];
      if (last?.teams[teamOf(you)].nils.some((n) => n.made)) setTimeout(() => sfx.nilMade(), TRICK_PAUSE_MS);
    }
    if (before.phase !== "gameOver" && view.phase === "gameOver") {
      setTimeout(() => (view.winner === teamOf(you) ? sfx.win() : sfx.lose()), 900);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    if (!dealing) return;
    const id = setTimeout(() => setDealing(false), 1100);
    return () => clearTimeout(id);
  }, [dealing, handKey]);

  useEffect(
    () => () => {
      holdTimers.current.forEach(clearTimeout);
      momentTimers.current.forEach(clearTimeout);
    },
    []
  );

  /** Stereo position of a seat: left of you, across or you in the middle, right of you. */
  function panFor(seat: Seat) {
    const pos = POSITION_NAMES[relativePosition(seat, you)];
    return pos === "left" ? -0.55 : pos === "right" ? 0.55 : 0;
  }

  function flash(text: string, tone: "good" | "bad" | "info", delay = 0, spade = false) {
    const id = Date.now() + Math.random();
    momentTimers.current.push(
      setTimeout(() => setMoment({ id, text, tone, spade }), delay),
      setTimeout(() => setMoment((m) => (m && m.id === id ? null : m)), delay + 1700)
    );
  }

  function clearHold() {
    holdTimers.current.forEach(clearTimeout);
    holdTimers.current = [];
    setHold(null);
  }

  function startHold(trick: CompletedTrick, index: number) {
    clearHold();
    setHold({ trick, index, collecting: false });
    holdTimers.current.push(
      setTimeout(() => {
        setHold((h) => (h && h.index === index ? { ...h, collecting: true } : h));
        sfx.collect(panFor(trick.winner));
      }, COLLECT_AFTER_MS),
      setTimeout(() => setHold((h) => (h && h.index === index ? null : h)), TRICK_PAUSE_MS)
    );
  }

  useEffect(() => {
    if (!hint) return;
    const id = setTimeout(() => setHint(null), 2400);
    return () => clearTimeout(id);
  }, [hint]);

  // ---- derived display state
  const centerPlays: Play[] = hold ? hold.trick.plays : view.trick;
  const collectingTo = hold?.collecting ? POSITION_NAMES[relativePosition(hold.trick.winner, you)] : null;
  const busy = hold !== null;
  const canPlay = view.phase === "playing" && view.turn === you && !busy;
  const bidding = view.phase === "bidding";
  const myBidTurn = bidding && view.turn === you;
  const myTeam = teamOf(you);

  useEffect(() => setSelected(null), [view.turn, view.phase, view.tricks.length, handKey]);

  function playCard(card: Card) {
    setSelected(null);
    setHint(null);
    model.play(card);
  }

  function onCardClick(card: Card) {
    if (suppressClick.current) return;
    if (canPlay && view.legal.includes(card)) {
      if (!coarse || selected === card) playCard(card);
      else {
        setSelected(card);
        setHint(null);
        sfx.tick();
      }
      return;
    }
    if (view.phase === "playing") {
      setHint(busy ? "Collecting the trick…" : illegalHint(view, card));
      if (!busy) sfx.error();
    } else if (bidding) {
      setHint(myBidTurn ? "Choose your bid first." : "Bidding is still going.");
    }
  }

  function status(): string {
    if (bidding) {
      if (myBidTurn) return view.revealed ? "Your bid: how many tricks will you take?" : "Look at your cards, or bid blind nil.";
      const s = seats[view.turn];
      if (!view.revealed && view.canBlindNil && view.bids[you] === null) return `${s.name} is bidding. You may still bid blind nil.`;
      if (view.blind[you]) return `You bid blind nil. ${s.name} is bidding…`;
      return s.kind === "bot" ? `${s.name} is bidding…` : `Waiting for ${s.name} to bid…`;
    }
    if (view.phase === "playing") {
      if (canPlay && selected !== null && view.legal.includes(selected)) return `Tap the ${cardName(selected)} again to play it.`;
      if (busy) {
        const w = hold!.trick.winner;
        return `${seats[w].kind === "you" ? "You take" : `${seats[w].name} takes`} the trick.`;
      }
      if (view.turn === you) return view.trick.length === 0 ? "Your lead." : "Your turn.";
      const s = seats[view.turn];
      return s.kind === "bot" ? `${s.name} is thinking…` : `Waiting for ${s.name}…`;
    }
    return "";
  }

  const toggleMute = () => {
    setMuted(!muted);
    setMutedState(!muted);
  };

  const showSummary = view.phase === "handOver" && !busy;
  const showGameOver = view.phase === "gameOver" && !busy;
  const lastTrick = view.tricks.length ? view.tricks[view.tricks.length - 1] : null;
  const handCards: (Card | null)[] = view.revealed ? [...view.hand].sort(displayOrder) : Array.from({ length: view.handCounts[you] }, () => null);
  const n = handCards.length;

  // Touch: slide a finger along the hand to move the selection; flick up to play it.
  const cardAt = (x: number, y: number): Card | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>(".hand [data-card]");
    return el ? Number(el.dataset.card) : null;
  };
  const scrubHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" || !view.revealed) return;
      scrub.current = { x: e.clientX, y: e.clientY, moved: false, card: cardAt(e.clientX, e.clientY) };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const st = scrub.current;
      if (!st) return;
      if (!st.moved && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) st.moved = true;
      if (!st.moved || !canPlay) return;
      const c = cardAt(e.clientX, e.clientY);
      if (c !== null && c !== selected && view.legal.includes(c)) {
        setSelected(c);
        setHint(null);
        sfx.tick();
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const st = scrub.current;
      scrub.current = null;
      if (!st || !st.moved) return;
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      const flick = st.y - e.clientY > 48;
      const card = selected ?? st.card;
      if (flick && canPlay && card !== null && view.legal.includes(card)) playCard(card);
    },
    onPointerCancel: () => {
      scrub.current = null;
    }
  };

  return (
    <div className="table-screen">
      <header className="topbar">
        <button className="icon-btn" onClick={onMenu} aria-label="Menu">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        <div className="topbar-info">
          <span className="chip">Hand {view.handNumber + 1}<span className="chip-target"> · to {view.rules.targetScore}</span></span>
          <span className={`chip spades-chip ${view.spadesBroken ? "is-broken" : ""}`} title={view.spadesBroken ? "Spades are broken: they may be led" : "Spades can't be led until one is played"}>
            <SuitIcon suit={3} size={13} /> {view.spadesBroken ? "Broken" : "Unbroken"}
          </span>
          {model.roomCode && <span className="chip chip-code">Room {model.roomCode}</span>}
          {model.connection === "reconnecting" && <span className="chip chip-warn">Reconnecting…</span>}
        </div>
        <div className="topbar-actions">
          <button className="pill-btn" onClick={() => setPanel("last")} disabled={!lastTrick}>Last trick</button>
          <button className="pill-btn hide-narrow" onClick={() => setPanel("tricks")}>Tricks</button>
          <button className="pill-btn" onClick={() => setPanel("scores")}>Scores</button>
          <button className="icon-btn" onClick={toggleMute} aria-label={muted ? "Unmute sound" : "Mute sound"} aria-pressed={muted}>
            {muted ? (
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM17 9l4 6M21 9l-4 6" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            )}
          </button>
        </div>
      </header>

      <TeamBoard view={view} seats={seats} onOpen={() => setPanel("scores")} />

      <main className="felt">
        {[1, 2, 3].map((rel) => {
          const seat = ((you + rel) % 4) as Seat;
          const pos = POSITION_NAMES[rel];
          const count = view.handCounts[seat];
          const toAct = (view.phase === "playing" || bidding) && view.turn === seat && !busy;
          return (
            <section key={seat} className={`opponent opponent-${pos}`} aria-label={`${seats[seat].name}'s seat`}>
              <div className={`opp-hand ${dealing ? "is-dealing" : ""}`} style={{ "--n": count } as React.CSSProperties} key={handKey}>
                {Array.from({ length: count }, (_, i) => (
                  <PlayingCard key={i} faceDown className="opp-card" style={{ "--i": i } as React.CSSProperties} />
                ))}
              </div>
              <SeatPlate
                seat={seat}
                view={view}
                display={seats[seat]}
                partner={teamOf(seat) === myTeam}
                note={seats[seat].note ? noteWithCountdown(seats[seat].note!, now) : undefined}
                toAct={toAct}
              />
            </section>
          );
        })}

        <div className={`trick ${collectingTo ? `collect-${collectingTo}` : ""}`} aria-label="Cards on the table" aria-live="polite">
          {centerPlays.map((p) => {
            const pos = POSITION_NAMES[relativePosition(p.seat, you)];
            const winning = hold && p.seat === hold.trick.winner;
            return <PlayingCard key={`${hold?.index ?? view.tricks.length}-${p.card}`} card={p.card} className={`trick-card from-${pos} ${winning ? "is-winning" : ""}`} />;
          })}
        </div>

        {bidding && (
          <BidPanel
            view={view}
            seats={seats}
            onBid={(bid, blind) => model.bid(bid, blind)}
            onReveal={model.reveal}
          />
        )}

        {moment && (
          <div key={moment.id} className={`moment is-${moment.tone}`} role="status">
            {moment.spade && <SuitIcon suit={3} size={18} />}
            {moment.text}
          </div>
        )}
        {moment?.spade && <div key={`burst-${moment.id}`} className="spade-burst" aria-hidden="true"><SuitIcon suit={3} size={180} /></div>}

        <div className="self-plate">
          <SeatPlate seat={you} view={view} display={seats[you]} partner toAct={canPlay || myBidTurn} />
        </div>

        <div className="status-line" role="status">
          <span>{hint ?? status()}</span>
        </div>
      </main>

      <footer className={`me ${canPlay ? "is-turn" : ""}`}>
        <div className={`hand ${dealing ? "is-dealing" : ""}`} style={{ "--n": n } as React.CSSProperties} key={`${handKey}-${view.revealed}`} {...scrubHandlers}>
          {handCards.map((card, i) => {
            if (card === null) return <PlayingCard key={`down-${i}`} faceDown className="hand-card" style={{ "--i": i } as React.CSSProperties} />;
            const playable = canPlay && view.legal.includes(card);
            const dim = view.phase === "playing" && view.turn === you && !busy && !view.legal.includes(card);
            return (
              <PlayingCard
                key={card}
                card={card}
                onClick={() => onCardClick(card)}
                selected={selected === card}
                className={`hand-card ${playable ? "is-playable" : ""} ${dim ? "is-dim" : ""}`}
                style={{ "--i": i } as React.CSSProperties}
              />
            );
          })}
        </div>
      </footer>

      {!panel && (() => {
        const id = myBidTurn && view.revealed && !busy && !coach.isSeen("bid")
          ? "bid"
          : canPlay && coach.isSeen("bid") && !coach.isSeen("play")
            ? "play"
            : (bidding || view.phase === "playing") && view.history.length > 0 && !coach.isSeen("scores")
              ? "scores"
              : null;
        if (!id) return null;
        const order = ["bid", "play", "scores"] as const;
        return (
          <CoachTip key={id} step={`Tip ${order.indexOf(id) + 1} of 3`} title={TIPS[id].title} onDismiss={() => coach.dismiss(id)} onSkipAll={coach.dismissAll}>
            {TIPS[id].text}
          </CoachTip>
        );
      })()}
      {panel === "scores" && <ScoreSheet view={view} seats={seats} onClose={() => setPanel(null)} />}
      {panel === "tricks" && <TrickLog view={view} seats={seats} onClose={() => setPanel(null)} />}
      {panel === "last" && lastTrick && <LastTrickDialog trick={lastTrick} seats={seats} you={you} onClose={() => setPanel(null)} onAll={() => setPanel("tricks")} />}
      {showSummary && <HandSummaryDialog model={model} now={now} />}
      {showGameOver && <GameOverDialog model={model} />}
    </div>
  );
}

/** Both teams' scores and bags, always visible under the top bar. */
export function TeamBoard({ view, seats, onOpen }: { view: PlayerView; seats: SeatDisplay[]; onOpen: () => void }) {
  const mine = teamOf(view.seat);
  return (
    <button className="team-board" onClick={onOpen} aria-label="Open the scoreboard">
      {[mine, 1 - mine].map((t) => {
        const contract = [t, t + 2].reduce((sum, s) => sum + (view.bids[s] ?? 0), 0);
        // A nil bidder's tricks are bags; they never count toward the partner's bid.
        const taken = [t, t + 2].reduce((sum, s) => sum + (view.bids[s] === 0 ? 0 : view.won[s]), 0);
        const bidsIn = view.bids[t] !== null && view.bids[t + 2] !== null;
        return (
          <div key={t} className={`team-score ${t === mine ? "is-us" : "is-them"}`}>
            <span className="team-label">{t === mine ? "Your team" : "Opponents"}</span>
            <span className="team-names">{teamName(seats, t as 0 | 1, view.seat)}</span>
            <strong className="team-points">{view.scores[t]}</strong>
            <span className="team-meta">
              <span title="Bags carried (10 bags cost 100 points)">
                {view.bags[t]} bag{view.bags[t] === 1 ? "" : "s"}
              </span>
              {view.phase === "playing" && bidsIn && (
                <span className="team-progress" title="Tricks taken / tricks bid this hand">
                  {taken}/{contract}
                </span>
              )}
            </span>
          </div>
        );
      })}
      <span className="team-target">to {view.rules.targetScore}</span>
    </button>
  );
}

function BidPanel({ view, seats, onBid, onReveal }: { view: PlayerView; seats: SeatDisplay[]; onBid: (bid: number, blind: boolean) => void; onReveal: () => void }) {
  const you = view.seat;
  const myTurn = view.turn === you;
  const partner = partnerOf(you);
  const [choice, setChoice] = useState<number | null>(null);
  useEffect(() => setChoice(null), [view.handNumber]);
  const suggestion = useMemo(() => (view.revealed && myTurn ? strategicBid(view) : null), [view, myTurn]);

  const order = [1, 2, 3, 4].map((k) => ((view.dealer + k) % 4) as Seat);
  const bidsLine = (
    <ol className="bid-order" aria-label="Bids so far">
      {order.map((s) => (
        <li key={s} className={`${s === view.turn ? "is-turn" : ""} ${teamOf(s) === teamOf(you) ? "is-us" : ""}`}>
          <span className="bid-who">{s === you ? "You" : seats[s].name}</span>
          <span className="bid-what">{view.bids[s] === null ? (s === view.turn ? "…" : "—") : bidLabel(view.bids[s], view.blind[s]).replace("Bid ", "")}</span>
        </li>
      ))}
    </ol>
  );

  if (!view.revealed && view.bids[you] === null) {
    const why = view.rules.blindNil === "always" ? "This table allows blind nil on any hand" : "Your team is 100 or more behind, so you may bid blind nil";
    return (
      <div className="bid-panel">
        <h3>Blind nil?</h3>
        <p className="muted small">
          {why}: bid nil before you look. Take no tricks for +{BLIND_NIL_VALUE}; take any and lose {BLIND_NIL_VALUE}.
        </p>
        {bidsLine}
        <div className="bid-actions">
          <button className="primary-btn" onClick={onReveal}>Show my cards</button>
          <button className="secondary-btn danger" disabled={!myTurn} onClick={() => onBid(0, true)}>
            Bid blind nil {myTurn ? "" : "(on your turn)"}
          </button>
        </div>
      </div>
    );
  }

  if (!myTurn) {
    return <div className="bid-panel is-compact">{bidsLine}</div>;
  }

  const partnerBid = view.bids[partner];
  return (
    <div className="bid-panel">
      <h3>Your bid</h3>
      {bidsLine}
      <div className="bid-grid" role="radiogroup" aria-label="Number of tricks to bid">
        {view.rules.nil && (
          <button role="radio" aria-checked={choice === 0} className={`bid-btn nil ${choice === 0 ? "is-on" : ""} ${suggestion === 0 ? "is-suggested" : ""}`} onClick={() => setChoice(0)} title={`Take no tricks: +${NIL_VALUE}, or −${NIL_VALUE} if you take any`}>
            Nil
          </button>
        )}
        {Array.from({ length: 13 }, (_, i) => i + 1).map((b) => (
          <button key={b} role="radio" aria-checked={choice === b} className={`bid-btn ${choice === b ? "is-on" : ""} ${suggestion === b ? "is-suggested" : ""}`} onClick={() => setChoice(b)}>
            {b}
          </button>
        ))}
      </div>
      <p className="muted small bid-help">
        {choice === 0
          ? `Nil: take no tricks for +${NIL_VALUE}, or lose ${NIL_VALUE} if you take one. Your partner's tricks count on their own.`
          : partnerBid !== null
            ? `Partner bid ${bidLabel(partnerBid, view.blind[partner]).replace("Bid ", "").toLowerCase()}. ${suggestion !== null ? `A bot would bid ${suggestion === 0 ? "nil" : suggestion}.` : ""}`
            : suggestion !== null
              ? `A bot would bid ${suggestion === 0 ? "nil" : suggestion} with this hand.`
              : ""}
      </p>
      <button className="primary-btn wide" disabled={choice === null} onClick={() => choice !== null && onBid(choice, false)}>
        {choice === null ? "Pick a number" : choice === 0 ? "Bid nil" : `Bid ${choice}`}
      </button>
    </div>
  );
}

function noteWithCountdown(note: string, now: number) {
  return note.replace(/\{until:(\d+)\}/, (_, t) => `${Math.max(0, Math.ceil((Number(t) - now) / 1000))}s`);
}

function SeatPlate(props: { seat: Seat; view: PlayerView; display: SeatDisplay; partner: boolean; note?: string; toAct: boolean }) {
  const { seat, view, display } = props;
  const bid = view.bids[seat];
  const isNil = bid === 0;
  const nilBroken = isNil && view.won[seat] > 0;
  const bidText = bid === null ? (view.phase === "bidding" ? (view.turn === seat ? "bidding…" : "waiting") : "") : bidLabel(bid, view.blind[seat]);
  const relation = display.kind === "you" ? null : props.partner ? "partner" : null;
  return (
    <div className={`plate ${props.toAct ? "is-acting" : ""} ${display.connected ? "" : "is-away"} ${props.partner ? "is-team-us" : "is-team-them"}`}>
      <div className="plate-avatar" aria-hidden="true">
        {display.kind === "bot" ? (
          <svg viewBox="0 0 24 24" width="16" height="16"><rect x="5" y="8" width="14" height="10" rx="3" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M12 4v4M9 13h.01M15 13h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
        ) : (
          <span>{display.name.slice(0, 1).toUpperCase()}</span>
        )}
      </div>
      <div className="plate-text">
        <div className="plate-name">
          {display.name}
          {relation && <span className="plate-tag" data-short="P" title="Your partner">{relation}</span>}
          {view.dealer === seat && <span className="plate-tag dealer" data-short="D" title="Dealer">D</span>}
        </div>
        <div className="plate-score">
          {bid !== null && view.phase !== "bidding" ? (
            <>
              <strong className={nilBroken ? "is-bad" : ""}>{view.won[seat]}</strong>
              <span className={`plate-bid ${isNil ? "is-nil" : ""} ${nilBroken ? "is-bad" : ""}`}>
                {isNil ? `${view.blind[seat] ? "blind nil" : "nil"}${nilBroken ? " broken" : ""}` : `of ${bid}`}
              </span>
            </>
          ) : (
            <span className={`plate-bid ${isNil ? "is-nil" : ""}`}>{bidText}</span>
          )}
        </div>
        {props.note && <div className="plate-note">{props.note}</div>}
      </div>
    </div>
  );
}
