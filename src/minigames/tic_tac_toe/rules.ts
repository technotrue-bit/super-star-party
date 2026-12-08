/**
 * TIC-TAC-TOE SHOWDOWN — pure 2v2 tournament rules (zero Three/DOM).
 *
 * Format:
 *   - 4 players split into 2 teams of 2 (Team 0 vs Team 1).
 *   - Round 1: Two simultaneous 1v1 Tic-Tac-Toe boards!
 *       Match A: Team 0 Player 0 (X) vs Team 1 Player 0 (O)
 *       Match B: Team 0 Player 1 (X) vs Team 1 Player 1 (O)
 *   - Resolution:
 *       * If one team wins BOTH Match A and Match B -> instant team win!
 *       * If each team wins one (1-1 split) -> Final Championship 1v1 between
 *         Match A's winner and Match B's winner!
 *
 * Configurable design defaults (easy to adjust once Joey confirms):
 *   - DRAW_RULE = "rematch": on a cat's game (draw), the board clears and
 *     replays cleanly with swapped first mover (capped at 3 rematches before
 *     a deterministic tie-break so a round can never stall).
 *   - FINAL_WINNER_TEAM_SHARED = true: when a player wins the championship
 *     final, both teammates share the 2v2 team win (and both earn coins).
 */

export type Mark = "X" | "O";
export type Cell = Mark | null;
export type Board3x3 = [Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell];

/** Configurable draw rule: "rematch" clears the board for an immediate replay. */
export const DRAW_RULE: "rematch" = "rematch";

/** Configurable final payout rule: true => winning finalist's teammate also wins. */
export const FINAL_WINNER_TEAM_SHARED = true;

export const MAX_REMATCHES_PER_BOARD = 3;

export const WIN_LINES: ReadonlyArray<readonly [number, number, number]> = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export interface BoardMatch {
  id: "A" | "B" | "FINAL";
  playerX: number;
  playerO: number;
  teamX: 0 | 1;
  teamO: 0 | 1;
  board: Board3x3;
  turn: Mark;
  winner: Mark | null;
  winnerPlayerId: number | null;
  winnerTeam: 0 | 1 | null;
  winLine: readonly [number, number, number] | null;
  rematches: number;
  /** True for a brief beat right after a draw before the board clears for a rematch. */
  drawPause: boolean;
}

export interface TicTacToeTournament {
  teams: [[number, number], [number, number]];
  phase: "round1" | "final" | "done";
  matchA: BoardMatch;
  matchB: BoardMatch;
  finalMatch: BoardMatch | null;
  winnerTeam: 0 | 1 | null;
  winnerPlayerId: number | null;
  ranking: number[];
  coinWinners: number[];
}

export function emptyBoard(): Board3x3 {
  return [null, null, null, null, null, null, null, null, null];
}

/**
 * Split 4 player ids into two teams of 2 (same 1-draw pattern as Row Row Rumble).
 * Local player (when >= 0) is always Team 0 seat 0 so they play Match A!
 */
export function assignTeams(
  ids: readonly number[],
  localId: number,
  rng: () => number,
): [[number, number], [number, number]] {
  const ordered = ids.slice(0, 4);
  const anchor = ordered.includes(localId) ? localId : ordered[0];
  const others = ordered.filter((id) => id !== anchor);
  const partnerIdx = Math.floor(rng() * others.length) % others.length;
  const partner = others[partnerIdx];
  const foes = others.filter((id) => id !== partner);
  return [
    [anchor, partner],
    [foes[0], foes[1]],
  ];
}

export function checkBoardOutcome(board: readonly Cell[]): {
  winner: Mark | "draw" | null;
  line: readonly [number, number, number] | null;
} {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    const m = board[a];
    if (m && m === board[b] && m === board[c]) {
      return { winner: m, line };
    }
  }
  if (board.every((cell) => cell !== null)) {
    return { winner: "draw", line: null };
  }
  return { winner: null, line: null };
}

export function makeBoardMatch(
  id: "A" | "B" | "FINAL",
  playerX: number,
  teamX: 0 | 1,
  playerO: number,
  teamO: 0 | 1,
  firstTurn: Mark = "X",
): BoardMatch {
  return {
    id,
    playerX,
    playerO,
    teamX,
    teamO,
    board: emptyBoard(),
    turn: firstTurn,
    winner: null,
    winnerPlayerId: null,
    winnerTeam: null,
    winLine: null,
    rematches: 0,
    drawPause: false,
  };
}

export function createTournament(
  ids: readonly number[],
  localId: number,
  rng: () => number,
): TicTacToeTournament {
  const teams = assignTeams(ids, localId, rng);
  const firstA: Mark = rng() < 0.5 ? "X" : "O";
  const firstB: Mark = rng() < 0.5 ? "X" : "O";
  return {
    teams,
    phase: "round1",
    matchA: makeBoardMatch("A", teams[0][0], 0, teams[1][0], 1, firstA),
    matchB: makeBoardMatch("B", teams[0][1], 0, teams[1][1], 1, firstB),
    finalMatch: null,
    winnerTeam: null,
    winnerPlayerId: null,
    ranking: [],
    coinWinners: [],
  };
}

/** Return the player id whose turn it currently is on `m`, or null if finished/paused. */
export function currentTurnPlayer(m: BoardMatch): number | null {
  if (m.winner !== null || m.drawPause) return null;
  return m.turn === "X" ? m.playerX : m.playerO;
}

