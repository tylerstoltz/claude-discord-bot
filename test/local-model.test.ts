import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { mergeConfig, resolveCommand } from "../src/config.js";
import { blockImageReads } from "../src/agent/ai-client.js";
import { projectDirName, SessionManager } from "../src/agent/session-manager.js";
import { quietLogger } from "./helpers.js";

test("claudeCommand resolves from PATH or a path, and must be executable", () => {
  const dir = mkdtempSync(join(tmpdir(), "cmd-"));
  const tool = join(dir, "claude-test-wrapper");
  writeFileSync(tool, "#!/bin/sh\n");
  const oldPath = process.env.PATH;
  process.env.PATH = `${dir}:${oldPath}`;
  try {
    assert.throws(() => resolveCommand("claude-test-wrapper"), /not found or not executable/);
    chmodSync(tool, 0o755);
    assert.equal(resolveCommand("claude-test-wrapper"), tool);
    assert.equal(resolveCommand(tool), tool);
    assert.throws(() => resolveCommand("no-such-claude-command"), /not found/);
  } finally {
    process.env.PATH = oldPath;
  }
});

test("image reads are blocked for text-only models, other reads are not", async () => {
  const decide = async (file_path: string) => {
    const out: any = await blockImageReads(
      { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path } } as any,
      undefined,
      { signal: new AbortController().signal }
    );
    return out.hookSpecificOutput?.permissionDecision;
  };
  assert.equal(await decide("/pics/cat.png"), "deny");
  assert.equal(await decide("/pics/CAT.JPG"), "deny");
  assert.equal(await decide("/docs/a.pdf"), "deny");
  assert.equal(await decide("/docs/png.md"), undefined);
  assert.equal(mergeConfig({}).supportsImages, true, "images stay on by default");
});

test("/clear deletes the transcript from claudeConfigDir", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cfg-"));
  const project = join(dir, "projects", projectDirName(process.cwd()));
  mkdirSync(project, { recursive: true });
  const transcript = join(project, "sess-1.jsonl");
  writeFileSync(transcript, "{}");

  const sm = new SessionManager(mergeConfig({ sessionPersistPath: join(dir, "s.json"), claudeConfigDir: dir }), quietLogger);
  sm.getOrCreateSession("c").sdkSessionId = "sess-1";
  await sm.clearSession("c");
  assert.equal(existsSync(transcript), false);
});
