/**
 * SUPER STAR PARTY — Local Meta-Progression, Collections, Cosmetics & Mastery.
 *
 * Persisted purely in browser localStorage (`ssp.profile.v1`) for instant play
 * with zero sign-in friction. Presentation & meta layer ONLY: never touches
 * gameplay `rng.ts` so seeded matches remain 100% deterministic.
 */

export const PROFILE_STORAGE_KEY = "ssp.profile.v1";

export type HatId =
  | "hat_none"
  | "hat_crown"
  | "hat_party_cone"
  | "hat_captain"
  | "hat_beret"
  | "hat_tophat"
  | "hat_visor";

export type TrailId =
  | "trail_none"
  | "trail_gold"
  | "trail_rainbow"
  | "trail_mint"
  | "trail_candy"
  | "trail_starlight";

export type DiceSkinId =
  | "dice_classic"
  | "dice_gold"
  | "dice_mint"
  | "dice_galaxy"
  | "dice_candy"
  | "dice_midnight";

export type CosmeticSlot = "hat" | "trail" | "dice";

export interface CosmeticDef {
  id: string;
  slot: CosmeticSlot;
  name: string;
  blurb: string;
  cost: number; // Star Tickets (0 = starter)
  swatch: string;
  accent: string;
}

export const HAT_DEFS: readonly CosmeticDef[] = [
  { id: "hat_none", slot: "hat", name: "Classic Bare", blurb: "Your hero's original signature look.", cost: 0, swatch: "#FFF6E5", accent: "#2B1D4E" },
  { id: "hat_party_cone", slot: "hat", name: "Party Cone", blurb: "Polka-dot celebration cone with a gold pom.", cost: 15, swatch: "#FF4F9A", accent: "#FFD23F" },
  { id: "hat_visor", slot: "hat", name: "Fizz Sun Visor", blurb: "Sporty boardwalk shade for sunny fairground laps.", cost: 20, swatch: "#3FD6FF", accent: "#FFF6E5" },
  { id: "hat_beret", slot: "hat", name: "Gumball Beret", blurb: "Mall-chic violet beret with a mint stem.", cost: 25, swatch: "#7B3FF2", accent: "#2EE6A8" },
  { id: "hat_captain", slot: "hat", name: "Captain's Cap", blurb: "Crisp white naval peaked cap with gold anchor trim.", cost: 30, swatch: "#FFFFFF", accent: "#24306B" },
  { id: "hat_tophat", slot: "hat", name: "Showtime Top Hat", blurb: "Tall ringmaster silk hat with a candy ribbon.", cost: 35, swatch: "#2B1D4E", accent: "#FF4F9A" },
  { id: "hat_crown", slot: "hat", name: "Super Star Crown", blurb: "Jeweled royal crown forged for party legends.", cost: 50, swatch: "#FFD23F", accent: "#FF5A3C" },
];

export const TRAIL_DEFS: readonly CosmeticDef[] = [
  { id: "trail_none", slot: "trail", name: "Clean Hops", blurb: "Crisp classic board footsteps.", cost: 0, swatch: "#FFF6E5", accent: "#2B1D4E" },
  { id: "trail_gold", slot: "trail", name: "Gold Sparkle", blurb: "Warm golden star dust on every board hop.", cost: 15, swatch: "#FFD23F", accent: "#F5A623" },
  { id: "trail_mint", slot: "trail", name: "Mint Bubbles", blurb: "Floating soda-pop bubbles that trail behind you.", cost: 20, swatch: "#2EE6A8", accent: "#3FD6FF" },
  { id: "trail_candy", slot: "trail", name: "Candy Confetti", blurb: "Festive pink & cream party petals in your wake.", cost: 25, swatch: "#FF4F9A", accent: "#FFF6E5" },
  { id: "trail_rainbow", slot: "trail", name: "Rainbow Fizz", blurb: "Full-spectrum arcade bursts with every leap.", cost: 35, swatch: "#3FD6FF", accent: "#FF4F9A" },
  { id: "trail_starlight", slot: "trail", name: "Starlight Comet", blurb: "Midnight violet & gold comet sparks.", cost: 45, swatch: "#7B3FF2", accent: "#FFD23F" },
];

