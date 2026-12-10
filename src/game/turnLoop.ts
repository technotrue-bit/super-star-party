/**
 * SUPER STAR PARTY — turn loop: the match phase machine.
 *
 *   announce -> dice -> moving -> space-effect -> (next player)
 *            -> minigame-round -> ... -> results -> ended
 *
 * Owns ALL match-flow logic: dice (deterministic rng + forced-dice debug
 * hook), per-tile hop movement with the Funhouse Cut shortcut, space effects
 * (blue / red / Grand Prize Balloon / shop / green / grumpus), shops on pass,
 * Carnival Squeeze when a move ends on a shared space, Fizzy Barker pity
 * in the last 5 turns, item use before rolling (and poison after the roll),
 * minigame-round gating, bonus stars and the final podium. Every beat plays
 * its SFX, the music intensity follows the phase, and bus events keep the
 * crowd reactions + debug API live.
 *
 * Determinism contract: every random decision goes through rng; the debug
 * API can force a face via window.__forcedDice (consumed once) and drive the
 * human's roll via the autoplay hook.
 */
import * as THREE from "three";
import { match, playerController, ranking } from "../core/game";
import { decisions, isPending } from "./decisions";
import { rng, ease } from "../core/rng";
import { settings } from "../config/settings";
import { palette } from "@ssp/shared/palette";
import { bus } from "../core/events";
import { audio } from "../audio/audioEngine";
import { moment } from "@ssp/shared/kit/feel/feel";
import { chaseLift } from "../audio/mix";
import { distanceTo } from "../board/boardGraph";
import { ui } from "../ui/kit";
import { setAutoplayHook, isAutoplay } from "../core/debug";
import { characterDice, characterColor } from "@ssp/shared/characters/roster";
import type { BoardScene } from "../board/boardScene";
import { liveStayOf, branchOf, forkLabel, ahead, liveNext } from "../board/boardData";
import { activeBoard } from "../board/registry";
import { stampLabel, jackpotWord } from "../board/boardText";
import type { Character } from "@ssp/shared/characters/characterFactory";
import { isFloater, travelsSmoothly } from "@ssp/shared/characters/anims";
import type { HudHandle } from "../ui/hud";
import type { ButtonHandle } from "../ui/button";
import type { PopupHandle } from "../ui/popup";
import { addCoins, awardMinigameResult, tryBuyStars, sensibleStarCount, movePrizeBalloon, grantStamp, popMinigameBalloon, carnivalSqueeze, minigameCoinAward } from "./economy";
import { decideFinalResults } from "./finalResults";
import { resolveGreen, resolveGrumpus, consumeFreeStar, consumeDoubleBlue } from "./happenings";
import { currentSea, seaReport, seaReportActive, seaMoveBonus, seaBlueMultiplier, seaRedMultiplier, dinnerKey, DINNER_COINS } from "./seaReport";
import {
  ITEM_DEFS,
  buyItem,
  canUseItem,
  decideShopPurchase,
  diceCountForItemFx,
  activeDiceRule,
  itemDesc,
  pickAutoItem,
  useItem,
  turnsLeft,
  grantFizzyPity,
  itemTargets,
  swapGiveChoices,
  swapTakeChoices,
  consumeRollAdjust,
  movementTotal,
  takeLuckyPlayers,
  collectLuckyBlue,
  orbThrowSpaces,
  type ShopDecision,
  type UseItemResult,
} from "./items";
import {
  effectiveSpaceType,
  isFinalTurns,
  playersAtSpace,
  stepWanderingBalloon,
} from "./wanderingBalloon";
import {
  computeMallDoubleActive,
  isMallBoard,
  mallEdgeTransition,
  mallSpaceCoinDelta,
  rollMallVendorOffer,
  type MallTransition,
} from "./mallRules";
import { MALL_ELEVATORS } from "../board/boards/mallData";
import { showReminder } from "../ui/tips";
import { openShop } from "../screens/shopScreen";
import {
  rollHiddenBlock,
  openHiddenBlock,
  cpuCoinBlockHits,
  clampCoinBlockHits,
  payCoinBlock,
  type HiddenBlockKind,
  type HiddenBlockPrize,
} from "./hiddenBlocks";
import { createHiddenBlock, type HiddenBlockProp } from "../board/hiddenBlockProp";
import { createOrbMesh, disposeOrbMesh, orbColor } from "../board/orbProp";
import { restockShops } from "./shopStock";
import { tryPickMinigame } from "../minigames/registry";
import { setPendingMinigame } from "../minigames/framework";
import { getMinigameDescription, showMinigamePreview, skipNextMinigamePreScreen } from "../screens/minigameScreen";
import { screens } from "../screens/screenManager";
import { consumeTrap, resolveTrap, trapAt, payCircusToll, growTrees, ageCircuses } from "./traps";
import { onlineMatch, partyAssist, setCpuPlayout } from "../net/mode";
import { markMatchStarted } from "../analytics";
import { playerLabel, isYou, labelPossessive, labelDoes } from "../ui/labels";
import {
  checkpoint,
  isHost,
  onOfficialMinigame,
  peekChoice,
  publishChoice,
  shiftChoice,
} from "../net/session";
import { activeBaseDiceCount, activeStartCoins, getActiveToybox, isComebackEligible } from "./toybox";
import { summarizeForkBranch } from "../board/lively/diegeticWorld";
import { markFtueStep } from "./profile";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

/** Next space on the same lane (the stay edge, Funhouse Gate applied). */
function stepOn(space: number): number {
  return liveStayOf(activeBoard(), space, match.gateOpen);
}

/** The branch edge when `space` is a fork, else undefined. */
function forkAt(space: number): number | undefined {
  return branchOf(activeBoard(), space);
}

/** Per-player stand offsets on a shared space (MP7-style 2x2 grid). */
export const PLAYER_OFFSETS: ReadonlyArray<[number, number]> = [
  [0.0, 0.0],
  [0.6, 0.0],
  [0.0, 0.6],
  [0.6, 0.6],
];

const wrap = (i: number): number => {
  const n = activeBoard().spaces.length;
  return ((i % n) + n) % n;
};

/** Fewest hops from `from` to the star, honouring junctions (BFS over the graph). */
function hopsToStar(from: number): number {
  const star = match.starBalloonPos;
  if (from === star) return 0;
  const seen = new Set<number>([from]);
  let frontier: number[] = [from];
  let d = 0;
  while (frontier.length > 0 && d < 200) {
    d += 1;
    const next: number[] = [];
    for (const s of frontier) {
      const cands = [stepOn(s)];
      const j = forkAt(s);
      if (j !== undefined) cands.push(j);
      for (const c of cands) {
        if (c === star) return d;
        if (!seen.has(c)) {
          seen.add(c);
          next.push(c);
        }
      }
    }
    frontier = next;
  }
  return 99;
}

export type LoopPhase =
  | "announce"
  | "dice"
  | "moving"
  | "space-effect"
  | "minigame-round"
  | "results"
  | "ended";

/**
 * What a finished move does next: the landing's space effect, end the turn,
 * or (a teleport item) go back to the pre-roll menu and still roll.
 */
type AfterMove = "effect" | "done" | "preroll";

const NO_SPACES: readonly number[] = [];

/** Items that change this turn's roll. They arm the die directly (no menu step). */
const ROLL_MODS = new Set(["mushroom", "double_dice", "triple_dice", "dash_mushroom", "golden_dash"]);

/* ------------------------------------------------------------------ */
/*  Public contracts                                                   */
/* ------------------------------------------------------------------ */

/** The 3D/DOM dice view — owned by the board screen, driven by the loop. */
export interface DiceView {
  show(): void;
  hide(): void;
  tumble(count?: number): void;
  setFace(face: number | readonly number[]): void;
  /** Show `count` dice floating above the given player, slowly spinning while waiting for ROLL. */
  hover(pid: number, count?: number): void;
}



export interface TurnLoop {
  start(): void;
  update(dt: number): void;
  /** ROLL button / autoplay hook entry. */
  rollPressed(): void;
  /** True when the human is expected to press ROLL right now. */
  isWaitingForRoll(): boolean;
  /** True while the star-purchase ceremony plays (the balloon waits it out). */
  readonly starCeremonyActive: boolean;
  readonly phase: LoopPhase;
  /** Display only: hops still to walk in the current rolled walk, or null (teleports, landed, ceremonies). */
  readonly moveCountdown: { pid: number; left: number } | null;
  /** Camera look-ahead: the space being hopped to and the one after it; empty when nobody walks. */
  readonly walkAhead: readonly number[];
  /** Display only: true while the active player is actively hopping/gliding along spaces. */
  readonly isWalking: boolean;
  /** Display only: smooth horizontal look-ahead vector along the upcoming board path (or null). */
  readonly walkLookAhead: THREE.Vector3 | null;
  /** Display only: active character's true tile ground Y (free of hop-arc vertical bounce). */
  readonly activeGroundY: number;
  dispose(): void;
}

/**
 * Presentation hooks for the staged ceremonies (star buy, red-space sting,
 * Grumpus gag). Each fires callbacks at fixed delays so the board screen can
 * drive camera, shake, overlay flashes, sparkles — all presentation-only,
 * zero gameplay-rng draws.
 */
export interface CeremonyDeps {
  /** Camera push toward a target world position, eased over ~0.6s. */
  focusCamera(target: THREE.Vector3, intensity: number): void;
  /** World pos -> CSS pixel coords (confetti / sparkles at a space). */
  projectToScreen(pos: THREE.Vector3): { x: number; y: number } | null;
  /** Quick full-screen color flash (red sting / Grumpus lava). */
  flashOverlay(color: string): void;
  /** Screen shake: amp in px, decays over ~duration. */
  shakeScreen(amp: number, duration: number): void;
  /** Sparkle burst at a screen position (purely cosmetic). */
  sparkle(x: number, y: number, count: number, color: string): void;
  /** Launch a 3D star that arcs from startPos to endPos with a sparkle trail. */
  starTravel(startPos: THREE.Vector3, endPos: THREE.Vector3, duration: number): void;
  /** Gold vignette pulse for background reaction (MP7 ceremony spectacle). */
  vignettePulse(color: string, intensity: number, duration: number): void;
  /** Lock camera to a sustained closer position for cinematic moments. */
  holdCamera(pos: THREE.Vector3, look: THREE.Vector3, fov: number, kind?: "star-ceremony" | "star-reveal" | "custom"): void;
  /** Restore the camera to its default position after a holdCamera. */
  releaseCamera(): void;
  /**
   * Glide the follow camera to look at a world point (orb aiming / throw),
   * slowly and smoothly; null glides back to the active player.
   */
  aimCamera(target: THREE.Vector3 | null): void;
}

export interface TurnLoopDeps {
  board: BoardScene;
  /** Characters by player id (index === player id). */
  chars: Character[];
  hud: HudHandle;
  rollButton: ButtonHandle;
  dice: DiceView;
  /** Container the loop fills with pre-roll item buttons. */
  itemBar: HTMLElement;
  /** Punch the party camera toward a world position (roll moment). */
  punchCamera(target: THREE.Vector3): void;
  /** Presentation ceremony hooks (camera, shake, sparkles). */
  ceremony: CeremonyDeps;
  /** World pos -> CSS pixel coords (confetti at a space). */
  projectToScreen(pos: THREE.Vector3): { x: number; y: number } | null;
  /** Quick full-screen color flash (Grumpus lava). */
  flashOverlay(color: string): void;
}

/* ------------------------------------------------------------------ */
/*  Autoplay hook (drives the human's roll)                            */
/* ------------------------------------------------------------------ */

let liveLoop: TurnLoop | null = null;

/**
 * Set right before handing off to the minigame screen (a minigame round is
 * in flight and the loop is about to be disposed). The NEXT loop instance —
 * created when the board screen re-enters after the minigame — checks this
 * in start() to continue the round's bookkeeping (results vs next turn)
 * instead of beginning a fresh turn.
 */
let resumeFromMinigame = false;

setAutoplayHook(() => {
  const l = liveLoop;
  // Local seats keep the ROLL button under autoplay. CPUs use their timer,
  // which is a different rng draw, so the hook must not press for them.
  if (l && l.isWaitingForRoll() && decisions.usesRollButton(match.currentPlayer)) l.rollPressed();
});

/* ------------------------------------------------------------------ */
/*  Factory                                                            */
/* ------------------------------------------------------------------ */

