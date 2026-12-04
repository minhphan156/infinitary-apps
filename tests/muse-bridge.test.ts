import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { build, mergeConfig } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../scripts/muse-bridge/server";
import config from "../scripts/muse-bridge/vite.config";

let dir: string;
let log: string;
let client: Client;
let transport: StdioClientTransport;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "muse-bridge-"));
  log = join(dir, "calls.jsonl");
  await build(
    mergeConfig(config, {
      configFile: false,
      build: { outDir: join(dir, "dist"), emptyOutDir: true },
    }),
  );
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "dir");
  const command = join(dir, "infinitary-axi");
  writeFileSync(command, '#!/bin/sh\nexec "$BRIDGE_NODE" "$BRIDGE_FIXTURE" "$@"\n', {
    mode: 0o755,
  });
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(dir, "dist/main.js")],
    env: {
      PATH: `${dir}:/usr/bin:/bin`,
      HOME: dir,
      BRIDGE_NODE: process.execPath,
      BRIDGE_FIXTURE: resolve("scripts/muse-bridge/fixture-command.cjs"),
      BRIDGE_LOG: log,
    },
  });
  client = new Client({ name: "bridge-fixture", version: "1" });
  await client.connect(transport);
});
afterAll(async () => {
  await client?.close();
  rmSync(dir, { recursive: true, force: true });
});

function calls(): string[][] {
  return readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
function body(answer: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  const content = answer.content as { type: string; text: string }[];
  const first = content[0];
  if (!first) throw new Error("Tool result has no content");
  return JSON.parse(first.text);
}

describe("approved Muse bridge", () => {
  it("publishes only the approved explicit tools and validates inputs", async () => {
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name)).toEqual([
      "note",
      "say",
      "project_list",
      "task_list",
      "task_search",
      "task_show",
      "card_list",
      "card_show",
      "watch",
    ]);
    expect(listed.tools.find((tool) => tool.name === "note")?.description).toContain("record");
    expect(listed.tools.find((tool) => tool.name === "say")?.description).toContain("check state");
    const bad = await client.callTool({ name: "watch", arguments: { seconds: 51 } });
    expect(bad.isError).toBe(true);
    expect(body(bad).error).toContain("Invalid input");
  });
  it("passes an ask once as one literal argument and returns its receipt", async () => {
    const answer = await client.callTool({
      name: "say",
      arguments: { text: 'A harmless "quoted" note; $(touch never)', project: "DEMO" },
    });
    expect(body(answer)).toEqual({ sent: "yes", to: "your first mate" });
    expect(answer.structuredContent).toEqual({ sent: "yes", to: "your first mate" });
    expect(calls()).toEqual([
      ["say", "--project", "DEMO", "--json", "--", 'A harmless "quoted" note; $(touch never)'],
    ]);
  });
  it("passes read operations and cursor filters through stdio", async () => {
    const task = await client.callTool({ name: "task_show", arguments: { key: "DEMO-1" } });
    expect(body(task)).toEqual({
      key: "DEMO-1",
      title: "Review a harmless note",
      status: "done",
      lane: "done",
      activity: "",
      goal: "Review a harmless note",
      outcome: "The note is ready.",
      blocked_by: [],
    });
    const watch = await client.callTool({
      name: "watch",
      arguments: { after: "cursor-41", seconds: 0, only: ["tasks", "cards"] },
    });
    expect(body(watch)).toEqual({ cursor: "next-42", changes: [{ channel: "inf:tasks" }] });
    const reloaded = await client.callTool({
      name: "watch",
      arguments: { after: "old-cursor", seconds: 0 },
    });
    expect(body(reloaded)).toEqual({ reloaded: true, cursor: "next-43", changes: [] });
    expect(calls().slice(-3)).toEqual([
      ["task", "show", "--full", "--json", "--", "DEMO-1"],
      ["watch", "--after", "cursor-41", "--for", "0", "--only", "tasks,cards", "--json"],
      ["watch", "--after", "old-cursor", "--for", "0", "--json"],
    ]);
  });
  it("maps the remaining read tools to their exact commands", async () => {
    const projects = await client.callTool({ name: "project_list" });
    const tasks = await client.callTool({
      name: "task_list",
      arguments: { project: "DEMO", lane: "done" },
    });
    const search = await client.callTool({
      name: "task_search",
      arguments: { query: "note with spaces" },
    });
    const cards = await client.callTool({ name: "card_list" });
    const card = await client.callTool({ name: "card_show", arguments: { id: "card-1" } });
    expect(body(projects).projects).toEqual([
      { key: "DEMO", name: "Notes", folder: "", runs_on: "" },
    ]);
    expect(body(tasks).tasks).toEqual([
      { key: "DEMO-1", title: "Review a harmless note", lane: "done", activity: "" },
    ]);
    expect(body(search).tasks).toEqual([
      { key: "DEMO-1", title: "Review a harmless note", status: "done", lane: "done" },
    ]);
    expect(body(cards).cards).toEqual([
      { id: "card-1", kind: "note", title: "A note", from: "first mate" },
    ]);
    expect(body(card)).toMatchObject({ id: "card-1", body: "The note is ready." });
    expect(calls().slice(-5)).toEqual([
      ["project", "list", "--json"],
      ["task", "list", "--project", "DEMO", "--lane", "done", "--json"],
      ["task", "search", "--json", "--", "note with spaces"],
      ["card", "list", "--json"],
      ["card", "show", "--full", "--json", "--", "card-1"],
    ]);
  });
  it("records an event with note and returns its id", async () => {
    const answer = await client.callTool({
      name: "note",
      arguments: { text: "A harmless note; $(touch never)" },
    });
    expect(body(answer)).toEqual({ id: "note-12345", recorded: true, rules: 3 });
    expect(answer.structuredContent).toEqual({ id: "note-12345", recorded: true, rules: 3 });
    expect(calls().slice(-1)).toEqual([[
      "note",
      "--json",
      "--",
      "A harmless note; $(touch never)",
    ]]);
  });
  it("returns a refusal and malformed JSON as errors without retrying", async () => {
    const refusal = await client.callTool({
      name: "task_search",
      arguments: { query: "unavailable" },
    });
    expect(refusal.isError).toBe(true);
    expect(body(refusal)).toMatchObject({ code: 1, output: "error: Infinitary is not running\n" });
    const bad = await client.callTool({ name: "task_search", arguments: { query: "broken-json" } });
    expect(bad.isError).toBe(true);
    expect(body(bad)).toEqual({ error: "Command returned invalid JSON", output: "{" });
    expect(calls().filter((args) => args.includes("unavailable"))).toHaveLength(1);
  });
  it("reports a missing command and a bounded command timeout", async () => {
    const slow = join(dir, "slow-command");
    writeFileSync(slow, "#!/bin/sh\nexec /bin/cat\n", { mode: 0o755 });
    for (const [command, timeout, expected] of [
      [join(dir, "missing-command"), 1000, { code: "ENOENT" }],
      [slow, 100, { killed: true, signal: "SIGTERM" }],
    ] as const) {
      const server = createServer(command, timeout);
      const local = new Client({ name: "error-fixture", version: "1" });
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await server.connect(serverSide);
      await local.connect(clientSide);
      try {
        const answer = await local.callTool({ name: "project_list" });
        expect(answer.isError).toBe(true);
        expect(body(answer)).toMatchObject(expected);
      } finally {
        await local.close();
        await server.close();
      }
    }
  });
});
