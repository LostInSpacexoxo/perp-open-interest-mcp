import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { fixture } from "./fixtures.mjs";
import { exchanges } from "../dist/index.js";

const random = () => randomBytes(32).toString("base64");
function credentials(exchange) {
  const prefix = exchange.toUpperCase();
  return {
    [prefix + "_API_KEY"]: random(),
    [prefix + "_API_SECRET"]: random(),
    [prefix + "_API_PASSPHRASE"]: random(),
    HYPERLIQUID_PRIVATE_KEY: "0x" + randomBytes(32).toString("hex"),
    COINBASE_PORTFOLIO: random(),
  };
}
async function session(t, { http = false, live = false, auth = {} } = {}) {
  const mock = await fixture(t);
  const env = { FIXTURE_PORT: mock.port, ...auth };
  const args = [
    "--import",
    "./test/redirect.mjs",
    "dist/cli.js",
    ...(live ? ["--live"] : []),
  ];
  const client = new Client({ name: "loopback", version: "1" });
  let logs = "",
    transport,
    child,
    url;
  if (http) {
    if (live) env.PERP_OI_MCP_HTTP_TOKEN = random();
    child = spawn(
      process.execPath,
      [...args, "--transport", "http", "--port", "0"],
      { env },
    );
    child.stderr.on("data", (c) => (logs += c));
    const started = await new Promise((resolve, reject) => {
      child.once("exit", () => reject(Error("Failed to start HTTP")));
      child.stderr.on("data", () => {
        const match = logs.match(/http:\/\/127\.0\.0\.1:\d+\/mcp/);
        if (match) resolve(match[0]);
      });
    });
    url = new URL(started);
    transport = new StreamableHTTPClientTransport(
      url,
      live
        ? {
            requestInit: {
              headers: {
                Authorization: "Bearer " + env.PERP_OI_MCP_HTTP_TOKEN,
              },
            },
          }
        : {},
    );
  } else {
    transport = new StdioClientTransport({
      command: process.execPath,
      args,
      env,
      stderr: "pipe",
    });
    transport.stderr.on("data", (c) => (logs += c));
  }
  t.after(async () => {
    const pid = transport.pid;
    await client.close();
    if (child) {
      const ended = once(child, "exit");
      child.kill("SIGTERM");
      assert.deepEqual(await ended, [0, null]);
    } else if (pid)
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    assert.deepEqual(mock.misses, []);
    if (live) assert.match(logs, /Siebly referral code.*0\.1% builder fee/);
    for (const value of Object.values(auth))
      assert.equal(logs.includes(value), false);
  });
  await client.connect(transport);
  assert.equal(client.getServerVersion().version, "0.1.0");
  const call = (name, input) => client.callTool({ name, arguments: input });
  return {
    mock,
    url,
    client,
    call,
    plan: (input) =>
      call("plan_delta_hedge", {
        symbol: "BTC",
        exchange: "binance",
        deltaBase: 0.257,
        ...input,
      }),
  };
}

