/**
 * TIC-TAC-TOE SHOWDOWN — 2v2 tournament minigame.
 *
 * Round 1: Two simultaneous 1v1 Tic-Tac-Toe matches (Team 0 vs Team 1).
 *   - If one team wins BOTH matches, that team wins immediately!
 *   - If split 1–1, the two Round-1 winners face off in a giant center Final!
 *
 * Supports tap/click directly on cells AND arrow keys + Enter/Space.
 * 3D stage renders all 4 characters cheering & reacting behind the crisp tactical UI.
 */
import * as THREE from "three";
import {
  automatedSeatIds,
  cpuSkill,
  isLocalPlayer,
  isPracticeBeat,
  type Minigame,
  type MinigameContext,
} from "../framework";
import { registerMinigame } from "../registry";
import { palette } from "@ssp/shared/palette";
import { isAutoplay } from "../../core/debug";
import {
  createTournament,
  currentTurnPlayer,
  evaluateTournament,
  pickCpuCell,
  playMove,
  resetDrawnBoard,
  type BoardMatch,
  type TicTacToeTournament,
} from "./rules";

const STYLE_ID = "ssp-ttt-styles";
const TIME_LIMIT = 75;
const CPU_THINK_BASE = 0.65;
const DRAW_PAUSE_SEC = 0.9;
const FINAL_INTRO_SEC = 1.25;
const POST_FINISH_SEC = 2.0;
/**
 * The rules run in whole 1/60 s steps counted from the start, so a match plays
 * out the same however game time is cut into frames (a slow runner's 0.2 s
 * frames, a desktop's 1/60 s ones, a peer's own pace).
 */
const FIXED_DT = 1 / 60;