export function createTurnLoop(deps: TurnLoopDeps): TurnLoop {
  const { board, chars, hud, rollButton, dice, itemBar, punchCamera, ceremony, projectToScreen } = deps;

  /** One Hidden Block, from popping out of the air to vanishing. */
  interface BlockRun {
    pid: number;
    kind: HiddenBlockKind;
    prop: HiddenBlockProp;
    stage: "spawn" | "hit" | "reveal" | "mash" | "wait" | "replay" | "pay" | "out";
    /** Seconds in the current stage. */
    t: number;
    then: () => void;
    prize: HiddenBlockPrize | null;
    /** Coin Dice Block: hits counted (mash) or to play back (replay). */
    hits: number;
    shown: number;
    lastHitT: number;
    /** Local online human: relay the hit count when the window closes. */
    publish: boolean;
    mash: { root: HTMLElement; count: HTMLElement; bar: HTMLElement; btn: ButtonHandle; onKey: (e: KeyboardEvent) => void } | null;
  }

  interface LoopState {
    phase: LoopPhase;
    disposed: boolean;
    // generic pause chain
    pauseT: number;
    pauseFn: (() => void) | null;
    // dice
    diceFaces: number[];
    rollsNeeded: number;
    rolling: boolean;
    diceT: number;
    betweenRolls: number;
    cpuTimer: number;
    // movement
    moveQueue: number[];
    moveIdx: number;
    hopFrom: number;
    hopTo: number;
    hopT: number;
    hopActive: boolean;
    /** The music's lift state before a star-chase lift (null: no chase lift on). */
    chaseLiftPrev: boolean | null;
    afterMove: AfterMove;
    moveFromOverride: number | null;
    // blocking UI
    shopOpen: boolean;
    starPopup: PopupHandle | null;
    // star ceremony state machine
    starCeremony: boolean;
    starCeremonyT: number;
    starCeremonyPid: number;
    starCeremonyStepped0: boolean;
    starCeremonyStepped1: boolean;
    starCeremonyStepped2: boolean;
    starCeremonyStepped3: boolean;
    starCeremonyStepped4: boolean;
    starCeremonyStepped5: boolean;
    starCeremonyStepped6: boolean;
    starCeremonyPanStarted: boolean;
    starCeremonyPopDone: boolean;
    starCeremonyRevealNewSpot: boolean;
    starCeremonyCount: number;
    starCeremonyThen: (() => void) | null;
    /** Active mall floor transition on the current hop (escalator or elevator). */
    hopTransition: MallTransition | null;
    hopElevatorId: "ne" | "sw" | null;
    hopElevatorUp: boolean;
    /** Mall flash sale vendor popup & autoplay commit hook. */
    vendorPopup: PopupHandle | null;
    vendorAutoCommit: (() => void) | null;
    /** Idle timers for presentation-only tutorial reminders (local human only). */
    rollIdleT: number;
    forkIdleT: number;
    forkPopupOpen: boolean;
    unusedItemStreak: number;
    /** If autoplay flips on while the human bundle popup is up, buy this. */
    starAutoCommit: (() => void) | null;
    /** If autoplay flips on while the human shop is open, close it and decide. */
    shopAutoCommit: (() => void) | null;
    /** Human closed the shop because autoplay started; buy if they bought nothing. */
    shopDecideOnClose: boolean;
    /** Item picker or warp pause: do not also roll. */
    itemResolving: boolean;
    itemPopup: PopupHandle | null;
    itemAutoCommit: (() => void) | null;
    poisonPopup: PopupHandle | null;
    poisonAutoCommit: (() => void) | null;
    netDice: boolean;
    netShop: { pid: number; space: number; done: () => void } | null;
    netStar: { pid: number; commit: (count: number) => void; pass: () => void } | null;
    /** Waiting on a remote seat's Coin Dice Block hits (null hits = the CPU draw). */
    netBlock: { pid: number; finish: (hits: number | null) => void } | null;
    /** A Hidden Block in play: runs INSTEAD of the pause chain, like the star ceremony. */
    blockRun: BlockRun | null;
    /** Orb aim mode is open (ghost orb bob + cancel on dispose). */
    orbAim: { update: (dt: number) => void; cancel: () => void } | null;
    /** An orb in flight: update returns false when the beat is over. */
    orbThrow: { t: number; landed: boolean; update: (dt: number) => boolean; done: () => void } | null;
    netPoison: { holderId: number; finish: (use: boolean) => void } | null;
    netPath: {
      pid: number;
      stay: number;
      branch: number;
      pick: (to: number) => void;
      hops: (space: number) => number;
    } | null;
    // results
    resultSteps: Array<() => void>;
    resultTimer: number;
    /** Set when a player passes a Mini Circus. Tolls 1 coin per later land. */
    circusToll: { ownerId: number; turnsLeft: number } | null;
  }

  const S: LoopState = {
    phase: "ended",
    disposed: false,
    pauseT: 0,
    pauseFn: null,
    diceFaces: [],
    rollsNeeded: 1,
    rolling: false,
    diceT: 0,
    betweenRolls: 0,
    cpuTimer: 0,
    moveQueue: [],
    moveIdx: 0,
    hopFrom: 0,
    hopTo: 0,
    hopT: 0,
    hopActive: false,
    chaseLiftPrev: null,
    afterMove: "effect",
    moveFromOverride: null,
    shopOpen: false,
    starPopup: null,
    starCeremony: false,
    starCeremonyT: 0,
    starCeremonyPid: 0,
    starCeremonyStepped0: false,
    starCeremonyStepped1: false,
    starCeremonyStepped2: false,
    starCeremonyStepped3: false,
    starCeremonyStepped4: false,
    starCeremonyStepped5: false,
    starCeremonyStepped6: false,
    starCeremonyPanStarted: false,
    starCeremonyPopDone: false,
    starCeremonyRevealNewSpot: true,
    starCeremonyCount: 1,
    starCeremonyThen: null,
    hopTransition: null,
    hopElevatorId: null,
    hopElevatorUp: true,
    vendorPopup: null,
    vendorAutoCommit: null,
    rollIdleT: 0,
    forkIdleT: 0,
    forkPopupOpen: false,
    unusedItemStreak: 0,
    starAutoCommit: null,
    shopAutoCommit: null,
    shopDecideOnClose: false,
    itemResolving: false,
    itemPopup: null,
    itemAutoCommit: null,
    poisonPopup: null,
    poisonAutoCommit: null,
    netDice: false,
    netShop: null,
    netStar: null,
    netBlock: null,
    blockRun: null,
    orbAim: null,
    orbThrow: null,
    netPoison: null,
    netPath: null,
    resultSteps: [],
    resultTimer: 0,
    circusToll: null,
  };

  let stingerTO: number | null = null;
  /** Display only (not in S/MatchState): true while a rolled walk is in progress. */
  let countedWalk = false;
  /** Display only: a roll modifier was used, so the item bar stays empty until the roll. */
  let itemBarCleared = false;

  /* ---------------- helpers ---------------- */

  /** Hold after a finished turn (settings.turnEndDelay; shorter under autoplay). */
  const turnEndDelay = (): number => (isAutoplay() ? settings.autoplayTurnEndDelay : settings.turnEndDelay);
  /** Input lock on the "YOUR TURN!" banner (settings.turnStartLock; shorter under autoplay). */
  const turnStartLock = (): number => (isAutoplay() ? settings.autoplayTurnStartLock : settings.turnStartLock);

  const pause = (seconds: number, fn: () => void): void => {
    S.pauseT = seconds;
    S.pauseFn = fn;
  };

  /**
   * Offline (including solo autoplay) stays on decisions.ts.
   * Online humans are "human" or "assist". Remote seats wait.
   * CPU is the local AI on every peer.
   */
  const netGate = (pid: number): "cpu" | "assist" | "remote" | "human" => {
    if (!onlineMatch()) return "cpu";
    const seat = playerController(pid);
    if (seat === "cpu") return "cpu";
    if (seat === "remote") return "remote";
    if (partyAssist()) return "assist";
    return "human";
  };

  const publishLocal = (pid: number, choice: Parameters<typeof publishChoice>[0]): void => {
    if (onlineMatch() && playerController(pid) === "local") publishChoice(choice);
  };

  const replayShop = (
    pid: number,
    bought: string[],
    traps: { space: number; kind: string }[],
  ): void => {
    // Orbs go in the bag like any item now; `traps` is kept for the message
    // shape only (every peer on this rev sends it empty).
    void traps;
    for (const key of bought) {
      const def = ITEM_DEFS[key];
      if (!buyItem(pid, key)) continue;
      ui.toast(`Bought ${def?.name ?? key}!`, { durationMs: 1200 });
    }
  };

  let pumping = false;
  /** Apply one queued remote choice. True when the caller should look again. */
  const stepNet = (): boolean => {
    if (S.netBlock) {
      const wait = S.netBlock;
      if (playerController(wait.pid) === "cpu") {
        S.netBlock = null;
        wait.finish(null);
        return true;
      }
      const msg = peekChoice();
      if (!msg || msg.kind !== "block" || msg.playerId !== wait.pid) return false;
      shiftChoice();
      S.netBlock = null;
      wait.finish(msg.auto ? null : clampCoinBlockHits(msg.hits ?? 0));
      return true;
    }
    if (S.netPoison) {
      const wait = S.netPoison;
      if (playerController(wait.holderId) === "cpu") {
        S.netPoison = null;
        wait.finish(true);
        return true;
      }
      const msg = peekChoice();
      if (!msg || msg.kind !== "poison" || msg.playerId !== wait.holderId) return false;
      shiftChoice();
      S.netPoison = null;
      wait.finish(msg.auto ? true : msg.use);
      return true;
    }
    if (S.netStar) {
      const wait = S.netStar;
      if (playerController(wait.pid) === "cpu") {
        S.netStar = null;
        wait.commit(sensibleStarCount(wait.pid));
        return true;
      }
      const msg = peekChoice();
      if (!msg || msg.kind !== "star" || msg.playerId !== wait.pid) return false;
      shiftChoice();
      S.netStar = null;
      if (msg.auto) wait.commit(sensibleStarCount(wait.pid));
      else if (msg.pass) wait.pass();
      else wait.commit(msg.count);
      return true;
    }
    if (S.netShop) {
      const wait = S.netShop;
      if (playerController(wait.pid) === "cpu") {
        S.netShop = null;
        const decision = decideShopPurchase(wait.pid, wait.space);
        if (decision) toastShop(decision);
        else ui.toast("Just looking!", { durationMs: 900 });
        wait.done();
        return true;
      }
      const msg = peekChoice();
      if (!msg || msg.kind !== "shop" || msg.playerId !== wait.pid) return false;
      shiftChoice();
      S.netShop = null;
      if (msg.auto) {
        const decision = decideShopPurchase(wait.pid, wait.space);
        if (decision) toastShop(decision);
        else ui.toast("Just looking!", { durationMs: 900 });
      } else if ((msg.bought ?? []).length === 0) {
        ui.toast("Just looking!", { durationMs: 900 });
      } else {
        replayShop(wait.pid, msg.bought ?? [], msg.traps ?? []);
      }
      wait.done();
      return true;
    }
    if (S.netPath) {
      const wait = S.netPath;
      const autoTo = (): number => (wait.hops(wait.branch) < wait.hops(wait.stay) ? wait.branch : wait.stay);
      if (playerController(wait.pid) === "cpu") {
        S.netPath = null;
        wait.pick(autoTo());
        return true;
      }
      const msg = peekChoice();
      if (!msg || msg.kind !== "path" || msg.playerId !== wait.pid) return false;
      shiftChoice();
      S.netPath = null;
      wait.pick(msg.auto ? autoTo() : (msg.to ?? wait.stay));
      return true;
    }
    if (S.netDice) {
      const pid = match.currentPlayer;
      if (playerController(pid) === "cpu") {
        S.netDice = false;
        // One item per turn: a seat that already used one goes straight to the die.
        const key = match.itemUsedThisTurn ? null : pickAutoItem(pid);
        if (key) {
          const res = useItem(pid, key);
          // True: the item's beat / teleport / prize offer re-arms via returnToPreRoll.
          if (applyAutoItem(pid, key, res)) return false;
        }
        armDice(pid);
        return false;
      }
      const msg = peekChoice();
      if (!msg || msg.playerId !== pid) return false;
      if ((msg.kind === "preitem" || msg.kind === "item") && match.itemUsedThisTurn) {
        // Every peer holds the same flag, so every peer drops this the same way.
        shiftChoice();
        console.warn(`[net] dropped a second ${msg.kind} from player ${pid}: one item per turn`);
        return true;
      }
      if (msg.kind === "preitem") {
        shiftChoice();
        const key = pickAutoItem(pid);
        if (key) {
          const res = useItem(pid, key);
          applyAutoItem(pid, key, res);
        }
        return true;
      }
      if (msg.kind === "item") {
        shiftChoice();
        const trade = msg.give || msg.take ? { give: msg.give, take: msg.take } : undefined;
        finishBarUse(pid, msg.key, useItem(pid, msg.key, msg.target, trade));
        return true;
      }
      if (msg.kind === "roll") {
        shiftChoice();
        S.netDice = false;
        rollPressed(true);
        return false;
      }
    }
    return false;
  };

  const pumpNet = (): void => {
    if (pumping || S.disposed || !onlineMatch()) return;
    pumping = true;
    try {
      for (let i = 0; i < 8; i++) {
        if (!stepNet()) break;
      }
    } finally {
      pumping = false;
    }
  };

  const boardIntensity = (): number => (S.phase === "moving" ? 0.65 : 0.5);

  /** One-shot music stinger that restores the board track. */
  const stinger = (track: string, ms: number, duckTo = 0.316): void => {
    const stopFn = audio.music.stinger(track, { duckTo, duckAttack: 0.08, duckRelease: 0.5 });
    if (stingerTO !== null) window.clearTimeout(stingerTO);
    stingerTO = window.setTimeout(() => {
      stingerTO = null;
      if (!S.disposed && S.phase !== "results" && S.phase !== "ended") {
        // Stop the looping stinger (non-looping ones auto-ended) and
        // restore the board track at full level.
        if (stopFn) stopFn();
        audio.music.play("board", { intensity: boardIntensity() });
      }
    }, ms);
  };

  const refreshHud = (): void => {
    hud.update(
      match.players.map((p) => ({
        id: p.id,
        kind: p.kind,
        name: playerLabel(p.id, "short"),
        you: isYou(p.id),
        coins: p.coins,
        stars: p.stars,
        minigameWins: p.minigameWins,
        stamps: p.stamps,
        active: S.phase !== "results" && S.phase !== "ended" && p.id === match.currentPlayer,
        color: characterColor(p.kind),
      }))
    );
  };

  const charPos = (pid: number): THREE.Vector3 => {
    const off = PLAYER_OFFSETS[pid] ?? [0, 0];
    const v = board.spaceWorldPos(match.players[pid]?.space ?? 0);
    v.x += off[0];
    v.z += off[1];
    return v;
  };

  const placeCharAt = (pid: number, space: number): void => {
    const ch = chars[pid];
    if (!ch) return;
    const off = PLAYER_OFFSETS[pid] ?? [0, 0];
    const v = board.spaceWorldPos(space);
    ch.group.position.set(v.x + off[0], v.y, v.z + off[1]);
  };

  /** Snap every character mesh to its match-state space (teleports/swaps). */
  const syncCharPositions = (): void => {
    for (let i = 0; i < chars.length; i++) placeCharAt(i, match.players[i]?.space ?? 0);
  };

  /* ---------------- phase transitions ---------------- */

  /**
   * Toast the Funhouse Gate's new state on the first turn of every round after
   * the first. Read from match state, not loop state: the loop is rebuilt
   * when the board comes back from a minigame, which is exactly when the
   * gate has just flipped.
   */
  let gateToldTurn = 0;
  const announceGate = (pid: number): void => {
    const g = activeBoard().gate;
    if (!g || match.turn <= 1 || gateToldTurn === match.turn) return;
    if (pid !== match.turnOrder[0]) return;
    gateToldTurn = match.turn;
    audio.sfx.play(match.gateOpen ? "whoosh" : "boing");
    ui.toast(
      match.gateOpen
        ? `The ${g.label} swings OPEN: the Cut skips Funhouse Row this round!`
        : `The ${g.label} slams SHUT: everyone walks Funhouse Row this round!`,
      { durationMs: 2600 }
    );
  };

  /**
   * The Cruise Ship's Sea Report. Every turn start re-tells the scene the
   * round's condition (the scene is rebuilt after each minigame); the first
   * player of the round also gets the Captain's toast. The Captain's Dinner
   * pays once per round, guarded by a match.events sentinel so a rebuilt
   * loop never serves it twice.
   */
  let seaToldTurn = 0;
  const announceSea = (pid: number): ReturnType<typeof seaReport> | null => {
    if (!seaReportActive()) return null;
    const kind = currentSea();
    bus.emit("board:sea", { kind, turn: match.turn });
    if (pid !== match.turnOrder[0] || seaToldTurn === match.turn) return null;
    seaToldTurn = match.turn;
    const rep = seaReport(kind);
    if (kind === "dinner" && !match.events.includes(dinnerKey(match.turn))) {
      match.events.push(dinnerKey(match.turn));
      for (const p of match.players) {
        if (p.active) addCoins(p.id, DINNER_COINS);
      }
      for (const ch of chars) ch?.anim.cheer();
      audio.sfx.play("coin.gain");
      audio.sfx.play("crowd.cheer");
    } else if (kind === "choppy") {
      audio.sfx.play("boing");
      ceremony.shakeScreen(5, 0.5);
    } else if (kind === "calm") {
      audio.sfx.play("pop");
    } else {
      audio.sfx.play("happening.magic");
      audio.sfx.play("whoosh");
    }
    // Not a happening:event: the board screen would swallow the turn banner after it.
    ui.toast(rep.toast, { durationMs: 2800 });
    refreshHud();
    return rep;
  };

  let mallDoubleToldTurn = 0;
  const announceMallDouble = (pid: number): void => {
    const def = activeBoard();
    if (!isMallBoard(def)) return;
    if (pid !== match.turnOrder[0] || mallDoubleToldTurn === match.turn) return;
    mallDoubleToldTurn = match.turn;
    if (match.mallDoubleActive) {
      audio.sfx.play("happening.magic");
      ui.toast("BUBBLE GUM MALL 2× TURN! Blue +6 / Red −6 coins!", { durationMs: 2600 });
    }
  };

  /** Final-turns fixed-balloon -> blue swap (runs once when entering final turns). */
  const ensureFinalTurnsBalloonSwap = (): boolean => {
    if (!match.fixedBalloonsSwapped && isFinalTurns(match.turn, match.totalTurns)) {
      match.fixedBalloonsSwapped = true;
      board.setFixedBalloonsSwapped(true);
      audio.sfx.play("happening.magic");
      ui.toast("FINAL TURNS! Minigame Balloons turn BLUE — touch the Wandering Balloon for an instant minigame!", {
        durationMs: 3200,
      });
      return true;
    }
    return false;
  };

  /**
   * Launch an immediate mid-round minigame (final-turns wandering balloon collision).
   * Saves exact resume context in `match.instantMinigameResume` so returning from
   * the minigame continues the current round without skipping anyone.
   */
  const launchInstantMinigame = (
    resumeCtx: NonNullable<typeof match.instantMinigameResume>,
    headline: string,
  ): void => {
    const playerPacks: Record<number, string> = {};
    for (const p of match.players) {
      if (p.pack) playerPacks[p.id] = p.pack;
    }
    const luckyPlayers = takeLuckyPlayers();
    const mg = tryPickMinigame(playerPacks, luckyPlayers);
    if (!mg) {
      ui.toast("No minigame available right now!", { durationMs: 1400 });
      if (resumeCtx.phase === "turn-start") offerFizzyPity(resumeCtx.moverId, beginDice);
      else if (resumeCtx.remainingSteps > 0) startMoving([], S.afterMove, resumeCtx.remainingSteps);
      else enterSpaceEffect(resumeCtx.moverId);
      return;
    }
    S.phase = "minigame-round";
    match.phase = "minigame";
    match.instantMinigameResume = resumeCtx;
    match.lastMinigameId = mg.id;
    match.lastMinigamePack = mg.pack ?? "midway";
    rollButton.setVisible(false);
    dice.hide();
    refreshHud();
    hud.showBanner(headline, { durationMs: 1300, priority: "high" });
    audio.sfx.play("whistle");
    resumeFromMinigame = true;
    setPendingMinigame(mg);
    if (onlineMatch()) {
      checkpoint("minigame");
      if (isHost()) {
        skipNextMinigamePreScreen();
        setCpuPlayout(true);
        screens.goto("minigame");
      } else {
        onOfficialMinigame((result) => {
          match.minigameDice = result.minigameDice
            ? { turn: result.minigameDice.turn, ids: [...result.minigameDice.ids] }
            : null;
          awardMinigameResult(result.ranking, result.coinWinners);
          resumeInstantAfterMinigame();
        });
      }
      return;
    }
    const coins = minigameCoinAward(mg.pack);
    const desc = (mg as { description?: string }).description || getMinigameDescription(mg.id, mg.name);
    showMinigamePreview(mg.name, desc, mg.rules, coins).then((started) => {
      if (!started) {
        resumeFromMinigame = false;
        setPendingMinigame(null);
        match.instantMinigameResume = null;
        if (resumeCtx.phase === "turn-start") pause(0.2, () => offerFizzyPity(resumeCtx.moverId, beginDice));
        else if (resumeCtx.remainingSteps > 0) startMoving([], S.afterMove, resumeCtx.remainingSteps);
        else enterSpaceEffect(resumeCtx.moverId);
        return;
      }
      skipNextMinigamePreScreen();
      screens.goto("minigame");
    });
  };

  /** Resume mid-round after a final-turns instant minigame finishes. */
  const resumeInstantAfterMinigame = (): void => {
    const ctx = match.instantMinigameResume;
    match.instantMinigameResume = null;
    if (!ctx) {
      if (match.turn > match.totalTurns) results();
      else beginTurn();
      return;
    }
    // Step the wandering balloon away so it doesn't immediately re-trigger on the same tile!
    match.wanderingBalloonPos = stepWanderingBalloon(
      activeBoard(),
      match.wanderingBalloonPos,
      match.starBalloonPos,
      match.fixedBalloonsSwapped,
      () => rng.next(),
    );
    board.setWanderingBalloon(match.wanderingBalloonPos);
    match.currentPlayer = ctx.moverId;
    refreshHud();
    if (ctx.phase === "turn-start") {
      offerFizzyPity(ctx.moverId, beginDice);
    } else if (ctx.phase === "moving" && ctx.remainingSteps > 0) {
      startMoving([], "effect", ctx.remainingSteps);
    } else {
      enterSpaceEffect(ctx.moverId);
    }
  };

  const beginTurn = (): void => {
    checkpoint("turn");
    S.phase = "announce";
    match.phase = "dice";
    const pid = match.currentPlayer;
    const player = match.players[pid];
    if (!player) return;
    ensureFinalTurnsBalloonSwap();
    // Move the wandering minigame balloon every turn along legal edges.
    if (match.turn > 1 || pid !== match.turnOrder[0]) {
      match.wanderingBalloonPos = stepWanderingBalloon(
        activeBoard(),
        match.wanderingBalloonPos,
        match.starBalloonPos,
        match.fixedBalloonsSwapped,
        () => rng.next(),
      );
      board.setWanderingBalloon(match.wanderingBalloonPos);
    }
    if (player.itemFx.skipTurn) {
      player.itemFx.skipTurn = false;
      bus.emit("turn:start", { turn: match.turn, player: pid });
      announceGate(pid);
      announceSea(pid);
      announceMallDouble(pid);
      hud.showBanner(`${labelDoes(pid, "LOSE", "LOSES")} A TURN!`, { durationMs: 1400 });
      ui.toast("The Grumpus Coat ate their turn!", { durationMs: 1800 });
      chars[pid]?.anim.sad();
      audio.sfx.play("sad");
      refreshHud();
      pause(turnEndDelay(), nextTurn);
      return;
    }
    bus.emit("turn:start", { turn: match.turn, player: pid });
    audio.sfx.play("whistle");
    board.clearHighlights();
    board.setHighlight(player.space, true);
    refreshHud();
    hud.showBanner(`TURN ${match.turn}`, { durationMs: 900 });
    announceGate(pid);
    announceMallDouble(pid);

    const afterTurnStartCheck = (): void => {
      // Final turns: if the wandering balloon just moved onto ANY active player(s),
      // trigger ONE instant minigame cleanly before this player rolls!
      if (match.fixedBalloonsSwapped) {
        const hitPlayers = playersAtSpace(match.players, match.wanderingBalloonPos);
        if (hitPlayers.length > 0) {
          const order = match.turnOrder.length === match.players.length ? match.turnOrder : [0, 1, 2, 3];
          launchInstantMinigame(
            {
              turnIdx: Math.max(0, order.indexOf(pid)),
              moverId: pid,
              remainingSteps: 0,
              phase: "turn-start",
            },
            "🎈 BALLOON COLLISION! MINIGAME!",
          );
          return;
        }
      }
      offerFizzyPity(pid, beginDice);
    };

    const playerBanner = (): void => {
      // "YOUR TURN!" (or whoever's) holds the screen: nothing can be pressed
      // until the lock runs out and the die arms.
      const lock = turnStartLock();
      hud.showBanner(`${labelPossessive(pid)} TURN!`, { durationMs: Math.round(lock * 1000) + 250 });
      pause(lock, afterTurnStartCheck);
    };
    // The Captain's call (Cruise Ship) gets its own beat before the player's banner.
    const sea = announceSea(pid);
    pause(0.95, () => {
      if (!sea) {
        playerBanner();
        return;
      }
      hud.showBanner(sea.banner, { durationMs: 1500 });
      pause(1.6, playerBanner);
    });
  };

  /**
   * Fizzy Barker pity. Once, at the start of a player's turn (before the die),
   * during the last `settings.pityLastTurns` turns: if `ranking()` currently
   * lists them last, they receive one bag item they do not already hold.
   * Start-of-turn (not once per round) so the gift is in the bag before they
   * roll, and so a player who climbs out of last place mid-round is not paid
   * for a lead they no longer have. The rng draw happens here, before dice,
   * and only when a gift is actually given.
   */
  const offerFizzyPity = (pid: number, then: () => void): void => {
    const toy = getActiveToybox();
    if (toy.comebackMode === "off") {
      then();
      return;
    }
    const order = ranking();
    const last = order[order.length - 1];
    const eligibleWild =
      toy.comebackMode === "wild" &&
      isComebackEligible(match.players, pid, match.turn, toy.comebackMode);
    if (!eligibleWild) {
      if (turnsLeft() > settings.pityLastTurns) {
        then();
        return;
      }
      if (last !== pid) {
        then();
        return;
      }
    }
    const key = grantFizzyPity(pid);
    if (!key) {
      ui.toast("Aw, tough luck kid, your bag's already full!", { durationMs: 2000 });
      audio.sfx.play("sad");
      pause(1.1, then);
      return;
    }
    const name = ITEM_DEFS[key]?.name ?? key;
    bus.emit("pity:gift", { player: pid, item: key });
    audio.sfx.play("happening.magic");
    hud.showBanner("FIZZY BARKER!", { durationMs: 1500 });
    ui.toast(`Aw, tough luck kid, here's a ${name} on the house!`, { durationMs: 2400 });
    chars[pid]?.anim.cheer();
    refreshHud();
    pause(1.2, then);
  };

  const armDice = (pid: number): void => {
    if (S.disposed || S.phase !== "dice") return;
    S.itemResolving = false;
    // All dice appear floating above the current player's token, slowly spinning
    // until the player (or CPU timer) presses ROLL.
    dice.hover(pid, S.rollsNeeded);
    rebuildItemBar(pid);
    rollButton.setVisible(true);
    const roll = decisions.roll(pid);
    if (roll.mode === "button") {
      rollButton.setEnabled(true);
      S.cpuTimer = 0;
    } else if (roll.mode === "timer") {
      rollButton.setEnabled(false);
      S.cpuTimer = roll.delay;
    } else {
      rollButton.setEnabled(false);
      S.cpuTimer = 0;
    }
  };

  /** One pre-roll item per turn. Only a successful use counts (not Sour Mushroom, shop buys or a cancel). */
  const markItemUsed = (): void => {
    match.itemUsedThisTurn = true;
  };

  /**
   * Back to the pre-roll menu after an item's beat, teleport or prize offer:
   * the dice hover, the item bar shows greyed out, and the seat still rolls.
   * No rng here beyond armDice's one CPU timer draw (the same draw the turn
   * always makes before its roll).
   */
  const returnToPreRoll = (pid: number): void => {
    if (S.disposed) return;
    S.phase = "dice";
    match.phase = "dice";
    S.itemResolving = false;
    S.rolling = false;
    const gate = netGate(pid);
    if (gate === "remote") {
      dice.hover(pid, S.rollsNeeded);
      S.netDice = true;
      pumpNet();
      return;
    }
    armDice(pid);
    if (gate === "assist") rollPressed();
  };

  /** Roll modifiers go straight into the roll: empty item bar, banner, dice update immediately. */
  const armRollMod = (pid: number, res: UseItemResult): void => {
    const p = match.players[pid];
    if (res.extraDice && p) {
      S.rollsNeeded = diceCountForItemFx(p.itemFx);
      p.itemFx.mushroomDice = false;
      p.itemFx.doubleDice = false;
      p.itemFx.tripleDice = false;
      // Immediately update the hovering 3D dice count (the board's dice rule sets each item's count)
      dice.hover(pid, S.rollsNeeded);
    }
    itemBarCleared = true;
    itemBar.innerHTML = "";
    const bonus = p?.itemFx.rollBonus ?? 0;
    const banner = res.extraDice ? `ROLL ${S.rollsNeeded} DICE!` : `+${bonus} MOVE!`;
    hud.showBanner(banner, { durationMs: 1100 });
  };

  /** Effect beat for every other item: banner, a sim-time pause, then the menu again. */
  const itemBeat = (pid: number, res: UseItemResult): void => {
    S.itemResolving = true;
    S.netDice = false;
    rollButton.setEnabled(false);
    itemBar.innerHTML = "";
    hud.showBanner(res.label, { durationMs: 900 });
    pause(0.8, () => returnToPreRoll(pid));
  };

  /** Teleport items hop to the destination, then return to the pre-roll menu (afterMove "preroll"). */
  const teleportThenRoll = (dest: number): void => {
    S.itemResolving = true;
    S.netDice = false;
    rollButton.setEnabled(false);
    itemBar.innerHTML = "";
    dice.hide();
    pause(0.35, () => {
      S.itemResolving = false;
      startMoving([dest], "preroll");
    });
  };

  /** Balloon Tug: the prize offer is the beat, then the menu again. */
  const chompThenRoll = (pid: number): void => {
    S.itemResolving = true;
    S.netDice = false;
    rollButton.setEnabled(false);
    offerPrizeBalloon(pid, () => {
      if (S.disposed || S.phase !== "dice") return;
      returnToPreRoll(pid);
    });
  };

  /**
   * CPU and autoplay use one held item before the roll. Returns true when the
   * item took over (beat, teleport, prize offer): returnToPreRoll arms the die
   * later, so the caller must not. False: arm the die now (roll modifier, or
   * the use failed).
   */
  const applyAutoItem = (pid: number, key: string, res: UseItemResult): boolean => {
    if (!res.ok) return false;
    markItemUsed();
    if (res.placedOn !== undefined) {
      refreshHud();
      throwOrb(pid, key, res);
      return true;
    }
    ui.toast(res.message, { durationMs: 1600 });
    audio.sfx.play("boing");
    refreshHud();
    if (res.swappedWith !== undefined) syncCharPositions();
    if (ROLL_MODS.has(key)) {
      armRollMod(pid, res);
      return false;
    }
    if (res.moveTo !== undefined) {
      teleportThenRoll(res.moveTo);
      return true;
    }
    if (res.chomp) {
      chompThenRoll(pid);
      return true;
    }
    itemBeat(pid, res);
    return true;
  };

  const beginDice = (): void => {
    S.phase = "dice";
    match.phase = "dice";
    audio.music.intensity(0.5);
    const pid = match.currentPlayer;
    const player = match.players[pid];
    const toy = getActiveToybox();
    if (toy.isToyboxMatch && toy.bonusItemsPerTurn > 0 && player && player.items.length < 3) {
      const bonusKey = (match.turn + pid) % 2 === 0 ? "mushroom" : "double_dice";
      player.items.push(bonusKey);
      refreshHud();
    }
    S.diceFaces = [];
    const hasRollMod = Boolean(player?.itemFx.mushroomDice || player?.itemFx.doubleDice || player?.itemFx.tripleDice);
    S.rollsNeeded = hasRollMod
      ? diceCountForItemFx(player?.itemFx)
      : activeBaseDiceCount(match.turn, activeDiceRule().base, toy);
    if (player) {
      player.itemFx.mushroomDice = false;
      player.itemFx.doubleDice = false;
      player.itemFx.tripleDice = false;
    }
    S.rolling = false;
    S.betweenRolls = 0;
    S.itemResolving = false;
    S.rollIdleT = 0;
    itemBarCleared = false;
    if (playerController(pid) === "local") markFtueStep("firstRoll");
    dice.hover(pid, S.rollsNeeded);
    const gate = netGate(pid);
    if (gate === "assist") {
      publishChoice({ kind: "preitem", playerId: pid, auto: true });
      const key = pickAutoItem(pid);
      if (key) {
        const res = useItem(pid, key);
        if (applyAutoItem(pid, key, res)) return;
      }
      armDice(pid);
      rollPressed();
      return;
    }
    if (gate === "remote") {
      S.netDice = true;
      pumpNet();
      return;
    }
    const autoItem = decisions.preRollItem(pid);
    if (!isPending(autoItem) && autoItem.key && decisions.aim(pid) === "rng") {
      const res = useItem(pid, autoItem.key);
      if (applyAutoItem(pid, autoItem.key, res)) return;
    }
    armDice(pid);
  };

  const startMoving = (queued: number[], after: AfterMove, total = 0): void => {
    const pid = match.currentPlayer;
    const player = match.players[pid];
    if (!player) return;
    countedWalk = queued.length === 0;
    S.phase = "moving";
    match.phase = "moving";
    audio.music.intensity(0.65);
    S.afterMove = after;
    S.moveQueue = [];
    S.moveIdx = 0;
    if (queued.length > 0) {
      for (const t of queued) S.moveQueue.push(wrap(t));
    } else {
      // Standing ON a junction: the first hop is a lane choice, not automatic.
      const standing = forkAt(player.space);
      if (standing !== undefined && total > 0) {
        offerJunction(pid, total, after);
        return;
      }
      // Queue the whole roll on stay edges. A fork passed mid-roll is resolved on
      // arrival by resumeMove (lane choice, then the rest of the pips); the fork
      // only counts as the landing when the last pip ends on it.
      let cur = player.space;
      for (let i = 0; i < total; i++) {
        const nxt = stepOn(cur);
        S.moveQueue.push(nxt);
        cur = nxt;
      }
    }
    if (S.moveQueue.length === 0) {
      if (after === "effect") enterSpaceEffect(pid);
      else finishTurn();
      return;
    }
    startHop(pid);
  };

  const startHop = (pid: number): void => {
    const q = S.moveQueue;
    if (S.moveIdx >= q.length) return;
    const player = match.players[pid];
    const from = S.moveIdx === 0 ? (S.moveFromOverride ?? player.space) : S.hopTo;
    S.moveFromOverride = null;
    S.hopFrom = from;
    S.hopTo = q[S.moveIdx];
    S.moveIdx += 1;
    S.hopT = 0;
    S.hopActive = true;

    // Bubble Gum Mall floor transitions (strictly Mall-only via mallEdgeTransition).
    const tr = mallEdgeTransition(activeBoard(), S.hopFrom, S.hopTo);
    S.hopTransition = tr;
    S.hopElevatorId = null;
    S.hopElevatorUp = true;
    const ch = chars[pid];
    const a = board.spacePos(S.hopFrom);
    const b = board.spacePos(S.hopTo);
    ch.setFacing(Math.atan2(b.x - a.x, b.z - a.z));

    if (tr && (tr.kind === "escalator" || tr.kind === "elevator")) {
      const fee = Math.min(tr.fee, player.coins);
      if (fee > 0) {
        addCoins(pid, -fee);
        refreshHud();
      }
      ch.anim.idle();
      if (tr.kind === "escalator") {
        audio.sfx.play("whoosh", { volume: 0.55, rate: 0.9 });
        ui.toast(`${tr.label} (−${tr.fee} coins)`, { durationMs: 1500 });
      } else {
        const elev = MALL_ELEVATORS.find((e) => e.fromSpace === tr.from && e.toSpace === tr.to);
        if (elev) {
          S.hopElevatorId = elev.id;
          S.hopElevatorUp = elev.toFloor > elev.fromFloor;
          board.setMallElevatorProgress(elev.id, S.hopElevatorUp ? 0 : 1);
        }
        audio.sfx.play("pop", { volume: 0.65, rate: 1.3 });
        ui.toast(`${tr.label} (−${tr.fee} coins)`, { durationMs: 1600 });
      }
    } else {
      ch.anim.walk();
      // Floaters drift rather than hop: a lighter, higher step. Pip's cartwheel
      // swishes round once per space.
      moment(ch.kind.key === "pip" ? "hop.pip" : isFloater(ch.kind.key) ? "hop.float" : "hop", { seat: pid });
    }
    bus.emit("player:move", { player: pid, from: S.hopFrom, to: S.hopTo });
    const sc = activeBoard().shortcut;
    if (sc && S.hopTo === sc.to && wrap(S.hopFrom + 1) === sc.from) {
      audio.sfx.play("whoosh");
      ui.toast("Funhouse Cut!", { durationMs: 1500 });
    }
  };

  const offerJunction = (pid: number, hopsLeft = 0, after: AfterMove = "effect"): void => {
    const here = match.players[pid]?.space ?? 0;
    const branchTo = forkAt(here);
    if (branchTo === undefined || hopsLeft <= 0) {
      finishTurn();
      return;
    }
    const stay = stepOn(here);
    const def = activeBoard();
    const playerCoins = match.players[pid]?.coins ?? 0;
    const stayTr = mallEdgeTransition(def, here, stay);
    const branchTr = mallEdgeTransition(def, here, branchTo);
    const canStay = !stayTr || playerCoins >= stayTr.fee;
    const canBranch = !branchTr || playerCoins >= branchTr.fee;

    const pick = (to: number): void => {
      S.forkPopupOpen = false;
      S.forkIdleT = 0;
      startMoving([to], after, 0);
      countedWalk = true;
      if (hopsLeft > 1) {
        const rest: number[] = [];
        let cur = to;
        for (let i = 1; i < hopsLeft; i++) {
          cur = stepOn(cur);
          rest.push(cur);
        }
        S.moveQueue.push(...rest);
      }
    };
    const autoChoice = (): number => {
      if (!canBranch) return stay;
      if (!canStay) return branchTo;
      return hopsToStar(branchTo) < hopsToStar(stay) ? branchTo : stay;
    };
    const gate = netGate(pid);
    if (gate === "assist") {
      publishChoice({ kind: "path", playerId: pid, auto: true });
      pick(autoChoice());
      return;
    }
    if (gate === "remote") {
      S.netPath = { pid, stay, branch: branchTo, pick, hops: hopsToStar };
      pumpNet();
      return;
    }
    const lane = decisions.path(pid, stay, branchTo, hopsToStar);
    if (!isPending(lane)) {
      const chosen = lane.to === branchTo && !canBranch ? stay : lane.to === stay && !canStay ? branchTo : lane.to;
      pick(chosen);
      return;
    }
    const content = document.createElement("div");
    content.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-top:4px;";
    const stayInfo = summarizeForkBranch(stay, match.starBalloonPos);
    const branchInfo = summarizeForkBranch(branchTo, match.starBalloonPos);
    const makeRouteHint = (title: string, info: ReturnType<typeof summarizeForkBranch>, recommended: boolean) => {
      const row = document.createElement("div");
      row.style.cssText =
        `display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 10px;` +
        `border-radius:12px;border:2.5px solid ${palette.ink};background:${recommended ? "#FFF5CC" : "#FFFFFF"};` +
        `font-size:13px;font-weight:700;color:${palette.ink};text-align:left;`;
      const left = document.createElement("span");
      left.textContent = recommended ? `★ ${title}` : title;
      const right = document.createElement("span");
      right.style.cssText = `font-size:12px;font-weight:600;color:${palette.inkSoft};font-variant-numeric:tabular-nums;`;
      const distTxt = info.stepsToStar !== null && info.stepsToStar < 99 ? `${info.stepsToStar} to Star` : "Scenic route";
      const poiTxt = info.poiTags.length > 0 ? ` · ${info.poiTags.join(", ")}` : "";
      right.textContent = `${distTxt}${poiTxt}`;
      row.append(left, right);
      return row;
    };
    const stayD = stayInfo.stepsToStar ?? 99;
    const branchD = branchInfo.stepsToStar ?? 99;
    content.append(
      makeRouteHint("Stay", stayInfo, stayD < branchD),
      makeRouteHint("Branch", branchInfo, branchD <= stayD),
    );
    markFtueStep("firstFork");
    bus.emit("tip:moment", { id: "fork", player: pid });
    S.forkPopupOpen = true;
    S.forkIdleT = 0;

    const stayLabel = stayTr && stayTr.fee > 0
      ? `${stayTr.kind === "elevator" ? "ELEVATOR" : "ESCALATOR"} (−${stayTr.fee}🪙)`
      : "STAY";
    const branchLabel = branchTr && branchTr.fee > 0
      ? `${branchTr.kind === "elevator" ? "ELEVATOR" : "ESCALATOR"} (−${branchTr.fee}🪙)`
      : "BRANCH";

    const pop = ui.popup({
      title: "WHICH LANE?",
      body: !canBranch && branchTr
        ? `${forkLabel(def, here)} (Need ${branchTr.fee} coins for ${branchTr.label})`
        : forkLabel(def, here),
      content,
      closeOnEsc: false,
      sound: null,
      buttons: [
        {
          label: stayLabel,
          kind: "ghost",
          onClick: () => {
            if (!canStay) {
              ui.toast(`Need ${stayTr?.fee ?? 0} coins!`, { durationMs: 1200 });
              return;
            }
            pop.destroy();
            publishLocal(pid, { kind: "path", playerId: pid, to: stay });
            pick(stay);
          },
        },
        {
          label: canBranch ? branchLabel : `${branchLabel} (NEED ${branchTr?.fee}🪙)`,
          kind: canBranch ? "gold" : "ghost",
          onClick: () => {
            if (!canBranch) {
              ui.toast(`Need ${branchTr?.fee ?? 0} coins to ride!`, { durationMs: 1300 });
              return;
            }
            pop.destroy();
            publishLocal(pid, { kind: "path", playerId: pid, to: branchTo });
            pick(branchTo);
          },
        },
      ],
    });
  };

  /**
   * Stamp spaces and minigame balloons resolve the moment a hop arrives,
   * whether the player is passing through or landing.
   * Shops are offered separately, on pass and on land.
   * Red, blue, green, and grumpus still resolve only on the final tile.
   * Returns true when this space was a stamp or a minigame balloon.
   */
  const arriveCarnival = (pid: number, space: number, landed: boolean): boolean => {
    const def = activeBoard();
    const idx = wrap(space);
    const sp = def.spaces[idx];
    if (!sp) return false;
    const effType = effectiveSpaceType(def, idx, match.fixedBalloonsSwapped);
    if (effType === "stamp" && sp.stamp) {
      const label = stampLabel(sp.stamp);
      const res = grantStamp(pid, sp.stamp);
      if (res.jackpot) {
        hud.showBanner(`${jackpotWord()} JACKPOT! +${settings.stampJackpot}`, { durationMs: 1600 });
        if (landed) chars[pid]?.anim.cheer();
      } else if (res.added) {
        hud.showBanner(`${label.toUpperCase()} STAMP!`, { durationMs: 1200 });
        audio.sfx.play("pop", { pitch: 3 });
      } else {
        ui.toast(`Already stamped: ${label}`, { durationMs: 1000 });
      }
      refreshHud();
      return true;
    }
    if (effType === "minigame_balloon") {
      const listed = sp.balloonCoins === 10 ? 10 : 5;
      const paid = popMinigameBalloon(pid, listed);
      hud.showBanner(
        paid > 0 ? `BALLOON −${paid}! MINIGAME SET` : "BALLOON POP! MINIGAME SET",
        { durationMs: 1300 }
      );
      if (landed) chars[pid]?.anim.cheer();
      refreshHud();
      return true;
    }
    return false;
  };

  const enterSpaceEffect = (pid: number): void => {
    S.phase = "space-effect";
    match.phase = "space-effect";
    audio.music.intensity(0.5);
    const player = match.players[pid];
    if (!player) {
      finishTurn();
      return;
    }
    const def = activeBoard();
    const type = effectiveSpaceType(def, player.space, match.fixedBalloonsSwapped);
    const pos = board.spaceWorldPos(player.space);
    const onPrize = player.space === match.starBalloonPos;
    const trap = trapAt(player.space);
    if (trap) {
      if (trap.kind === "circus" && trap.ownerId !== pid) {
        S.circusToll = { ownerId: trap.ownerId, turnsLeft: trap.turnsLeft ?? 3 };
        hud.showBanner("Circus toll! 1 coin a space.", { durationMs: 1400 });
      } else if (trap.kind === "tree" && trap.ownerId === pid && (trap.grown ?? 0) > 0) {
        const result = resolveTrap(pid, trap);
        consumeTrap(player.space);
        hud.showBanner(result.message, { durationMs: 1600 });
        refreshHud();
      } else if (trap.kind !== "tree" && trap.kind !== "circus" && trap.ownerId !== pid) {
        const result = resolveTrap(pid, trap);
        consumeTrap(player.space);
        hud.showBanner(result.message, { durationMs: 1600 });
        if (result.swapped) {
          const owner = match.players[trap.ownerId];
          const victim = match.players[pid];
          if (owner && victim) {
            const op = board.spaceWorldPos(owner.space);
            const vp = board.spaceWorldPos(victim.space);
            chars[trap.ownerId]?.group.position.set(op.x, op.y, op.z);
            chars[pid]?.group.position.set(vp.x, vp.y, vp.z);
          }
        }
        refreshHud();
      }
    }
    if (S.circusToll && S.circusToll.ownerId !== pid) {
      if (payCircusToll(pid, S.circusToll.ownerId)) refreshHud();
    }
    // Stamps and minigame balloons resolve before the prize balloon so a
    // Carnival Jackpot paid on this tile is in hand for the star bundle.
    if (type === "stamp" || type === "minigame_balloon") {
      arriveCarnival(pid, player.space, true);
    }
    // Wandering minigame balloon on normal play: landing here flags a 0-coin minigame!
    if (!match.fixedBalloonsSwapped && player.space === match.wanderingBalloonPos) {
      match.minigameTriggeredThisRound = true;
      hud.showBanner("🎈 FREE MINIGAME BALLOON!", { durationMs: 1300 });
      chars[pid]?.anim.cheer();
      audio.sfx.play("pop", { pitch: 4 });
    }
    const afterPrize = (): void => {
      landRemainder(pid, type, pos);
    };
    if (onPrize) {
      offerPrizeBalloon(pid, afterPrize);
      return;
    }
    afterPrize();
  };

  /**
   * Mall-only random Flash Sale Vendor! Strictly isolated to Bubble Gum Mall.
   * Offers one 40-50% discounted item when a player lands on a blue space (25% chance).
   */
  const maybeOfferMallFlashSale = (pid: number, then: () => void): void => {
    const def = activeBoard();
    const player = match.players[pid];
    if (!isMallBoard(def) || !player) {
      then();
      return;
    }
    if (rng.next() >= 0.25) {
      then();
      return;
    }
    const offer = rollMallVendorOffer(def, player.items, () => rng.next());
    if (!offer || player.coins < offer.salePrice) {
      then();
      return;
    }
    const itemDef = ITEM_DEFS[offer.itemKey];
    if (!itemDef) {
      then();
      return;
    }
    // CPU / autoplay: deterministically buy if affordable and leaves buffer or great deal.
    if (!decisions.choosesLocally(pid) || onlineMatch()) {
      if (player.coins >= offer.salePrice + 2 || rng.next() < 0.65) {
        if (buyItem(pid, offer.itemKey, offer.salePrice)) {
          ui.toast(`Mall Sale! ${player.name} snagged ${itemDef.name} for ${offer.salePrice}🪙!`, { durationMs: 1700 });
          audio.sfx.play("shop.buy");
          refreshHud();
        }
      }
      then();
      return;
    }
    let settled = false;
    const close = (): void => {
      S.vendorPopup?.destroy();
      S.vendorPopup = null;
      S.vendorAutoCommit = null;
    };
    const commit = (buy: boolean): void => {
      if (settled) return;
      settled = true;
      close();
      if (buy && buyItem(pid, offer.itemKey, offer.salePrice)) {
        audio.sfx.play("shop.buy");
        ui.toast(`Flash Sale! Bought ${itemDef.name} for ${offer.salePrice}🪙!`, { durationMs: 1800 });
        refreshHud();
      }
      then();
    };
    S.vendorAutoCommit = () => commit(true);
    audio.sfx.play("happening.magic");
    S.vendorPopup = ui.popup({
      title: `🏷️ MALL FLASH SALE (${offer.discountPct}% OFF!)`,
      body: `A roving Mall Vendor offers ${itemDef.icon} ${itemDef.name} for ${offer.salePrice} coins (normally ${offer.basePrice})! ${itemDesc(offer.itemKey)}`,
      closeOnEsc: false,
      sound: null,
      buttons: [
        {
          label: `BUY FOR ${offer.salePrice}🪙`,
          kind: "gold",
          onClick: () => commit(true),
        },
        {
          label: "NO THANKS",
          kind: "ghost",
          onClick: () => commit(false),
        },
      ],
    });
  };

  /**
   * Space effect that is not the Grand Prize Balloon. Stamp and minigame
   * balloon tiles are already resolved by the caller.
   */
  const landRemainder = (pid: number, type: string, pos: THREE.Vector3): void => {
    const def = activeBoard();
    switch (type) {
      case "blue": {
        // Cruise Ship treasure waters pay the blue twice over; Mall 2x turns pay +6.
        const baseBlue = mallSpaceCoinDelta(def, "blue", match.mallDoubleActive);
        let gained = baseBlue * seaBlueMultiplier();
        // The coin.gain moment is this beat's sound (and sparkle); the economy stays quiet.
        addCoins(pid, gained, { silent: true });
        if (consumeDoubleBlue(pid)) {
          addCoins(pid, gained, { silent: true });
          gained *= 2;
        }
        moment("coin.gain", { at: pos, seat: pid });
        gained += collectLuckyBlue(pid);
        hud.showBanner(`+${gained} COINS!`, { durationMs: 1400 });
        const sc = projectToScreen(pos);
        if (sc) ui.confettiBurst(sc.x, sc.y, { count: 36, sound: null });
        // Now and then a Hidden Block pops out of thin air (match rng).
        const block = rollHiddenBlock();
        if (block) {
          refreshHud();
          pause(1.0, () => hiddenBlock(pid, block, finishEffect));
          return;
        }
        if (isMallBoard(def)) {
          refreshHud();
          maybeOfferMallFlashSale(pid, finishEffect);
          return;
        }
        break;
      }
      case "red": {
        // Cruise Ship choppy seas: red takes double; Mall 2x turns take -6.
        const baseRed = Math.abs(mallSpaceCoinDelta(def, "red", match.mallDoubleActive));
        const lost = baseRed * seaRedMultiplier();
        addCoins(pid, -lost, { silent: true });
        const rp = charPos(pid);
        ceremony.focusCamera(rp, 0.25);
        ceremony.shakeScreen(7, 0.35);
        ceremony.flashOverlay("rgba(255,90,60,0.30)");
        hud.showBanner(`-${lost}!`, { durationMs: 1500 });
        chars[pid]?.anim.sad();
        moment("coin.lose", { at: rp, seat: pid });
        audio.music.stinger("lose", { duckTo: 0.316, duckAttack: 0.04, duckRelease: 0.6 });
        const rp2 = ceremony.projectToScreen(rp);
        if (rp2) {
          ceremony.sparkle(rp2.x, rp2.y - 20, 8, palette.lava);
        }
        break;
      }
      case "shop": {
        offerShop(pid, finishEffect);
        return; // async for the human; CPUs and autoplay decide and continue
      }
      case "green": {
        happeningSpace(pid, "green");
        return; // may move
      }
      case "grumpus": {
        happeningSpace(pid, "grumpus");
        return; // may move
      }
      case "stamp":
      case "minigame_balloon":
      case "star":
        break;
      default:
        break;
    }
    finishEffect();
  };

  /* ---------------- hidden blocks ---------------- */

  const BLOCK_RISE = 3.0; // block height above the player's space

  const blockBanner = (kind: HiddenBlockKind, prize: HiddenBlockPrize): string => {
    if (kind === "star") return "A STAR!";
    if (prize.item) return `${(ITEM_DEFS[prize.item]?.name ?? prize.item).toUpperCase()}!`;
    return `+${prize.coins} COINS!`;
  };

  /**
   * A Hidden Block appears above `pid` (they just landed on blue). The player
   * bonks it: a star, an item or coins pop out, or it turns into the Coin
   * Dice Block, which pays a coin per hit until it vanishes.
   */
  const hiddenBlock = (pid: number, kind: HiddenBlockKind, then: () => void): void => {
    const prop = createHiddenBlock();
    const parent = board.group.parent ?? board.group;
    parent.add(prop.root);
    S.blockRun = {
      pid,
      kind,
      prop,
      stage: "spawn",
      t: 0,
      then,
      prize: null,
      hits: 0,
      shown: 0,
      lastHitT: -1,
      publish: false,
      mash: null,
    };
    placeBlock(S.blockRun);
    audio.sfx.play("happening.magic");
    audio.sfx.play("pop", { rate: 1.4 });
    hud.showBanner("HIDDEN BLOCK!", { durationMs: 1300 });
    ceremony.focusCamera(charPos(pid), 0.35);
    chars[pid]?.anim.squash();
    bus.emit("hidden:block", { player: pid, space: match.players[pid]?.space ?? 0, prize: kind, coins: 0, item: null });
  };

  const placeBlock = (run: BlockRun): void => {
    const p = charPos(run.pid);
    run.prop.root.position.set(p.x, p.y + BLOCK_RISE, p.z);
  };

  const blockSparkle = (run: BlockRun, color: string, count = 10): void => {
    const sc = projectToScreen(run.prop.root.position);
    if (sc) ceremony.sparkle(sc.x, sc.y, count, color);
  };

  /** One hit on the Coin Dice Block (counted or played back). */
  const blockHit = (run: BlockRun): void => {
    run.prop.bump();
    run.prop.popCoin();
    run.lastHitT = run.t;
    // Each hit rings a little higher: the old rate ramp, as semitones.
    moment("coin.tick", {
      at: run.prop.root.position,
      seat: run.pid,
      pitch: 12 * Math.log2(1 + Math.min(run.shown, 20) * 0.03),
    });
    if (run.mash) run.mash.count.textContent = `×${run.hits}`;
  };

  /** Decide how the Coin Dice Block gets hit: tap window, CPU, or the relay. */
  const startCoinBlock = (run: BlockRun): void => {
    const pid = run.pid;
    // Fists pumping, hopping into the block for the whole window.
    chars[pid]?.anim.cheer();
    const replay = (hits: number): void => {
      run.hits = clampCoinBlockHits(hits);
      run.shown = 0;
      run.stage = "replay";
      run.t = 0;
    };
    const gate = netGate(pid);
    if (gate === "remote") {
      run.stage = "wait";
      run.t = 0;
      S.netBlock = { pid, finish: (hits) => replay(hits ?? cpuCoinBlockHits()) };
      pumpNet();
      return;
    }
    if (gate === "assist") {
      publishChoice({ kind: "block", playerId: pid, auto: true });
      replay(cpuCoinBlockHits());
      return;
    }
    if (gate === "cpu" && !decisions.choosesLocally(pid)) {
      replay(cpuCoinBlockHits());
      return;
    }
    // A local human: tap HIT! (or Space / Enter) as fast as you can.
    run.publish = gate === "human";
    run.stage = "mash";
    run.t = 0;
    run.hits = 0;
    openMashUi(run);
  };

  const openMashUi = (run: BlockRun): void => {
    const root = document.createElement("div");
    root.className = "ssp-coinblock";
    root.style.cssText =
      "position:fixed;left:50%;bottom:calc(120px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);" +
      "display:flex;flex-direction:column;align-items:center;gap:8px;z-index:40;pointer-events:auto;";
    const count = document.createElement("div");
    count.style.cssText =
      `font-family:Fredoka,sans-serif;font-weight:700;font-size:40px;line-height:1;color:${palette.sun};` +
      `-webkit-text-stroke:2px ${palette.ink};paint-order:stroke fill;text-shadow:3px 3px 0 ${palette.ink};`;
    count.textContent = "×0";
    const track = document.createElement("div");
    track.style.cssText = `width:200px;height:12px;border-radius:8px;background:${palette.cream};border:3px solid ${palette.ink};overflow:hidden;`;
    const bar = document.createElement("div");
    bar.style.cssText = `height:100%;width:100%;background:${palette.sun};`;
    track.appendChild(bar);
    const hit = (): void => {
      const r = S.blockRun;
      if (!r || r.stage !== "mash") return;
      if (r.lastHitT >= 0 && r.t - r.lastHitT < settings.coinBlockCooldown) return;
      if (r.hits >= settings.coinBlockMaxHits) return;
      r.hits += 1;
      r.shown = r.hits;
      blockHit(r);
    };
    const btn = ui.button({
      label: "HIT!",
      kind: "gold",
      size: "lg",
      sound: null,
      ariaLabel: "Hit the coin block",
      onClick: hit,
    });
    btn.el.style.minWidth = "200px";
    btn.el.style.touchAction = "manipulation";
    // pointerdown, not click, so fast taps all count on a phone.
    btn.el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      hit();
    });
    btn.el.addEventListener("click", (e) => e.preventDefault(), true);
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        hit();
      }
    };
    window.addEventListener("keydown", onKey);
    root.append(count, track, btn.el);
    document.body.appendChild(root);
    run.mash = { root, count, bar, btn, onKey };
  };

  const closeMashUi = (run: BlockRun): void => {
    if (!run.mash) return;
    window.removeEventListener("keydown", run.mash.onKey);
    run.mash.btn.destroy();
    run.mash.root.remove();
    run.mash = null;
  };

  const endBlock = (run: BlockRun): void => {
    closeMashUi(run);
    run.prop.dispose();
    S.blockRun = null;
    if (S.netBlock?.pid === run.pid) S.netBlock = null;
  };

  /** Hidden Block update, driven from update() while S.blockRun is set. */
  const updateBlock = (dt: number): void => {
    const run = S.blockRun;
    if (!run) return;
    run.t += dt;
    placeBlock(run);
    const alive = run.prop.update(dt);
    const pid = run.pid;
    const next = (stage: BlockRun["stage"]): void => {
      run.stage = stage;
      run.t = 0;
    };
    switch (run.stage) {
      case "spawn":
        if (run.t >= 1.0) {
          chars[pid]?.anim.jump();
          audio.sfx.play("jump");
          next("hit");
        }
        break;
      case "hit":
        if (run.t >= 0.32) {
          run.prop.bump();
          audio.sfx.play("boing", { rate: 1.2 });
          blockSparkle(run, palette.sun, 14);
          if (run.kind === "dice") {
            run.prop.setLook("dice");
            hud.showBanner("COIN DICE BLOCK! HIT IT!", { durationMs: 1500 });
            startCoinBlock(run);
            break;
          }
          const prize = openHiddenBlock(pid, run.kind);
          run.prize = prize;
          run.prop.reveal(run.kind === "star" ? "star" : prize.item ? "item" : "coins");
          run.prop.setLook("spent");
          hud.showBanner(blockBanner(run.kind, prize), { durationMs: 1500 });
          audio.sfx.play(run.kind === "star" ? "star.get" : prize.item ? "shop.buy" : "coin.gain");
          chars[pid]?.anim.cheer();
          if (prize.item) ui.toast(`${playerLabel(pid)} found ${ITEM_DEFS[prize.item]?.name ?? prize.item}!`, { durationMs: 1700 });
          bus.emit("hidden:block", { player: pid, space: match.players[pid]?.space ?? 0, prize: run.kind, coins: prize.coins, item: prize.item });
          refreshHud();
          next("reveal");
        }
        break;
      case "reveal":
        if (run.t >= 1.5) {
          run.prop.vanish();
          next("out");
        }
        break;
      case "mash": {
        const left = Math.max(0, 1 - run.t / settings.coinBlockSeconds);
        if (run.mash) run.mash.bar.style.width = `${Math.round(left * 100)}%`;
        if (run.t >= settings.coinBlockSeconds || run.hits >= settings.coinBlockMaxHits) {
          closeMashUi(run);
          if (run.publish) publishChoice({ kind: "block", playerId: pid, hits: run.hits });
          next("pay");
        }
        break;
      }
      case "wait":
        break; // stepNet hands the relayed count to replay()
      case "replay": {
        // Play the hits back at a quick, readable pace inside the block's window.
        const gap = Math.min(0.26, settings.coinBlockSeconds / Math.max(1, run.hits));
        if (run.shown < run.hits && run.t >= 0.25 + run.shown * gap) {
          run.shown += 1;
          blockHit(run);
        }
        if (run.shown >= run.hits && run.t >= 0.25 + run.hits * gap + 0.3) next("pay");
        break;
      }
      case "pay":
        if (run.t >= 0.2 && !run.prize) {
          const coins = payCoinBlock(pid, run.hits);
          run.prize = { kind: "dice", coins, item: null };
          run.prop.setLook("spent");
          if (coins > 0) {
            hud.showBanner(`+${coins} COINS!`, { durationMs: 1500 });
            chars[pid]?.anim.cheer();
            blockSparkle(run, palette.sun, 18);
          } else {
            hud.showBanner("NO COINS...", { durationMs: 1300 });
            chars[pid]?.anim.sad();
          }
          bus.emit("hidden:block", { player: pid, space: match.players[pid]?.space ?? 0, prize: "dice", coins, item: null });
          refreshHud();
        }
        if (run.t >= 1.4) {
          run.prop.vanish();
          next("out");
        }
        break;
      case "out":
        if (!alive) {
          const then = run.then;
          const star = run.kind === "star";
          endBlock(run);
          chars[pid]?.anim.idle();
          if (star) celebrateStar(pid, 1, then, false);
          else then();
        }
        break;
    }
  };

  const finishEffect = (): void => {
    refreshHud();
    pause(turnEndDelay(), nextTurn);
  };

  /**
   * Group hug when this move ended on a space another player already occupies.
   * Everyone on the tile is paid, including a third or fourth. Passing through
   * does not call this — only the final hop.
   */
  const playCarnivalSqueeze = (pid: number): void => {
    const ids = carnivalSqueeze(pid);
    if (ids.length < 2) return;
    audio.sfx.play("hug");
    for (const id of ids) chars[id]?.anim.squash();
    hud.showBanner("GROUP HUG!", { durationMs: 1200 });
    ui.toast(`GROUP HUG! +${settings.squeezeCoins} coins each`, { durationMs: 1800 });
    refreshHud();
  };

  /** Hand the music back the lift state it had before a star chase. */
  const endChaseLift = (): void => {
    if (S.chaseLiftPrev === null) return;
    audio.music.lift(S.chaseLiftPrev);
    S.chaseLiftPrev = null;
  };

  const finishTurn = (): void => {
    endChaseLift();
    S.phase = "space-effect";
    match.phase = "space-effect";
    pause(turnEndDelay(), nextTurn);
  };

  const nextTurn = (): void => {
    if (match.players.length === 0) return;
    // Before both minigameRound and beginTurn, so every checkpoint sees false.
    match.itemUsedThisTurn = false;

    const order = match.turnOrder.length === match.players.length ? match.turnOrder : [0,1,2,3];
    const idx = order.indexOf(match.currentPlayer);
    const nextIdx = (idx + 1) % order.length;
    match.currentPlayer = order[nextIdx];

    // After a full lap of the turn order, do the minigame round
    if (nextIdx === 0) {
      minigameRound();
    } else {
      beginTurn();
    }
  };

  /* ---------------- dice ---------------- */

  const rollPressed = (fromNet = false): void => {
    if (S.disposed || S.phase !== "dice" || S.rolling || S.betweenRolls > 0 || S.shopOpen || S.itemResolving) return;
    const pid = match.currentPlayer;
    const player = match.players[pid];
    if (!player) return;
    S.rollIdleT = 0;
    // Tutorial reminder: if local human rolls 2+ turns in a row while holding usable pre-roll items.
    if (S.diceFaces.length === 0 && decisions.choosesLocally(pid) && !match.itemUsedThisTurn) {
      const hasUsable = player.items.some((k) => k !== "poison_mushroom" && canUseItem(pid, k));
      if (hasUsable) {
        S.unusedItemStreak += 1;
        if (S.unusedItemStreak >= 2) {
          showReminder("unused_items", pid);
          S.unusedItemStreak = 0;
        }
      } else {
        S.unusedItemStreak = 0;
      }
    } else if (match.itemUsedThisTurn && decisions.choosesLocally(pid)) {
      S.unusedItemStreak = 0;
    }
    if (!fromNet && S.diceFaces.length === 0) {
      publishLocal(pid, { kind: "roll", playerId: pid });
    }
    const w = window as unknown as { __forcedDice?: number };
    const count = Math.max(1, S.rollsNeeded);
    const table = characterDice(player.kind);
    const faces: number[] = [];
    for (let i = 0; i < count; i++) {
      if (i === 0 && typeof w.__forcedDice === "number" && Number.isFinite(w.__forcedDice)) {
        faces.push(Math.max(1, Math.min(6, Math.round(w.__forcedDice))));
        delete w.__forcedDice; // consume the forced face — once
      } else {
        faces.push(rng.pick(table));
      }
    }
    S.diceFaces = faces;
    S.rolling = true;
    S.diceT = settings.diceSuspense;
    // Throw ALL dice out at the same time from their hovering formation!
    dice.tumble(count);
    moment("dice.hit", { seat: pid });
    for (const face of faces) {
      bus.emit("dice:roll", { player: pid, face });
    }
    punchCamera(charPos(pid));
    rollButton.setEnabled(false);
  };

  const diceLand = (): void => {
    const pid = match.currentPlayer;
    const faces = S.diceFaces;
    const raw = faces.reduce((s, f) => s + f, 0);
    dice.setFace(faces);
    moment("dice.land", { seat: pid });
    // The walker gathers for the leap while the result shows: no time added.
    chars[pid]?.anim.anticipate();
    // Star chase: a roll that can carry the walker to the star lifts the music until the walk ends.
    const def = activeBoard();
    const steps = distanceTo({ next: liveNext(def, match.gateOpen), startIndex: def.startIndex }, match.players[pid].space, match.starBalloonPos);
    if (S.chaseLiftPrev === null && chaseLift(steps ?? Number.POSITIVE_INFINITY, raw)) {
      S.chaseLiftPrev = audio.music.lifted();
      audio.music.lift(true);
    }
    for (const face of faces) {
      bus.emit("dice:land", { player: pid, face });
    }
    const label = faces.length > 1
      ? `${playerLabel(pid)} rolled ${faces.join(" + ")} = ${raw}!`
      : `${playerLabel(pid)} rolled ${raw}!`;
    hud.showBanner(label, { durationMs: 1350 });
    match.lastDice = [...faces];
    // Lock the roll through the post-land pause so the autoplay hook can't
    // fire a phantom second roll (rng + bus determinism).
    S.rolling = true;
    offerPoison(pid, raw);
  };

  const launchMove = (pid: number, raw: number): void => {
    // Keep the roll locked while the adjusted total is on screen. The face
    // was already chosen; this only blocks a second roll.
    S.rolling = true;
    const adj = consumeRollAdjust(pid);
    // Cruise Ship tailwind: +1 space on every roll this round.
    const sea = seaMoveBonus();
    const total = movementTotal(raw, adj.bonus + sea, adj.penalty);
    if (adj.bonus !== 0 || adj.penalty !== 0 || sea !== 0) {
      const bits = [`rolled ${raw}`];
      if (adj.bonus) bits.push(`+${adj.bonus}`);
      if (sea) bits.push(`+${sea} tailwind`);
      if (adj.penalty) bits.push(`−${adj.penalty}`);
      ui.toast(`${bits.join(" ")} → move ${total}`, { durationMs: 1600 });
    }
    pause(adj.bonus || adj.penalty || sea ? 0.7 : 1.0, () => {
      S.rolling = false;
      if (!(window as any).__SSP_HOLD_DIE) {
        dice.hide();
        startMoving([], "effect", total);
      }
    });
  };

  const spendPoison = (holderId: number, rollerId: number): void => {
    const res = useItem(holderId, "poison_mushroom", rollerId);
    if (!res.ok) return;
    ui.toast(res.message, { durationMs: 1400 });
    refreshHud();
  };

  /**
   * Poison is a post-roll item. CPUs and solo autoplay always spend one.
   * A manual human gets a touch prompt and the move waits on that choice.
   * Online, each human holder is asked in seat order and the choice is relayed.
   */
  const offerPoison = (rollerId: number, raw: number): void => {
    const holders = match.players
      .filter((p) => p.active && p.id !== rollerId && p.items.includes("poison_mushroom"))
      .map((p) => p.id);
    const waiting: number[] = [];
    for (const id of holders) {
      if (netGate(id) === "cpu") {
        const choice = decisions.poison(id);
        if (isPending(choice)) waiting.push(id);
        else if (choice.use) spendPoison(id, rollerId);
      } else {
        waiting.push(id);
      }
    }
    const ask = (index: number): void => {
      if (index >= waiting.length) {
        launchMove(rollerId, raw);
        return;
      }
      const chooser = waiting[index];
      const after = (use: boolean): void => {
        if (use) spendPoison(chooser, rollerId);
        ask(index + 1);
      };
      const gate = netGate(chooser);
      if (gate === "assist") {
        publishChoice({ kind: "poison", playerId: chooser, auto: true, use: true });
        after(true);
        return;
      }
      if (gate === "remote") {
        S.rolling = false;
        S.itemResolving = true;
        S.netPoison = {
          holderId: chooser,
          finish: (use) => {
            S.itemResolving = false;
            after(use);
          },
        };
        pumpNet();
        return;
      }
      // diceT is already spent. Drop `rolling` so the dice phase does not
      // call diceLand again while the touch prompt is up.
      S.rolling = false;
      S.itemResolving = true;
      const row = document.createElement("div");
      row.style.cssText = "display:flex;flex-direction:column;gap:8px;width:min(82vw,320px);";
      let settled = false;
      const close = (): void => {
        S.poisonPopup?.destroy();
        S.poisonPopup = null;
        S.poisonAutoCommit = null;
      };
      const finish = (use: boolean): void => {
        if (settled) return;
        settled = true;
        close();
        S.itemResolving = false;
        publishLocal(chooser, { kind: "poison", playerId: chooser, use });
        after(use);
      };
      S.poisonAutoCommit = () => finish(true);
      const useBtn = ui.button({
        label: "🍋 SOUR −2",
        kind: "danger",
        size: "md",
        ariaLabel: "Use Sour Mushroom to subtract 2 from this roll",
        onClick: () => finish(true),
      });
      useBtn.el.setAttribute("data-poison", "use");
      const skipBtn = ui.button({
        label: "LET IT RIDE",
        kind: "ghost",
        size: "md",
        ariaLabel: "Let the roll stand",
        onClick: () => finish(false),
      });
      skipBtn.el.setAttribute("data-poison", "skip");
      row.append(useBtn.el, skipBtn.el);
      const roller = match.players[rollerId];
      S.poisonPopup = ui.popup({
        title: "SOUR MUSHROOM",
        body: `${roller?.name ?? "They"} rolled ${raw}. Subtract 2 before they move?`,
        content: row,
        sound: null,
        closeOnEsc: false,
      });
    };
    ask(0);
  };

  /* ---------------- items (pre-roll) ---------------- */

  const TARGET_PICK = new Set(["warp_pipe", "dueling_glove", "mecha_fly", "swap_card", "boo_bell", "bowser_suit"]);

  const rebuildItemBar = (pid: number): void => {
    itemBar.innerHTML = "";
    if (!decisions.choosesLocally(pid)) return;
    // A roll modifier went straight into the roll: no menu until it is thrown.
    if (itemBarCleared) return;
    // After the turn's one item, held items stay listed but greyed out.
    const used = match.itemUsedThisTurn;
    const keys = Array.from(new Set(match.players[pid]?.items ?? []));
    for (const key of keys) {
      if (key === "poison_mushroom") continue;
      if (!used && !canUseItem(pid, key)) continue;
      const def = ITEM_DEFS[key];
      if (!def) continue;
      const btn = ui.button({
        label: `${def.icon} ${def.name}`,
        kind: "primary",
        size: "sm",
        sound: "ui.click",
        ariaLabel: used ? `${def.name} (one item per turn)` : `Use ${def.name}`,
      });
      btn.el.setAttribute("data-item-use", key);
      if (used) {
        btn.setEnabled(false);
        btn.el.setAttribute("data-item-used", "1");
        btn.el.setAttribute("aria-disabled", "true");
      } else {
        btn.el.addEventListener("click", () => useItemPressed(pid, key));
      }
      itemBar.appendChild(btn.el);
      if (!used) bus.emit("tip:moment", { id: "item-bar", player: pid });
    }
  };

  /** A bar (or net-replayed) item use resolved: roll modifier, teleport, prize offer, or the effect beat. */
  const finishBarUse = (pid: number, key: string, res: UseItemResult): void => {
    if (!res.ok) {
      ui.toast(res.message, { durationMs: 1400 });
      rebuildItemBar(pid);
      if (decisions.usesRollButton(pid)) rollButton.setEnabled(true);
      return;
    }
    markItemUsed();
    ui.toast(res.message, { durationMs: 2200 });
    audio.sfx.play("boing");
    refreshHud();
    if (res.swappedWith !== undefined) syncCharPositions();
    if (ROLL_MODS.has(key)) {
      armRollMod(pid, res);
      if (decisions.usesRollButton(pid)) rollButton.setEnabled(true);
      return;
    }
    if (res.moveTo !== undefined) {
      teleportThenRoll(res.moveTo);
      return;
    }
    if (res.chomp) {
      chompThenRoll(pid);
      return;
    }
    if (res.placedOn !== undefined) {
      throwOrb(pid, key, res);
      return;
    }
    itemBeat(pid, res);
  };

  /* ---------------- orbs: aim, then throw ---------------- */

  /**
   * Aim an orb: the spaces in reach glow, the camera glides to the chosen one,
   * and a ghost orb bobs over it. Tap a glowing space or step with ◀ ▶, then
   * THROW. CANCEL keeps the orb.
   */
  const openOrbAim = (pid: number, key: string): void => {
    const def = ITEM_DEFS[key];
    const spots = orbThrowSpaces(pid);
    if (!def?.places || spots.length === 0) {
      ui.toast("No space in reach.", { durationMs: 1300 });
      return;
    }
    S.itemResolving = true;
    rollButton.setEnabled(false);
    // Clear the view: no ROLL button or hovering die over the board while aiming.
    rollButton.setVisible(false);
    dice.hide();
    itemBar.innerHTML = "";
    for (const i of spots) board.setHighlight(i, true);
    // Start on the nearest reachable space ahead, else the first one.
    const here = match.players[pid]?.space ?? 0;
    let at = Math.max(0, spots.findIndex((i) => i > here));
    bus.emit("tip:moment", { id: "orb-aim", player: pid });
    const ghost = createOrbMesh(def.places, 0.3);
    (board.group.parent ?? board.group).add(ghost);
    let t = 0;

    const sheet = document.createElement("div");
    sheet.className = "ssp-orbaim";
    sheet.style.cssText =
      "position:fixed;left:50%;bottom:calc(104px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);" +
      `z-index:45;display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px 12px;border-radius:20px;` +
      `background:${palette.cream};border:4px solid ${palette.ink};box-shadow:0 5px 0 ${palette.ink};` +
      "width:min(92vw,380px);box-sizing:border-box;pointer-events:auto;font-family:Fredoka,sans-serif;";
    const title = document.createElement("div");
    title.style.cssText = `font-weight:700;font-size:18px;color:${palette.ink};`;
    title.textContent = `${def.icon} Throw ${def.name}`;
    const hint = document.createElement("div");
    hint.style.cssText = `font-weight:600;font-size:13px;color:${palette.inkSoft};text-align:center;`;
    hint.textContent = `Tap a glowing space (up to ${settings.orbThrowRange} away).`;
    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;gap:8px;width:100%;";
    const label = document.createElement("div");
    label.style.cssText = `flex:1;min-width:0;text-align:center;font-weight:700;font-size:15px;color:${palette.ink};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
    const prev = ui.button({ label: "◀", kind: "primary", size: "sm", ariaLabel: "Previous space", onClick: () => step(-1) });
    const next = ui.button({ label: "▶", kind: "primary", size: "sm", ariaLabel: "Next space", onClick: () => step(1) });
    row.append(prev.el, label, next.el);
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px;width:100%;";
    const cancelBtn = ui.button({ label: "CANCEL", kind: "ghost", size: "sm", onClick: () => cancel() });
    const throwBtn = ui.button({ label: "THROW!", kind: "gold", size: "sm", onClick: () => commit(spots[at]) });
    cancelBtn.el.style.flex = "1";
    throwBtn.el.style.flex = "2";
    actions.append(cancelBtn.el, throwBtn.el);
    sheet.append(title, hint, row, actions);
    document.body.appendChild(sheet);

    const show = (): void => {
      const i = spots[at];
      const sp = activeBoard().spaces[i];
      const steps = hopsBetweenAny(here, i);
      label.textContent = `${sp?.name ?? `Space ${i + 1}`} · ${steps} away`;
      const p = board.spaceWorldPos(i);
      ceremony.aimCamera(p);
    };
    const step = (d: number): void => {
      at = (at + d + spots.length) % spots.length;
      audio.sfx.play("ui.click");
      show();
    };
    // Tap on the board: the nearest glowing space under the finger.
    const onTap = (e: PointerEvent): void => {
      if ((e.target as HTMLElement | null)?.closest?.("button, .ssp-orbaim, .ssp-popup")) return;
      let best = -1;
      let bestD = 46 * 46;
      spots.forEach((i, k) => {
        const sc = projectToScreen(board.spaceWorldPos(i));
        if (!sc) return;
        const d = (sc.x - e.clientX) ** 2 + (sc.y - e.clientY) ** 2;
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      });
      if (best < 0) return;
      if (best === at) {
        commit(spots[at]);
        return;
      }
      at = best;
      audio.sfx.play("ui.click");
      show();
    };
    window.addEventListener("pointerdown", onTap);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "Enter") commit(spots[at]);
      else if (e.key === "Escape") cancel();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);

    let settled = false;
    const close = (): void => {
      window.removeEventListener("pointerdown", onTap);
      window.removeEventListener("keydown", onKey);
      for (const b of [prev, next, cancelBtn, throwBtn]) b.destroy();
      sheet.remove();
      disposeOrbMesh(ghost);
      for (const i of spots) board.setHighlight(i, false);
      S.orbAim = null;
      S.itemAutoCommit = null;
    };
    const cancel = (): void => {
      if (settled) return;
      settled = true;
      close();
      ceremony.aimCamera(null);
      S.itemResolving = false;
      rollButton.setVisible(true);
      dice.hover(pid, S.rollsNeeded);
      if (decisions.usesRollButton(pid)) rollButton.setEnabled(true);
      rebuildItemBar(pid);
    };
    const commit = (space?: number): void => {
      if (settled) return;
      settled = true;
      close();
      S.itemResolving = false;
      publishLocal(pid, { kind: "item", playerId: pid, key, target: space });
      finishBarUse(pid, key, useItem(pid, key, space));
    };
    // Autoplay that flips on mid-aim throws at a rng space and never waits.
    S.itemAutoCommit = () => commit();
    S.orbAim = {
      update: (dt: number) => {
        t += dt;
        const p = board.spaceWorldPos(spots[at]);
        ghost.position.set(p.x, p.y + 1.1 + Math.sin(t * 4) * 0.12, p.z);
        ghost.rotation.y = t * 2;
      },
      cancel,
    };
    show();
  };

  /** Steps between two spaces along the paths, either way (display only). */
  const hopsBetweenAny = (from: number, to: number): number => {
    const def = activeBoard();
    const n = def.spaces.length;
    const adj: number[][] = Array.from({ length: n }, () => []);
    def.next.forEach((outs, a) => outs.forEach((b) => { adj[a].push(b); adj[b].push(a); }));
    const dist = new Array<number>(n).fill(-1);
    dist[from] = 0;
    const q = [from];
    for (let qi = 0; qi < q.length; qi++) {
      for (const b of adj[q[qi]]) {
        if (dist[b] !== -1) continue;
        dist[b] = dist[q[qi]] + 1;
        q.push(b);
      }
    }
    return Math.max(0, dist[to]);
  };

  /**
   * The throw beat: the thrower turns to the space and winds up, the orb arcs
   * through the air and lands with a pop, the camera glides along with it,
   * then the seat goes back to its roll. State already changed in useItem;
   * this is presentation on the sim clock (no rng).
   */
  const throwOrb = (pid: number, key: string, res: UseItemResult): void => {
    const def = ITEM_DEFS[key];
    const space = res.placedOn;
    if (!def?.places || space === undefined) {
      itemBeat(pid, res);
      return;
    }
    S.itemResolving = true;
    S.netDice = false;
    rollButton.setEnabled(false);
    itemBar.innerHTML = "";
    dice.hide();
    const from = charPos(pid);
    const to = board.spaceWorldPos(space);
    const ch = chars[pid];
    ch?.setFacing(Math.atan2(to.x - from.x, to.z - from.z));
    ch?.anim.jump();
    audio.sfx.play("jump");
    const orb = createOrbMesh(def.places, 0.28);
    (board.group.parent ?? board.group).add(orb);
    orb.position.copy(from).add(new THREE.Vector3(0, 1.4, 0));
    orb.visible = false;
    ceremony.aimCamera(from.clone().lerp(to, 0.5));
    hud.showBanner(res.label, { durationMs: 1100 });
    const dist = from.distanceTo(to);
    S.orbThrow = {
      t: 0,
      landed: false,
      update: (dt: number): boolean => {
        const run = S.orbThrow!;
        run.t += dt;
        const WIND = 0.32;
        const FLIGHT = 0.75 + Math.min(0.5, dist * 0.03);
        if (run.t < WIND) return true;
        orb.visible = true;
        const u = Math.min(1, (run.t - WIND) / FLIGHT);
        const start = from.clone().add(new THREE.Vector3(0, 1.4, 0));
        const end = to.clone().add(new THREE.Vector3(0, 0.55, 0));
        orb.position.lerpVectors(start, end, u);
        orb.position.y += Math.sin(Math.PI * u) * (2.2 + dist * 0.12);
        orb.rotation.x = run.t * 9;
        if (u < 1) {
          ceremony.aimCamera(orb.position.clone().setY(to.y));
          return true;
        }
        if (!run.landed) {
          run.landed = true;
          audio.sfx.play("pop");
          board.highlight(space);
          board.react(space, "hop");
          const sc = projectToScreen(end);
          if (sc) ceremony.sparkle(sc.x, sc.y, 14, orbColor(def.places!));
          ui.toast(res.message, { durationMs: 2000 });
          ceremony.aimCamera(to);
          orb.visible = false;
        }
        return run.t < WIND + FLIGHT + 0.9;
      },
      done: () => {
        disposeOrbMesh(orb);
        S.orbThrow = null;
        ceremony.aimCamera(null);
        ch?.anim.idle();
        ch?.setFacing(0);
        pause(0.5, () => returnToPreRoll(pid));
      },
    };
  };

  const openTargetPicker = (pid: number, key: string): void => {
    const def = ITEM_DEFS[key];
    S.itemResolving = true;
    rollButton.setEnabled(false);
    const sheet = document.createElement("div");
    sheet.style.cssText = "display:flex;flex-direction:column;gap:8px;width:min(82vw,340px);";
    let settled = false;
    const close = (): void => {
      S.itemPopup?.destroy();
      S.itemPopup = null;
      S.itemAutoCommit = null;
    };
    const cancel = (): void => {
      if (settled) return;
      settled = true;
      close();
      S.itemResolving = false;
      if (decisions.usesRollButton(pid)) rollButton.setEnabled(true);
      rebuildItemBar(pid);
    };
    const commit = (target?: number, trade?: { give?: string; take?: string }): void => {
      if (settled) return;
      settled = true;
      close();
      S.itemResolving = false;
      publishLocal(pid, {
        kind: "item",
        playerId: pid,
        key,
        target,
        give: trade?.give,
        take: trade?.take,
      });
      finishBarUse(pid, key, useItem(pid, key, target, trade));
    };
    // Autoplay that flips on mid-picker chooses with rng and never waits.
    S.itemAutoCommit = () => {
      if (decisions.aim(pid) === "wait") return;
      commit();
    };
    const showPlayers = (): void => {
      sheet.replaceChildren();
      for (const id of itemTargets(pid, key)) {
        const rival = match.players[id];
        const btn = ui.button({
          label: `${rival?.name ?? "Rival"} · space ${(rival?.space ?? 0) + 1}`,
          kind: "primary",
          size: "sm",
          ariaLabel: `Choose ${rival?.name ?? "rival"}`,
          onClick: () => {
            if (key === "swap_card") showGive(id);
            else commit(id);
          },
        });
        btn.el.setAttribute("data-item-target", String(id));
        sheet.appendChild(btn.el);
      }
    };
    const showGive = (targetId: number): void => {
      sheet.replaceChildren();
      for (const give of swapGiveChoices(pid)) {
        const gdef = ITEM_DEFS[give];
        const btn = ui.button({
          label: `Give ${gdef?.icon ?? ""} ${gdef?.name ?? give}`,
          kind: "primary",
          size: "sm",
          ariaLabel: `Give ${gdef?.name ?? give}`,
          onClick: () => showTake(targetId, give),
        });
        btn.el.setAttribute("data-swap-give", give);
        sheet.appendChild(btn.el);
      }
    };
    const showTake = (targetId: number, give: string): void => {
      sheet.replaceChildren();
      for (const take of swapTakeChoices(targetId)) {
        const tdef = ITEM_DEFS[take];
        const btn = ui.button({
          label: `Take ${tdef?.icon ?? ""} ${tdef?.name ?? take}`,
          kind: "gold",
          size: "sm",
          ariaLabel: `Take ${tdef?.name ?? take}`,
          onClick: () => commit(targetId, { give, take }),
        });
        btn.el.setAttribute("data-swap-take", take);
        sheet.appendChild(btn.el);
      }
    };
    showPlayers();
    S.itemPopup = ui.popup({
      title: def?.name ?? "ITEM",
      body: def ? itemDesc(key) : "Choose a rival.",
      content: sheet,
      sound: null,
      closeOnEsc: false,
      buttons: [{ label: "CANCEL", kind: "ghost", onClick: cancel }],
    });
  };

  const useItemPressed = (pid: number, key: string): void => {
    if (S.phase !== "dice" || S.rolling || S.itemResolving || match.itemUsedThisTurn) return;
    if (ITEM_DEFS[key]?.places) {
      const aim = decisions.aim(pid);
      if (aim === "picker") {
        openOrbAim(pid, key);
        return;
      }
      if (aim === "wait") return;
      publishLocal(pid, { kind: "item", playerId: pid, key });
      finishBarUse(pid, key, useItem(pid, key));
      return;
    }
    if (TARGET_PICK.has(key)) {
      const aim = decisions.aim(pid);
      if (aim === "picker") {
        openTargetPicker(pid, key);
        return;
      }
      if (aim === "wait") return;
      publishLocal(pid, { kind: "item", playerId: pid, key });
      finishBarUse(pid, key, useItem(pid, key));
      return;
    }
    publishLocal(pid, { kind: "item", playerId: pid, key });
    finishBarUse(pid, key, useItem(pid, key));
  };

  /* ---------------- space effects ---------------- */

  /* ---------------- staged ceremonies (presentation only) ---------------- */
  /*
   * MP7-style "star moment": the board's biggest beat. Timeline (3.2s):
   *   0.0  Fanfare stinger fires, star space lights up, camera pushes to buyer.
   *   0.3  Space sparkles, STAR! banner slams in.
   *   0.6  Character cheer pose + confetti burst at the space.
   *   1.0  Second sparkle wave.
   *   1.5  Coin counter ticks, fanfare resolves.
   *   2.0  Star count HUD pops, confetti finale.
   *   3.0  Resume turn flow.
   *
   * Determinism: ceremony draws nothing from gameplay rng. Randomness for
   * sparkles uses a fixed-seed mulberry32 (same as resultsCeremony).
   */

  const presRng = (() => {
    let a = 0x5eed42 >>> 0;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();

  const STAR_CEREMONY_HOLD = 5.0;
  const STAR_CEREMONY_POP_AT = 5.75;
  const STAR_CEREMONY_DUR_REVEAL = 7.4;
  const STAR_CEREMONY_DUR_SIMPLE = 3.8;

  const celebrateStar = (pid: number, count: number, then: () => void, revealNewSpot = true): void => {
    S.starCeremony = true;
    S.starCeremonyT = 0;
    S.starCeremonyPid = pid;
    S.starCeremonyCount = count;
    S.starCeremonyThen = then;
    S.starCeremonyRevealNewSpot = revealNewSpot;
    S.starCeremonyStepped0 = false;
    S.starCeremonyStepped1 = false;
    S.starCeremonyStepped2 = false;
    S.starCeremonyStepped3 = false;
    S.starCeremonyStepped4 = false;
    S.starCeremonyStepped5 = false;
    S.starCeremonyStepped6 = false;
    S.starCeremonyPanStarted = false;
    S.starCeremonyPopDone = false;
    if (revealNewSpot) {
      board.setPrizeFlyHold(true);
    }
    stinger("star_fanfare", 5200);
    // Camera commits to the STAR SPACE first — the ceremony's anchor
    const spaceIdx = match.players[pid]?.space ?? 0;
    const starPos = board.spaceWorldPos(spaceIdx);
    const buyerPos = charPos(pid);
    const midPoint = starPos.clone().lerp(buyerPos, 0.5);
    ceremony.holdCamera(
      starPos.clone().setY(starPos.y + 10.2).add(new THREE.Vector3(0, 0, -11.5)),
      midPoint.clone().add(new THREE.Vector3(0, 1.4, 0)),
      40.5,
      "star-ceremony"
    );
    // Background reaction: gold vignette pulse swells under the fanfare.
    ceremony.vignettePulse(palette.sun, 0.45, 4.8);
    // The star physically travels from its space to the buying player's token.
    ceremony.starTravel(starPos, buyerPos, 1.6);
    (globalThis as any).__SSP_STAR_CEREMONY = { active: true, pid, t: 0 };
  };

  /** Star ceremony update driven from the main update() while starCeremony is set. */
  const updateStarCeremony = (dt: number): void => {
    S.starCeremonyT += dt;
    const t = S.starCeremonyT;
    const pid = S.starCeremonyPid;
    const spaceIdx = match.players[pid]?.space ?? 0;
    const pos = board.spaceWorldPos(spaceIdx);
    (globalThis as any).__SSP_STAR_CEREMONY = { active: true, pid, t: Math.round(t * 100) / 100 };

    // t=0.05: star materializes, lift-off SFX, space disk pulses (physical change)
    if (t >= 0.05 && !S.starCeremonyStepped0) {
      S.starCeremonyStepped0 = true;
      moment("star.get", { at: pos, seat: pid });
      board.highlight(spaceIdx);
    }
    // t=0.25: STAR! banner slams in (gold, large), cheer pose, confetti + sparkle at the space
    if (t >= 0.25 && !S.starCeremonyStepped1) {
      S.starCeremonyStepped1 = true;
      const sc = ceremony.projectToScreen(pos);
      if (sc) {
        ceremony.sparkle(sc.x, sc.y, 30 + Math.floor(presRng() * 10), palette.sun);
        ui.confettiBurst(sc.x, sc.y, { count: 80 + Math.floor(presRng() * 20), sound: null });
      }
      refreshHud();
      ui.clearFeedback();
      document.querySelectorAll(".ssp-fb-banner").forEach(function(el) {
        if ((el as HTMLElement).classList.contains("ssp-fb-banner--out"))
          (el as HTMLElement).remove();
      });
      const count = S.starCeremonyCount;
      const label = count === 1 ? "★ STAR! ★" : `★ ${count} STARS! ★`;
      ui.queue.banner(label, { durationMs: 2600, style: "gold", priority: "critical" });
      chars[pid]?.anim.cheer();
    }
    // t=0.6: crowd cheer, sparkle at the buyer as the star arcs past
    if (t >= 0.6 && !S.starCeremonyStepped2) {
      S.starCeremonyStepped2 = true;
      const sc = ceremony.projectToScreen(charPos(pid));
      if (sc) ceremony.sparkle(sc.x, sc.y - 20, 24 + Math.floor(presRng() * 8), palette.sun);
      audio.sfx.play("crowd.cheer", { volume: 0.6 });
    }
    // t=1.0: mid-travel sparkle wave back at the star space
    if (t >= 1.0 && !S.starCeremonyStepped3) {
      S.starCeremonyStepped3 = true;
      const sc = ceremony.projectToScreen(pos);
      if (sc) ceremony.sparkle(sc.x, sc.y, 20 + Math.floor(presRng() * 6), palette.candy);
    }
    // t=1.6: star ARRIVES at the buyer — big burst, camera punch to buyer
    if (t >= 1.6 && !S.starCeremonyStepped4) {
      S.starCeremonyStepped4 = true;
      const buyerSc = ceremony.projectToScreen(charPos(pid));
      if (buyerSc) {
        ceremony.sparkle(buyerSc.x, buyerSc.y, 50 + Math.floor(presRng() * 10), palette.sun);
        ui.confettiBurst(buyerSc.x, buyerSc.y, { count: 100 + Math.floor(presRng() * 20), sound: null });
      }
      audio.sfx.play("star.get", { volume: 1.0 });
      ceremony.focusCamera(charPos(pid), 0.3);
    }
    // t=2.4: second confetti wave at the buyer during the 5-second celebration hold
    if (t >= 2.4 && !S.starCeremonyStepped5) {
      S.starCeremonyStepped5 = true;
      const buyerSc = ceremony.projectToScreen(charPos(pid));
      if (buyerSc) {
        ceremony.sparkle(buyerSc.x, buyerSc.y - 20, 30 + Math.floor(presRng() * 8), palette.sun);
        ui.confettiBurst(buyerSc.x, buyerSc.y, { count: 60 + Math.floor(presRng() * 10), sound: null });
      }
    }
    // t=3.8: third sparkle wave at the buyer while cheering through the 5s hold
    if (t >= 3.8 && !S.starCeremonyStepped6) {
      S.starCeremonyStepped6 = true;
      const buyerSc = ceremony.projectToScreen(charPos(pid));
      if (buyerSc) ceremony.sparkle(buyerSc.x, buyerSc.y, 25 + Math.floor(presRng() * 6), palette.sun);
      if (!S.starCeremonyRevealNewSpot) chars[pid]?.anim.idle();
    }

    // Phase B (t >= 5.0s): Smoothly pan camera to the NEW star spot (`match.starBalloonPos`)
    // and pop out the Grand Prize Balloon!
    if (S.starCeremonyRevealNewSpot) {
      if (t >= STAR_CEREMONY_HOLD && !S.starCeremonyPanStarted) {
        S.starCeremonyPanStarted = true;
        chars[pid]?.anim.idle();
        const newIdx = match.starBalloonPos;
        const newPos = board.spaceWorldPos(newIdx);
        const look = newPos.clone().add(new THREE.Vector3(0, 2.0, 0));
        ceremony.holdCamera(look.clone().add(new THREE.Vector3(0, 10.6, -12.6)), look, 39.5, "star-reveal");
        audio.sfx.play("whoosh", { volume: 0.7 });
      }
      if (t >= STAR_CEREMONY_POP_AT && !S.starCeremonyPopDone) {
        S.starCeremonyPopDone = true;
        const newIdx = match.starBalloonPos;
        const newPos = board.spaceWorldPos(newIdx);
        board.popPrizeBalloon(newIdx);
        board.highlight(newIdx);
        audio.sfx.play("happening.magic");
        audio.sfx.play("pop", { rate: 1.25 });
        const sc = ceremony.projectToScreen(newPos);
        if (sc) {
          ceremony.sparkle(sc.x, sc.y, 34, palette.sun);
          ui.confettiBurst(sc.x, sc.y, { count: 55, sound: null });
        }
        hud.showBanner("★ NEW STAR SPOT! ★", { durationMs: 1600, priority: "high" });
        const spotName = activeBoard().spaces[newIdx]?.name;
        if (spotName) ui.toast(`The Star moved to ${spotName}!`, { durationMs: 2200 });
      }
    }

    const totalDur = S.starCeremonyRevealNewSpot ? STAR_CEREMONY_DUR_REVEAL : STAR_CEREMONY_DUR_SIMPLE;
    if (t >= totalDur) {
      S.starCeremony = false;
      board.setPrizeFlyHold(false);
      ceremony.releaseCamera();
      const next = S.starCeremonyThen;
      S.starCeremonyThen = null;
      (globalThis as any).__SSP_STAR_CEREMONY = { active: false, pid: 0, t: 0 };
      if (next) next();
    }
  };

  /**
   * The player just reached the Grand Prize Balloon (pass or land).
   * A free-star magnet takes one star and moves the balloon. Otherwise the
   * human picks a bundle of 1–5; CPUs and autoplay buy every star they can
   * pay for, up to 5, so a smoke run never waits on the popup.
   * `then` continues the move or the rest of the landing effect.
   */
  const offerPrizeBalloon = (pid: number, then: () => void): void => {
    const player = match.players[pid];
    if (!player) {
      then();
      return;
    }
    if (consumeFreeStar(pid)) {
      player.stars += 1;
      bus.emit("star:buy", {
        player: pid,
        star: player.stars,
        total: player.coins,
        bought: 1,
        spent: 0,
      });
      movePrizeBalloon(pid);
      celebrateStar(pid, 1, then);
      return;
    }
    const affordable = sensibleStarCount(pid);
    if (affordable <= 0) {
      if (decisions.usesRollButton(pid)) {
        ui.toast(`A star costs ${settings.starCost} coins!`, { durationMs: 1600 });
      }
      then();
      return;
    }
    const commit = (requested: number): void => {
      const res = tryBuyStars(pid, requested);
      if (res.bought <= 0) {
        ui.toast("Not enough coins!", { durationMs: 1400 });
        then();
        return;
      }
      celebrateStar(pid, res.bought, () => {
        if (res.discarded > 0) {
          const word = res.discarded === 1 ? "star" : "stars";
          ui.toast(`${res.discarded} unpaid ${word} popped away!`, { durationMs: 1600 });
        }
        then();
      });
    };
    const gate = netGate(pid);
    if (gate === "assist") {
      publishChoice({ kind: "star", playerId: pid, auto: true, count: 0 });
      commit(sensibleStarCount(pid));
      return;
    }
    if (gate === "remote") {
      S.netStar = {
        pid,
        commit,
        pass: () => {
          ui.toast("Maybe next time!", { durationMs: 1200 });
          then();
        },
      };
      pumpNet();
      return;
    }
    const bundle = decisions.starBundle(pid);
    if (!isPending(bundle)) {
      commit(bundle.count);
      return;
    }
    const row = document.createElement("div");
    row.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;justify-content:center;";
    let settled = false;
    const close = (): void => {
      S.starAutoCommit = null;
      S.starPopup?.destroy();
      S.starPopup = null;
    };
    const choose = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      close();
      fn();
    };
    S.starAutoCommit = () => choose(() => {
      const again = decisions.starBundle(pid);
      commit(isPending(again) ? sensibleStarCount(pid) : again.count);
    });
    for (let n = 1; n <= settings.starBundleMax; n++) {
      const count = n;
      const btn = ui.button({
        label: `★${count}`,
        kind: "gold",
        size: "sm",
        ariaLabel: `Buy ${count} star${count === 1 ? "" : "s"} for ${count * settings.starCost} coins`,
        onClick: () => choose(() => {
          publishLocal(pid, { kind: "star", playerId: pid, count });
          commit(count);
        }),
      });
      row.appendChild(btn.el);
    }
    const pass = ui.button({
      label: "PASS",
      kind: "ghost",
      size: "sm",
      onClick: () => choose(() => {
        publishLocal(pid, { kind: "star", playerId: pid, count: 0, pass: true });
        ui.toast("Maybe next time!", { durationMs: 1200 });
        if (affordable >= 1) showReminder("skipped_star", pid);
        then();
      }),
    });
    row.appendChild(pass.el);
    bus.emit("tip:moment", { id: "star-offer", player: pid });
    S.starPopup = ui.popup({
      title: "GRAND PRIZE BALLOON",
      body: `${player.name}, stars are ${settings.starCost} coins each, up to ${settings.starBundleMax}. You have ${player.coins} coins. If you can't pay for the whole bundle, you get what you can afford and the rest pops away.`,
      content: row,
      sound: null,
      closeOnEsc: false,
    });
  };

  const toastShop = (decision: ShopDecision): void => {
    const def = ITEM_DEFS[decision.key];
    const label = def?.name ?? decision.key;
    ui.toast(`Bought ${label}!`, { durationMs: 1500 });
  };

  /**
   * Offer the gumball shop, then continue (finish the landing, or keep hopping).
   * The human gets the stall and chooses. CPUs, and the human while
   * `__SSP__.autoplay(true)` is on, buy one affordable item or leave — no modal,
   * so a pass never waits on a click. If autoplay flips on mid-visit, the stall
   * closes and that same decision runs when they bought nothing yet.
   */
  const offerShop = (pid: number, then: () => void): void => {
    const done = (): void => {
      if (S.disposed) return;
      refreshHud();
      then();
    };
    // The player already stands on the shop (land and pass), so this picks its stock.
    const space = match.players[pid].space;
    const gate = netGate(pid);
    if (gate === "assist") {
      publishChoice({ kind: "shop", playerId: pid, auto: true });
      const decision = decideShopPurchase(pid, space);
      if (decision) toastShop(decision);
      else ui.toast("Just looking!", { durationMs: 900 });
      done();
      return;
    }
    if (gate === "remote") {
      S.netShop = { pid, space, done };
      pumpNet();
      return;
    }
    const trapsBefore = match.traps.length;
    const autoShop = decisions.shop(pid);
    if (!isPending(autoShop)) {
      if (autoShop.decision) toastShop(autoShop.decision);
      else ui.toast("Just looking!", { durationMs: 900 });
      done();
      return;
    }
    S.shopOpen = true;
    S.shopDecideOnClose = false;
    rollButton.setEnabled(false);
    S.shopAutoCommit = () => {
      S.shopDecideOnClose = true;
      const btn = document.querySelector<HTMLElement>("[data-shop-close]");
      if (btn) {
        btn.click();
        return;
      }
      S.shopOpen = false;
      S.shopAutoCommit = null;
      const choice = decisions.shop(pid);
      if (!isPending(choice) && choice.decision) toastShop(choice.decision);
      else if (!isPending(choice)) ui.toast("Just looking!", { durationMs: 900 });
      audio.music.play("board", { intensity: boardIntensity() });
      done();
    };
    // The stall has its own cheerful music-box jingle while the human is choosing.
    audio.music.play("shop", { intensity: 0.35 });
    bus.emit("tip:moment", { id: "land-shop", player: pid });
    openShop(pid, { shopSpace: space })
      .then((res) => {
        if (S.disposed) return;
        S.shopOpen = false;
        S.shopAutoCommit = null;
        audio.music.play("board", { intensity: boardIntensity() });
        if (gate === "human") {
          const traps = match.traps.slice(trapsBefore).map((t) => ({ space: t.space, kind: t.kind }));
          publishChoice({ kind: "shop", playerId: pid, bought: res.bought, traps });
        }
        const force = S.shopDecideOnClose;
        S.shopDecideOnClose = false;
        if (force && res.bought.length === 0) {
          const choice = decisions.shop(pid);
          if (!isPending(choice) && choice.decision) toastShop(choice.decision);
          else ui.toast("Just looking!", { durationMs: 900 });
        } else {
          for (const key of res.bought) {
            const def = ITEM_DEFS[key];
            ui.toast(`Bought ${def?.name ?? key}!`, { durationMs: 1600 });
          }
        }
        done();
      })
      .catch(() => {
        if (S.disposed) return;
        S.shopOpen = false;
        S.shopAutoCommit = null;
        S.shopDecideOnClose = false;
        audio.music.play("board", { intensity: boardIntensity() });
        done();
      });
  };

  const happeningSpace = (pid: number, kind: "green" | "grumpus"): void => {
    const player = match.players[pid];
    if (!player) {
      finishTurn();
      return;
    }
    const myOld = player.space;
    const outcome =
      kind === "green" ? resolveGreen(pid, player.space) : resolveGrumpus(pid, player.space);

    stinger(kind === "green" ? "happening" : "grumpus", 2800);
    if (kind === "grumpus") {
      // Grumpus gag: dramatic beat. Screen wobble, camera push toward the
      // victim, a bigger lava flash, grumpus laugh SFX, and a telegraph
      // sparkle at the swapped leader's position so the swap/gag reads clearly.
      ceremony.shakeScreen(5, 0.5);
      ceremony.focusCamera(charPos(pid), 0.2);
      ceremony.flashOverlay("rgba(255,90,60,0.45)");
      chars[pid]?.anim.sad();
      audio.sfx.play("grumpus.laugh", { volume: 0.8 });
      // Telegraph: if a swap/shove is coming, sparkle the destination.
      if (outcome.moveTo !== undefined || outcome.moveBy !== undefined || outcome.moveOtherTo !== undefined) {
        const dest = outcome.moveTo !== undefined
          ? outcome.moveTo
          : outcome.moveBy !== undefined
            ? ahead(activeBoard(), player.space, outcome.moveBy)
            : myOld;
        const destPos = board.spaceWorldPos(dest);
        const sc = ceremony.projectToScreen(destPos);
        if (sc) ceremony.sparkle(sc.x, sc.y, 14, palette.lava);
      }
    }
    // ---- Green happening staged beat (MP7 theatricality) ----
    // The board reacts, characters react, something physically changes,
    // then it resolves. Presentation randomness goes through presRng only.
    if (kind === "green") {
      // Character reaction based on the outcome's emotional valence.
      if (outcome.coinsDelta > 0) {
        chars[pid]?.anim.cheer();
        audio.sfx.play("crowd.ooh", { volume: 0.4 });
      } else if (outcome.coinsDelta < 0) {
        chars[pid]?.anim.sad();
      } else {
        chars[pid]?.anim.idle();
      }
      // Physical board change: pulse the space + sparkle at the character.
      const sc = ceremony.projectToScreen(charPos(pid));
      if (sc) {
        board.highlight(player.space);
        ceremony.sparkle(sc.x, sc.y, 12 + Math.floor(presRng() * 6), palette.bubble);
      }
      // Background reaction: bubble vignette nudge.
      ceremony.vignettePulse(palette.bubble, 0.3, 1.2);
    }
    hud.showBanner(outcome.banner, { durationMs: 1900 });
    if (outcome.message && outcome.message !== outcome.banner) {
      ui.toast(outcome.message, { durationMs: 2600 });
    }
    refreshHud();

    // Swap events moved ANOTHER player in match state — snap their mesh.
    if (outcome.moveOtherTo !== undefined) {
      for (const p of match.players) {
        if (p.id !== pid && p.space === myOld) {
          placeCharAt(p.id, p.space);
          chars[p.id]?.anim.squash();
        }
      }
      S.moveFromOverride = myOld; // I hop from my OLD spot to the swapped-in one
    }

    if (outcome.moveTo !== undefined) {
      startMoving([outcome.moveTo], "done");
    } else if (outcome.moveBy !== undefined) {
      startMoving([ahead(activeBoard(), player.space, outcome.moveBy)], "done");
    } else if (kind === "green") {
      // Green happening with no movement: brief reaction beat, then resolve.
      pause(0.45, () => {
        chars[pid]?.anim.idle();
        finishTurn();
      });
    } else {
      finishTurn();
    }
  };

  /* ---------------- minigame round ---------------- */

  /**
   * Round rollover: next turn, then fresh gumball stock (fixed rng draws, every
   * peer), then the board's gate flips. No rng: every peer flips together.
   */
  const advanceRound = (): void => {
    match.turn += 1;
    restockShops(match);
    const def = activeBoard();
    match.mallDoubleActive = computeMallDoubleActive(def, match.turn, match.mallDoubleMode, () => rng.next());
    if (def.gate && match.turn <= match.totalTurns) {
      match.gateOpen = !match.gateOpen;
      bus.emit("board:gate", { open: match.gateOpen, turn: match.turn });
    }
  };

  const minigameRound = (): void => {
    growTrees();
    ageCircuses();
    if (S.circusToll) {
      S.circusToll.turnsLeft -= 1;
      if (S.circusToll.turnsLeft <= 0) S.circusToll = null;
    }
    const popped = match.minigameTriggeredThisRound;
    match.minigameTriggeredThisRound = false;
    if (!popped) {
      ui.toast("No balloon popped — the midway stays quiet.", { durationMs: 1500 });
      advanceRound();
      if (match.turn > match.totalTurns) {
        results();
      } else {
        pause(0.7, beginTurn);
      }
      return;
    }
    S.phase = "minigame-round";
    match.phase = "minigame";
    rollButton.setVisible(false);
    refreshHud();
    // Roulette uses the packs players actually own. Disabled packs never deal
    // (the registry reads the host's saved rotation).
    const playerPacks: Record<number, string> = {};
    for (const p of match.players) {
      if (p.pack) playerPacks[p.id] = p.pack;
    }
    const luckyPlayers = takeLuckyPlayers();
    const mg = tryPickMinigame(playerPacks, luckyPlayers);
    if (!mg) {
      // No minigames registered yet — toast and carry on.
      ui.toast("Minigames arrive in Wave 3!", { durationMs: 2200 });
      advanceRound();
      if (match.turn > match.totalTurns) {
        results();
      } else {
        pause(0.9, beginTurn);
      }
      return;
    }
    // A minigame is available.
    // Show the pre-screen overlay *while the board is still the active screen*
    // so the slow graceful camera pan (phase "minigame") continues underneath
    // the "MINI GAME TIME!" card exactly as requested. Only after the user
    // clicks START do we switch screens and let the players "jump in".
    advanceRound();
    match.lastMinigameId = mg.id;
    match.lastMinigamePack = mg.pack ?? "midway";
    if (onlineMatch()) {
      checkpoint("minigame");
      if (isHost()) {
        resumeFromMinigame = true;
        setPendingMinigame(mg);
        skipNextMinigamePreScreen();
        setCpuPlayout(true);
        screens.goto("minigame");
      } else {
        ui.toast("CPUs are playing this one. The host's ranking counts.", { durationMs: 2600 });
        onOfficialMinigame((result) => {
          match.minigameDice = result.minigameDice
            ? { turn: result.minigameDice.turn, ids: [...result.minigameDice.ids] }
            : null;
          awardMinigameResult(result.ranking, result.coinWinners);
          if (match.turn > match.totalTurns) results();
          else beginTurn();
        });
      }
      return;
    }
    resumeFromMinigame = true;
    setPendingMinigame(mg);

    const coins = minigameCoinAward(mg.pack);
    const desc = (mg as { description?: string }).description || getMinigameDescription(mg.id, mg.name);
    const me = match.players.findIndex((p) => p.controller === "local");
    if (me >= 0) bus.emit("tip:moment", { id: "minigame", player: me });
    // A game with a new control teaches it once, the first time it comes up.
    if (me >= 0 && mg.pad) bus.emit("tip:moment", { id: `pad-${mg.pad}`, player: me });
    showMinigamePreview(mg.name, desc, mg.rules, coins).then((started) => {
      if (!started) {
        // User cancelled (click outside / Escape) — clear flags and resume turns.
        resumeFromMinigame = false;
        setPendingMinigame(null);
        pause(0.2, beginTurn);
        return;
      }
      // User clicked START while the board was panning.
      // Mark so minigame.enter() skips the preview card (already understood)
      // and goes straight to buildArenaAndStart().
      skipNextMinigamePreScreen();
      screens.goto("minigame");
    });
  };

  /* ---------------- results ---------------- */

  const results = (): void => {
    checkpoint("end");
    S.phase = "results";
    match.phase = "results";
    rollButton.setVisible(false);
    refreshHud();

    // Decide once. The finale ceremony presents this record; nothing after
    // this point draws the gameplay rng or changes who won.
    const final = decideFinalResults();
    const order = final.ranking.map((r) => r.playerId);
    const steps: Array<() => void> = [];
    steps.push(() => {
      // Build-up on the board: the whistle blows and everyone jumps, then
      // the board hands over to the finale stage.
      // Leftover turn banners would queue ahead of this one; the match is over.
      ui.clearFeedback();
      audio.music.stop(0.6);
      audio.sfx.play("whistle");
      audio.sfx.play("crowd.cheer");
      hud.showBanner("THAT'S THE GAME!", { durationMs: 1900 });
      for (const ch of chars) ch?.anim.jump();
    });
    steps.push(() => {}); // hold on the banner
    steps.push(() => {
      bus.emit("results:show", { ranking: order });
      bus.emit("match:end", { ranking: order });
      S.phase = "ended";
      match.phase = "ended";
    });
    S.resultSteps = steps;
    S.resultTimer = 0.55;
  };

  /* ---------------- per-frame ---------------- */

  const update = (dt: number): void => {
    if (S.disposed) return;

    // Autoplay turned on while the human was choosing a bundle: buy the
    // sensible amount so a smoke run cannot sit on the popup.
    if (isAutoplay() && S.starPopup && S.starAutoCommit) {
      const fn = S.starAutoCommit;
      S.starAutoCommit = null;
      fn();
      return;
    }
    // Same for the stall: close it and let the automatic visit decide.
    if (isAutoplay() && S.shopOpen && S.shopAutoCommit) {
      const fn = S.shopAutoCommit;
      S.shopAutoCommit = null;
      fn();
      return;
    }
    if (isAutoplay() && S.poisonAutoCommit) {
      const fn = S.poisonAutoCommit;
      S.poisonAutoCommit = null;
      fn();
      return;
    }
    if (isAutoplay() && S.itemAutoCommit) {
      const fn = S.itemAutoCommit;
      S.itemAutoCommit = null;
      fn();
      return;
    }
    if (isAutoplay() && S.vendorAutoCommit) {
      const fn = S.vendorAutoCommit;
      S.vendorAutoCommit = null;
      fn();
      return;
    }

    // Star ceremony runs INSTEAD of the pause chain — it's a staged presentation
    // beat. It draws no gameplay rng, so the seeded simulation stays identical.
    if (S.starCeremony) {
      updateStarCeremony(dt);
      return;
    }

    if (S.orbAim) S.orbAim.update(dt);
    if (S.orbThrow) {
      if (!S.orbThrow.update(dt)) S.orbThrow.done();
      return;
    }

    // A Hidden Block is a staged beat too; remote hit counts arrive via pumpNet.
    if (S.blockRun) {
      updateBlock(dt);
      pumpNet();
      return;
    }

    if (S.pauseT > 0) {
      S.pauseT -= dt;
      if (S.pauseT <= 0) {
        const fn = S.pauseFn;
        S.pauseFn = null;
        if (fn) fn();
      }
      return;
    }

    switch (S.phase) {
      case "dice": {
        if (S.cpuTimer > 0) {
          S.cpuTimer -= dt;
          if (S.cpuTimer <= 0) rollPressed();
        } else if (S.betweenRolls > 0) {
          S.betweenRolls -= dt;
          if (S.betweenRolls <= 0) rollPressed();
        } else if (S.rolling) {
          S.diceT -= dt;
          if (S.diceT <= 0) diceLand();
        } else if (
          !S.shopOpen &&
          !S.itemResolving &&
          !S.starPopup &&
          !S.poisonPopup &&
          decisions.usesRollButton(match.currentPlayer)
        ) {
          S.rollIdleT += dt;
          if (S.rollIdleT >= 9.0) {
            S.rollIdleT = 0;
            showReminder("roll_idle", match.currentPlayer);
          }
        }
        break;
      }
      case "moving": {
        if (S.forkPopupOpen && decisions.choosesLocally(match.currentPlayer)) {
          S.forkIdleT += dt;
          if (S.forkIdleT >= 8.0) {
            S.forkIdleT = 0;
            showReminder("fork_idle", match.currentPlayer);
          }
        }
        if (!S.hopActive) break;
        const pid = match.currentPlayer;
        const ch = chars[pid];
        if (!ch) break;
        S.hopT += dt;
        const tr = S.hopTransition;
        const hopDur = tr?.kind === "elevator" ? 1.45 : tr?.kind === "escalator" ? 1.15 : settings.hopDuration;
        const p = Math.min(1, S.hopT / hopDur);
        const a = board.spaceWorldPos(S.hopFrom);
        const b = board.spaceWorldPos(S.hopTo);
        const off = PLAYER_OFFSETS[pid] ?? [0, 0];

        if (tr?.kind === "elevator" && S.hopElevatorId) {
          // Elevator cab ride: walk into shaft (0..0.22), lift vertically inside glass cab (0.22..0.78), step out (0.78..1.0).
          const elev = MALL_ELEVATORS.find((ev) => ev.id === S.hopElevatorId);
          if (elev) {
            if (p < 0.22) {
              const u = ease.outCubic(p / 0.22);
              ch.group.position.set(
                a.x + (elev.x - a.x) * u,
                a.y,
                a.z + (elev.z - a.z) * u,
              );
              board.setMallElevatorProgress(elev.id, S.hopElevatorUp ? 0 : 1);
            } else if (p < 0.78) {
              const u = ease.inOutQuad((p - 0.22) / 0.56);
              const t01 = S.hopElevatorUp ? u : 1 - u;
              board.setMallElevatorProgress(elev.id, t01);
              ch.group.position.set(elev.x, a.y + (b.y - a.y) * u, elev.z);
            } else {
              const u = ease.outCubic((p - 0.78) / 0.22);
              board.setMallElevatorProgress(elev.id, S.hopElevatorUp ? 1 : 0);
              ch.group.position.set(
                elev.x + (b.x + off[0] - elev.x) * u,
                b.y,
                elev.z + (b.z + off[1] - elev.z) * u,
              );
            }
          }
        } else if (tr?.kind === "escalator") {
          // Escalator ride: steady smooth conveyor glide up/down the incline!
          ch.group.position.set(
            a.x + (b.x - a.x) * p + off[0],
            a.y + (b.y - a.y) * p,
            a.z + (b.z - a.z) * p + off[1],
          );
        } else {
          // Floaters (Jack, Wisp) and Pip's cartwheel keep a steady speed so the
          // spaces chain into one smooth motion; hoppers surge and settle on each space.
          const e = travelsSmoothly(ch.kind.key) ? p : ease.outCubic(p);
          const toy = getActiveToybox();
          const lowGravArc = toy.isToyboxMatch && toy.lowGravityHops ? Math.sin(p * Math.PI) * 1.45 : 0;
          ch.group.position.set(
            a.x + (b.x - a.x) * e + off[0],
            a.y + (b.y - a.y) * e + lowGravArc,
            a.z + (b.z - a.z) * e + off[1]
          );
        }
        if (p >= 1) {
          S.hopActive = false;
          if (S.hopElevatorId) {
            board.setMallElevatorProgress(S.hopElevatorId, -1);
            S.hopElevatorId = null;
          }
          S.hopTransition = null;
          match.players[pid].space = S.hopTo;
          if (S.moveIdx >= S.moveQueue.length) {
            // final tile
            endChaseLift();
            ch.anim.squash();
            audio.sfx.play("land");
            const landType = effectiveSpaceType(activeBoard(), S.hopTo, match.fixedBalloonsSwapped);
            bus.emit("player:land", {
              player: pid,
              space: S.hopTo,
              type: landType,
            });
            board.clearHighlights();
            board.setHighlight(S.hopTo, true);
            refreshHud();
            // Ending the move on someone else's space: everyone there gets the hug.
            // Coins land before the space effect, so they can fund a star or a shop.
            playCarnivalSqueeze(pid);
            // Final turns: landing on the wandering balloon triggers an INSTANT minigame!
            if (match.fixedBalloonsSwapped && S.hopTo === match.wanderingBalloonPos && S.afterMove === "effect") {
              const order = match.turnOrder.length === match.players.length ? match.turnOrder : [0, 1, 2, 3];
              launchInstantMinigame(
                {
                  turnIdx: Math.max(0, order.indexOf(pid)),
                  moverId: pid,
                  remainingSteps: 0,
                  phase: "between",
                },
                "🎈 WANDERING BALLOON! INSTANT MINIGAME!",
              );
              break;
            }
            if (S.afterMove === "effect") enterSpaceEffect(pid);
            else if (S.afterMove === "preroll") {
              // Teleport item: no space effect here (the roll's landing has it).
              // The Grand Prize is offered as on a pass, then the seat still rolls.
              const back = (): void => returnToPreRoll(pid);
              if (S.hopTo === match.starBalloonPos) offerPrizeBalloon(pid, back);
              else back();
            } else finishTurn();
          } else {
            // Pass fires stamps, minigame balloons, the Grand Prize Balloon, and shops.
            // In final turns, passing the wandering balloon triggers an INSTANT minigame!
            if (match.fixedBalloonsSwapped && S.hopTo === match.wanderingBalloonPos) {
              const hopsLeft = S.moveQueue.length - S.moveIdx;
              const order = match.turnOrder.length === match.players.length ? match.turnOrder : [0, 1, 2, 3];
              launchInstantMinigame(
                {
                  turnIdx: Math.max(0, order.indexOf(pid)),
                  moverId: pid,
                  remainingSteps: hopsLeft,
                  phase: "moving",
                },
                "🎈 WANDERING BALLOON! INSTANT MINIGAME!",
              );
              break;
            }
            const resumeMove = (): void => {
              const branch = forkAt(S.hopTo);
              const hopsLeft = S.moveQueue.length - S.moveIdx;
              if (branch !== undefined && hopsLeft > 0) offerJunction(pid, hopsLeft, S.afterMove);
              else startHop(pid);
            };
            arriveCarnival(pid, S.hopTo, false);
            const afterPrize = (): void => {
              if (effectiveSpaceType(activeBoard(), S.hopTo, match.fixedBalloonsSwapped) === "shop") {
                offerShop(pid, resumeMove);
              } else {
                resumeMove();
              }
            };
            if (S.hopTo === match.starBalloonPos) offerPrizeBalloon(pid, afterPrize);
            else afterPrize();
          }
        }
        break;
      }
      case "results": {
        if (S.resultSteps.length > 0) {
          S.resultTimer -= dt;
          if (S.resultTimer <= 0) {
            const fn = S.resultSteps.shift();
            S.resultTimer = 1.0;
            if (fn) fn();
          }
        }
        break;
      }
      default:
        break;
    }
    pumpNet();
  };

  /* ---------------- lifecycle ---------------- */

  const start = (): void => {
    S.disposed = false;
    audio.music.play("board", { intensity: 0.6 });
    rollButton.setVisible(false);
    dice.hide();
    syncCharPositions();
    refreshHud();
    if (match.players.length === 0) {
      S.phase = "ended";
      return;
    }
    if (resumeFromMinigame) {
      // Back from a minigame round: check if it was a final-turns instant minigame first!
      resumeFromMinigame = false;
      if (match.instantMinigameResume) {
        resumeInstantAfterMinigame();
        return;
      }
      if (match.turn > match.totalTurns) results();
      else beginTurn();
      return;
    }
    if (!match.startCoinsDealt) {
      dealStartCoins();
      return;
    }
    beginTurn();
  };

  /**
   * MP-style starting purse: once the turn order is set, everyone gets
   * settings.startCoins, then the first turn begins. Runs on every peer at the
   * same point (first start()), no rng.
   */
  const dealStartCoins = (): void => {
    match.startCoinsDealt = true;
    markMatchStarted({
      board: match.boardId,
      mode: onlineMatch() ? "friends" : "solo",
      players: match.players.length,
    });
    const amount = activeStartCoins();
    for (const p of match.players) {
      p.coins += amount;
      bus.emit("coins:change", { player: p.id, delta: amount, total: p.coins });
    }
    audio.sfx.play("coin.gain");
    hud.showBanner(`EVERYONE GETS ${amount} COINS!`, { durationMs: 1500 });
    for (const ch of chars) ch?.anim.cheer();
    refreshHud();
    pause(1.7, () => {
      for (const ch of chars) ch?.anim.idle();
      revealStar(beginTurn);
    });
  };

  /**
   * MP-style "the Star is over here!": once the purses are dealt, the camera
   * swings to the Grand Prize Balloon, holds while the banner plays, then
   * hands back for turn 1. Presentation only (fixed sim pause, no rng).
   */
  const revealStar = (then: () => void): void => {
    const idx = match.starBalloonPos;
    const pos = board.spaceWorldPos(idx);
    const look = pos.clone().add(new THREE.Vector3(0, 2.0, 0));
    ceremony.holdCamera(look.clone().add(new THREE.Vector3(0, 10.6, -12.6)), look, 39.5, "star-reveal");
    board.highlight(idx);
    audio.sfx.play("happening.magic");
    // High priority: it shows while the camera is on the star, not after
    // the coins banner has played out.
    hud.showBanner("THE STAR IS HERE!", { durationMs: 2200, priority: "high" });
    const name = activeBoard().spaces[idx]?.name;
    if (name) ui.toast(`The Grand Prize Balloon starts at ${name}. Go get it!`, { durationMs: 2800 });
    // ~1 s to glide across the board, then a good look before turn 1.
    pause(3.2, () => {
      ceremony.releaseCamera();
      then();
    });
  };

  const dispose = (): void => {
    S.disposed = true;
    endChaseLift();
    // A ceremony cut short (quit mid-purchase) must not leave the debug flag or camera hold on.
    if (S.starCeremony) {
      board.setPrizeFlyHold(false);
      ceremony.releaseCamera();
    }
    S.starCeremony = false;
    (globalThis as any).__SSP_STAR_CEREMONY = { active: false, pid: 0, t: 0 };
    if (stingerTO !== null) {
      window.clearTimeout(stingerTO);
      stingerTO = null;
    }
    if (S.hopElevatorId) {
      board.setMallElevatorProgress(S.hopElevatorId, -1);
      S.hopElevatorId = null;
    }
    S.starPopup?.destroy();
    S.starPopup = null;
    S.starAutoCommit = null;
    S.vendorPopup?.destroy();
    S.vendorPopup = null;
    S.vendorAutoCommit = null;
    S.shopAutoCommit = null;
    S.shopDecideOnClose = false;
    S.itemPopup?.destroy();
    S.itemPopup = null;
    S.itemAutoCommit = null;
    S.poisonPopup?.destroy();
    S.poisonPopup = null;
    S.poisonAutoCommit = null;
    if (S.blockRun) endBlock(S.blockRun);
    S.orbAim?.cancel();
    S.orbAim = null;
    S.orbThrow = null;
    S.netBlock = null;
    liveLoop = null;
  };

  const _walkAhead = new THREE.Vector3();
  const _walkSeg = new THREE.Vector3();

  const loop: TurnLoop = {
    start,
    update,
    rollPressed,
    isWaitingForRoll: (): boolean =>
      S.phase === "dice" &&
      !S.rolling &&
      S.betweenRolls <= 0 &&
      !S.shopOpen &&
      !S.starPopup &&
      !S.starCeremony &&
      !S.blockRun &&
      !S.itemResolving &&
      !S.itemPopup &&
      !S.poisonPopup,
    get phase(): LoopPhase {
      return S.phase;
    },
    get starCeremonyActive(): boolean {
      return S.starCeremony && !S.disposed;
    },
    get walkAhead() {
      if (S.phase !== "moving" || !S.hopActive) return NO_SPACES;
      const after = S.moveQueue[S.moveIdx];
      return after === undefined ? [S.hopTo] : [S.hopTo, after];
    },
    get moveCountdown() {
      if (S.phase !== "moving" || !countedWalk || S.shopOpen || S.starCeremony || S.starPopup) return null;
      const left = S.moveQueue.length - S.moveIdx + (S.hopActive ? 1 : 0);
      return left > 0 ? { pid: match.currentPlayer, left } : null;
    },
    get isWalking(): boolean {
      return (
        S.phase === "moving" &&
        !S.shopOpen &&
        !S.starCeremony &&
        !S.starPopup &&
        !S.forkPopupOpen &&
        (S.hopActive || S.moveIdx < S.moveQueue.length)
      );
    },
    get walkLookAhead(): THREE.Vector3 | null {
      if (!loop.isWalking) return null;
      const fromPos = board.spaceWorldPos(S.hopActive ? S.hopFrom : (match.players[match.currentPlayer]?.space ?? 0));
      const toIdx = S.hopActive ? S.hopTo : S.moveQueue[S.moveIdx];
      if (toIdx === undefined) return null;
      const toPos = board.spaceWorldPos(toIdx);
      _walkAhead.subVectors(toPos, fromPos).setY(0);
      const nextIdx = S.moveQueue[S.moveIdx];
      if (S.hopActive && nextIdx !== undefined && nextIdx !== toIdx) {
        const nextPos = board.spaceWorldPos(nextIdx);
        _walkSeg.subVectors(nextPos, toPos).setY(0);
        if (_walkSeg.lengthSq() > 1e-4) {
          _walkSeg.normalize();
          if (_walkAhead.lengthSq() > 1e-4) _walkAhead.normalize();
          _walkAhead.multiplyScalar(0.55).addScaledVector(_walkSeg, 0.45);
        }
      }
      if (_walkAhead.lengthSq() < 1e-4) return null;
      return _walkAhead.normalize().multiplyScalar(2.6);
    },
    get activeGroundY(): number {
      const pid = match.currentPlayer;
      if (S.hopActive) {
        const tr = S.hopTransition;
        const hopDur = tr?.kind === "elevator" ? 1.45 : tr?.kind === "escalator" ? 1.15 : settings.hopDuration;
        const p = Math.min(1, Math.max(0, S.hopT / Math.max(1e-3, hopDur)));
        const ay = board.spaceWorldPos(S.hopFrom).y;
        const by = board.spaceWorldPos(S.hopTo).y;
        return ay + (by - ay) * p;
      }
      const sp = match.players[pid]?.space ?? 0;
      return board.spaceWorldPos(sp).y;
    },
    dispose,
  };

  liveLoop = loop;
  return loop;
}
