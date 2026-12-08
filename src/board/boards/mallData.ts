/**
 * SUPER STAR PARTY — Bubble Gum Mall board definition (168 spaces, 2 floors).
 *
 * The biggest board in the game:
 * - Floor 1 (y = 0): wide-open central Food Court (scenery + board paths),
 *   main concourse loop, 8 ground-floor shopping wing detours, and 32 lively
 *   product-filled rooms ringing the lower concourse.
 * - Floor 2 (y = 4.2): Glass Balcony overlooking the Food Court, upper
 *   concourse loop, 4 upper shopping gallery detours, and 32 lively
 *   product-filled rooms ringing the upper gallery (64 rooms total).
 * - Three floor transition types (Mall-only):
 *   * Stairs (West Up & East Down): free, board spaces sit directly on the steps.
 *   * Escalators (NW Up & SE Down): 3-coin fee + riding animation.
 *   * Elevators (NE Up & SW Down): 5-coin fee + cab ride + camera follow.
 *
 * Pure deterministic design data — zero gameplay rng.
 */
import type { SpaceDef, SpaceType, StampKind } from "../../core/game";
import type { BoardDef, TerrainDef } from "../boardData";

const MALL_ESCALATOR_FEE = 3;
const MALL_ELEVATOR_FEE = 5;

export const MALL_FLOOR1_Y = 0;
export const MALL_FLOOR2_Y = 4.2;

export interface MallRoomDef {
  id: number;
  floor: 1 | 2;
  name: string;
  category: "candy" | "toys" | "fashion" | "arcade" | "music" | "bakery" | "plush" | "books";
  x: number;
  z: number;
  w: number;
  d: number;
  /** Facing yaw in radians (toward the walkway). */
  yaw: number;
  accent: string;
}

export interface MallElevatorDef {
  id: "ne" | "sw";
  x: number;
  z: number;
  fromSpace: number;
  toSpace: number;
  fromFloor: 1 | 2;
  toFloor: 1 | 2;
}

export interface MallEscalatorDef {
  id: "nw" | "se";
  x0: number;
  z0: number;
  y0: number;
  x1: number;
  z1: number;
  y1: number;
  fromSpace: number;
  toSpace: number;
}

const SHOP_CATEGORIES: readonly MallRoomDef["category"][] = [
  "candy",
  "toys",
  "fashion",
  "arcade",
  "music",
  "bakery",
  "plush",
  "books",
];

const SHOP_ACCENTS = [
  "#FF6FA5",
  "#FFD166",
  "#5CE1E6",
  "#A8E6CF",
  "#C084FC",
  "#FF9E64",
  "#FF70A6",
  "#70D6FF",
];

const FLOOR1_ROOM_NAMES = [
  "Pop Drop Sweets", "Fizzy Plushies", "Bubble Boutique", "Pixel Arcade",
  "Vinyl Groove", "Sugar Swirl Bakery", "Gummy Bears & Co.", "Comic Corner",
  "Lollipop Loft", "Robo Toy Box", "Neon Sneakers", "Pinball Palace",
  "Beat Drop Records", "Donut Dazzle", "Cuddle Cloud", "Storybook Nook",
  "Taffy Twist", "RC Speedway", "Starlight Shades", "Claw Craze",
  "Synth Station", "Cupcake Carousel", "Squishy Barn", "Puzzle Parlor",
  "Cotton Cloud Cafe", "Brick Builders", "Pastel Caps", "Laser Tag Lobby",
  "Karaoke Pods", "Waffle Wonder", "Plush Planet", "Sticker Studio",
];

const FLOOR2_ROOM_NAMES = [
  "Skyline Sweets", "Crown Toy Hall", "Velvet Runway", "VR Arena",
  "Jukebox Lounge", "Macaron Magic", "Giant Teddy Den", "Manga Loft",
  "Caramel Crest", "Boardgame Vault", "Glitter Gems", "Rhythm Zone",
  "Acoustic Alley", "Gelato Gallery", "Beanbag Bay", "Art Supply Loft",
  "Sour Pop Bar", "Drone Depot", "Party Hats Plus", "Retro Cabinets",
  "Headphone Hub", "Churro Terrace", "Kawaii Critters", "Zine Bazaar",
  "Mint Fizz Bar", "Kite & Glider", "Disco Jackets", "Air Hockey Hall",
  "Stage Lights Co.", "Crepe Corner", "Star Pillows", "Poster Palace",
];

