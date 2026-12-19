import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { parseHTML } from "linkedom";

const GLOBAL_KEYS = ["window", "document", "setTimeout"];
const originalDescriptors = new Map(GLOBAL_KEYS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;
const linkedomWindow = parseHTML("<!DOCTYPE html><html><head></head><body></body></html>");
linkedomWindow.setTimeout = (callback) => { callback(); return 0; };
globalThis.window = linkedomWindow;
globalThis.document = linkedomWindow.document;

const createdBlobs = [];
const clicks = [];
let originalCreateElement;
const revoke = [];

const installDownloadStubs = () => {
  createdBlobs.length = 0;
  clicks.length = 0;
  revoke.length = 0;
  URL.createObjectURL = (blob) => {
    createdBlobs.push(blob);
    return `blob:https://notes.example/source-${createdBlobs.length}`;
  };
  URL.revokeObjectURL = (url) => revoke.push(url);
  originalCreateElement = document.createElement.bind(document);
  document.createElement = (tag) => {
    const element = originalCreateElement(tag);
    if (tag === "a") {
      element.click = () => clicks.push({
        href: element.href,
        download: decodeURIComponent(element.download),
        hidden: element.hidden,
        attached: element.parentNode === document.body,
      });
    }
    return element;
  };
};

const removeDownloadStubs = () => {
  if (originalCreateElement) document.createElement = originalCreateElement;
  originalCreateElement = undefined;
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
};

afterEach(() => {
  removeDownloadStubs();
  document.body.innerHTML = "";
});

afterAll(() => {
  for (const [key, descriptor] of originalDescriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

describe("HTML note source export", () => {
  test("downloads the decoded original source verbatim, never the envelope or a wrapper", async () => {
    const { downloadHtmlNoteSource } = await import("./html-source-export.ts");
    installDownloadStubs();
    const source = [
      "<!DOCTYPE html>",
      "<html lang=\"zh-CN\">",
      "<head><style>.card { color: #16a06e; }</style></head>",
      "<body>",
      "  <main class=\"card\">原始源码 &amp; entities</main>",
      "  <script>",
      "    const marker = '</html>';",
      "    window.value = marker;",
      "  </script>",
      "</body>",
      "</html>",
    ].join("\n");

    const filename = await downloadHtmlNoteSource(source, {
      height: 880,
      title: "Report: draft / final?",
      fallbackTitle: "Untitled",
    });

    expect(filename).toBe("Report- draft - final-.html");
    expect(createdBlobs).toHaveLength(1);
    expect(createdBlobs[0].type).toBe("text/html;charset=utf-8");
    expect(await createdBlobs[0].text()).toBe(source);
    expect(await createdBlobs[0].text()).not.toContain("edgeever-html-v1:");
    expect(await createdBlobs[0].text()).not.toContain("data:application/octet-stream");
    expect(clicks).toEqual([{
      href: "blob:https://notes.example/source-1",
      download: "Report- draft - final-.html",
      hidden: true,
      attached: true,
    }]);
    expect(document.body.querySelector("a")).toBeNull();
    expect(revoke).toEqual(["blob:https://notes.example/source-1"]);
  });

  test("uses the fallback filename when the title sanitizes to nothing", async () => {
    const { downloadHtmlNoteSource } = await import("./html-source-export.ts");
    installDownloadStubs();
    const filename = await downloadHtmlNoteSource("<p>ok</p>", { height: 720, title: " ... ", fallbackTitle: "Untitled" });
    expect(filename).toBe("Untitled.html");
    expect(await createdBlobs[0].text()).toBe("<p>ok</p>");
  });

  test("rejects empty, whitespace-only and oversized source without starting a download", async () => {
    const { downloadHtmlNoteSource } = await import("./html-source-export.ts");
    installDownloadStubs();
    for (const source of ["", " \n\t "]) {
      await expect(downloadHtmlNoteSource(source, { height: 720, title: "Empty", fallbackTitle: "Untitled" })).rejects.toThrow("Empty HTML source");
    }
    await expect(downloadHtmlNoteSource(`<p>${"x".repeat(1_000_001)}</p>`, { height: 720, title: "Huge", fallbackTitle: "Untitled" })).rejects.toThrow();
    expect(createdBlobs).toHaveLength(0);
    expect(clicks).toHaveLength(0);
  });
});
