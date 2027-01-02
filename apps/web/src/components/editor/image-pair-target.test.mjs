import { describe, expect, test } from "bun:test";
import { resolveImagePairSide } from "./image-pair-target";

const image = { left: 100, right: 500, top: 200, bottom: 440 };
const at = (x, y, previous) => resolveImagePairSide({ x, y }, image, previous);

describe("image pair hot zones", () => {
  test("inner edges and all blank space in the row mean side by side", () => {
    for (const y of [201, 320, 439]) {
      for (const x of [430, 499, 540, 2000]) expect(at(x, y)).toBe("right");
      for (const x of [170, 101, 60, -50]) expect(at(x, y)).toBe("left");
    }
  });
  test("the middle of the image and everything above or below the row still reorder", () => {
    for (const y of [210, 430]) expect(at(300, y)).toBeNull();
    for (const x of [60, 300, 540]) for (const y of [199, 441]) expect(at(x, y)).toBeNull();
  });
  test("an active side survives small movement across its boundary", () => {
    expect(at(415, 320)).toBeNull();
    expect(at(415, 320, "right")).toBe("right");
    expect(at(185, 320, "left")).toBe("left");
    expect(at(540, 448, "right")).toBe("right");
    expect(at(540, 455, "right")).toBeNull();
  });
  test("narrow images keep a usable middle for reordering", () => {
    const narrow = { left: 0, right: 144, top: 0, bottom: 300 };
    expect([20, 72, 124].map((x) => resolveImagePairSide({ x, y: 150 }, narrow))).toEqual(["left", null, "right"]);
  });
});