export const DICE_SKIN_DEFS: readonly CosmeticDef[] = [
  { id: "dice_classic", slot: "dice", name: "Classic Lava", blurb: "Iconic bright red party cubes with crisp white pips.", cost: 0, swatch: "#FF5A3C", accent: "#FFFFFF" },
  { id: "dice_mint", slot: "dice", name: "Mint Fizz", blurb: "Refreshing mint-teal cubes with cream pips.", cost: 15, swatch: "#2EE6A8", accent: "#2B1D4E" },
  { id: "dice_candy", slot: "dice", name: "Candy Pop", blurb: "Hot-pink bubblegum dice with gold pips.", cost: 20, swatch: "#FF4F9A", accent: "#FFD23F" },
  { id: "dice_gold", slot: "dice", name: "Golden Gala", blurb: "Champion gold cubes with deep-ink pips.", cost: 30, swatch: "#FFD23F", accent: "#2B1D4E" },
  { id: "dice_galaxy", slot: "dice", name: "Galaxy Star", blurb: "Cosmic violet cubes with glowing sky-blue pips.", cost: 35, swatch: "#7B3FF2", accent: "#3FD6FF" },
  { id: "dice_midnight", slot: "dice", name: "Midnight Royal", blurb: "Deep starlight-ink cubes with radiant gold pips.", cost: 45, swatch: "#2B1D4E", accent: "#FFD23F" },
];

export const ALL_COSMETICS: readonly CosmeticDef[] = [
  ...HAT_DEFS,
  ...TRAIL_DEFS,
  ...DICE_SKIN_DEFS,
];

export type StickerCategory = "gameplay" | "secrets" | "social" | "mastery";

export interface StickerDef {
  id: string;
  title: string;
  icon: string;
  category: StickerCategory;
  description: string;
  ticketReward: number;
}

export const STICKER_DEFS: readonly StickerDef[] = [
  { id: "first_star", title: "Star Catcher", icon: "⭐", category: "gameplay", description: "Buy your first Star from the Grand Prize Balloon.", ticketReward: 10 },
  { id: "star_bundle", title: "Big Spender", icon: "🌟", category: "gameplay", description: "Buy 2 or more Stars in a single Balloon visit.", ticketReward: 15 },
  { id: "high_roller", title: "Lucky 15+", icon: "🎲", category: "gameplay", description: "Roll a combined total of 15 or higher in one throw.", ticketReward: 10 },
  { id: "stamp_jackpot", title: "Stamp Collector", icon: "🎟️", category: "gameplay", description: "Complete a full 3-stamp Carnival Jackpot set.", ticketReward: 15 },
  { id: "group_hug", title: "Party Pal", icon: "🤗", category: "social", description: "Share a space for a Group Hug coin bonus.", ticketReward: 10 },
  { id: "hidden_block", title: "Block Buster", icon: "❔", category: "secrets", description: "Uncover a Hidden Block on a Blue Space.", ticketReward: 10 },
  { id: "first_secret", title: "Keen Eye", icon: "🔍", category: "secrets", description: "Tap a hidden interactive prop on any 3D board.", ticketReward: 15 },
  { id: "secret_scout", title: "World Explorer", icon: "🧭", category: "secrets", description: "Discover 5 different interactive board secrets.", ticketReward: 25 },
  { id: "secret_master", title: "Diorama Legend", icon: "🏆", category: "secrets", description: "Discover 10 different board secrets across the worlds.", ticketReward: 40 },
  { id: "first_emote", title: "Crowd Pleaser", icon: "💬", category: "social", description: "Send a live reaction from the Emote Wheel.", ticketReward: 10 },
  { id: "first_photo", title: "Shutterbug", icon: "📸", category: "social", description: "Snap a 3D keepsake in Live Photo Mode.", ticketReward: 10 },
  { id: "photo_album", title: "Memory Maker", icon: "🖼️", category: "social", description: "Capture 5 snapshots in your local Photo Album.", ticketReward: 20 },
  { id: "minigame_champ", title: "Arcade Ace", icon: "🎮", category: "mastery", description: "Win 3 minigames across your matches.", ticketReward: 15 },
  { id: "first_win", title: "Super Star!", icon: "👑", category: "mastery", description: "Finish 1st place in a full Party match.", ticketReward: 25 },
  { id: "toybox_tinker", title: "Rule Bender", icon: "🧰", category: "mastery", description: "Launch a match with Sandbox Toybox mutators.", ticketReward: 15 },
  { id: "fashion_icon", title: "Style Icon", icon: "🎩", category: "mastery", description: "Unlock and equip 3 different cosmetics.", ticketReward: 20 },
];

