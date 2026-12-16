import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssetLightbox } from "./AssetLightbox.tsx";

const props = {
  open: true,
  close: () => {},
  slides: [{ src: "https://example.com/example.png", alt: "Example" }],
};

test("renders without overriding the lightbox portal defaults", () => {
  expect(() => renderToStaticMarkup(createElement(AssetLightbox, props))).not.toThrow();
});

test("renders with a restricted portal container", () => {
  expect(() => renderToStaticMarkup(createElement(AssetLightbox, { ...props, locked: true }))).not.toThrow();
});
