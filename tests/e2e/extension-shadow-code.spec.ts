import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";

test.beforeEach(async ({ page }) => {
  const bundle = buildSync({
    stdin: {
      resolveDir: process.cwd() + "/apps/extension/src",
      contents: `
        import { includeShadowCode } from "./shadow-code";
        import { Readability } from "@mozilla/readability";
        import { createDocument } from "@mixmark-io/domino";
        import { platformHtmlMarkdown } from "./platform-clip";
        window.extract = source => {
          const doc = document.implementation.createHTMLDocument("Article");
          const copy = doc.body.appendChild(doc.importNode(source, true));
          const serializer = includeShadowCode(source, copy);
          const article = new Readability(doc, {charThreshold: 80, serializer}).parse();
          return platformHtmlMarkdown(createDocument(article.content).body, "https://example.org/");
        };
      `,
    },
    bundle: true, write: false, platform: "browser",
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
});

test("full-page extraction keeps visible open-root code in composed order", async ({ page }) => {
  await page.setContent(`<main><x-story role="main">
    <p slot="end">AFTER</p><pre><code>LIGHT</code></pre>
    <p slot="start">BEFORE</p><p slot="unused">UNASSIGNED</p>
  </x-story></main>`);
  const result = await page.evaluate(() => {
    const host = document.querySelector("x-story")!;
    const root = host.attachShadow({mode:"open"});
    root.innerHTML = `<slot name="start"></slot>
      <p>Paragraph with ordinary prose and an <a href="/item">existing link</a> that must survive extraction alongside the examples.</p>
      <x-example></x-example><slot></slot><slot name="end"></slot>
      <slot name="missing"><p>FALLBACK</p></slot><x-private></x-private>`;
    root.querySelector("x-private")!.attachShadow({mode:"closed"}).innerHTML = "<pre>PRIVATE</pre>";
    const nested = root.querySelector("x-example")!.attachShadow({mode:"open"});
    nested.innerHTML = `<style>.off { display:none }</style>
      <pre class="off">INACTIVE</pre><div hidden><pre>HIDDEN</pre></div>
      <pre aria-hidden="true">DUPLICATE</pre><pre style="visibility:hidden">INVISIBLE</pre>
      <pre><button>COPY</button><code class="language-js">  first<br><br>    second&#96;&#96;&#96;</code></pre>
      <pre>REPEAT</pre><pre>REPEAT</pre>`;
    const snapshot = () => [document.body.innerHTML, root.innerHTML, nested.innerHTML];
    const before = snapshot();
    const { extract } = window as Window & { extract(source: Element): string };
    const afterCapture = [extract(host), extract(document.querySelector("main")!)];
    const after = snapshot();
    const example = root.querySelector("x-example")!;
    const slot = document.createElement("slot");
    slot.name = "example";
    example.replaceWith(slot);
    example.slot = slot.name;
    host.prepend(example);
    afterCapture.push(extract(host));
    return { before, afterCapture, after };
  });
  expect(result.after).toEqual(result.before);
  for (const markdown of result.afterCapture) {
    expect(markdown).toContain("[existing link](https://example.org/item)");
    expect(markdown).toContain("````js\n  first\n\n    second```\n````");
    expect(markdown.match(/[A-Z]{3,}/g)).toEqual(["BEFORE", "REPEAT", "REPEAT", "LIGHT", "AFTER", "FALLBACK"]);
  }
});

test("only the displayed language is added and ordinary code stays unchanged", async ({ page }) => {
  await page.setContent(`<main>
    <p>Ordinary article prose must remain in the same position before the visible example and its explanation.</p>
    <pre><code class="language-js">  PLAIN\n\n    NEXT</code></pre>
    <x-tabs></x-tabs>
  </main>`);
  const result = await page.evaluate(() => {
    const { extract } = window as Window & { extract(source: Element): string };
    const main = document.querySelector("main")!;
    const ordinary = extract(main);
    const root = main.querySelector("x-tabs")!.attachShadow({ mode: "open" });
    root.innerHTML = `<section><pre class="language-js">JS<span style="opacity:0">SECRET</span></pre></section>
      <section hidden><pre class="language-python"><button>Copy</button>  PY<br><br>    END</pre></section>
      <x-caption><p slot="last">LAST</p><p slot="first">FIRST</p><p slot="hidden">HIDDEN</p></x-caption>`;
    root.querySelector("x-caption")!.attachShadow({ mode: "open" }).innerHTML =
      '<div hidden><slot name="hidden"></slot></div><slot name="first"></slot><slot name="last"></slot>';
    const javascript = extract(main);
    for (const panel of root.querySelectorAll("section")) panel.hidden = !panel.hidden;
    const python = extract(main);
    root.innerHTML = `<pre><code hidden class="language-python">PY</code><code class="language-js">JS</code></pre>`;
    const shared = extract(main);
    for (const code of root.querySelectorAll("code")) code.hidden = !code.hidden;
    return { ordinary, javascript, python, shared, switched: extract(main) };
  });
  expect(result.ordinary).toContain("```\n  PLAIN\n\n    NEXT\n```");
  expect(result.javascript).toBe(result.ordinary + "\n\n```js\nJS\n```\n\nFIRST\n\nLAST");
  expect(result.shared).toBe(result.ordinary + "\n\n```js\nJS\n```");
  expect(result.switched).toBe(result.ordinary + "\n\n```python\nPY\n```");
  expect(result.python).toBe(result.ordinary + "\n\n```python\n  PY\n\n    END\n```\n\nFIRST\n\nLAST");
});
