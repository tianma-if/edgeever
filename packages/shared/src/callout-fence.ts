export const CALLOUT_OPEN = /^ {0,3}:::(info|success|warning|tip)[ \t]*$/;

/** An example inside a callout can itself contain a delimiter or a shorter fence. */
function* delimiters(source: string, start: number) {
  let fence = "";
  for (let offset = start; offset < source.length;) {
    const newline = source.indexOf("\n", offset);
    const end = newline < 0 ? source.length : newline;
    const line = source.slice(offset, end);
    const run = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (run && run[1]!.startsWith(fence) && !run[2]!.trim()) fence = "";
    } else if (run && !(run[1]![0] === "`" && run[2]!.includes("`"))) {
      fence = run[1]!;
    } else if (CALLOUT_OPEN.test(line) || /^ {0,3}:::[ \t]*$/.test(line)) {
      yield { offset, end, line };
    }
    offset = end + 1;
  }
}

export const readCallout = (source: string) => {
  if (!/^ {0,3}:::/.test(source)) return;
  const first = source.indexOf("\n");
  if (first < 0) return;
  const variant = CALLOUT_OPEN.exec(source.slice(0, first))?.[1];
  if (!variant) return;

  // An unfinished opener must not consume the next complete directive.
  const close = delimiters(source, first + 1).next().value;
  if (!close || CALLOUT_OPEN.test(close.line)) return;
  return { variant, raw: source.slice(0, close.end), body: source.slice(first + 1, close.offset) };
};

/** A literal ::: typed in rich text must not end the block on the next parse. */
export const escapeCalloutBody = (source: string) => {
  if (!source.includes(":::")) return source;
  let result = "";
  let from = 0;
  for (const { offset, line } of delimiters(source, 0)) {
    const marker = offset + line.indexOf(":");
    result += source.slice(from, marker) + "\\";
    from = marker;
  }
  return result + source.slice(from);
};