/** Apply a move at `cellIndex` (0..8) by `playerId`. Returns true if accepted. */
export function playMove(
  m: BoardMatch,
  playerId: number,
  cellIndex: number,
  rng: () => number,
): "ok" | "win" | "draw" | "invalid" {
  if (m.winner !== null || m.drawPause) return "invalid";
  if (cellIndex < 0 || cellIndex > 8 || m.board[cellIndex] !== null) return "invalid";
  const expected = m.turn === "X" ? m.playerX : m.playerO;
  if (playerId !== expected) return "invalid";

  m.board[cellIndex] = m.turn;
  const res = checkBoardOutcome(m.board);
  if (res.winner === "X" || res.winner === "O") {
    m.winner = res.winner;
    m.winnerPlayerId = res.winner === "X" ? m.playerX : m.playerO;
    m.winnerTeam = res.winner === "X" ? m.teamX : m.teamO;
    m.winLine = res.line;
    return "win";
  }
  if (res.winner === "draw") {
    if (m.rematches >= MAX_REMATCHES_PER_BOARD) {
      // Deterministic sudden-death tie-break so a match never loops forever.
      const tieWin: Mark = rng() < 0.5 ? "X" : "O";
      m.winner = tieWin;
      m.winnerPlayerId = tieWin === "X" ? m.playerX : m.playerO;
      m.winnerTeam = tieWin === "X" ? m.teamX : m.teamO;
      m.winLine = null;
      return "win";
    }
    m.drawPause = true;
    return "draw";
  }
  m.turn = m.turn === "X" ? "O" : "X";
  return "ok";
}

/** Clear a drawn board for its rematch and alternate who goes first. */
export function resetDrawnBoard(m: BoardMatch): void {
  m.board = emptyBoard();
  m.rematches += 1;
  m.drawPause = false;
  m.turn = m.rematches % 2 === 1 ? "O" : "X";
}

/**
 * Advance tournament phase after any board finishes.
 * - Round 1 both done:
 *     * Same winning team -> tournament done immediately (no final!).
 *     * 1-1 split -> launch Championship Final between Match A winner & Match B winner!
 * - Final done -> tournament done!
 */
export function evaluateTournament(
  t: TicTacToeTournament,
  rng: () => number,
): "round1" | "final" | "done" {
  if (t.phase === "round1") {
    const wA = t.matchA.winnerTeam;
    const wB = t.matchB.winnerTeam;
    if (wA === null || wB === null) return "round1";
    if (wA === wB) {
      // Sweep! One team won both boards — instant team victory!
      t.phase = "done";
      t.winnerTeam = wA;
      t.winnerPlayerId = t.matchA.winnerPlayerId;
      const loseTeam: 0 | 1 = wA === 0 ? 1 : 0;
      t.ranking = [...t.teams[wA], ...t.teams[loseTeam]];
      t.coinWinners = [...t.teams[wA]];
      return "done";
    }
    // 1-1 Split -> Championship Final between the two Round-1 winners!
    const pA = t.matchA.winnerPlayerId!;
    const pB = t.matchB.winnerPlayerId!;
    const first: Mark = rng() < 0.5 ? "X" : "O";
    t.finalMatch = makeBoardMatch("FINAL", pA, wA, pB, wB, first);
    t.phase = "final";
    return "final";
  }

  if (t.phase === "final" && t.finalMatch && t.finalMatch.winnerTeam !== null) {
    const winTeam = t.finalMatch.winnerTeam;
    const winPlayer = t.finalMatch.winnerPlayerId!;
    const loseTeam: 0 | 1 = winTeam === 0 ? 1 : 0;
    const winMate = t.teams[winTeam].find((id) => id !== winPlayer)!;
    const runnerUp = t.finalMatch.playerX === winPlayer ? t.finalMatch.playerO : t.finalMatch.playerX;
    const otherLoser = t.teams[loseTeam].find((id) => id !== runnerUp)!;

    t.phase = "done";
    t.winnerTeam = winTeam;
    t.winnerPlayerId = winPlayer;
    t.ranking = [winPlayer, winMate, runnerUp, otherLoser];
    t.coinWinners = FINAL_WINNER_TEAM_SHARED ? [winPlayer, winMate] : [winPlayer];
    return "done";
  }

  return t.phase;
}

/**
 * Deterministic CPU move picker scaled by `skill` (0..1):
 * - Takes an immediate 3-in-a-row win with high probability.
 * - Blocks an opponent's immediate winning threat scaled by `skill`.
 * - Otherwise prefers center/corners on higher skill, or any open square.
 */
export function pickCpuCell(
  board: readonly Cell[],
  myMark: Mark,
  skill: number,
  rng: () => number,
): number {
  const open: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (board[i] === null) open.push(i);
  }
  if (open.length === 0) return -1;

  const opp: Mark = myMark === "X" ? "O" : "X";

  const findWinningCell = (mark: Mark): number => {
    for (const [a, b, c] of WIN_LINES) {
      const vals = [board[a], board[b], board[c]];
      const countMark = vals.filter((v) => v === mark).length;
      const countEmpty = vals.filter((v) => v === null).length;
      if (countMark === 2 && countEmpty === 1) {
        if (board[a] === null) return a;
        if (board[b] === null) return b;
        return c;
      }
    }
    return -1;
  };

  const winCell = findWinningCell(myMark);
  if (winCell >= 0 && rng() < 0.65 + skill * 0.35) return winCell;

  const blockCell = findWinningCell(opp);
  if (blockCell >= 0 && rng() < 0.35 + skill * 0.6) return blockCell;

  if (board[4] === null && rng() < 0.35 + skill * 0.45) return 4;

  const corners = [0, 2, 6, 8].filter((c) => board[c] === null);
  if (corners.length > 0 && rng() < 0.3 + skill * 0.45) {
    return corners[Math.floor(rng() * corners.length) % corners.length];
  }

  return open[Math.floor(rng() * open.length) % open.length];
}