export type MasteryGrade = "—" | "C" | "B" | "A" | "S";

export interface BoardMastery {
  plays: number;
  wins: number;
  bestStars: number;
  grade: MasteryGrade;
}

export interface MinigameMastery {
  plays: number;
  wins: number;
  grade: MasteryGrade;
}

export interface FtueFlags {
  firstRoll: boolean;
  firstFork: boolean;
  firstSecret: boolean;
  firstEmote: boolean;
  firstPhoto: boolean;
}

export interface ProfileState {
  version: 1;
  tickets: number;
  xp: number;
  matchesPlayed: number;
  matchesWon: number;
  starsCollected: number;
  coinsEarned: number;
  minigamesWon: number;
  emotesSent: number;
  photosTaken: number;
  equipped: {
    hatId: HatId;
    trailId: TrailId;
    diceSkinId: DiceSkinId;
  };
  unlockedCosmetics: string[];
  stickers: Record<string, { unlockedAt: number; count: number }>;
  discoveredSecrets: Record<string, string[]>;
  mastery: {
    boards: Record<string, BoardMastery>;
    minigames: Record<string, MinigameMastery>;
  };
  ftue: FtueFlags;
}

export function createDefaultProfile(): ProfileState {
  return {
    version: 1,
    tickets: 25,
    xp: 0,
    matchesPlayed: 0,
    matchesWon: 0,
    starsCollected: 0,
    coinsEarned: 0,
    minigamesWon: 0,
    emotesSent: 0,
    photosTaken: 0,
    equipped: {
      hatId: "hat_none",
      trailId: "trail_none",
      diceSkinId: "dice_classic",
    },
    unlockedCosmetics: ["hat_none", "trail_none", "dice_classic"],
    stickers: {},
    discoveredSecrets: {},
    mastery: {
      boards: {},
      minigames: {},
    },
    ftue: {
      firstRoll: false,
      firstFork: false,
      firstSecret: false,
      firstEmote: false,
      firstPhoto: false,
    },
  };
}

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

let cachedProfile: ProfileState | null = null;
const listeners = new Set<(p: ProfileState) => void>();

function notify(): void {
  if (!cachedProfile) return;
  for (const fn of listeners) {
    try {
      fn(cachedProfile);
    } catch {
      /* ignore listener errors */
    }
  }
}

function saveProfile(p: ProfileState): void {
  cachedProfile = p;
  const ls = safeStorage();
  if (ls) {
    try {
      ls.setItem(PROFILE_STORAGE_KEY, JSON.stringify(p));
    } catch {
      /* private mode / quota */
    }
  }
  notify();
}

