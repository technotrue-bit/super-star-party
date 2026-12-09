// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

vi.mock("./sound", () => ({ sfx: () => undefined }));

describe("button", () => {
  it("a double tap is one click: a second click within 250 ms is dropped", async () => {
    const { button } = await import("./button");
    let clicks = 0;
    const b = button({ label: "GO", onClick: () => clicks++ });
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(1000);
    b.el.click();
    now.mockReturnValue(1100);
    b.el.click();
    expect(clicks).toBe(1);
    now.mockReturnValue(1300);
    b.el.click();
    expect(clicks).toBe(2);
    b.destroy();
    now.mockRestore();
  });
});