const TEAM_COLORS = [
  { name: "GOLD TEAM", hex: palette.sun, dark: palette.sunDeep, markBg: "#FFF3C4" },
  { name: "BERRY TEAM", hex: palette.candy, dark: palette.candyDeep, markBg: "#FFD6E8" },
] as const;

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ssp-ttt{position:fixed;inset:0;z-index:35;pointer-events:none;display:flex;flex-direction:column;
      align-items:center;justify-content:center;padding:74px 12px 24px;box-sizing:border-box;
      font-family:Fredoka,'Comic Sans MS',sans-serif;gap:10px}
    .ssp-ttt__header{pointer-events:none;background:${palette.cream};color:${palette.ink};
      border:4px solid ${palette.ink};border-radius:999px;box-shadow:0 4px 0 ${palette.ink};
      padding:6px 18px;font-weight:700;font-size:clamp(14px,3.2vw,18px);letter-spacing:.5px;text-align:center}
    .ssp-ttt__boards{display:flex;flex-wrap:wrap;gap:clamp(12px,2.5vw,24px);align-items:center;justify-content:center;
      width:100%;max-width:780px;pointer-events:auto}
    .ssp-ttt__card{background:linear-gradient(180deg,${palette.white} 0%,${palette.cream} 100%);
      border:5px solid ${palette.ink};border-radius:24px;box-shadow:0 7px 0 ${palette.ink};
      padding:12px 14px;display:flex;flex-direction:column;align-items:center;gap:8px;
      width:min(330px,46vw);min-width:236px;box-sizing:border-box;transition:transform .2s ease}
    .ssp-ttt__card--final{width:min(390px,90vw);border-color:${palette.ink};
      box-shadow:0 9px 0 ${palette.ink},0 0 0 5px ${palette.sun}}
    .ssp-ttt__card--done{opacity:.92}
    .ssp-ttt__title{font-size:13px;font-weight:700;letter-spacing:1px;color:${palette.inkSoft};text-transform:uppercase}
    .ssp-ttt__vs{display:flex;align-items:center;justify-content:space-between;width:100%;gap:6px;font-size:14px;font-weight:700}
    .ssp-ttt__player{display:flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;
      border:2.5px solid ${palette.ink};color:${palette.ink};background:${palette.white};max-width:44%;
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ssp-ttt__player--turn{box-shadow:0 0 0 3px ${palette.sun},0 3px 0 ${palette.ink};transform:scale(1.05)}
    .ssp-ttt__player--t0{background:${TEAM_COLORS[0].markBg}}
    .ssp-ttt__player--t1{background:${TEAM_COLORS[1].markBg}}
    .ssp-ttt__status{font-size:14px;font-weight:700;color:${palette.ink};min-height:20px;text-align:center}
    .ssp-ttt__grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;width:100%;aspect-ratio:1/1;
      max-width:240px}
    .ssp-ttt__card--final .ssp-ttt__grid{max-width:290px}
    .ssp-ttt__cell{font-family:inherit;font-weight:700;font-size:clamp(32px,6vw,48px);line-height:1;
      border:4px solid ${palette.ink};border-radius:16px;background:${palette.white};color:${palette.ink};
      box-shadow:0 4px 0 ${palette.ink};cursor:pointer;display:flex;align-items:center;justify-content:center;
      transition:transform .1s cubic-bezier(.34,1.56,.64,1),background .12s;touch-action:manipulation;padding:0}
    .ssp-ttt__cell:hover:not(:disabled){transform:scale(1.05);background:#FFFDF2}
    .ssp-ttt__cell:active:not(:disabled){transform:scale(.95) translateY(2px);box-shadow:0 2px 0 ${palette.ink}}
    .ssp-ttt__cell:disabled{cursor:default}
    .ssp-ttt__cell--cursor{outline:4px solid ${palette.bubble};outline-offset:-3px}
    .ssp-ttt__cell--X{color:${palette.berry};background:#FFF5D6}
    .ssp-ttt__cell--O{color:${palette.candyDeep};background:#FFE4F0}
    .ssp-ttt__cell--win{background:${palette.sun}!important;transform:scale(1.06)!important}
  `;
  document.head.appendChild(s);
}

interface BoardTimers {
  cpuCooldown: number;
  drawTimer: number;
}

interface State {
  ctx: MinigameContext;
  root: THREE.Group;
  uiRoot: HTMLDivElement;
  headerEl: HTMLDivElement;
  boardsEl: HTMLDivElement;
  tournament: TicTacToeTournament;
  localId: number;
  automated: Set<number>;
  names: Record<number, string>;
  timers: { A: BoardTimers; B: BoardTimers; FINAL: BoardTimers };
  cursorCell: number;
  finalIntroT: number;
  postFinishT: number;
  finished: boolean;
  presT: number;
  /** Game seconds fed to the rules, and the whole FIXED_DT steps run so far. */
  simT: number;
  steps: number;
  disposables: Array<{ dispose(): void }>;
}

let state: State | null = null;

function activeHumanBoard(st: State): BoardMatch | null {
  if (st.localId < 0 || st.automated.has(st.localId)) return null;
  const t = st.tournament;
  if (t.phase === "round1") {
    if (t.matchA.playerX === st.localId || t.matchA.playerO === st.localId) return t.matchA;
    if (t.matchB.playerX === st.localId || t.matchB.playerO === st.localId) return t.matchB;
  } else if (t.phase === "final" && t.finalMatch) {
    if (t.finalMatch.playerX === st.localId || t.finalMatch.playerO === st.localId) return t.finalMatch;
  }
  return null;
}

function teamOf(t: TicTacToeTournament, pid: number): 0 | 1 {
  return t.teams[0].includes(pid) ? 0 : 1;
}

function buildStage(ctx: MinigameContext, root: THREE.Group, disposables: Array<{ dispose(): void }>): void {
  const floorGeo = new THREE.CylinderGeometry(12, 12.6, 0.8, 32);
  const floorMat = new THREE.MeshToonMaterial({ color: palette.cream });
  disposables.push(floorGeo, floorMat);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(0, -0.4, 0);
  floor.receiveShadow = true;
  root.add(floor);

  const ringGeo = new THREE.RingGeometry(8.5, 9.6, 36);
  const ringMat = new THREE.MeshBasicMaterial({ color: palette.sun, side: THREE.DoubleSide });
  disposables.push(ringGeo, ringMat);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  root.add(ring);

  // Backdrop arch
  const archGeo = new THREE.TorusGeometry(6.8, 0.45, 10, 32, Math.PI);
  const archMat = new THREE.MeshToonMaterial({ color: palette.candy });
  disposables.push(archGeo, archMat);
  const arch = new THREE.Mesh(archGeo, archMat);
  arch.position.set(0, 0.1, -6.5);
  root.add(arch);

  // Decorative giant X and O props flanking the stage
  const barGeo = new THREE.BoxGeometry(0.45, 2.2, 0.35);
  const xMat = new THREE.MeshToonMaterial({ color: palette.sun });
  disposables.push(barGeo, xMat);
  const xGrp = new THREE.Group();
  const xb1 = new THREE.Mesh(barGeo, xMat);
  xb1.rotation.z = Math.PI / 4;
  const xb2 = new THREE.Mesh(barGeo, xMat);
  xb2.rotation.z = -Math.PI / 4;
  xGrp.add(xb1, xb2);
  xGrp.position.set(-6.4, 2.2, -4.5);
  root.add(xGrp);

  const oGeo = new THREE.TorusGeometry(0.95, 0.28, 10, 22);
  const oMat = new THREE.MeshToonMaterial({ color: palette.bubble });
  disposables.push(oGeo, oMat);
  const oMesh = new THREE.Mesh(oGeo, oMat);
  oMesh.position.set(6.4, 2.2, -4.5);
  root.add(oMesh);

  ctx.camera.fov = 46;
  ctx.camera.position.set(0, 6.2, 11.4);
  ctx.camera.lookAt(0, 1.4, -1.2);
  ctx.camera.updateProjectionMatrix();
}

function positionCharacters(st: State): void {
  const [t0, t1] = st.tournament.teams;
  const spots: Array<[number, number, number]> = [
    [-4.2, 0, -2.2],
    [-2.0, 0, -3.2],
    [2.0, 0, -3.2],
    [4.2, 0, -2.2],
  ];
  const ordered = [t0[0], t0[1], t1[0], t1[1]];
  ordered.forEach((pid, i) => {
    const ch = st.ctx.characters[pid];
    if (!ch) return;
    const [x, y, z] = spots[i];
    ch.group.position.set(x, y, z);
    ch.group.scale.setScalar(1.05);
    ch.setFacing(0);
    ch.anim.idle();
  });
}

function renderBoards(st: State): void {
  const t = st.tournament;
  const humanBoard = activeHumanBoard(st);

  if (t.phase === "round1") {
    st.headerEl.textContent = "ROUND 1: WIN BOTH BOARDS TO SWEEP, OR 1–1 FOR THE FINAL!";
  } else if (t.phase === "final") {
    st.headerEl.textContent = "1–1 TIE! CHAMPIONSHIP FINAL — WINNER TAKES IT FOR THEIR TEAM!";
  } else {
    const wTeam = t.winnerTeam ?? 0;
    st.headerEl.textContent = `🏆 ${TEAM_COLORS[wTeam].name} WINS!`;
  }

  const list: BoardMatch[] =
    t.phase === "round1"
      ? [t.matchA, t.matchB]
      : t.finalMatch
        ? [t.finalMatch]
        : [t.matchA, t.matchB];

  st.boardsEl.innerHTML = "";

  for (const m of list) {
    const card = document.createElement("div");
    card.className = "ssp-ttt__card";
    if (m.id === "FINAL") card.classList.add("ssp-ttt__card--final");
    if (m.winner !== null) card.classList.add("ssp-ttt__card--done");
    card.dataset.tttBoard = m.id;

    const title = document.createElement("div");
    title.className = "ssp-ttt__title";
    title.textContent = m.id === "FINAL" ? "★ CHAMPIONSHIP FINAL ★" : m.id === "A" ? "MATCH A" : "MATCH B";

    const vs = document.createElement("div");
    vs.className = "ssp-ttt__vs";

    const curPid = currentTurnPlayer(m);
    const makeBadge = (pid: number, mark: "X" | "O"): HTMLDivElement => {
      const b = document.createElement("div");
      const tm = teamOf(t, pid);
      b.className = `ssp-ttt__player ssp-ttt__player--t${tm}`;
      if (curPid === pid) b.classList.add("ssp-ttt__player--turn");
      b.textContent = `${mark} ${st.names[pid] ?? `P${pid}`}`;
      return b;
    };
    const vsTxt = document.createElement("span");
    vsTxt.textContent = "vs";
    vs.append(makeBadge(m.playerX, "X"), vsTxt, makeBadge(m.playerO, "O"));

    const status = document.createElement("div");
    status.className = "ssp-ttt__status";
    if (m.winner !== null && m.winnerPlayerId !== null) {
      status.textContent = `★ ${st.names[m.winnerPlayerId] ?? `P${m.winnerPlayerId}`} wins!`;
    } else if (m.drawPause) {
      status.textContent = "Draw! Rematch starting...";
    } else if (curPid !== null) {
      status.textContent = curPid === st.localId && !st.automated.has(st.localId)
        ? "YOUR MOVE! Tap a square"
        : `${st.names[curPid] ?? `P${curPid}`}'s turn...`;
    }

    const grid = document.createElement("div");
    grid.className = "ssp-ttt__grid";
    const isMyTurn = curPid !== null && curPid === st.localId && !st.automated.has(st.localId) && !isPracticeBeat() && st.finalIntroT <= 0;

    for (let i = 0; i < 9; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ssp-ttt__cell";
      btn.dataset.tttCell = String(i);
      const val = m.board[i];
      if (val) {
        btn.textContent = val;
        btn.classList.add(`ssp-ttt__cell--${val}`);
      }
      if (m.winLine && m.winLine.includes(i)) {
        btn.classList.add("ssp-ttt__cell--win");
      }
      if (humanBoard === m && isMyTurn && st.cursorCell === i && val === null) {
        btn.classList.add("ssp-ttt__cell--cursor");
      }
      btn.disabled = !isMyTurn || val !== null;
      btn.setAttribute("aria-label", `Square ${i + 1}${val ? `, ${val}` : ""}`);
      btn.addEventListener("click", () => {
        if (!state || isPracticeBeat() || state.finalIntroT > 0) return;
        attemptMove(state, m, st.localId, i);
      });
      grid.appendChild(btn);
    }

    card.append(title, vs, grid, status);
    st.boardsEl.appendChild(card);
  }
}