export function getProfile(): ProfileState {
  if (cachedProfile) return cachedProfile;
  const base = createDefaultProfile();
  const ls = safeStorage();
  if (!ls) {
    cachedProfile = base;
    return base;
  }
  try {
    const raw = ls.getItem(PROFILE_STORAGE_KEY);
    if (!raw) {
      cachedProfile = base;
      return base;
    }
    const parsed = JSON.parse(raw) as Partial<ProfileState>;
    const merged: ProfileState = {
      ...base,
      ...parsed,
      version: 1,
      equipped: { ...base.equipped, ...(parsed.equipped ?? {}) },
      unlockedCosmetics: Array.from(
        new Set([...base.unlockedCosmetics, ...(Array.isArray(parsed.unlockedCosmetics) ? parsed.unlockedCosmetics : [])]),
      ),
      stickers: { ...(parsed.stickers ?? {}) },
      discoveredSecrets: { ...(parsed.discoveredSecrets ?? {}) },
      mastery: {
        boards: { ...(parsed.mastery?.boards ?? {}) },
        minigames: { ...(parsed.mastery?.minigames ?? {}) },
      },
      ftue: { ...base.ftue, ...(parsed.ftue ?? {}) },
    };
    cachedProfile = merged;
    return merged;
  } catch {
    cachedProfile = base;
    return base;
  }
}