for (const http of [false, true])
  test(http ? "Streamable HTTP" : "stdio", async (t) => {
    const { client, call, plan, mock, url } = await session(t, { http });
    if (http) {
      assert.equal((await fetch(url)).status, 405);
      assert.equal(
        (await fetch(url, { headers: { origin: "https://example.org" } }))
          .status,
        403,
      );
    }
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "get_funding_and_basis",
      "get_long_short_ratios",
      "get_open_interest",
      "plan_delta_hedge",
      "scan_oi_divergence",
    ]);
    for (const { name, inputSchema, annotations } of tools) {
      const read = name !== "plan_delta_hedge";
      assert.deepEqual(annotations, {
        readOnlyHint: read,
        destructiveHint: !read,
        idempotentHint: read,
        openWorldHint: true,
      });
      assert.equal(inputSchema.additionalProperties, false);
      assert.deepEqual(
        read
          ? inputSchema.properties.exchanges.items.enum
          : inputSchema.properties.exchange.enum,
        exchanges,
      );
      assert.ok(
        inputSchema.required.includes(
          name.startsWith("scan") ? "symbols" : "symbol",
        ),
      );
      if (!read) assert.equal(inputSchema.properties.execute.default, false);
    }
    for (const result of [
      await call("unknown", {}),
      await plan({ apiKey: "placeholder" }),
      await plan({ execute: true }),
      await plan({ deltaBase: 0 }),
      await call("get_open_interest", { symbol: "../BTC" }),
      await call("get_open_interest", {
        symbol: "BTC",
        exchanges: ["htx", "htx"],
      }),
    ])
      assert.equal(result.isError, true);
    assert.equal(mock.requests.length, 0);
    const read = async (name, input = { symbol: "BTC" }) => {
      const result = await call(name, input);
      assert.deepEqual(
        JSON.parse(result.content[0].text),
        result.structuredContent,
      );
      return result.structuredContent;
    };
    const oi = await read("get_open_interest");
    assert.deepEqual(
      oi.results.map((r) => r.exchange),
      exchanges,
    );
    assert.deepEqual(
      oi.results.filter((r) => r.status !== "ok"),
      [],
    );
    assert.equal(oi.results[1].notionalUsd, 20 * 0.01 * 100.03);
    const funding = await read("get_funding_and_basis");
    assert.deepEqual(
      funding.results.filter((r) => r.basisBps !== 3 || r.status !== "ok"),
      [],
    );
    assert.equal(funding.results[0].nextFundingTimeMs, 1900000000000);
    const ratios = await read("get_long_short_ratios");
    assert.deepEqual(
      ratios.results.filter((r) => !r.supported).map((r) => r.exchange),
      ["coinbase"],
    );
    assert.deepEqual(
      ratios.results.filter((r) => r.supported && r.longShortRatio !== 2),
      [],
    );
    assert.equal(ratios.results[4].kind, "takerVolume");
    assert.equal(ratios.results[4].sample.trades, 2);
    const { rankings } = await read("scan_oi_divergence", {
      symbols: ["BTC"],
      exchanges: ["binance", "okx"],
    });
    assert.equal(rankings.funding[0].exchange, "binance");
    assert.equal(rankings.basis[0].basisBps, 3);
    assert.equal(rankings.concentration[0].share, 2000.6 / 2900.6);
    const dry = (await plan({ deltaBase: -0.257 })).structuredContent;
    assert.equal(dry.dryRun, true);
    assert.deepEqual(dry.order, {
      exchange: "binance",
      instrument: "BTCUSDT",
      side: "buy",
      price: "100",
      quantity: "0.25",
    });
    assert.equal((await plan({ deltaBase: 0.002 })).isError, true);
    mock.fail = true;
    const failed = await read("get_open_interest", {
      symbol: "BTC",
      exchanges: ["binance"],
    });
    assert.equal(failed.results[0].status, "error");
    assert.doesNotMatch(JSON.stringify(failed), /sensitive diagnostic/);
  });

test("live HTTP requires bearer, venue credentials and explicit execution", async (t) => {
  const { plan, url } = await session(t, { http: true, live: true });
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await plan()).structuredContent.dryRun, true);
  assert.match((await plan({ execute: true })).content[0].text, /credentials/);
});

const signatures = {
  gateio: "sign",
  kucoin: "kc-api-sign",
  coinbase: "cb-access-sign",
  kraken: "authent",
  bybit: "x-bapi-sign",
  okx: "ok-access-sign",
  bitget: "access-sign",
};

for (const exchange of exchanges)
  test("signed order and attribution: " + exchange, async (t) => {
    const { plan, mock } = await session(t, {
      live: true,
      auth: credentials(exchange),
    });
    const execute = () => plan({ exchange, execute: true });
    const dry = await plan({ exchange });
    assert.ok(dry.structuredContent?.dryRun, dry.content[0].text);
    assert.equal(dry.structuredContent.baseQuantity, "0.25");
    assert.match(
      (await plan({ exchange, deltaBase: 5, execute: true })).content[0].text,
      /cap/,
    );
    mock.busy = true;
    assert.equal((await execute()).isError, true);
    mock.busy = false;
    const [a, b] = await Promise.all([execute(), execute()]);
    const result = a.isError ? b : a;
    assert.ok(a.isError || b.isError);
    assert.equal(
      result.structuredContent?.orderId,
      "42",
      result.content[0].text + " " + mock.requests.map((r) => r.path),
    );
    assert.equal((await execute()).isError, true);
    const orders = mock.requests.filter(
      (r) =>
        r.method === "POST" &&
        (r.body.action?.type === "order" ||
          /\/(orders?|sendorder|create|place-order|swap_cross_order)$/.test(
            r.path,
          )),
    );
    assert.equal(orders.length, 1);
    const [{ headers: h, body: p, query: q }] = orders;
    if (signatures[exchange]) assert.ok(h[signatures[exchange]]);
    switch (exchange) {
      case "gateio":
        assert.equal(h["x-gate-channel-id"], "gateapinode");
        assert.equal(p.size, -25);
        break;
      case "kucoin":
        assert.equal(h["kc-api-partner"], "NODESDKFUTURES");
        assert.ok(h["kc-api-partner-sign"]);
        break;
      case "coinbase":
        assert.match(p.client_order_id, /^cbnode/);
        break;
      case "hyperliquid": {
        const referral = mock.requests.find(
          (r) => r.body.action?.type === "setReferrer",
        );
        assert.equal(referral.body.action.code, "SIEBLY");
        assert.ok(referral.body.signature.r && p.signature.r);
        assert.deepEqual(p.action.builder, {
          b: "0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2",
          f: 100,
        });
        break;
      }
      case "kraken":
        assert.equal(p.broker, "AA56 N84G TOOP ELJQ");
        break;
      case "htx":
        assert.ok(q.Signature);
        assert.equal(p.channel_code, "AA8568bd0c");
        break;
      case "binance":
        assert.ok(q.signature ?? p.signature);
        assert.match(q.newClientOrderId ?? p.newClientOrderId, /^x-AmC1cKnh/);
        break;
      case "bybit":
        assert.equal(h["x-referer"], "bybitapinode");
        break;
      case "okx":
        assert.equal(p.tag, "159881cb7207BCDE");
        break;
      case "bitget":
        assert.equal(h["x-channel-api-code"], "hbnni");
        break;
    }
  });