function buildMallRooms(): MallRoomDef[] {
  const rooms: MallRoomDef[] = [];
  let id = 0;

  // Floor 1: 32 rooms arranged around the inner concourse perimeter (8 per side),
  // tucked neatly inside the atrium apron so they are visible beneath the balcony.
  const f1X = [-12.6, -9.0, -5.4, -1.8, 1.8, 5.4, 9.0, 12.6];
  // 4 shops north of the grand stairs and 4 south, leaving a wide open stair corridor at z = 0
  const f1Z = [-10.0, -7.7, -5.4, -3.15, 3.15, 5.4, 7.7, 10.0];

  // North row (8)
  for (let i = 0; i < 8; i++) {
    rooms.push({
      id: id++,
      floor: 1,
      name: FLOOR1_ROOM_NAMES[i],
      category: SHOP_CATEGORIES[i % 8],
      x: f1X[i],
      z: -13.1,
      w: 3.1,
      d: 2.2,
      yaw: 0,
      accent: SHOP_ACCENTS[i % SHOP_ACCENTS.length],
    });
  }
  // East column (8)
  for (let i = 0; i < 8; i++) {
    rooms.push({
      id: id++,
      floor: 1,
      name: FLOOR1_ROOM_NAMES[8 + i],
      category: SHOP_CATEGORIES[(i + 2) % 8],
      x: 17.9,
      z: f1Z[i],
      w: 2.2,
      d: 2.1,
      yaw: -Math.PI / 2,
      accent: SHOP_ACCENTS[(i + 2) % SHOP_ACCENTS.length],
    });
  }
  // South row (8)
  for (let i = 0; i < 8; i++) {
    rooms.push({
      id: id++,
      floor: 1,
      name: FLOOR1_ROOM_NAMES[16 + i],
      category: SHOP_CATEGORIES[(i + 4) % 8],
      x: f1X[7 - i],
      z: 13.1,
      w: 3.1,
      d: 2.2,
      yaw: Math.PI,
      accent: SHOP_ACCENTS[(i + 4) % SHOP_ACCENTS.length],
    });
  }
  // West column (8)
  for (let i = 0; i < 8; i++) {
    rooms.push({
      id: id++,
      floor: 1,
      name: FLOOR1_ROOM_NAMES[24 + i],
      category: SHOP_CATEGORIES[(i + 6) % 8],
      x: -17.9,
      z: f1Z[7 - i],
      w: 2.2,
      d: 2.1,
      yaw: Math.PI / 2,
      accent: SHOP_ACCENTS[(i + 6) % SHOP_ACCENTS.length],
    });
  }

  // Floor 2: 32 rooms arranged around the outer perimeter of the Level 2 Glass Balcony (8 per side).
  const f2X = [-18.2, -13.0, -7.8, -2.6, 2.6, 7.8, 13.0, 18.2];
  const f2Z = [-13.65, -9.75, -5.85, -1.95, 1.95, 5.85, 9.75, 13.65];

  // North upper gallery (8)
  for (let i = 0; i < 8; i++) {
    rooms.push({
      id: id++,
      floor: 2,
      name: FLOOR2_ROOM_NAMES[i],
      category: SHOP_CATEGORIES[(i + 1) % 8],
      x: f2X[i],
      z: -23.4,
      w: 4.5,
      d: 3.4,
      yaw: 0,
      accent: SHOP_ACCENTS[(i + 3) % SHOP_ACCENTS.length],
    });
  }
  // East upper gallery (8)
  for (let i = 0; i < 8; i++) {
    rooms.push({
      id: id++,
      floor: 2,
      name: FLOOR2_ROOM_NAMES[8 + i],
      category: SHOP_CATEGORIES[(i + 3) % 8],
      x: 29.0,
      z: f2Z[i],
      w: 3.4,
      d: 3.3,
      yaw: -Math.PI / 2,
      accent: SHOP_ACCENTS[(i + 5) % SHOP_ACCENTS.length],
    });
  }
  // South upper gallery (8)
  for (let i = 0; i < 8; i++) {
    rooms.push({
      id: id++,
      floor: 2,
      name: FLOOR2_ROOM_NAMES[16 + i],
      category: SHOP_CATEGORIES[(i + 5) % 8],
      x: f2X[7 - i],
      z: 23.4,
      w: 4.5,
      d: 3.4,
      yaw: Math.PI,
      accent: SHOP_ACCENTS[(i + 1) % SHOP_ACCENTS.length],
    });
  }
  // West upper gallery (8)
  for (let i = 0; i < 8; i++) {
    rooms.push({
      id: id++,
      floor: 2,
      name: FLOOR2_ROOM_NAMES[24 + i],
      category: SHOP_CATEGORIES[(i + 7) % 8],
      x: -29.0,
      z: f2Z[7 - i],
      w: 3.4,
      d: 3.3,
      yaw: Math.PI / 2,
      accent: SHOP_ACCENTS[(i + 7) % SHOP_ACCENTS.length],
    });
  }

  return rooms;
}

