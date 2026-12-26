import { useEffect, useMemo, useState } from "react";
import type { Difficulty } from "./bots/bots";
import { DEFAULT_RULES, TARGET_OPTIONS, normalizeRules, type HouseRules, type Seat } from "./engine/game";
import { normalizeCode, type RoomSnapshot } from "./net/protocol";
import { storedSession, useOnline, type OnlineApi } from "./net/useOnline";
import { CardDefs, PlayingCard, SuitIcon } from "./ui/Card";
import type { TableModel } from "./ui/model";
import { Dialog } from "./ui/panels";
import { RecordDialog, useRecord } from "./ui/stats";
import { load, save } from "./ui/storage";
import { Table } from "./ui/Table";
import { resetTips } from "./ui/coach";
import { getVolume, isMuted, onSoundChange, setMuted, setVolume, sfx } from "./ui/sound";
import { clearSoloGame, savedSoloGame, useLocalGame, type SoloSettings } from "./ui/useLocalGame";

type Screen = { name: "home" } | { name: "solo"; resume: boolean } | { name: "online"; code?: string };

const SETTINGS_KEY = "spades.settings";
const SOLO_FLAG = "spades.inSolo";
const DEFAULT_SETTINGS: SoloSettings = { difficulty: "normal", rules: DEFAULT_RULES, playerName: "", pace: 1 };

function loadSettings(): SoloSettings {
  const s = load<Partial<SoloSettings>>(SETTINGS_KEY, {});
  return {
    difficulty: s.difficulty === "easy" || s.difficulty === "hard" ? s.difficulty : "normal",
    rules: normalizeRules(s.rules),
    playerName: typeof s.playerName === "string" ? s.playerName.slice(0, 16) : "",
    pace: s.pace === 0.5 ? 0.5 : 1
  };
}