function handleTournamentProgress(st: State): void {
  const prevPhase = st.tournament.phase;
  const nextPhase = evaluateTournament(st.tournament, st.ctx.rng);

  if (prevPhase === "round1" && nextPhase === "final") {
    st.finalIntroT = FINAL_INTRO_SEC;
    st.timers.FINAL.cpuCooldown = 0.85;
    st.ctx.playSfx("whistle", { volume: 0.7 });
    st.ctx.announce("1–1 TIE! CHAMPIONSHIP FINAL!", { durationMs: 1400, sound: null });
    // Pick first open cell for cursor
    st.cursorCell = 4;
  } else if (prevPhase !== "done" && nextPhase === "done") {
    st.postFinishT = POST_FINISH_SEC;
    const winTeam = st.tournament.winnerTeam ?? 0;
    const mine = st.localId >= 0 && st.tournament.teams[winTeam].includes(st.localId);
    st.ctx.playSfx(mine ? "fanfare.win" : "crowd.cheer", { volume: 0.8 });
    st.ctx.announce(
      mine ? "YOUR TEAM WINS!" : `${TEAM_COLORS[winTeam].name} WINS!`,
      { durationMs: 1800, sound: null },
    );
    for (const pid of st.tournament.ranking) {
      const ch = st.ctx.characters[pid];
      if (!ch) continue;
      if (st.tournament.teams[winTeam].includes(pid)) ch.anim.cheer();
      else ch.anim.sad();
    }
    for (const pid of st.tournament.coinWinners) {
      st.ctx.hud.score(pid, 1);
    }
  }
}