export function subscribeProfile(fn: (p: ProfileState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetProfile(): ProfileState {
  const fresh = createDefaultProfile();
  saveProfile(fresh);
  return fresh;
}

/** Rank (1..50) and progress toward next rank from XP. */
export function partyRankOf(xp: number): { rank: number; intoRank: number; needForNext: number } {
  const safeXp = Math.max(0, Math.floor(xp));
  const step = 100;
  const rank = Math.min(50, Math.floor(safeXp / step) + 1);
  return {
    rank,
    intoRank: safeXp % step,
    needForNext: step,
  };
}

export function computeBoardGrade(m: { plays: number; wins: number; bestStars: number }): MasteryGrade {
  if (m.plays <= 0) return "—";
  if (m.wins >= 2 || m.bestStars >= 4) return "S";
  if (m.wins >= 1 || m.bestStars >= 3) return "A";
  if (m.bestStars >= 1) return "B";
  return "C";
}

export function computeMinigameGrade(m: { plays: number; wins: number }): MasteryGrade {
  if (m.plays <= 0) return "—";
  const rate = m.wins / m.plays;
  if (m.wins >= 3 || (m.plays >= 2 && rate >= 0.75)) return "S";
  if (m.wins >= 1 && rate >= 0.5) return "A";
  if (m.wins >= 1) return "B";
  return "C";
}

export function awardTickets(amount: number, xpBonus = 0): ProfileState {
  const p = getProfile();
  p.tickets = Math.max(0, p.tickets + Math.round(amount));
  if (xpBonus > 0) p.xp += Math.round(xpBonus);
  saveProfile(p);
  return p;
}

export function unlockSticker(stickerId: string): { newlyUnlocked: boolean; def: StickerDef | null } {
  const def = STICKER_DEFS.find((s) => s.id === stickerId) ?? null;
  if (!def) return { newlyUnlocked: false, def: null };
  const p = getProfile();
  const prev = p.stickers[stickerId];
  if (prev) {
    prev.count += 1;
    saveProfile(p);
    return { newlyUnlocked: false, def };
  }
  p.stickers[stickerId] = { unlockedAt: Date.now(), count: 1 };
  p.tickets += def.ticketReward;
  p.xp += 35;
  saveProfile(p);
  return { newlyUnlocked: true, def };
}

export function totalDiscoveredSecrets(p: ProfileState = getProfile()): number {
  let total = 0;
  for (const arr of Object.values(p.discoveredSecrets)) {
    total += Array.isArray(arr) ? arr.length : 0;
  }
  return total;
}

export function recordSecretDiscovery(boardId: string, secretId: string): {
  isNew: boolean;
  totalFound: number;
  unlockedStickers: StickerDef[];
} {
  const p = getProfile();
  const list = p.discoveredSecrets[boardId] ?? [];
  const unlockedStickers: StickerDef[] = [];
  if (list.includes(secretId)) {
    return { isNew: false, totalFound: totalDiscoveredSecrets(p), unlockedStickers };
  }
  p.discoveredSecrets[boardId] = [...list, secretId];
  p.ftue.firstSecret = true;
  p.tickets += 8;
  p.xp += 25;
  saveProfile(p);

  const count = totalDiscoveredSecrets(p);
  const s1 = unlockSticker("first_secret");
  if (s1.newlyUnlocked && s1.def) unlockedStickers.push(s1.def);
  if (count >= 5) {
    const s5 = unlockSticker("secret_scout");
    if (s5.newlyUnlocked && s5.def) unlockedStickers.push(s5.def);
  }
  if (count >= 10) {
    const s10 = unlockSticker("secret_master");
    if (s10.newlyUnlocked && s10.def) unlockedStickers.push(s10.def);
  }
  return { isNew: true, totalFound: count, unlockedStickers };
}

export function unlockCosmetic(cosmeticId: string): { ok: boolean; reason?: string } {
  const def = ALL_COSMETICS.find((c) => c.id === cosmeticId);
  if (!def) return { ok: false, reason: "Unknown cosmetic" };
  const p = getProfile();
  if (p.unlockedCosmetics.includes(cosmeticId)) return { ok: true };
  if (p.tickets < def.cost) return { ok: false, reason: `Need ${def.cost - p.tickets} more Star Tickets` };
  p.tickets -= def.cost;
  p.unlockedCosmetics = [...p.unlockedCosmetics, cosmeticId];
  p.xp += 20;
  saveProfile(p);
  const nonDefaultUnlocked = p.unlockedCosmetics.filter(
    (id) => id !== "hat_none" && id !== "trail_none" && id !== "dice_classic",
  ).length;
  if (nonDefaultUnlocked >= 3) {
    unlockSticker("fashion_icon");
  }
  return { ok: true };
}

export function equipCosmetic(cosmeticId: string): boolean {
  const def = ALL_COSMETICS.find((c) => c.id === cosmeticId);
  if (!def) return false;
  const p = getProfile();
  if (!p.unlockedCosmetics.includes(cosmeticId)) return false;
  if (def.slot === "hat") p.equipped.hatId = cosmeticId as HatId;
  else if (def.slot === "trail") p.equipped.trailId = cosmeticId as TrailId;
  else if (def.slot === "dice") p.equipped.diceSkinId = cosmeticId as DiceSkinId;
  saveProfile(p);
  return true;
}

export function recordEmoteSent(): { newlyUnlocked: StickerDef | null } {
  const p = getProfile();
  p.emotesSent += 1;
  p.ftue.firstEmote = true;
  saveProfile(p);
  const res = unlockSticker("first_emote");
  return { newlyUnlocked: res.newlyUnlocked ? res.def : null };
}

export function recordPhotoTaken(): { unlockedStickers: StickerDef[] } {
  const p = getProfile();
  p.photosTaken += 1;
  p.ftue.firstPhoto = true;
  p.xp += 15;
  saveProfile(p);
  const unlocked: StickerDef[] = [];
  const s1 = unlockSticker("first_photo");
  if (s1.newlyUnlocked && s1.def) unlocked.push(s1.def);
  if (p.photosTaken >= 5) {
    const s5 = unlockSticker("photo_album");
    if (s5.newlyUnlocked && s5.def) unlocked.push(s5.def);
  }
  return { unlockedStickers: unlocked };
}

export function recordMinigameOutcome(minigameId: string, won: boolean): { unlockedStickers: StickerDef[] } {
  const p = getProfile();
  const prev = p.mastery.minigames[minigameId] ?? { plays: 0, wins: 0, grade: "—" as MasteryGrade };
  prev.plays += 1;
  if (won) {
    prev.wins += 1;
    p.minigamesWon += 1;
    p.tickets += 5;
    p.xp += 25;
  } else {
    p.xp += 10;
  }
  prev.grade = computeMinigameGrade(prev);
  p.mastery.minigames[minigameId] = prev;
  saveProfile(p);

  const unlocked: StickerDef[] = [];
  if (p.minigamesWon >= 3) {
    const res = unlockSticker("minigame_champ");
    if (res.newlyUnlocked && res.def) unlocked.push(res.def);
  }
  return { unlockedStickers: unlocked };
}

export interface MatchRewardSummary {
  ticketsEarned: number;
  xpEarned: number;
  newRank: number;
  boardGrade: MasteryGrade;
  unlockedStickers: StickerDef[];
}

export function recordMatchCompletion(args: {
  boardId: string;
  won: boolean;
  stars: number;
  coins: number;
  usedToybox: boolean;
}): MatchRewardSummary {
  const p = getProfile();
  const prev = p.mastery.boards[args.boardId] ?? { plays: 0, wins: 0, bestStars: 0, grade: "—" as MasteryGrade };
  prev.plays += 1;
  if (args.won) prev.wins += 1;
  prev.bestStars = Math.max(prev.bestStars, args.stars);
  prev.grade = computeBoardGrade(prev);
  p.mastery.boards[args.boardId] = prev;

  const baseTickets = 15 + args.stars * 5 + (args.won ? 15 : 0);
  const xpEarned = 50 + args.stars * 20 + (args.won ? 40 : 0);
  p.matchesPlayed += 1;
  if (args.won) p.matchesWon += 1;
  p.starsCollected += Math.max(0, args.stars);
  p.coinsEarned += Math.max(0, args.coins);
  p.tickets += baseTickets;
  p.xp += xpEarned;
  saveProfile(p);

  const unlocked: StickerDef[] = [];
  if (args.won) {
    const r = unlockSticker("first_win");
    if (r.newlyUnlocked && r.def) unlocked.push(r.def);
  }
  if (args.usedToybox) {
    const r = unlockSticker("toybox_tinker");
    if (r.newlyUnlocked && r.def) unlocked.push(r.def);
  }
  const extraTickets = unlocked.reduce((sum, s) => sum + s.ticketReward, 0);

  return {
    ticketsEarned: baseTickets + extraTickets,
    xpEarned,
    newRank: partyRankOf(getProfile().xp).rank,
    boardGrade: prev.grade,
    unlockedStickers: unlocked,
  };
}

export function markFtueStep(step: keyof FtueFlags): void {
  const p = getProfile();
  if (p.ftue[step]) return;
  p.ftue[step] = true;
  saveProfile(p);
}

export function profileCompletionStats(totalBoardSecrets = 12): {
  stickersFound: number;
  stickersTotal: number;
  cosmeticsUnlocked: number;
  cosmeticsTotal: number;
  secretsFound: number;
  secretsTotal: number;
  overallPct: number;
} {
  const p = getProfile();
  const stickersFound = Object.keys(p.stickers).length;
  const stickersTotal = STICKER_DEFS.length;
  const cosmeticsUnlocked = p.unlockedCosmetics.length;
  const cosmeticsTotal = ALL_COSMETICS.length;
  const secretsFound = totalDiscoveredSecrets(p);
  const secretsTotal = Math.max(1, totalBoardSecrets);
  const got = stickersFound + cosmeticsUnlocked + Math.min(secretsFound, secretsTotal);
  const total = stickersTotal + cosmeticsTotal + secretsTotal;
  return {
    stickersFound,
    stickersTotal,
    cosmeticsUnlocked,
    cosmeticsTotal,
    secretsFound,
    secretsTotal,
    overallPct: Math.round((got / Math.max(1, total)) * 100),
  };
}
