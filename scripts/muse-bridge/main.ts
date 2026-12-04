import { main } from "./server";

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
