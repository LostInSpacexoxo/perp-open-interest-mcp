#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const usage =
  "perp-open-interest-mcp [--transport stdio|http] [--port 3000] [--live]";
async function main() {
  const { values } = parseArgs({
    options: {
      transport: { type: "string", default: "stdio" },
      port: { type: "string" },
      help: { type: "boolean" },
      version: { type: "boolean" },
      live: { type: "boolean", default: false },
    },
  });
  if (values.help) return console.log(usage);
  if (values.version) return console.log("0.1.0");
  const { transport, live } = values;
  // SDK trace modes can print signed request options before the fetch hook.
  for (const name of [
    "CB",
    "HTX",
    "KUCOIN",
    "BYBIT",
    "KRAKEN",
    "GATE",
    "BITGET",
  ])
    delete process.env[name + "TRACE"];
  const { server } = await import("./server.js");
  if (live)
    console.error(
      "Live execution enabled. @siebly/hyperliquid-api sets the Siebly referral code and can approve a 0.1% builder fee.",
    );
  if (transport === "stdio" && !values.port) {
    const mcp = server(live);
    await mcp.connect(new StdioServerTransport());
    const close = () => void mcp.close().then(() => process.stdin.pause());
    process.stdin.once("end", close);
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
    return;
  }
  const port = values.port ?? "3000";
  if (transport !== "http" || !/^\d{1,5}$/.test(port) || Number(port) > 65535)
    throw Error();
  const token = process.env.PERP_OI_MCP_HTTP_TOKEN;
  if (live && (!token || token.trim().length < 32)) {
    console.error(
      "Live HTTP requires PERP_OI_MCP_HTTP_TOKEN (at least 32 characters)",
    );
    process.exitCode = 2;
    return;
  }
  const http = createServer(async (req, res) => {
    const reject = (code: number) => {
      res.writeHead(code).end();
    };
    if (req.url !== "/mcp") return reject(404);
    if (
      !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host ?? "") ||
      req.headers.origin
    )
      return reject(403);
    if (token) {
      const actual = Buffer.from(req.headers.authorization ?? "");
      const expected = Buffer.from("Bearer " + token);
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      )
        return reject(401);
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return reject(405);
    }
    const mcp = server(live);
    const stream = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
    });
    res.once("close", () => void mcp.close());
    try {
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 65536) return reject(413);
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString());
      await mcp.connect(stream);
      await stream.handleRequest(req, res, body);
    } catch {
      if (!res.headersSent) reject(400);
      else res.end();
    }
  });
  http.on("error", () => {
    console.error("Cannot listen on HTTP port");
    process.exitCode = 1;
  });
  http.listen(Number(port), "127.0.0.1", () => {
    const addr = http.address();
    if (addr && typeof addr === "object")
      console.error("Listening on http://127.0.0.1:" + addr.port + "/mcp");
  });
  const close = () => {
    http.close();
    http.closeAllConnections();
  };
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
}
main().catch(() => {
  console.error(usage);
  process.exitCode = 2;
});
