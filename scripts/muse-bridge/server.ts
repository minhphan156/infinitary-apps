import { execFile } from "node:child_process";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import Ajv from "ajv";
import { hostEnv } from "../../src/core/hostEnv";

type Input = Record<string, unknown>;
type Tool = {
  name: string;
  description: string;
  inputSchema: ReturnType<typeof schema>;
  args: (input: Input) => string[];
};
const text = { type: "string", minLength: 1 };
const optionalText = (input: Input, name: string, flag: string): string[] =>
  input[name] === undefined ? [] : [flag, input[name] as string];
const schema = (properties: object, required: string[] = []) => ({
  type: "object" as const,
  properties,
  required,
  additionalProperties: false,
});

const tools: Tool[] = [
  {
    name: "note",
    description:
      "Record an event. A receipt confirms it was recorded, not that rules caught it.",
    inputSchema: schema({ text }, ["text"]),
    args: (i) => ["note", "--json", "--", i.text as string],
  },
  {
    name: "say",
    description:
      "Send an ask to the first mate. A receipt does not mean a task was created. After a timeout, check state rather than sending again.",
    inputSchema: schema({ text, project: text, task: text, card: text }, ["text"]),
    args: (i) => [
      "say",
      ...optionalText(i, "project", "--project"),
      ...optionalText(i, "task", "--task"),
      ...optionalText(i, "card", "--card"),
      "--json",
      "--",
      i.text as string,
    ],
  },
  {
    name: "project_list",
    description: "List projects.",
    inputSchema: schema({}),
    args: () => ["project", "list", "--json"],
  },
  {
    name: "task_list",
    description: "List tasks.",
    inputSchema: schema({
      project: text,
      lane: { type: "string", enum: ["waiting", "working", "queued", "backlog", "done"] },
    }),
    args: (i) => [
      "task",
      "list",
      ...optionalText(i, "project", "--project"),
      ...optionalText(i, "lane", "--lane"),
      "--json",
    ],
  },
  {
    name: "task_search",
    description: "Search tasks by words.",
    inputSchema: schema({ query: text }, ["query"]),
    args: (i) => ["task", "search", "--json", "--", i.query as string],
  },
  {
    name: "task_show",
    description: "Read a task and its result.",
    inputSchema: schema({ key: text }, ["key"]),
    args: (i) => ["task", "show", "--full", "--json", "--", i.key as string],
  },
  {
    name: "card_list",
    description: "List open cards.",
    inputSchema: schema({}),
    args: () => ["card", "list", "--json"],
  },
  {
    name: "card_show",
    description: "Read an open card.",
    inputSchema: schema({ id: text }, ["id"]),
    args: (i) => ["card", "show", "--full", "--json", "--", i.id as string],
  },
  {
    name: "watch",
    description:
      "Watch for changes after a cursor. If reloaded is true, reread state; history is not continuous.",
    inputSchema: schema({
      after: text,
      seconds: { type: "number", minimum: 0, maximum: 50 },
      only: {
        type: "array",
        items: { type: "string", enum: ["cards", "tasks", "activity", "allowance"] },
        minItems: 1,
        uniqueItems: true,
      },
    }),
    args: (i) => [
      "watch",
      ...optionalText(i, "after", "--after"),
      ...(i.seconds === undefined ? [] : ["--for", String(i.seconds)]),
      ...(i.only === undefined ? [] : ["--only", (i.only as string[]).join(",")]),
      "--json",
    ],
  },
];

export function createServer(command = "infinitary-axi", timeout = 130_000): Server {
  const server = new Server(
    { name: "infinitary-muse-bridge", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map(({ args: _args, ...tool }) => tool),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const tool = tools.find((entry) => entry.name === params.name);
    if (!tool) return result({ error: "Unknown tool" }, true);
    const input = (params.arguments ?? {}) as Input;
    const validation = validate(tool.inputSchema, input);
    if (validation) return result({ error: validation }, true);
    return invoke(command, tool.args(input), timeout);
  });
  return server;
}

const ajv = new Ajv();
function validate(schemaValue: object, input: Input): string | undefined {
  const check = ajv.compile(schemaValue);
  return check(input) ? undefined : `Invalid input: ${ajv.errorsText(check.errors)}`;
}

function result(value: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    ...(value !== null && typeof value === "object" && !Array.isArray(value)
      ? { structuredContent: value }
      : {}),
    ...(isError ? { isError: true } : {}),
  };
}

function invoke(
  command: string,
  args: string[],
  timeout: number,
): Promise<ReturnType<typeof result>> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { env: hostEnv(), timeout, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        let data: unknown;
        try {
          data = JSON.parse(stdout);
        } catch {
          data = undefined;
        }
        if (error) {
          resolve(
            result(
              {
                error: "Command failed",
                code: error.code ?? null,
                signal: error.signal ?? null,
                killed: error.killed,
                output: data ?? stdout,
                stderr,
              },
              true,
            ),
          );
        } else if (data === undefined) {
          resolve(result({ error: "Command returned invalid JSON", output: stdout }, true));
        } else resolve(result(data));
      },
    );
  });
}

export async function main(): Promise<void> {
  await createServer().connect(new StdioServerTransport());
}
