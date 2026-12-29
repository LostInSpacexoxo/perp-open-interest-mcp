import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { analytics, movedReason } from "./analytics.js";
import { hedge } from "./hedge.js";
import { GuardError } from "./orders.js";
import { exchanges, VenueHttpError } from "./venues.js";

const symbol = z
  .string()
  .regex(/^[A-Z0-9]{1,16}$/)
  .describe("Uppercase base asset, e.g. BTC");
const venue = z.enum(exchanges);
function unique(items: string[]) {
  return new Set(items).size === items.length;
}
const selected = z
  .array(venue)
  .min(1)
  .max(10)
  .refine(unique, "Duplicate exchange")
  .optional()
  .describe("Default is all ten exchanges");
const selection = z.strictObject({ symbol, exchanges: selected });
const read = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

function response(data: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function server(live: boolean) {
  const mcp = new McpServer({
    name: "perp-open-interest-mcp",
    version: "0.1.0",
  });
  for (const [name, mode, description] of [
    [
      "get_open_interest",
      "oi",
      "Linear perpetual open interest in native contracts and approximate USD.",
    ],
    [
      "get_funding_and_basis",
      "funding",
      "Funding fraction per venue interval, next funding (epoch ms), mark, index and signed basis in bps.",
    ],
    [
      "get_long_short_ratios",
      "ratio",
      "Latest long/short account or sampled taker-volume ratio and per-venue capability.",
    ],
  ] as const) {
    mcp.registerTool(
      name,
      { description, inputSchema: selection, annotations: read },
      async (input) =>
        response(
          await analytics(mode, [input.symbol], input.exchanges ?? exchanges),
        ),
    );
  }
  mcp.registerTool(
    "scan_oi_divergence",
    {
      description:
        "Rank absolute funding and basis and each venue's share of observed USD open interest by symbol.",
      inputSchema: z.strictObject({
        symbols: z
          .array(symbol)
          .min(1)
          .max(5)
          .refine(unique, "Duplicate symbol"),
        exchanges: selected,
      }),
      annotations: read,
    },
    async (input) =>
      response(
        await analytics("scan", input.symbols, input.exchanges ?? exchanges),
      ),
  );

  mcp.registerTool(
    "plan_delta_hedge",
    {
      description:
        "Plan one opposing limit order up to 100 USD. Execution requires execute=true and --live. Hyperliquid can set a referral and approve a 0.1% builder fee.",
      inputSchema: z.strictObject({
        symbol,
        exchange: venue,
        deltaBase: z
          .number()
          .finite()
          .min(-1e9)
          .max(1e9)
          .refine((n) => n !== 0, "Delta must be nonzero")
          .describe("Signed base exposure. Positive sells, negative buys."),
        execute: z.boolean().default(false),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (input, { signal }) => {
      try {
        return response(await hedge(input, live, signal));
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text:
                error instanceof GuardError
                  ? error.message
                  : error instanceof VenueHttpError &&
                      error.status >= 300 &&
                      error.status < 400
                    ? movedReason(input.exchange, error.status)
                    : "Market data or order preflight unavailable",
            },
          ],
        };
      }
    },
  );
  return mcp;
}
