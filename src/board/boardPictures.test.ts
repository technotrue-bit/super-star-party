import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { boardIds } from "./registry";
import { boardPictureUrl } from "./boardPictures";

describe("board pictures", () => {
  it("has a ready-made picture for every board (run tools/capture-board-pictures.mjs)", () => {
    const missing = boardIds().filter((id) => !existsSync(join(process.cwd(), "public", "boards", `${id}.webp`)));
    expect(missing).toEqual([]);
  });

  it("serves each picture from the boards folder", () => {
    for (const id of boardIds()) expect(boardPictureUrl(id)).toMatch(new RegExp(`boards/${id}\\.webp$`));
  });
});