export const MALL_ROOMS: readonly MallRoomDef[] = buildMallRooms();

/**
 * 2-level terrain for Bubble Gum Mall:
 * - Floor 2 deck covers the entire outer gallery & glass balcony at y = 4.2.
 * - Central atrium & Floor 1 concourse cutout sits at y = 0 (strictly inside |x|<=19.4, |z|<=14.4).
 * - West & East grand staircases ramp linearly between y = 0 and y = 4.2.
 */
export const MALL_TERRAIN: TerrainDef = {
  hills: [],
  layers: [
    // Level 2 outer floor + balcony
    { kind: "deck", x: 0, z: 0, hx: 32.5, hz: 26.5, r: 2.5, h: MALL_FLOOR2_Y },
    // Level 1 atrium + Food Court + lower concourse cutout
    { kind: "deck", x: 0, z: 0, hx: 19.4, hz: 14.4, r: 1.8, h: MALL_FLOOR1_Y },
    // West staircase (Floor 1 -> Floor 2)
    { kind: "ramp", x0: -15.4, z0: 0, h0: MALL_FLOOR1_Y, x1: -21.2, z1: 0, h1: MALL_FLOOR2_Y, w: 3.2 },
    // East staircase (Floor 2 -> Floor 1)
    { kind: "ramp", x0: 15.4, z0: 0, h0: MALL_FLOOR1_Y, x1: 21.2, z1: 0, h1: MALL_FLOOR2_Y, w: 3.2 },
  ],
};

// ---- Space generation --------------------------------------------------------------------

