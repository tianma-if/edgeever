import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

const workbenchDir = new URL("./", import.meta.url);
const componentFiles = readdirSync(workbenchDir)
  .filter((name) => name.endsWith(".tsx"))
  .sort();

describe("workbench UI guardrails", () => {
  test("keeps all workbench components free of brand green and native HTML title tooltips", () => {
    const forbiddenGreenPattern = /(?:emerald|green)-\d|--brand-green|#16a06e|#12c578|#36d98e/i;
    const nativeTitleAttrPattern = /\btitle=\{|\btitle="/;
    const greenViolations = [];
    const titleViolations = [];

    for (const file of componentFiles) {
      const source = readFileSync(new URL(file, workbenchDir), "utf8");
      const greenMatch = source.match(forbiddenGreenPattern);
      if (greenMatch) greenViolations.push(`${file}: ${greenMatch[0]}`);
      // Ignore `title=` props passed to our own shell component (`<WorkbenchWidgetShell title=...`);
      // ensure raw button/div/span elements do not use native HTML `title`.
      const nativeElementLines = source.split("\n").filter((line) =>
        /(?:<(?:button|a|div|span|article|header|section|li)\b|<(?:Button|TooltipTrigger)\b)/.test(line) &&
        nativeTitleAttrPattern.test(line),
      );
      if (nativeElementLines.length > 0) titleViolations.push(`${file}: ${nativeElementLines.join(" | ")}`);
    }

    expect(componentFiles.length).toBeGreaterThanOrEqual(5);
    expect(greenViolations).toEqual([]);
    expect(titleViolations).toEqual([]);
  });

  test("isolates plugin widgets inside an error boundary", () => {
    const shellSource = readFileSync(new URL("./WorkbenchWidgetShell.tsx", workbenchDir), "utf8");
    expect(shellSource).toContain("class WorkbenchWidgetErrorBoundary");
    expect(shellSource).toContain("getDerivedStateFromError");
  });
});
