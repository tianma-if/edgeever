import { common, createLowlight } from "lowlight";
import applescript from "highlight.js/lib/languages/applescript";
import armasm from "highlight.js/lib/languages/armasm";
import awk from "highlight.js/lib/languages/awk";
import clojure from "highlight.js/lib/languages/clojure";
import cmake from "highlight.js/lib/languages/cmake";
import coffeescript from "highlight.js/lib/languages/coffeescript";
import crystal from "highlight.js/lib/languages/crystal";
import dart from "highlight.js/lib/languages/dart";
import django from "highlight.js/lib/languages/django";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import dos from "highlight.js/lib/languages/dos";
import elixir from "highlight.js/lib/languages/elixir";
import elm from "highlight.js/lib/languages/elm";
import erlang from "highlight.js/lib/languages/erlang";
import fortran from "highlight.js/lib/languages/fortran";
import fsharp from "highlight.js/lib/languages/fsharp";
import glsl from "highlight.js/lib/languages/glsl";
import gradle from "highlight.js/lib/languages/gradle";
import groovy from "highlight.js/lib/languages/groovy";
import handlebars from "highlight.js/lib/languages/handlebars";
import haskell from "highlight.js/lib/languages/haskell";
import http from "highlight.js/lib/languages/http";
import julia from "highlight.js/lib/languages/julia";
import latex from "highlight.js/lib/languages/latex";
import lisp from "highlight.js/lib/languages/lisp";
import matlab from "highlight.js/lib/languages/matlab";
import nginx from "highlight.js/lib/languages/nginx";
import nim from "highlight.js/lib/languages/nim";
import nix from "highlight.js/lib/languages/nix";
import ocaml from "highlight.js/lib/languages/ocaml";
import powershell from "highlight.js/lib/languages/powershell";
import prolog from "highlight.js/lib/languages/prolog";
import properties from "highlight.js/lib/languages/properties";
import protobuf from "highlight.js/lib/languages/protobuf";
import scala from "highlight.js/lib/languages/scala";
import scheme from "highlight.js/lib/languages/scheme";
import tcl from "highlight.js/lib/languages/tcl";
import twig from "highlight.js/lib/languages/twig";
import vbscript from "highlight.js/lib/languages/vbscript";
import verilog from "highlight.js/lib/languages/verilog";
import vhdl from "highlight.js/lib/languages/vhdl";
import vim from "highlight.js/lib/languages/vim";
import x86asm from "highlight.js/lib/languages/x86asm";

export const CODE_BLOCK_LANGUAGE_ALIASES: Record<string, string> = {
  text: "plaintext",
  txt: "plaintext",
  plain: "plaintext",
  none: "plaintext",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  fish: "bash",
  shellscript: "bash",
  console: "bash",
  terminal: "bash",
  h: "c",
  cs: "csharp",
  "c#": "csharp",
  dotnet: "csharp",
  "c++": "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  hxx: "cpp",
  golang: "go",
  htm: "html",
  xhtml: "html",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsonc: "json",
  json5: "json",
  kt: "kotlin",
  kts: "kotlin",
  md: "markdown",
  mkd: "markdown",
  mkdn: "markdown",
  mdown: "markdown",
  mdx: "markdown",
  mmd: "mermaid",
  objc: "objectivec",
  "obj-c": "objectivec",
  "objective-c": "objectivec",
  mm: "objectivec",
  phtml: "php",
  py: "python",
  py3: "python",
  python3: "python",
  rb: "ruby",
  rs: "rust",
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  yml: "yaml",
  toml: "ini",
  cfg: "ini",
  conf: "ini",
  docker: "dockerfile",
  ps1: "powershell",
  pwsh: "powershell",
  fs: "fsharp",
  fsx: "fsharp",
  hs: "haskell",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  clj: "clojure",
  cljs: "clojure",
  cljc: "clojure",
  edn: "clojure",
  sc: "scala",
  jl: "julia",
  tex: "latex",
  proto: "protobuf",
  bat: "dos",
  cmd: "dos",
  batch: "dos",
  vbs: "vbscript",
  asm: "x86asm",
  nasm: "x86asm",
  arm: "armasm",
  arm64: "armasm",
  gql: "graphql",
  make: "makefile",
  mk: "makefile",
  jinja: "django",
  jinja2: "django",
  hbs: "handlebars",
  mustache: "handlebars",
  coffee: "coffeescript",
  rscript: "r",
  octave: "matlab",
};

const EXTRA_CODE_BLOCK_GRAMMARS = {
  applescript,
  armasm,
  awk,
  clojure,
  cmake,
  coffeescript,
  crystal,
  dart,
  django,
  dockerfile,
  dos,
  elixir,
  elm,
  erlang,
  fortran,
  fsharp,
  glsl,
  gradle,
  groovy,
  handlebars,
  haskell,
  http,
  julia,
  latex,
  lisp,
  matlab,
  nginx,
  nim,
  nix,
  ocaml,
  powershell,
  prolog,
  properties,
  protobuf,
  scala,
  scheme,
  tcl,
  twig,
  vbscript,
  verilog,
  vhdl,
  vim,
  x86asm,
};

const resolveCodeBlockLowlightLanguage = (
  lowlight: ReturnType<typeof createLowlight>,
  language: unknown,
): string | null => {
  if (typeof language !== "string") {
    return null;
  }

  const normalized = language.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const mapped = Object.hasOwn(CODE_BLOCK_LANGUAGE_ALIASES, normalized)
    ? CODE_BLOCK_LANGUAGE_ALIASES[normalized]
    : normalized;
  if (lowlight.registered(mapped)) {
    return mapped;
  }

  return lowlight.registered(normalized) ? normalized : null;
};

export const createCodeBlockLowlight = () => {
  const lowlight = createLowlight({ ...common, ...EXTRA_CODE_BLOCK_GRAMMARS });

  return {
    ...lowlight,
    registered: (aliasOrName: string) =>
      resolveCodeBlockLowlightLanguage(lowlight, aliasOrName) !== null,
    highlight: (
      language: string,
      value: string,
      options?: Parameters<typeof lowlight.highlight>[2],
    ) => {
      const resolved = resolveCodeBlockLowlightLanguage(lowlight, language);
      return lowlight.highlight(resolved ?? language, value, options);
    },
    // TipTap calls highlightAuto for unregistered languages, including Mermaid
    // and our front-matter node. Guessing across every grammar blocks note
    // switching on the main thread. Keep their text and language untouched;
    // only omit syntax decorations when the language is not supported.
    highlightAuto: (value: string) => lowlight.highlight("plaintext", value),
  };
};