function attemptMove(st: State, m: BoardMatch, pid: number, cell: number): boolean {
  const res = playMove(m, pid, cell, st.ctx.rng);
  if (res === "invalid") return false;

  if (res === "ok") {
    st.ctx.playSfx("pop", { volume: 0.55, rate: m.turn === "X" ? 1.1 : 0.95 });
    st.timers[m.id].cpuCooldown = CPU_THINK_BASE * (0.75 + st.ctx.rng() * 0.55);
  } else if (res === "draw") {
    st.ctx.playSfx("boing", { volume: 0.5 });
    st.timers[m.id].drawTimer = DRAW_PAUSE_SEC;
  } else if (res === "win") {
    st.ctx.playSfx("star.get", { volume: 0.7 });
    if (m.winnerPlayerId !== null) {
      st.ctx.characters[m.winnerPlayerId]?.anim.cheer();
      st.ctx.hud.score(m.winnerPlayerId, 1);
    }
    handleTournamentProgress(st);
  }
  renderBoards(st);
  return true;
}

function stepBoardTimers(st: State, m: BoardMatch, dt: number): void {
  const timer = st.timers[m.id];
  if (m.drawPause) {
    timer.drawTimer -= dt;
    if (timer.drawTimer <= 0) {
      resetDrawnBoard(m);
      timer.cpuCooldown = 0.5;
      renderBoards(st);
    }
    return;
  }
  const pid = currentTurnPlayer(m);
  if (pid === null) return;
  const isCpu = st.automated.has(pid) || pid !== st.localId;
  if (!isCpu) return;

  timer.cpuCooldown -= dt;
  if (timer.cpuCooldown <= 0) {
    const cell = pickCpuCell(m.board, m.turn, cpuSkill(), st.ctx.rng);
    if (cell >= 0) attemptMove(st, m, pid, cell);
  }
}

