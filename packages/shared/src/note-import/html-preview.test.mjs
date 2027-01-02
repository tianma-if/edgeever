import { expect, test } from "bun:test";
import { buildHtmlNotePreview } from "./html-preview";

test("static HTML keeps styling and inline raster images but drops active elements and navigation", () => {
  const html = buildHtmlNotePreview(`<head><meta http-equiv=refresh content="0;url=//remote">
    <base href="//remote"><style>p { color:red }</style></head><body class="paper">
    <script>bad()</script><p onclick="bad()">A &amp; B</p>
    <a href="//remote" target="_top">link</a><iframe srcdoc="bad"></iframe>
    <form action="//remote"><input autofocus></form><img src="//remote" srcset="//remote">
    <img src="data:image/png;base64,AAAA"><svg><a href="//remote">bad</a></svg></body>`);
  expect(html).toContain("default-src 'none'");
  expect(html).toContain('<style>p { color:red }</style>');
  expect(html).toContain('<body class="paper">');
  expect(html).toContain('<p>A &amp; B</p>');
  expect(html).toContain('<a>link</a>');
  expect(html).toContain('<img src="data:image/png;base64,AAAA">');
  expect(html).not.toMatch(/remote|bad|<script|<iframe|<form|<input|<svg|refresh|onclick/);
});

test("markup in text and attributes remains inert after serialization", () => {
  const html = buildHtmlNotePreview('<span class="a&quot; onclick=&quot;bad">&lt;meta http-equiv="refresh"&gt;</span>');
  expect(html).toContain('class="a&quot; onclick=&quot;bad"');
  expect(html).toContain("&lt;meta");
});