interface RawSpace {
  x: number;
  y: number;
  floor: 1 | 2;
  name: string;
  room?: string;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

function lerpPts(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  count: number,
  includeEnd = false,
): Array<{ x: number; z: number }> {
  const out: Array<{ x: number; z: number }> = [];
  const denom = includeEnd ? Math.max(1, count - 1) : count;
  for (let i = 0; i < count; i++) {
    const u = i / denom;
    out.push({ x: r2(x0 + (x1 - x0) * u), z: r2(z0 + (z1 - z0) * u) });
  }
  return out;
}

function buildMallBoard(): {
  def: BoardDef;
  elevators: MallElevatorDef[];
  escalators: MallEscalatorDef[];
} {
  const raw: RawSpace[] = [];
  const add = (x: number, y: number, floor: 1 | 2, name: string, room?: string): number => {
    const idx = raw.length;
    raw.push({ x: r2(x), y: r2(y), floor, name, room });
    return idx;
  };

  // =========================================================================
  // 1) FLOOR 1 MAIN LOOP (48 spaces: indices 0..47)
  //    Starts at Grand Atrium Hub (south side of Food Court), loops clockwise
  //    around the central Food Court & concourse.
  // =========================================================================
  const f1Main: number[] = [];
  // South concourse: center -> SW corner (7 spaces, 0..6)
  for (const [i, p] of lerpPts(0, 9.6, -13.8, 9.6, 7).entries()) {
    f1Main.push(add(p.x, p.z, 1, i === 0 ? "Grand Atrium Hub" : `South Promenade ${i}`));
  }
  // West concourse: SW -> NW (9 spaces, 7..15; space 11 is at z=0, West Stairs fork!)
  for (const [i, p] of lerpPts(-14.2, 8.8, -14.2, -8.8, 9).entries()) {
    const nm = i === 4 ? "West Stair Landing" : `West Concourse ${i + 1}`;
    f1Main.push(add(p.x, p.z, 1, nm));
  }
  // North concourse: NW -> NE (13 spaces, 16..28; space 16 = NW Escalator Up, space 28 = NE Elevator Up)
  for (const [i, p] of lerpPts(-13.8, -9.6, 13.8, -9.6, 13).entries()) {
    const nm =
      i === 0
        ? "NW Escalator Base"
        : i === 6
          ? "North Fountain Court"
          : `North Concourse ${i + 1}`;
    f1Main.push(add(p.x, p.z, 1, nm));
  }
  // East concourse: NE -> SE (9 spaces, 29..37; space 29 = NE Elevator Base, space 33 = East Stairs bottom)
  for (const [i, p] of lerpPts(14.2, -8.8, 14.2, 8.8, 9).entries()) {
    const nm =
      i === 0
        ? "NE Elevator Lobby"
        : i === 4
          ? "East Stair Landing"
          : `East Concourse ${i + 1}`;
    f1Main.push(add(p.x, p.z, 1, nm));
  }
  // South-East back to center (6 spaces, 38..43)
  for (const [i, p] of lerpPts(13.8, 9.6, 2.2, 9.6, 6).entries()) {
    const nm = i === 0 ? "SE Escalator Landing" : `South Plaza ${i + 1}`;
    f1Main.push(add(p.x, p.z, 1, nm));
  }
  // Total so far: 7 + 9 + 13 + 9 + 6 = 44 spaces in f1Main (indices 0..43)

  // =========================================================================
  // 2) CENTRAL FOOD COURT CROSS-LOOP (16 spaces, Floor 1, indices 44..59)
  //    Paths weaving straight through the wide-open Food Court plaza!
  //    Branches off South Promenade (idx 3) and North Concourse (idx 22).
  // =========================================================================
  const foodCourtW: number[] = [];
  // West-to-East through Food Court south-center & north-center (8 spaces)
  const fcPts1: Array<[number, number, string]> = [
    [-6.6, 6.2, "Food Court South Entry"],
    [-6.6, 3.0, "Bubble Tea Booth"],
    [-3.4, 2.6, "Taco Terrace"],
    [0.0, 2.6, "Food Court Center"],
    [3.4, 2.6, "Pizza Counter"],
    [6.6, 3.0, "Smoothie Bar"],
    [6.6, 6.2, "Food Court SE Patio"],
    [6.6, 8.2, "Food Court Exit"],
  ];
  for (const [x, z, nm] of fcPts1) {
    foodCourtW.push(add(x, z, 1, nm));
  }

  const foodCourtN: number[] = [];
  const fcPts2: Array<[number, number, string]> = [
    [6.6, -6.2, "Noodle Bar Entry"],
    [6.6, -3.0, "Ramen Stand"],
    [3.4, -2.6, "Gelato Kiosk"],
    [0.0, -2.6, "Atrium Skylight Spot"],
    [-3.4, -2.6, "Pretzel Cart"],
    [-6.6, -3.0, "Berry Crepe Stall"],
    [-6.6, -6.2, "Food Court NW Patio"],
    [-6.6, -8.2, "North Court Exit"],
  ];
  for (const [x, z, nm] of fcPts2) {
    foodCourtN.push(add(x, z, 1, nm));
  }

  // =========================================================================
  // 3) FLOOR 1 SHOPPING ROOM BRANCHES (24 spaces: 4 wing loops dipping into
  //    Floor 1's 32 rooms on North, East, South, West walls)
  // =========================================================================
  // North F1 Shops Alley (6 spaces, z = -11.45, running in front of North F1 rooms)
  const f1NorthShops: number[] = [];
  for (const [i, x] of [-10.5, -6.3, -2.1, 2.1, 6.3, 10.5].entries()) {
    f1NorthShops.push(add(x, -11.45, 1, FLOOR1_ROOM_NAMES[i], FLOOR1_ROOM_NAMES[i]));
  }
  // East F1 Shops Alley (6 spaces, x = 16.25, dipping in front of East F1 rooms)
  const f1EastShops: number[] = [];
  for (const [i, z] of [-7.0, -4.5, -2.2, 2.2, 4.5, 7.0].entries()) {
    const nm = FLOOR1_ROOM_NAMES[8 + i];
    f1EastShops.push(add(16.25, z, 1, nm, nm));
  }
  // South F1 Shops Alley (6 spaces, z = 11.45)
  const f1SouthShops: number[] = [];
  for (const [i, x] of [10.5, 6.3, 2.1, -2.1, -6.3, -10.5].entries()) {
    const nm = FLOOR1_ROOM_NAMES[16 + i];
    f1SouthShops.push(add(x, 11.45, 1, nm, nm));
  }
  // West F1 Shops Alley (6 spaces, x = -16.25)
  const f1WestShops: number[] = [];
  for (const [i, z] of [7.0, 4.5, 2.2, -2.2, -4.5, -7.0].entries()) {
    const nm = FLOOR1_ROOM_NAMES[24 + i];
    f1WestShops.push(add(-16.25, z, 1, nm, nm));
  }

  // =========================================================================
  // 4) GRAND STAIRCASES (8 spaces — spaces sit DIRECTLY ON THE STEPS, FREE!)
  // =========================================================================
  // West Up Stairs: Floor 1 (-15.4, 0) -> Floor 2 (-21.2, 0), 4 step spaces
  const westStairs: number[] = [];
  for (let i = 0; i < 4; i++) {
    const u = (i + 1) / 5;
    const x = -15.4 + (-21.2 - -15.4) * u;
    westStairs.push(add(x, 0, i < 2 ? 1 : 2, `West Stairs Step ${i + 1}`));
  }
  // East Down Stairs: Floor 2 (21.2, 0) -> Floor 1 (15.4, 0), 4 step spaces
  const eastStairs: number[] = [];
  for (let i = 0; i < 4; i++) {
    const u = (i + 1) / 5;
    const x = 21.2 + (15.4 - 21.2) * u;
    eastStairs.push(add(x, 0, i < 2 ? 2 : 1, `East Stairs Step ${i + 1}`));
  }

  // =========================================================================
  // 5) FLOOR 2 GLASS BALCONY LOOP (48 spaces, y = 4.2, overlooking Food Court!)
  // =========================================================================
  const f2Balcony: number[] = [];
  // West Balcony going North: (-21.8, 15.6) -> (-21.8, -15.6), 11 spaces (mid index 5 is at z = 0, top of West Stairs!)
  for (const [i, p] of lerpPts(-21.8, 15.6, -21.8, -15.6, 11).entries()) {
    const nm =
      i === 0
        ? "SW Elevator Balcony"
        : i === 5
          ? "West Balcony Overlook"
          : `West Glass Balcony ${i + 1}`;
    f2Balcony.push(add(p.x, p.z, 2, nm));
  }
  // North Balcony going East: (-20.4, -16.8) -> (20.4, -16.8), 13 spaces
  for (const [i, p] of lerpPts(-20.4, -16.8, 20.4, -16.8, 13).entries()) {
    const nm =
      i === 0
        ? "NW Escalator Top"
        : i === 6
          ? "North Glass Overlook"
          : `North Glass Balcony ${i + 1}`;
    f2Balcony.push(add(p.x, p.z, 2, nm));
  }
  // East Balcony going South: (21.8, -15.6) -> (21.8, 15.6), 11 spaces (mid index 5 is at z = 0, top of East Stairs!)
  for (const [i, p] of lerpPts(21.8, -15.6, 21.8, 15.6, 11).entries()) {
    const nm =
      i === 0
        ? "NE Elevator Balcony"
        : i === 5
          ? "East Balcony Overlook"
          : `East Glass Balcony ${i + 1}`;
    f2Balcony.push(add(p.x, p.z, 2, nm));
  }
  // South Balcony going West: (20.4, 16.8) -> (-20.4, 16.8), 13 spaces
  for (const [i, p] of lerpPts(20.4, 16.8, -20.4, 16.8, 13).entries()) {
    const nm =
      i === 0
        ? "SE Escalator Top"
        : i === 6
          ? "South Glass Overlook"
          : `South Glass Balcony ${i + 1}`;
    f2Balcony.push(add(p.x, p.z, 2, nm));
  }

  // =========================================================================
  // 6) FLOOR 2 SHOPPING GALLERY BRANCHES (28 spaces: 4 upper wing detours
  //    visiting Floor 2's 32 upper-floor product rooms!)
  // =========================================================================
  // North Upper Gallery (8 spaces, z = -20.2)
  const f2NorthShops: number[] = [];
  for (const [i, x] of [-16.8, -12.0, -7.2, -2.4, 2.4, 7.2, 12.0, 16.8].entries()) {
    const nm = FLOOR2_ROOM_NAMES[i];
    f2NorthShops.push(add(x, -20.2, 2, nm, nm));
  }
  // East Upper Gallery (6 spaces, x = 25.4)
  const f2EastShops: number[] = [];
  for (const [i, z] of [-11.5, -7.0, -2.5, 2.5, 7.0, 11.5].entries()) {
    const nm = FLOOR2_ROOM_NAMES[8 + i];
    f2EastShops.push(add(25.4, z, 2, nm, nm));
  }
  // South Upper Gallery (8 spaces, z = 20.2)
  const f2SouthShops: number[] = [];
  for (const [i, x] of [16.8, 12.0, 7.2, 2.4, -2.4, -7.2, -12.0, -16.8].entries()) {
    const nm = FLOOR2_ROOM_NAMES[16 + i];
    f2SouthShops.push(add(x, 20.2, 2, nm, nm));
  }
  // West Upper Gallery (6 spaces, x = -25.4)
  const f2WestShops: number[] = [];
  for (const [i, z] of [11.5, 7.0, 2.5, -2.5, -7.0, -11.5].entries()) {
    const nm = FLOOR2_ROOM_NAMES[24 + i];
    f2WestShops.push(add(-25.4, z, 2, nm, nm));
  }

  // Total spaces: 44 + 16 + 24 + 8 + 48 + 28 = 168 spaces!
  const N = raw.length;

  // ---- Assign space types (well-balanced carnival/mall mix) ---------------
  const types: SpaceType[] = new Array<SpaceType>(N).fill("blue");
  const stamps: Partial<Record<number, StampKind>> = {};
  const balloonCoins: Partial<Record<number, 5 | 10>> = {};

  for (let i = 0; i < N; i++) {
    if (i === 0) {
      types[i] = "blue";
      continue;
    }
    const m = i % 11;
    if (m === 2 || m === 7) types[i] = "red";
    else if (m === 4 || m === 9) types[i] = "green";
    else types[i] = "blue";
  }

  // Shops (10 shops spread across Floor 1, Food Court, and Floor 2 galleries)
  const shopIdx = [
    f1Main[5], f1Main[20], f1Main[35],
    foodCourtW[3],
    f1NorthShops[2], f1SouthShops[3],
    f2Balcony[8], f2Balcony[22], f2Balcony[36],
    f2NorthShops[4],
  ];
  for (const i of shopIdx) types[i] = "shop";

  // Grumpus spaces (6)
  const grumpusIdx = [f1Main[13], f1Main[31], foodCourtN[3], f2Balcony[15], f2Balcony[30], f2SouthShops[4]];
  for (const i of grumpusIdx) types[i] = "grumpus";

  // Stamps: Fizz (shy), Crumb (goomba), Taffy (koopa) across both floors
  const stampList: Array<[number, StampKind]> = [
    [f1Main[8], "shy"],
    [f1Main[25], "goomba"],
    [f1Main[41], "koopa"],
    [f2Balcony[4], "shy"],
    [f2Balcony[19], "goomba"],
    [f2Balcony[42], "koopa"],
  ];
  for (const [idx, kind] of stampList) {
    types[idx] = "stamp";
    stamps[idx] = kind;
  }

  // Fixed Minigame Balloons (6 across both floors, 5 & 10 coins — swapped to blue in final turns!)
  const fixedBalloons: Array<[number, 5 | 10]> = [
    [f1Main[3], 5],
    [f1Main[18], 10],
    [f1Main[37], 5],
    [f2Balcony[12], 10],
    [f2Balcony[26], 5],
    [f2Balcony[40], 10],
  ];
  for (const [idx, cost] of fixedBalloons) {
    types[idx] = "minigame_balloon";
    balloonCoins[idx] = cost;
  }

  // Build SpaceDef[]
  const spaces: SpaceDef[] = raw.map((r, index) => {
    const sp: SpaceDef = {
      index,
      type: types[index],
      name: r.name,
      x: r.x,
      y: r.y,
      floor: r.floor,
    };
    if (r.room) sp.room = r.room;
    if (stamps[index]) sp.stamp = stamps[index];
    if (balloonCoins[index]) sp.balloonCoins = balloonCoins[index];
    return sp;
  });

  // ---- Build move graph (`next`) and branches -----------------------------
  const next: number[][] = Array.from({ length: N }, () => []);
  const addEdge = (from: number, to: number): void => {
    if (!next[from].includes(to)) next[from].push(to);
  };

  // Closed loops: Floor 1 main & Floor 2 balcony
  const wireLoop = (loop: number[]): void => {
    for (let i = 0; i < loop.length; i++) {
      addEdge(loop[i], loop[(i + 1) % loop.length]);
    }
  };
  wireLoop(f1Main);
  wireLoop(f2Balcony);

  // Open branches (each leaves a main loop space, walks its path, rejoins main loop)
  const branches: NonNullable<BoardDef["branches"]> = [];
  const wireBranch = (from: number, path: number[], to: number, label: string): void => {
    addEdge(from, path[0]);
    for (let i = 0; i + 1 < path.length; i++) addEdge(path[i], path[i + 1]);
    addEdge(path[path.length - 1], to);
    branches.push({ from, path, to, label });
  };

  // Food Court paths (branching from South & North concourse)
  wireBranch(f1Main[4], foodCourtW, f1Main[40], "Food Court South");
  wireBranch(f1Main[26], foodCourtN, f1Main[18], "Food Court North");

  // Floor 1 Shop Room wings
  wireBranch(f1Main[17], f1NorthShops, f1Main[27], "North Shops (F1)");
  wireBranch(f1Main[30], f1EastShops, f1Main[36], "East Shops (F1)");
  wireBranch(f1Main[39], f1SouthShops, f1Main[6], "South Shops (F1)");
  wireBranch(f1Main[8], f1WestShops, f1Main[14], "West Shops (F1)");

  // Floor 2 Shop Room galleries
  wireBranch(f2Balcony[12], f2NorthShops, f2Balcony[22], "North Gallery (F2)");
  wireBranch(f2Balcony[25], f2EastShops, f2Balcony[33], "East Gallery (F2)");
  wireBranch(f2Balcony[36], f2SouthShops, f2Balcony[46], "South Gallery (F2)");
  wireBranch(f2Balcony[1], f2WestShops, f2Balcony[9], "West Gallery (F2)");

  // ---- Floor Transitions (Stairs, Escalators, Elevators) ------------------
  // 1) Stairs (FREE — spaces sit directly on the steps!)
  const westStairFrom = f1Main[11]; // West Concourse mid (z=0)
  const westStairTo = f2Balcony[5]; // West Glass Balcony mid (z=0)
  wireBranch(westStairFrom, westStairs, westStairTo, "West Stairs (Free)");

  const eastStairFrom = f2Balcony[29]; // East Glass Balcony mid (z=0)
  const eastStairTo = f1Main[33]; // East Concourse mid (z=0)
  wireBranch(eastStairFrom, eastStairs, eastStairTo, "East Stairs (Free)");

  // 2) Escalators (3-coin fee — direct floor-to-floor ride!)
  const nwEscFrom = f1Main[16]; // NW Escalator Base
  const nwEscTo = f2Balcony[11]; // NW Escalator Top
  addEdge(nwEscFrom, nwEscTo);

  const seEscFrom = f2Balcony[35]; // SE Escalator Top
  const seEscTo = f1Main[38]; // SE Escalator Landing
  addEdge(seEscFrom, seEscTo);

  // 3) Elevators (5-coin fee — glass cab ride + camera follow!)
  const neElevFrom = f1Main[29]; // NE Elevator Lobby
  const neElevTo = f2Balcony[24]; // NE Elevator Balcony
  addEdge(neElevFrom, neElevTo);

  const swElevFrom = f2Balcony[0]; // SW Elevator Balcony
  const swElevTo = f1Main[6]; // SW Concourse
  addEdge(swElevFrom, swElevTo);

  const transitions: NonNullable<BoardDef["transitions"]> = [
    { from: nwEscFrom, to: nwEscTo, kind: "escalator", fee: MALL_ESCALATOR_FEE, label: "Up Escalator (3 coins)" },
    { from: seEscFrom, to: seEscTo, kind: "escalator", fee: MALL_ESCALATOR_FEE, label: "Down Escalator (3 coins)" },
    { from: neElevFrom, to: neElevTo, kind: "elevator", fee: MALL_ELEVATOR_FEE, label: "Glass Elevator Up (5 coins)" },
    { from: swElevFrom, to: swElevTo, kind: "elevator", fee: MALL_ELEVATOR_FEE, label: "Glass Elevator Down (5 coins)" },
    { from: westStairFrom, to: westStairs[0], kind: "stairs", fee: 0, label: "West Stairs (Free)" },
    { from: eastStairFrom, to: eastStairs[0], kind: "stairs", fee: 0, label: "East Stairs (Free)" },
  ];

  // Junction entries so fork popups show clear labels for Escalators & Elevators too
  const junctions: NonNullable<BoardDef["junctions"]> = [
    { from: nwEscFrom, to: nwEscTo, label: "Escalator Up (3 coins)" },
    { from: seEscFrom, to: seEscTo, label: "Escalator Down (3 coins)" },
    { from: neElevFrom, to: neElevTo, label: "Elevator Up (5 coins)" },
    { from: swElevFrom, to: swElevTo, label: "Elevator Down (5 coins)" },
  ];

  // Grand Prize Balloon spots (blue/red spaces across BOTH Floor 1 and Floor 2!)
  const prizeSpots = spaces
    .filter((s) => (s.type === "blue" || s.type === "red") && s.index !== 0)
    .map((s) => s.index);

  const elevators: MallElevatorDef[] = [
    {
      id: "ne",
      x: r2((spaces[neElevFrom].x + spaces[neElevTo].x) / 2),
      z: r2((spaces[neElevFrom].y + spaces[neElevTo].y) / 2),
      fromSpace: neElevFrom,
      toSpace: neElevTo,
      fromFloor: 1,
      toFloor: 2,
    },
    {
      id: "sw",
      x: r2((spaces[swElevFrom].x + spaces[swElevTo].x) / 2),
      z: r2((spaces[swElevFrom].y + spaces[swElevTo].y) / 2),
      fromSpace: swElevFrom,
      toSpace: swElevTo,
      fromFloor: 2,
      toFloor: 1,
    },
  ];

  const escalators: MallEscalatorDef[] = [
    {
      id: "nw",
      x0: spaces[nwEscFrom].x,
      z0: spaces[nwEscFrom].y,
      y0: MALL_FLOOR1_Y,
      // Terminate flush at the NW atrium balcony rim so treads never clip into the Level 2 slab
      x1: -18.8,
      z1: -14.1,
      y1: MALL_FLOOR2_Y,
      fromSpace: nwEscFrom,
      toSpace: nwEscTo,
    },
    {
      id: "se",
      // Start flush at the SE atrium balcony rim so treads never clip into the Level 2 slab
      x0: 18.8,
      z0: 14.1,
      y0: MALL_FLOOR2_Y,
      x1: spaces[seEscTo].x,
      z1: spaces[seEscTo].y,
      y1: MALL_FLOOR1_Y,
      fromSpace: seEscFrom,
      toSpace: seEscTo,
    },
  ];

  const def: BoardDef = {
    id: "bubble-gum-mall",
    name: "Bubble Gum Mall",
    spaces,
    loops: [f1Main, f2Balcony],
    branches,
    junctions,
    transitions,
    startIndex: 0,
    cam: { center: [0, 0], fit: 1.08 },
    next,
    walk: "graph",
    prizeSpots,
    prizeStart: f1Main[12],
    prizeStartRandom: true,
    theme: "mall",
    terrain: MALL_TERRAIN,
    skin: {
      npc: { name: "Mall Security Grumpus", short: "Grumpus" },
      shopTitle: "BUBBLE GUM BOUTIQUE",
      stamps: { shy: "Gumball", goomba: "Taffy", koopa: "Pop" },
      jackpot: "MALL SPREE",
      place: "mall",
    },
  };

  return { def, elevators, escalators };
}

const built = buildMallBoard();

export const bubbleGumMall: BoardDef = built.def;
export const MALL_ELEVATORS: readonly MallElevatorDef[] = built.elevators;
export const MALL_ESCALATORS: readonly MallEscalatorDef[] = built.escalators;