/** One fixed step of the rules: the Final's intro, the CPU timers, the finish. */
function stepRules(st: State, dt: number): void {
  if (st.finalIntroT > 0) {
    st.finalIntroT -= dt;
    if (st.finalIntroT <= 0) renderBoards(st);
    return;
  }

  if (st.tournament.phase === "round1") {
    stepBoardTimers(st, st.tournament.matchA, dt);
    if (st.tournament.phase === "round1") {
      stepBoardTimers(st, st.tournament.matchB, dt);
    }
  } else if (st.tournament.phase === "final" && st.tournament.finalMatch) {
    stepBoardTimers(st, st.tournament.finalMatch, dt);
  } else if (st.tournament.phase === "done") {
    st.postFinishT -= dt;
    if (st.postFinishT <= 0) {
      st.finished = true;
      st.ctx.finish(st.tournament.ranking, st.tournament.coinWinners);
    }
  }
}

const ticTacToe: Minigame = {
  id: "tic_tac_toe",
  name: "Tic-Tac-Toe Showdown",
  genre: "puzzle",
  timeLimit: TIME_LIMIT,
  howTo: "Tap a square to place your mark. Win your 1v1 Tic-Tac-Toe match: sweep both boards, or 1–1 goes to a Final!",
  goal: "Get 3 in a row to win for your team.",
  tap: "PLACE",
  steer: true,
  steerGrid: true,
  tapOnTouch: false,
  rules: {
    format: "2v2",
    length: "20–45 seconds",
    win: "Win both Round 1 matches for an instant team victory, or win the 1–1 Championship Final!",
    touch: ["Tap any empty square on your board when it's your turn"],
    keys: ["Arrow keys or WASD move the cursor", "Space or Enter places your mark"],
  },

  setup(ctx: MinigameContext) {
    injectStyles();
    const root = new THREE.Group();
    root.name = "tic_tac_toe:root";
    ctx.scene.add(root);

    const disposables: Array<{ dispose(): void }> = [];
    buildStage(ctx, root, disposables);

    const ids = ctx.players.map((p) => p.id);
    const humanInfo = isAutoplay() ? undefined : ctx.players.find((p) => isLocalPlayer(ctx.players, p.id));
    const localId = humanInfo ? humanInfo.id : -1;
    const automated = new Set(automatedSeatIds(ctx.players, isAutoplay()));
    const names: Record<number, string> = {};
    for (const p of ctx.players) names[p.id] = p.name;

    const tournament = createTournament(ids, localId, ctx.rng);

    const uiRoot = document.createElement("div");
    uiRoot.className = "ssp-ttt";
    const headerEl = document.createElement("div");
    headerEl.className = "ssp-ttt__header";
    const boardsEl = document.createElement("div");
    boardsEl.className = "ssp-ttt__boards";
    uiRoot.append(headerEl, boardsEl);
    document.body.appendChild(uiRoot);

    const st: State = {
      ctx,
      root,
      uiRoot,
      headerEl,
      boardsEl,
      tournament,
      localId,
      automated,
      names,
      timers: {
        A: { cpuCooldown: 0.65, drawTimer: 0 },
        B: { cpuCooldown: 0.85, drawTimer: 0 },
        FINAL: { cpuCooldown: 0.75, drawTimer: 0 },
      },
      cursorCell: 4,
      finalIntroT: 0,
      postFinishT: 0,
      finished: false,
      presT: 0,
      simT: 0,
      steps: 0,
      disposables,
    };
    state = st;

    positionCharacters(st);

    ctx.hud.unit("wins");
    for (const p of ctx.players) {
      ctx.hud.score(p.id, 0);
      ctx.hud.tag(p.id, TEAM_COLORS[teamOf(tournament, p.id)].name);
    }

    ctx.input.key = (action: string) => {
      if (!state || isPracticeBeat() || state.finalIntroT > 0) return;
      const m = activeHumanBoard(state);
      if (!m || currentTurnPlayer(m) !== state.localId) return;
      const r = Math.floor(state.cursorCell / 3);
      const c = state.cursorCell % 3;
      if (action === "up") {
        state.cursorCell = ((r + 2) % 3) * 3 + c;
        renderBoards(state);
      } else if (action === "down") {
        state.cursorCell = ((r + 1) % 3) * 3 + c;
        renderBoards(state);
      } else if (action === "left") {
        state.cursorCell = r * 3 + ((c + 2) % 3);
        renderBoards(state);
      } else if (action === "right") {
        state.cursorCell = r * 3 + ((c + 1) % 3);
        renderBoards(state);
      } else if (action === "confirm") {
        attemptMove(state, m, state.localId, state.cursorCell);
      }
    };
    ctx.input.pointer = () => {};

    renderBoards(st);
  },

  update(dt: number) {
    const st = state;
    if (!st || st.finished) return;
    st.presT += dt;

    if (isPracticeBeat()) return;

    st.simT += dt;
    // The epsilon keeps a step boundary from slipping when float sums of
    // different frame cuts land a hair either side of it.
    const target = Math.floor(st.simT / FIXED_DT + 1e-6);
    while (st.steps < target && !st.finished) {
      st.steps += 1;
      stepRules(st, FIXED_DT);
    }
  },

  teardown() {
    const st = state;
    if (!st) return;
    st.uiRoot.remove();
    for (const p of st.ctx.players) {
      const ch = st.ctx.characters[p.id];
      if (!ch) continue;
      ch.group.rotation.set(0, 0, 0);
      ch.group.scale.setScalar(1);
    }
    for (const d of st.disposables) d.dispose();
    st.root.removeFromParent();
    state = null;
  },
};

registerMinigame({ id: ticTacToe.id, name: ticTacToe.name });

export function loadTicTacToe(): Promise<Minigame> {
  return Promise.resolve(ticTacToe);
}

export default ticTacToe;