test("failed, partial and single-venue scans never create false concentration", async (t) => {
  const { mock, call } = await session(t);
  mock.change = ({ host, path }, data) => {
    if (host.includes("bybit")) return {};
    if (path.endsWith("open-interest")) return { ...data, data: [{ oi: "0" }] };
    return data;
  };
  const args = { symbols: ["BTC"], exchanges: ["binance", "okx", "bybit"] };
  const { results, rankings } = (await call("scan_oi_divergence", args))
    .structuredContent;
  assert.deepEqual(
    results.map((r) => r.status),
    ["ok", "partial", "error"],
  );
  assert.deepEqual(rankings.concentration, []);
  assert.equal(rankings.funding.length, 2);
  assert.equal(results[1].notionalUsd, null);
});

test("live HTTP fails closed on malformed rules, open orders and ambiguous submission", async (t) => {
  const { mock, plan } = await session(t, {
    http: true,
    live: true,
    auth: credentials("binance"),
  });
  const execute = () => plan({ execute: true });
  for (const endpoint of ["exchangeInfo", "openOrders", "order"]) {
    mock.change = ({ path }, data) => (path.endsWith(endpoint) ? {} : data);
    const failure = await execute();
    assert.equal(failure.isError, true);
    if (endpoint === "order")
      assert.match(failure.content[0].text, /unconfirmed/);
    else
      assert.equal(
        mock.requests.some((r) => r.method === "POST"),
        false,
      );
  }
  mock.change = null;
  assert.match((await execute()).content[0].text, /limit reached/);
  assert.equal(mock.requests.filter((r) => r.method === "POST").length, 1);
});

test("all SDKs distinguish restricted, rate-limited and failed public requests", async (t) => {
  const { mock, call } = await session(t);
  for (const [status, reason] of [
    [451, "Access restricted"],
    [403, "Access restricted"],
    [429, "Rate limited"],
    [503, "Request failed or market unavailable"],
  ]) {
    mock.status = status;
    const { results } = (await call("get_open_interest", { symbol: "BTC" }))
      .structuredContent;
    assert.deepEqual(
      results.map((r) => r.exchange),
      exchanges,
    );
    assert.deepEqual(
      results.filter((r) => r.status !== "error" || r.reason !== reason),
      [],
      String(status),
    );
    assert.doesNotMatch(JSON.stringify(results), /sensitive diagnostic/);
  }
});

test("moved public APIs are reported as unsupported, never followed", async (t) => {
  const { mock, call } = await session(t);
  mock.status = 301;
  for (const tool of ["get_open_interest", "get_funding_and_basis"]) {
    const { results } = (await call(tool, { symbol: "BTC" })).structuredContent;
    assert.deepEqual(
      results.map((r) => r.exchange),
      exchanges,
    );
    for (const r of results) {
      assert.equal(r.status, "unsupported", r.exchange);
      assert.equal(r.supported, false, r.exchange);
      assert.match(
        r.reason,
        new RegExp("^Unsupported on " + r.exchange + ": .*HTTP 301"),
      );
    }
    assert.match(
      results.find((r) => r.exchange === "coinbase").reason,
      /Coinbase International \(INTX\) public API used by coinbase-api redirects/,
    );
  }
  const plan = await call("plan_delta_hedge", {
    exchange: "coinbase",
    symbol: "BTC",
    deltaBase: 0.25,
  });
  assert.equal(plan.isError, true);
  assert.match(plan.content[0].text, /^Unsupported on coinbase: .*HTTP 301/);
});