function initialScreen(): Screen {
  const code = normalizeCode(new URLSearchParams(window.location.search).get("room"));
  if (code) return { name: "online", code };
  if (storedSession()) return { name: "online" };
  // A refresh during a solo game goes straight back to the table.
  if (sessionStorage.getItem(SOLO_FLAG) === "1" && savedSoloGame()) return { name: "solo", resume: true };
  return { name: "home" };
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [settings, setSettings] = useState<SoloSettings>(loadSettings);
  const [showRules, setShowRules] = useState(false);
  useEffect(() => save(SETTINGS_KEY, settings), [settings]);
  useEffect(() => {
    try {
      sessionStorage.setItem(SOLO_FLAG, screen.name === "solo" ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }, [screen.name]);

  const goHome = () => {
    window.history.replaceState(null, "", window.location.pathname);
    setScreen({ name: "home" });
  };

  return (
    <>
      <CardDefs />
      {screen.name === "home" && (
        <Home
          settings={settings}
          setSettings={setSettings}
          onSolo={(resume) => setScreen({ name: "solo", resume })}
          onOnline={() => setScreen({ name: "online" })}
          onRules={() => setShowRules(true)}
        />
      )}
      {screen.name === "solo" && <SoloGame settings={settings} resume={screen.resume} onExit={goHome} />}
      {screen.name === "online" && <OnlineScreen settings={settings} setSettings={setSettings} initialCode={screen.code} onExit={goHome} />}
      {showRules && <RulesDialog onClose={() => setShowRules(false)} />}
    </>
  );
}

// ------------------------------------------------------------------ home

function Home(props: { settings: SoloSettings; setSettings: (s: SoloSettings) => void; onSolo: (resume: boolean) => void; onOnline: () => void; onRules: () => void }) {
  const { settings, setSettings } = props;
  const saved = useMemo(() => savedSoloGame(), []);
  const [confirmNew, setConfirmNew] = useState(false);
  const record = useRecord();
  const [showRecord, setShowRecord] = useState(false);
  return (
    <div className="home">
      <div className="home-hero">
        <div className="hero-fan" aria-hidden="true">
          {[12, 25, 38, 51].map((c, i) => (
            <PlayingCard key={c} card={c} className="hero-card" style={{ "--i": i } as React.CSSProperties} />
          ))}
        </div>
        <h1>
          Spades<span className="title-mark"><SuitIcon suit={3} size={30} /></span>
        </h1>
        <p className="tagline">The classic partnership trick-taking game. Bid it, make it, and watch your bags.</p>
      </div>

      <div className="home-panels">
        <section className="panel">
          <h2>Play the bots</h2>
          {saved && (
            <button className="primary-btn wide" onClick={() => props.onSolo(true)}>
              Resume game <small>hand {saved.state.handNumber + 1} · {saved.difficulty}</small>
            </button>
          )}
          <DifficultyPicker value={settings.difficulty} onChange={(difficulty) => setSettings({ ...settings, difficulty })} />
          <label className="field">
            <span>Your name</span>
            <input value={settings.playerName} maxLength={16} placeholder="You" onChange={(e) => setSettings({ ...settings, playerName: e.target.value })} />
          </label>
          <label className="toggle">
            <input type="checkbox" checked={settings.pace === 0.5} onChange={(e) => setSettings({ ...settings, pace: e.target.checked ? 0.5 : 1 })} />
            <span>Fast bots</span>
          </label>
          <button
            className={saved ? "secondary-btn wide" : "primary-btn wide"}
            onClick={() => {
              if (saved && !confirmNew) return setConfirmNew(true);
              clearSoloGame();
              props.onSolo(false);
            }}
          >
            {confirmNew ? "Tap again to drop the saved game" : "New game"}
          </button>
          <button className="link-btn record-link" onClick={() => setShowRecord(true)}>
            Your record{record.games > 0 ? ` · ${record.wins} win${record.wins === 1 ? "" : "s"} in ${record.games}` : ""}
          </button>
        </section>

        <section className="panel">
          <h2>Play online</h2>
          <p className="muted">Make a room, share the code or link, and play with 2 to 4 people. Seats across the table are partners; bots fill the empty ones.</p>
          <button className="primary-btn wide" onClick={props.onOnline}>Create or join a room</button>
        </section>

        <section className="panel">
          <h2>House rules</h2>
          <RulesEditor rules={settings.rules} onChange={(rules) => setSettings({ ...settings, rules })} />
          <button className="link-btn" onClick={props.onRules}>How to play</button>
        </section>
      </div>
      {showRecord && <RecordDialog onClose={() => setShowRecord(false)} />}
      <footer className="home-foot">
        <span>All rights reserved; source is public to read.</span>
        <a href="https://github.com/Zach-Shirley/spades" target="_blank" rel="noreferrer">GitHub</a>
      </footer>
    </div>
  );
}

const DIFFICULTY_INFO: Record<Difficulty, string> = {
  easy: "Rough bids, takes tricks when it can, ignores its partner.",
  normal: "Counts its tricks, bids nil, covers its partner and dodges bags.",
  hard: "Tracks voids and plays out dozens of possible deals before every card."
};

function DifficultyPicker({ value, onChange, label = "Bot difficulty" }: { value: Difficulty; onChange: (d: Difficulty) => void; label?: string }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="segmented" role="radiogroup" aria-label="Bot difficulty">
        {(["easy", "normal", "hard"] as const).map((d) => (
          <button key={d} role="radio" aria-checked={value === d} className={value === d ? "is-on" : ""} onClick={() => onChange(d)}>
            {d[0].toUpperCase() + d.slice(1)}
          </button>
        ))}
      </div>
      <small className="muted">{DIFFICULTY_INFO[value]}</small>
    </div>
  );
}

function RulesEditor({ rules, onChange, disabled }: { rules: HouseRules; onChange: (r: HouseRules) => void; disabled?: boolean }) {
  return (
    <div className="rules-editor">
      <div className="field">
        <span>Game ends at</span>
        <div className="segmented" role="radiogroup" aria-label="Target score">
          {TARGET_OPTIONS.map((t) => (
            <button key={t} role="radio" aria-checked={rules.targetScore === t} className={rules.targetScore === t ? "is-on" : ""} disabled={disabled} onClick={() => onChange({ ...rules, targetScore: t })}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={rules.nil} disabled={disabled} onChange={(e) => onChange({ ...rules, nil: e.target.checked })} />
        <span>Nil bids allowed</span>
      </label>
      <div className="field">
        <span>Blind nil</span>
        <div className="segmented" role="radiogroup" aria-label="Blind nil">
          {([["off", "Off"], ["behind100", "Down 100+"], ["always", "Always"]] as const).map(([v, label]) => (
            <button key={v} role="radio" aria-checked={rules.blindNil === v} className={rules.blindNil === v ? "is-on" : ""} disabled={disabled || !rules.nil} onClick={() => onChange({ ...rules, blindNil: v })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={rules.mercy} disabled={disabled} onChange={(e) => onChange({ ...rules, mercy: e.target.checked })} />
        <span>A team at −200 loses</span>
      </label>
    </div>
  );
}

function RulesDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How to play" onClose={onClose} wide>
      <div className="rules-text">
        <p><strong>Teams:</strong> four players in two partnerships. You sit across from your partner. Your team's tricks and points are shared.</p>
        <p><strong>Bidding:</strong> after the deal, each player in turn bids how many tricks they expect to take (1 to 13), or <em>nil</em>. A team's two bids add up to its contract.</p>
        <p><strong>Play:</strong> the player left of the dealer leads. Follow the led suit if you can; otherwise play anything. Spades are trumps: the highest spade wins, else the highest card of the suit led.</p>
        <p><strong>Breaking spades:</strong> you can't lead a spade until one has been played on another suit, unless you hold nothing but spades.</p>
        <p><strong>Scoring:</strong> make your contract and score 10 per trick bid, plus 1 per extra trick (a <em>bag</em>). Fall short and lose 10 per trick bid.</p>
        <p><strong>Bags:</strong> every time a team collects 10 bags it loses 100 points. Overbidding sets you; underbidding piles up bags.</p>
        <p><strong>Nil:</strong> bid to take no tricks at all: +100 if you manage it, −100 if you take even one. A nil bidder's tricks never count toward the partner's contract; they count as bags. Your partner can cover you by winning tricks you might take.</p>
        <p><strong>Blind nil:</strong> bid nil before looking at your cards, for ±200. By default only a team trailing by 100 or more may do it.</p>
        <p><strong>Winning:</strong> the first team to 500 (or the target you pick) wins; if both pass it, the higher score wins, and a tie plays on. With the mercy rule, a team at −200 loses.</p>
        <p><strong>Tips:</strong> tap a dimmed card to see why it can't be played. The bid panel shows what a bot would bid with your hand.</p>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ solo

function SoloGame({ settings, resume, onExit }: { settings: SoloSettings; resume: boolean; onExit: () => void }) {
  const model = useLocalGame(settings, resume, onExit);
  const [menu, setMenu] = useState(false);
  const [rules, setRules] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [tipsReset, setTipsReset] = useState(false);
  const r = model.view.rules;
  const rulesText = [
    `game to ${r.targetScore}`,
    r.nil ? "nil allowed" : "no nil",
    !r.nil || r.blindNil === "off" ? "no blind nil" : r.blindNil === "always" ? "blind nil on any hand" : "blind nil when 100+ behind",
    r.mercy ? "−200 loses" : null
  ].filter(Boolean).join(" · ");
  const closeMenu = () => {
    setMenu(false);
    setConfirmRestart(false);
    setTipsReset(false);
  };
  return (
    <>
      <Table
        model={model}
        onMenu={() => {
          setTipsReset(false);
          setMenu(true);
        }}
      />
      {menu && (
        <Dialog title="Menu" onClose={closeMenu}>
          <p className="muted">
            Rules: {rulesText}{settings.pace < 1 ? " · fast bots" : ""}. Your game is saved in this browser.
          </p>
          {model.setDifficulty && <DifficultyPicker value={model.difficulty} onChange={model.setDifficulty} label="Bot level for this game" />}
          <VolumeControl />
          <div className="dialog-actions column">
            <button className="secondary-btn" onClick={closeMenu}>Keep playing</button>
            <button className="secondary-btn" onClick={() => { setRules(true); setMenu(false); }}>How to play</button>
            <button className="secondary-btn" disabled={tipsReset} onClick={() => { resetTips(); setTipsReset(true); }}>
              {tipsReset ? "Tips will show again" : "Show the beginner tips again"}
            </button>
            {confirmRestart ? (
              <button
                className="secondary-btn danger"
                onClick={() => {
                  model.newGame();
                  closeMenu();
                }}
              >
                Yes, throw this game away and restart
              </button>
            ) : (
              <button className="secondary-btn" onClick={() => setConfirmRestart(true)}>
                Restart (same rules)
              </button>
            )}
            <button className="primary-btn" onClick={onExit}>Main menu</button>
          </div>
        </Dialog>
      )}
      {rules && <RulesDialog onClose={() => setRules(false)} />}
    </>
  );
}

function VolumeControl() {
  const [vol, setVol] = useState(() => (isMuted() ? 0 : getVolume()));
  // Follow changes made elsewhere (the top-bar speaker button).
  useEffect(() => onSoundChange(() => setVol(isMuted() ? 0 : getVolume())), []);
  return (
    <div className="field menu-section">
      <span>Sound volume</span>
      <div className="volume-row">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(vol * 100)}
          aria-label="Sound volume"
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            setVol(v);
            setVolume(v);
            if (v === 0) setMuted(true);
          }}
          onPointerUp={() => sfx.preview()}
          onKeyUp={() => sfx.preview()}
        />
        <output>{vol === 0 ? "Off" : `${Math.round(vol * 100)}%`}</output>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ online

function OnlineScreen(props: { settings: SoloSettings; setSettings: (s: SoloSettings) => void; initialCode?: string; onExit: () => void }) {
  const online = useOnline();
  const snap = online.snapshot;
  if (snap && snap.stage === "playing" && snap.view) return <OnlineGame online={online} snapshot={snap} onExit={props.onExit} />;
  if (snap) return <Lobby online={online} snapshot={snap} onExit={props.onExit} />;
  return <OnlineEntry {...props} online={online} />;
}

function ServerBadge({ online }: { online: OnlineApi }) {
  if (online.status === "ready") {
    return <div className={`server-badge ${online.connected ? "is-ok" : "is-wait"}`}>{online.connected ? "Server connected" : "Connecting…"}</div>;
  }
  if (online.status === "unreachable") {
    return (
      <div className="server-badge is-bad">
        Can't reach the game server. <button className="link-btn" onClick={online.retry}>Try again</button>
      </div>
    );
  }
  return (
    <div className="server-badge is-wait waking" role="status">
      <span className="spinner" aria-hidden="true" />
      {online.status === "waking" ? (
        <span>Waking server… The free host sleeps when idle; this can take up to a minute.</span>
      ) : (
        <span>Checking the server…</span>
      )}
    </div>
  );
}

function OnlineEntry(props: { settings: SoloSettings; setSettings: (s: SoloSettings) => void; initialCode?: string; onExit: () => void; online: OnlineApi }) {
  const { online, settings, setSettings } = props;
  const [code, setCode] = useState(props.initialCode ?? "");
  const [busy, setBusy] = useState(false);
  const ready = online.status === "ready" && online.connected && !online.resuming;
  const name = settings.playerName.trim() || "Player";

  const create = async () => {
    setBusy(true);
    await online.create(name, settings.rules, settings.difficulty === "easy" ? "easy" : settings.difficulty);
    setBusy(false);
  };
  const join = async () => {
    setBusy(true);
    await online.join(code, name);
    setBusy(false);
  };

  return (
    <div className="online-entry">
      <header className="screen-head">
        <button className="link-btn" onClick={props.onExit}>← Menu</button>
        <h1>Play online</h1>
      </header>
      <ServerBadge online={online} />
      {online.resuming && online.status === "ready" && <p className="muted center">Rejoining your table…</p>}
      {online.error && (
        <div className="error-banner" role="alert">
          {online.error} <button className="link-btn" onClick={online.clearError}>Dismiss</button>
        </div>
      )}
      <label className="field narrow">
        <span>Your name</span>
        <input value={settings.playerName} maxLength={16} placeholder="Player" onChange={(e) => setSettings({ ...settings, playerName: e.target.value })} />
      </label>
      <div className="home-panels two">
        <section className="panel">
          <h2>Join a room</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (normalizeCode(code).length === 5) void join();
            }}
          >
            <label className="field">
              <span>Room code</span>
              <input className="code-input" value={code} maxLength={5} placeholder="ABCDE" autoCapitalize="characters" onChange={(e) => setCode(normalizeCode(e.target.value))} />
            </label>
            <button className="primary-btn wide" disabled={!ready || busy || code.length !== 5}>Join</button>
          </form>
        </section>
        <section className="panel">
          <h2>Create a room</h2>
          <DifficultyPicker value={settings.difficulty} onChange={(difficulty) => setSettings({ ...settings, difficulty })} />
          <RulesEditor rules={settings.rules} onChange={(rules) => setSettings({ ...settings, rules })} />
          <button className="primary-btn wide" disabled={!ready || busy} onClick={create}>Create room</button>
        </section>
      </div>
    </div>
  );
}

function Lobby({ online, snapshot, onExit }: { online: OnlineApi; snapshot: RoomSnapshot; onExit: () => void }) {
  const you = snapshot.you;
  const isHost = snapshot.seats[you].isHost;
  const humans = snapshot.seats.filter((s) => s.kind === "human").length;
  const link = `${window.location.origin}${window.location.pathname}?room=${snapshot.code}`;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link", link);
    }
  };
  const leave = async () => {
    await online.leave();
    onExit();
  };
  return (
    <div className="online-entry">
      <header className="screen-head">
        <button className="link-btn" onClick={leave}>← Leave room</button>
        <h1>Room</h1>
      </header>
      <ServerBadge online={online} />
      <div className="room-code" aria-label={`Room code ${snapshot.code}`}>
        {snapshot.code.split("").map((ch, i) => (
          <span key={i}>{ch}</span>
        ))}
      </div>
      <div className="room-share">
        <button className="secondary-btn" onClick={copy}>{copied ? "Link copied" : "Copy invite link"}</button>
      </div>
      {online.error && (
        <div className="error-banner" role="alert">
          {online.error} <button className="link-btn" onClick={online.clearError}>Dismiss</button>
        </div>
      )}
      <ol className="seat-list">
        {snapshot.seats.map((s, i) => (
          <li key={i} className={`${s.kind} ${i === you ? "is-you" : ""}`}>
            <span className="seat-dot" />
            <span className="seat-name">
              {s.kind === "empty" ? <span className="muted">Open seat — a bot ({snapshot.difficulty}) if nobody joins</span> : s.name}
              {i === you && " (you)"}
              <span className="muted"> · team {i % 2 === 0 ? "A" : "B"}{i === (you + 2) % 4 ? ", your partner" : ""}</span>
            </span>
            <span className="seat-tags">
              {s.kind === "empty" && (
                <button className="link-btn" onClick={() => void online.seat(i)}>Sit here</button>
              )}
              {s.isHost && <span className="plate-tag">host</span>}
              {s.kind === "human" && !s.connected && <span className="plate-tag warn">reconnecting</span>}
            </span>
          </li>
        ))}
      </ol>
      <section className="panel lobby-rules">
        <h2>Table settings</h2>
        <DifficultyPicker value={snapshot.difficulty} onChange={(d) => isHost && void online.settings(snapshot.rules, d)} />
        <RulesEditor rules={snapshot.rules} disabled={!isHost} onChange={(r) => void online.settings(r, snapshot.difficulty)} />
        {!isHost && <p className="muted">Only the host can change these.</p>}
      </section>
      {isHost ? (
        <button className="primary-btn wide" disabled={humans < 2} onClick={() => void online.start()}>
          {humans < 2 ? "Waiting for another player…" : `Start with ${humans} players + ${4 - humans} bot${4 - humans === 1 ? "" : "s"}`}
        </button>
      ) : (
        <p className="center muted">Waiting for the host to start…</p>
      )}
    </div>
  );
}

function OnlineGame({ online, snapshot, onExit }: { online: OnlineApi; snapshot: RoomSnapshot; onExit: () => void }) {
  const [menu, setMenu] = useState(false);
  const view = snapshot.view!;
  const you = snapshot.you;
  const leave = async () => {
    await online.leave();
    onExit();
  };
  const model: TableModel = {
    mode: "online",
    view,
    seats: snapshot.seats.map((s, i) => ({
      name: i === you ? `${s.name}` : s.name,
      kind: i === you ? "you" : s.kind === "bot" ? "bot" : "human",
      connected: s.kind === "bot" || s.connected,
      ready: s.ready,
      note:
        s.kind === "human" && !s.connected
          ? s.takeoverAt
            ? `Reconnecting… bot in {until:${s.takeoverAt}}`
            : "Reconnecting…"
          : s.botForHuman
            ? "Bot sitting in"
            : undefined
    })),
    difficulty: snapshot.difficulty,
    nextHandAt: snapshot.nextHandAt,
    roomCode: snapshot.code,
    isHost: snapshot.seats[you].isHost,
    connection: online.connected ? "online" : "reconnecting",
    bid: (bid, blind) => void online.bid(bid, blind),
    reveal: () => void online.reveal(),
    play: (card) => void online.play(card),
    ready: () => void online.ready(),
    newGame: () => void online.rematch(),
    leave: () => void leave()
  };
  return (
    <>
      <Table model={model} onMenu={() => setMenu(true)} />
      {online.error && (
        <div className="toast" role="alert" onClick={online.clearError}>
          {online.error}
        </div>
      )}
      {menu && (
        <Dialog title={`Room ${snapshot.code}`} onClose={() => setMenu(false)}>
          <p className="muted">Bots: {snapshot.difficulty}. If you leave, a bot takes your seat for the rest of the game. A refresh keeps your seat.</p>
          <ul className="menu-seats">
            {snapshot.seats.map((s, i) => (
              <li key={i}>{s.name}{i === you ? " (you)" : ""} — {s.kind === "bot" ? (s.botForHuman ? "bot sitting in" : "bot") : s.connected ? "online" : "reconnecting"}</li>
            ))}
          </ul>
          <div className="dialog-actions column">
            <button className="secondary-btn" onClick={() => setMenu(false)}>Keep playing</button>
            <button className="primary-btn" onClick={leave}>Leave the game</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export type { Seat };
