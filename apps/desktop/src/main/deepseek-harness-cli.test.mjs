import { describe, expect, test } from "bun:test";
import { createAcpSpawnPlan, resolveAcpCommand } from "./acp-host.mjs";

const memoryWinDeps = (files, { pathEnv = "", env = {}, home = "C:\\Users\\dev", links = {} } = {}) => ({
  platform: "win32",
  home,
  env,
  pathEnv,
  statSync: (file) => {
    if (!Object.hasOwn(files, file)) throw Object.assign(new Error(`ENOENT: ${file}`), { code: "ENOENT" });
    return { isFile: () => true };
  },
  accessSync: (file) => {
    if (!Object.hasOwn(files, file)) throw Object.assign(new Error(`ENOENT: ${file}`), { code: "ENOENT" });
  },
  existsSync: (file) => Object.hasOwn(files, file),
  realpathSync: (file) => links[file] ?? file,
  readFileSync: (file) => {
    if (!Object.hasOwn(files, file)) throw Object.assign(new Error(`ENOENT: ${file}`), { code: "ENOENT" });
    return files[file];
  },
  readdirSync: () => [],
});

describe("Windows DeepSeek Harness dsh.cmd resolution", () => {
  test("resolves official Electron dsh.cmd directly with ELECTRON_RUN_AS_NODE=1 and shell: false", () => {
    const root = "C:\\Users\\dev\\AppData\\Local\\Programs\\DeepSeek Harness";
    const bin = `${root}\\cli\\bin`;
    const exe = `${root}\\DeepSeek Harness.exe`;
    const cli = `${root}\\cli\\lib\\cli.js`;
    const shim = [
      "@echo off",
      "setlocal",
      'set "ELECTRON_RUN_AS_NODE=1"',
      '"%~dp0..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\lib\\cli.js" %*',
      "endlocal",
      "",
    ].join("\r\n");

    const resolved = resolveAcpCommand(
      { id: "deepseekHarness" },
      memoryWinDeps({
        [`${bin}\\dsh.cmd`]: shim,
        [exe]: "",
        [cli]: "",
      }, { pathEnv: bin }),
    );

    expect(resolved).toEqual({
      ok: true,
      command: {
        command: exe,
        args: ["--expose-internals", cli, "--profile", "acp"],
        env: { ELECTRON_RUN_AS_NODE: "1" },
      },
    });
    const plan = createAcpSpawnPlan(resolved.command, "/tmp/workspace");
    expect(plan.options.shell).toBe(false);
    expect(plan.options.env.ELECTRON_RUN_AS_NODE).toBe("1");
  });

  test("resolves npm-style dsh.cmd using Node without cmd.exe", () => {
    const npmDir = "C:\\Users\\dev\\AppData\\Roaming\\npm";
    const nodeExe = "C:\\Program Files\\nodejs\\node.exe";
    const cli = `${npmDir}\\node_modules\\deepseek-harness\\bin\\cli.js`;
    const npmShim = [
      "@ECHO off",
      "GOTO start",
      ":find_dp0",
      "SET dp0=%~dp0",
      "EXIT /b",
      ":start",
      "SETLOCAL",
      "CALL :find_dp0",
      'IF EXIST "%dp0%\\node.exe" (',
      '  SET "_prog=%dp0%\\node.exe"',
      ") ELSE (",
      '  SET "_prog=node"',
      "  SET PATHEXT=%PATHEXT:;.JS;=;%",
      ")",
      'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\deepseek-harness\\bin\\cli.js" %*',
      "",
    ].join("\r\n");

    const resolved = resolveAcpCommand(
      { id: "deepseekHarness" },
      memoryWinDeps({
        [`${npmDir}\\dsh.cmd`]: npmShim,
        [cli]: "",
        [nodeExe]: "",
      }, {
        pathEnv: npmDir,
        env: { PROGRAMFILES: "C:\\Program Files" },
      }),
    );

    expect(resolved).toEqual({
      ok: true,
      command: {
        command: nodeExe,
        args: [cli, "--profile", "acp"],
      },
    });
  });

  test("prefers dsh.exe when both dsh.exe and dsh.cmd exist", () => {
    const bin = "C:\\Tools\\dsh\\bin";
    const exe = `${bin}\\dsh.exe`;
    const resolved = resolveAcpCommand(
      { id: "deepseekHarness" },
      memoryWinDeps({
        [exe]: "",
        [`${bin}\\dsh.cmd`]: "@echo off\r\necho custom\r\n",
      }, { pathEnv: bin }),
    );

    expect(resolved).toEqual({
      ok: true,
      command: { command: exe, args: ["--profile", "acp"] },
    });
  });

  test("reports unsupported_cmd_shim instead of not_installed when dsh.cmd cannot be safely parsed", () => {
    const bin = "C:\\Tools\\dsh\\bin";
    const resolved = resolveAcpCommand(
      { id: "deepseekHarness" },
      memoryWinDeps({
        [`${bin}\\dsh.cmd`]: '@echo off\r\ncall "%~dp0\\other.cmd" %*\r\n',
      }, { pathEnv: bin }),
    );

    expect(resolved).toEqual({
      ok: false,
      state: "failed",
      detail: "unsupported_cmd_shim",
    });
  });

  test("reports unsupported_cmd_shim when parsed target exe or js entry is missing", () => {
    const bin = "C:\\Users\\dev\\cli\\bin";
    const shim = [
      "@echo off",
      'set "ELECTRON_RUN_AS_NODE=1"',
      '"%~dp0..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\lib\\cli.js" %*',
    ].join("\r\n");

    const resolved = resolveAcpCommand(
      { id: "deepseekHarness" },
      memoryWinDeps({
        [`${bin}\\dsh.cmd`]: shim,
      }, { pathEnv: bin }),
    );

    expect(resolved).toEqual({
      ok: false,
      state: "failed",
      detail: "unsupported_cmd_shim",
    });
  });

  test("continues past an unparseable earlier shim to a valid later dsh.cmd", () => {
    const badBin = "C:\\First\\bin";
    const goodRoot = "C:\\Second\\DeepSeek Harness";
    const goodBin = `${goodRoot}\\cli\\bin`;
    const exe = `${goodRoot}\\DeepSeek Harness.exe`;
    const cli = `${goodRoot}\\cli\\lib\\cli.js`;

    const resolved = resolveAcpCommand(
      { id: "deepseekHarness" },
      memoryWinDeps({
        [`${badBin}\\dsh.cmd`]: "@echo off\r\nfor /f %%i in ('dir') do echo %%i\r\n",
        [`${goodBin}\\dsh.cmd`]: '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"%~dp0..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\lib\\cli.js" %*\r\n',
        [exe]: "",
        [cli]: "",
      }, { pathEnv: `${badBin};${goodBin}` }),
    );

    expect(resolved).toEqual({
      ok: true,
      command: {
        command: exe,
        args: ["--expose-internals", cli, "--profile", "acp"],
        env: { ELECTRON_RUN_AS_NODE: "1" },
      },
    });
  });

  test("reports not_installed when neither dsh.exe nor dsh.cmd exists on PATH", () => {
    const resolved = resolveAcpCommand(
      { id: "deepseekHarness" },
      memoryWinDeps({}, { pathEnv: "C:\\Empty\\bin" }),
    );

    expect(resolved).toEqual({
      ok: false,
      state: "not_installed",
    });
  });
});
