import { runMigrations } from "./migrate/run.js";

runMigrations({
  info: (message) => console.log(message),
  warn: (message) => console.warn(message),
}).catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
