import { describe, it, expect } from "vitest";
import { mulberry32 } from "../../core/rng";
import {
  FINAL_WINNER_TEAM_SHARED,
  assignTeams,
  checkBoardOutcome,
  createTournament,
  evaluateTournament,
  pickCpuCell,
  playMove,
  resetDrawnBoard,
  type BoardMatch,
} from "./rules";

function winBoardAs(m: BoardMatch, mark: "X" | "O", rng: () => number): void {
  // Force `mark` to complete top row [0, 1, 2]
  m.turn = mark;
  const mover = mark === "X" ? m.playerX : m.playerO;
  const opp = mark === "X" ? m.playerO : m.playerX;
  expect(playMove(m, mover, 0, rng)).toBe("ok");
  expect(playMove(m, opp, 3, rng)).toBe("ok");
  expect(playMove(m, mover, 1, rng)).toBe("ok");
  expect(playMove(m, opp, 4, rng)).toBe("ok");
  expect(playMove(m, mover, 2, rng)).toBe("win");
}

describe("2v2 Tic-Tac-Toe Showdown rules", () => {
  it("assigns deterministic 2v2 teams keeping local player on Team 0", () => {
    const t1 = assignTeams([0, 1, 2, 3], 0, mulberry32(101));
    const t2 = assignTeams([0, 1, 2, 3], 0, mulberry32(101));
    expect(t1).toEqual(t2);
    expect(t1[0][0]).toBe(0);
    expect(new Set([...t1[0], ...t1[1]]).size).toBe(4);
  });

  it("awards an immediate team win when one team sweeps both Round 1 matches (no final)", () => {
    const rng = mulberry32(55);
    const t = createTournament([0, 1, 2, 3], 0, rng);
    winBoardAs(t.matchA, "X", rng); // Team 0 wins A
    winBoardAs(t.matchB, "X", rng); // Team 0 wins B

    expect(evaluateTournament(t, rng)).toBe("done");
    expect(t.finalMatch).toBeNull();
    expect(t.winnerTeam).toBe(0);
    expect(t.coinWinners).toEqual(t.teams[0]);
  });

  it("launches a Championship Final on a 1-1 split and pays the winning finalist's team", () => {
    const rng = mulberry32(88);
    const t = createTournament([0, 1, 2, 3], 0, rng);
    winBoardAs(t.matchA, "X", rng); // Team 0 wins A
    winBoardAs(t.matchB, "O", rng); // Team 1 wins B

    expect(evaluateTournament(t, rng)).toBe("final");
    expect(t.finalMatch).not.toBeNull();
    expect(t.finalMatch!.playerX).toBe(t.matchA.winnerPlayerId);
    expect(t.finalMatch!.playerO).toBe(t.matchB.winnerPlayerId);

    // Match B winner (O, Team 1) wins the Final
    winBoardAs(t.finalMatch!, "O", rng);
    expect(evaluateTournament(t, rng)).toBe("done");
    expect(t.winnerTeam).toBe(1);
    if (FINAL_WINNER_TEAM_SHARED) {
      expect(t.coinWinners.sort()).toEqual([...t.teams[1]].sort());
    }
  });

  it("handles draws with rematch and deterministic CPU move selection", () => {
    const rng = mulberry32(19);
    const t = createTournament([0, 1, 2, 3], 0, rng);
    const m = t.matchA;
    m.turn = "X";
    // Fill a classic cat's game:
    // X O X
    // X O O
    // O X X
    const seq: Array<[number, number]> = [
      [m.playerX, 0], [m.playerO, 1],
      [m.playerX, 2], [m.playerO, 4],
      [m.playerX, 3], [m.playerO, 5],
      [m.playerX, 7], [m.playerO, 6],
      [m.playerX, 8],
    ];
    for (let i = 0; i < seq.length - 1; i++) {
      expect(playMove(m, seq[i][0], seq[i][1], rng)).toBe("ok");
    }
    expect(playMove(m, seq[8][0], seq[8][1], rng)).toBe("draw");
    expect(m.drawPause).toBe(true);
    resetDrawnBoard(m);
    expect(m.drawPause).toBe(false);
    expect(m.rematches).toBe(1);
    expect(checkBoardOutcome(m.board).winner).toBeNull();

    // CPU takes an immediate win at high skill
    const nearWin = ["X", "X", null, "O", "O", null, null, null, null] as const;
    expect(pickCpuCell(nearWin, "X", 1.0, mulberry32(1))).toBe(2);
  });
});
