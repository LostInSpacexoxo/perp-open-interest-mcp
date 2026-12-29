import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

if (process.env.PERP_OI_MCP_LIVE_DATA !== "1") {
  console.error(
    "Set PERP_OI_MCP_LIVE_DATA=1 to contact public exchange endpoints.",
  );
  process.exit(2);
}
const {
  values: { loopback },
} = parseArgs({ options: { loopback: { type: "boolean" } } });
execFileSync("npm", ["run", "build"], { stdio: "inherit" });
const { exchanges } = await import("../dist/index.js");
const mock = loopback
  ? await (await import("../test/fixtures.mjs")).fixture()
  : undefined;
console.log(loopback ? "Loopback fixtures only" : "Public exchange endpoints");
const client = new Client({ name: "public-data-check", version: "1" });
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: loopback
        ? ["--import", "./test/redirect.mjs", "dist/cli.js"]
        : ["dist/cli.js"],
      env: loopback ? { FIXTURE_PORT: mock.port } : {},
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
      console.log(
        [name, row.exchange, row.status, row.reason].filter(Boolean).join(" "),
      );
      if (row.status === "ok") {
        ok++;
        if (scan || name === "get_open_interest")
          assert.ok(
            Number.isFinite(row.contracts) &&
              row.contracts >= 0 &&
              Number.isFinite(row.notionalUsd) &&
              row.notionalUsd >= 0,
          );
        if (scan || name === "get_funding_and_basis")
          assert.ok(
            Number.isFinite(row.fundingRate) && Number.isFinite(row.basisBps),
          );
        if (name === "get_long_short_ratios")
          assert.ok(Number.isFinite(row.longShortRatio));
      } else {
        const unavailable =
          row.status === "error" &&
          ["Access restricted", "Rate limited"].includes(row.reason);
        // Ratios: no public source in the SDK. Any tool: a moved public API
        // (e.g. Coinbase INTX now redirects) is reported as unsupported.
        const unsupported =
          row.status === "unsupported" &&
          row.supported === false &&
          (name === "get_long_short_ratios" ||
            /^Unsupported on /.test(row.reason ?? ""));
        if (!(unsupported || (unavailable && !loopback))) process.exitCode = 1;
      }
    }
    if (
      !ok ||
      (scan &&
        (!rankings.funding.length ||
          !rankings.basis.length ||
          (ok > 1 && !rankings.concentration.length)))
    )
      process.exitCode = 1;
  }
  if (mock) {
    assert.deepEqual(mock.misses, []);
    assert.equal(
      new Set(mock.requests.map((r) => r.host)).size,
      exchanges.length,
    );
    assert.ok(
      mock.requests.every(
        (r) => r.method === "GET" || (r.path === "/info" && !r.body.action),
      ),
    );
  }
} finally {
  mock?.close();
  await client.close();
}
