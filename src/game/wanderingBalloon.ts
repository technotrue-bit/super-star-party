/**
 * SUPER STAR PARTY — Wandering Minigame Balloon & Final-Turns Swap (pure rules).
 *
 * Separate from the Grand Prize Balloon (`match.starBalloonPos`):
 * - Moves every turn along legal board connections via the match RNG.
 * - Never parks on `starBalloonPos` or on an unswapped fixed `minigame_balloon` space.
 * - Always costs 0 coins (fixed `minigame_balloon` spaces keep their 5/10-coin price).
 * - In the final turns (`turnsLeft <= settings.pityLastTurns`), fixed `minigame_balloon`
 *   spaces act as `"blue"` in match state (never mutating static BoardDef data) and
 *   colliding with the wandering balloon — passing, landing, or the balloon moving onto
 *   a player — triggers an instant minigame!
 */
import type { BoardDef } from "../board/boardData";
import type { PlayerState, SpaceType } from "../core/game";
import { settings } from "../config/settings";

export type RngDraw = () => number;

/** True during the last N turns (matches `settings.pityLastTurns`, default 5). */
export function isFinalTurns(turn: number, totalTurns: number): boolean {
  const left = Math.max(0, totalTurns - turn + 1);
  return left > 0 && left <= settings.pityLastTurns;
}

/**
 * Effective space type at runtime. When `fixedBalloonsSwapped` is true (final turns),
 * fixed `minigame_balloon` spaces become `"blue"` without mutating static BoardDef data.
 */
export function effectiveSpaceType(
  def: Pick<BoardDef, "spaces">,
  spaceIndex: number,
  fixedBalloonsSwapped: boolean,
): SpaceType {
  const sp = def.spaces[spaceIndex];
  if (!sp) return "blue";
  if (fixedBalloonsSwapped && sp.type === "minigame_balloon") return "blue";
  return sp.type;
}

/** Fixed minigame balloon space indices on a board (ascending). */
export function fixedBalloonSpaces(def: Pick<BoardDef, "spaces">): number[] {
  return def.spaces.filter((s) => s.type === "minigame_balloon").map((s) => s.index);
}

/** True when the wandering balloon is NOT allowed to park on `spaceIndex`. */
export function isForbiddenWanderingSpot(
  def: Pick<BoardDef, "spaces" | "startIndex">,
  spaceIndex: number,
  starPos: number,
  fixedBalloonsSwapped: boolean,
  forbidStart = false,
): boolean {
  const sp = def.spaces[spaceIndex];
  if (!sp) return true;
  if (spaceIndex === starPos) return true;
  if (forbidStart && spaceIndex === def.startIndex) return true;
  if (!fixedBalloonsSwapped && sp.type === "minigame_balloon") return true;
  return false;
}

/**
 * Build an undirected adjacency table across every legal board edge so the
 * wandering balloon can travel across loops, forks, Cruise split levels,
 * Downtown roads, and Bubble Gum Mall floors without getting trapped.
 */
export function buildUndirectedNeighbors(def: BoardDef): number[][] {
  const n = def.spaces.length;
  const sets: Array<Set<number>> = Array.from({ length: n }, () => new Set<number>());
  const link = (a: number, b: number): void => {
    if (a < 0 || a >= n || b < 0 || b >= n || a === b) return;
    sets[a].add(b);
    sets[b].add(a);
  };
  for (let i = 0; i < def.next.length; i++) {
    for (const to of def.next[i] ?? []) link(i, to);
  }
  for (const loop of def.loops) {
    for (let i = 0; i < loop.length; i++) link(loop[i], loop[(i + 1) % loop.length]);
  }
  for (const j of def.junctions ?? []) link(j.from, j.to);
  if (def.shortcut) link(def.shortcut.from, def.shortcut.to);
  for (const br of def.branches ?? []) {
    const chain = [br.from, ...br.path, br.to];
    for (let i = 0; i + 1 < chain.length; i++) link(chain[i], chain[i + 1]);
  }
  return sets.map((s) => Array.from(s).sort((a, b) => a - b));
}

/**
 * Pick an initial space for the wandering minigame balloon at match start.
 * Never picks `def.startIndex`, `starPos`, or a fixed `minigame_balloon` space.
 */
export function pickWanderingBalloonStart(
  def: BoardDef,
  starPos: number,
  draw: RngDraw,
): number {
  const candidates: number[] = [];
  for (const sp of def.spaces) {
    if (!isForbiddenWanderingSpot(def, sp.index, starPos, false, true)) {
      candidates.push(sp.index);
    }
  }
  if (candidates.length === 0) {
    return (def.startIndex + 1) % Math.max(1, def.spaces.length);
  }
  return candidates[Math.floor(draw() * candidates.length) % candidates.length];
}

/**
 * Advance the wandering minigame balloon along legal edges (2..4 steps by default).
 * Guarantees the final resting space is valid (never `starPos` or an unswapped
 * fixed `minigame_balloon` space) and moves off `currentPos` whenever possible.
 */
export function stepWanderingBalloon(
  def: BoardDef,
  currentPos: number,
  starPos: number,
  fixedBalloonsSwapped: boolean,
  draw: RngDraw,
  fixedSteps?: number,
): number {
  const n = def.spaces.length;
  if (n <= 1) return 0;
  const adj = buildUndirectedNeighbors(def);
  const start = currentPos >= 0 && currentPos < n ? currentPos : def.startIndex;
  const steps = fixedSteps ?? (2 + Math.floor(draw() * 3)); // 2, 3, or 4 hops

  let at = start;
  let prev = -1;
  for (let s = 0; s < steps; s++) {
    const nbrs = adj[at];
    if (!nbrs || nbrs.length === 0) break;
    // Prefer not immediately backtracking unless at a dead-end.
    const forward = nbrs.filter((k) => k !== prev);
    const pool = forward.length > 0 ? forward : nbrs;
    const next = pool[Math.floor(draw() * pool.length) % pool.length];
    prev = at;
    at = next;
  }

  // If the landing spot is forbidden (starPos, unswapped fixed balloon, or unchanged),
  // BFS outward to the nearest legal spot so it never parks illegally.
  if (
    at === start ||
    isForbiddenWanderingSpot(def, at, starPos, fixedBalloonsSwapped, false)
  ) {
    const seen = new Set<number>([at]);
    const queue = [at];
    let fallback: number | null = null;
    for (let qi = 0; qi < queue.length; qi++) {
      const u = queue[qi];
      if (!isForbiddenWanderingSpot(def, u, starPos, fixedBalloonsSwapped, false)) {
        if (u !== start) return u;
        if (fallback === null) fallback = u;
      }
      for (const v of adj[u] ?? []) {
        if (!seen.has(v)) {
          seen.add(v);
          queue.push(v);
        }
      }
    }
    if (fallback !== null) return fallback;
  }

  return at;
}

/** Active player ids currently standing on `spaceIndex`. */
export function playersAtSpace(
  players: readonly Pick<PlayerState, "id" | "active" | "space">[],
  spaceIndex: number,
): number[] {
  return players.filter((p) => p.active && p.space === spaceIndex).map((p) => p.id);
}
