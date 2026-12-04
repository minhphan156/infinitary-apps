const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.BRIDGE_LOG, JSON.stringify(args) + "\n");
if (args.includes("unavailable")) {
  process.stdout.write("error: Infinitary is not running\n");
  process.exitCode = 1;
} else if (args.includes("broken-json")) {
  process.stdout.write("{");
} else if (args[0] === "note") {
  console.log(
    JSON.stringify({
      id: "note-12345",
      recorded: true,
      rules: 3,
    }),
  );
} else if (args[0] === "say") {
  console.log(JSON.stringify({ sent: "yes", to: "your first mate" }));
} else if (args[0] === "watch") {
  const response = args.includes("old-cursor")
    ? { reloaded: true, cursor: "next-43", changes: [] }
    : { cursor: "next-42", changes: [{ channel: "inf:tasks" }] };
  console.log(JSON.stringify(response));
} else if (args[0] === "task" && args[1] === "show") {
  console.log(
    JSON.stringify({
      key: "DEMO-1",
      title: "Review a harmless note",
      status: "done",
      lane: "done",
      activity: "",
      goal: "Review a harmless note",
      outcome: "The note is ready.",
      blocked_by: [],
    }),
  );
} else if (args[0] === "project") {
  console.log(
    JSON.stringify({
      projects: [{ key: "DEMO", name: "Notes", folder: "", runs_on: "" }],
      count: "1 of 1",
    }),
  );
} else if (args[0] === "card" && args[1] === "list") {
  console.log(
    JSON.stringify({
      cards: [{ id: "card-1", kind: "note", title: "A note", from: "first mate" }],
      count: "1 of 1",
    }),
  );
} else if (args[0] === "card") {
  console.log(
    JSON.stringify({
      id: "card-1",
      kind: "note",
      title: "A note",
      from: "first mate",
      body: "The note is ready.",
      actions: [],
      questions: [],
      thread: "0 replies",
    }),
  );
} else if (args[1] === "search") {
  console.log(
    JSON.stringify({
      tasks: [{ key: "DEMO-1", title: "Review a harmless note", status: "done", lane: "done" }],
      count: "1 of 1",
    }),
  );
} else {
  console.log(
    JSON.stringify({
      tasks: [{ key: "DEMO-1", title: "Review a harmless note", lane: "done", activity: "" }],
      count: "1 of 1",
    }),
  );
}
