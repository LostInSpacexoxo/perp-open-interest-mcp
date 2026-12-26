import { server } from "./server.js";
export { exchanges } from "./venues.js";
export type { Venue } from "./venues.js";

/** Embedding always uses dry-run mode. Live orders require the CLI. */
export function createServer() {
  return server(false);
}
