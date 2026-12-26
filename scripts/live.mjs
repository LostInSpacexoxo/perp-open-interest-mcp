import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

if (process.env.PERP_OI_MCP_LIVE_DATA !== "1") {
  console.error(
    "Set PERP_OI_MCP_LIVE_DATA=1 to contact public exchange endpoints.",
  );
  process.exit(2);
}
execFileSync("npm", ["run", "build"], { stdio: "inherit" });
const { exchanges } = await import("../dist/index.js");
const client = new Client({ name: "public-data-check", version: "1" });
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["dist/cli.js"],
    }),
  );
  assert.equal((await client.listTools()).tools.length, 5);
  for (const name of [
    "get_open_interest",
    "get_funding_and_basis",
    "get_long_short_ratios",
    "scan_oi_divergence",
  ]) {
    const scan = name === "scan_oi_divergence";
    const response = await client.callTool({
      name,
      arguments: scan ? { symbols: ["BTC"] } : { symbol: "BTC" },
    });
    assert.ok(!response.isError);
    const { results, rankings } = response.structuredContent;
    assert.deepEqual(
      results.map((r) => r.exchange),
      exchanges,
    );
    let ok = 0;
    for (const row of results) {
      console.log(name, row.exchange, row.status, row.reason ?? "");
      if (row.status === "ok") {
        ok++;
        if (scan || name === "get_open_interest")
          assert.ok(row.contracts >= 0 && Number.isFinite(row.notionalUsd));
        if (scan || name === "get_funding_and_basis")
          assert.ok(
            Number.isFinite(row.fundingRate) && Number.isFinite(row.basisBps),
          );
        if (name === "get_long_short_ratios")
          assert.ok(Number.isFinite(row.longShortRatio));
      } else if (
        row.status !== "unsupported" &&
        !["Access restricted", "Rate limited"].includes(row.reason)
      ) {
        process.exitCode = 1;
      }
    }
    if (!ok || (scan && !rankings.funding.length)) process.exitCode = 1;
  }
} finally {
  await client.close();
}
