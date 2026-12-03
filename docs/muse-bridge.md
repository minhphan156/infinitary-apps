# Muse local bridge

The standalone bridge in `scripts/muse-bridge/` exposes a limited MCP stdio interface over the person's `infinitary-axi` command.
It has explicit tools for sending an ask, listing projects, listing, searching and reading tasks, listing and reading cards, and watching changes with a cursor for at most 50 seconds.
A send receipt confirms only that the message was sent, not that a task exists.
When watch says `reloaded`, reread current state rather than treating the cursor as continuous history.

Build the bridge with Node 24 or newer and the project's installed dependencies:

```sh
pnpm exec vite build --config scripts/muse-bridge/vite.config.ts
```

Configure an external MCP client to launch Node with the absolute path to `scripts/muse-bridge/dist/main.js` as its sole argument.
Its environment must make the installed `infinitary-axi` executable available on `PATH`.
The bridge uses the local door with the client's own authority; it carries no credential of its own and does not read the app's database or sessions.
The local door refuses programs started by the crew, so the bridge must be started by the person's external client, never by a crewmate.
The client must support MCP stdio and a response that may take up to 130 seconds when the local command cannot reach the app.
The command's own transport has a 120-second limit, so the bridge waits for it to stop before its outer timeout.
After a timed-out submission, check the task state rather than sending it again.
The app and its command must be enabled for requests to work.

The wrapper returns the command's parsed JSON and preserves failed exit status and output as an MCP tool error.
It reports malformed JSON, a missing executable and timeouts as errors, and never repeats a submission.
The fixture test `tests/muse-bridge.test.ts` exercises the actual stdio server without reaching the local door.
