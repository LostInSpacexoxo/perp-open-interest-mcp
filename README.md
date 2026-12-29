# perp-open-interest-mcp

An MCP server for perpetual-futures positioning: open interest, funding and basis, long/short ratios and a cross-venue divergence scan across ten exchanges, plus a guarded delta-hedge planner that is dry-run by default.

The npm package is not published yet, so install from GitHub:

```sh
git clone https://github.com/LostInSpacexoxo/perp-open-interest-mcp.git
cd perp-open-interest-mcp
npm ci            # installs and builds dist/
node dist/cli.js --transport stdio
```

Or run it straight from the repo: `npx -y github:LostInSpacexoxo/perp-open-interest-mcp`.

Node.js 20+ · ESM · MIT. The default stdio server waits for an MCP client. All market data and dry runs are keyless.

**Live order notice.** With `--live`, a Hyperliquid order through `@siebly/hyperliquid-api` sets the Siebly referral code and can approve a **0.1% builder fee**. The SDK may submit referral and approval actions even if an order does not fill. Leave live execution disabled for analytics.

## Connect an MCP client

### Claude Code

```sh
claude mcp add --transport stdio perp-oi -- npx -y github:LostInSpacexoxo/perp-open-interest-mcp
```

### Claude Desktop and Cursor

Use this in Claude Desktop's `claude_desktop_config.json` or Cursor's `.cursor/mcp.json`. Merge the `perp-oi` entry into any existing `mcpServers` object.

```json
{
  "mcpServers": {
    "perp-oi": {
      "command": "npx",
      "args": ["-y", "github:LostInSpacexoxo/perp-open-interest-mcp", "--transport", "stdio"]
    }
  }
}
```

### Codex

Add to `~/.codex/config.toml`.

```toml
[mcp_servers.perp-oi]
command = "npx"
args = ["-y", "github:LostInSpacexoxo/perp-open-interest-mcp"]
```

### Streamable HTTP

```sh
npx -y github:LostInSpacexoxo/perp-open-interest-mcp --transport http --port 3000
```

Point a native Streamable HTTP client at `http://127.0.0.1:3000/mcp`. The stateless transport uses JSON responses to POST requests. It has no persistent SSE stream. The server binds to loopback, checks Host, rejects browser Origin headers and limits bodies to 64 KiB. If `PERP_OI_MCP_HTTP_TOKEN` is set, send it as a bearer credential in the Authorization header. Live HTTP requires a random value of at least 32 characters. Keep this listener local.

### Embed in TypeScript

```ts
// npm install github:LostInSpacexoxo/perp-open-interest-mcp
import { createServer, exchanges, type Venue } from "perp-open-interest-mcp";

const first: Venue = exchanges[0];
const server = createServer(); // Always dry-run. Connect your own MCP transport.
```

## Tools

Use uppercase base assets such as `BTC` and `ETH`. The server maps them to linear perpetual instruments. For the four read tools, omit `exchanges` to query all ten, or pass a nonempty array of unique IDs from the table below. Unknown fields are rejected.

| Tool | Example arguments | Result |
| --- | --- | --- |
| `get_open_interest` | `{"symbol":"BTC","exchanges":["okx"]}` | Native contracts and estimated USD notional |
| `get_funding_and_basis` | `{"symbol":"BTC","exchanges":["binance"]}` | Funding fraction, next funding in Unix milliseconds where available, mark, index and signed basis |
| `get_long_short_ratios` | `{"symbol":"ETH"}` | Ratio, source kind, timestamp and support flag |
| `scan_oi_divergence` | `{"symbols":["BTC","ETH"]}` | Observations and three descending rankings for up to five unique symbols |
| `plan_delta_hedge` | `{"exchange":"binance","symbol":"BTC","deltaBase":0.257}` | A rounded opposing limit order or a guard error |

The following `structuredContent` examples came from the built stdio server using **offline loopback fixtures**. Prices and times are synthetic. Each response also contains the same JSON as text.

`get_open_interest` with the OKX arguments above returned

```json
{"results":[{"exchange":"okx","symbol":"BTC","instrument":"BTC-USDT-SWAP","status":"ok","contracts":900,"notionalUsd":900}]}
```

`get_funding_and_basis` with the Binance arguments above returned

```json
{"results":[{"exchange":"binance","symbol":"BTC","instrument":"BTCUSDT","status":"ok","markPrice":100.03,"indexPrice":100,"fundingRate":-0.003,"nextFundingTimeMs":1900000000000,"basisBps":3}]}
```

`plan_delta_hedge` with the positive delta above returned

```json
{"dryRun":true,"order":{"exchange":"binance","instrument":"BTCUSDT","side":"sell","price":"100.1","quantity":"0.25"},"baseQuantity":"0.25","notionalUsd":"25.025","tickSize":"0.1","lotSize":"0.01","capUsd":100,"maxOpenOrders":1}
```

## Real MCP session

Raw JSON-RPC over stdio against `node dist/cli.js` on 29 Dec 2026 with no API keys in the environment. Long responses are trimmed. Market values are real public data from that moment.

```text
-> initialize {"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"raw-jsonrpc","version":"1"}}
<- {"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":true}},"serverInfo":{"name":"perp-open-interest-mcp","version":"0.1.0"}}
-> tools/list
<- get_open_interest     {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":true}
   get_funding_and_basis {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":true}
   get_long_short_ratios {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":true}
   scan_oi_divergence    {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":true}
   plan_delta_hedge      {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":false,"openWorldHint":true}
-> tools/call get_open_interest {"symbol":"BTC","exchanges":["binance","okx","kraken","hyperliquid","coinbase"]}
<- {"results":[{"exchange":"binance","instrument":"BTCUSDT","status":"ok","contracts":119179.549,"notionalUsd":5823637154.155601},
   {"exchange":"okx","instrument":"BTC-USDT-SWAP","status":"ok","contracts":3348355.1700000116,"notionalUsd":1636177102.1756756},
   {"exchange":"kraken","instrument":"PF_XBTUSD","status":"ok","contracts":2681.9895,"notionalUsd":130962636.12343317},
   {"exchange":"hyperliquid","instrument":"BTC","status":"ok","contracts":52528.44788,"notionalUsd":2567170304.79136},
   {"exchange":"coinbase","instrument":"BTC-PERP","status":"unsupported","supported":false,
    "reason":"Unsupported on coinbase: the Coinbase International (INTX) public API used by coinbase-api redirects (HTTP 301) instead of returning perpetual data"}]}
-> tools/call get_funding_and_basis {"symbol":"ETH","exchanges":["bybit","gateio","kucoin","htx"]}
<- {"results":[{"exchange":"bybit","instrument":"ETHUSDT","status":"ok","markPrice":1568.87,"indexPrice":1569.64,"fundingRate":0.00002285,"nextFundingTimeMs":1798531200000,"basisBps":-4.90558345},
   {"exchange":"gateio","instrument":"ETH_USDT","status":"ok","markPrice":1568.88,"indexPrice":1569.63,"fundingRate":0.0000092,"nextFundingTimeMs":1798531200000,"basisBps":-4.77819614},
   {"exchange":"kucoin","instrument":"ETHUSDTM","status":"ok","markPrice":1570.38,"indexPrice":1569.64,"fundingRate":0.0001,"nextFundingTimeMs":1798531200069,"basisBps":4.71445682},
   {"exchange":"htx","instrument":"ETH-USDT","status":"ok","markPrice":1568.7,"indexPrice":1569.718,"fundingRate":0.000035399107712255,"nextFundingTimeMs":1798531200000,"basisBps":-6.4852413}]}
-> tools/call get_long_short_ratios {"symbol":"BTC","exchanges":["binance","bitget","hyperliquid"]}
<- {"results":[{"exchange":"binance","status":"ok","kind":"accounts","longShortRatio":1.5113,"timestampMs":1798528800000},
   {"exchange":"bitget","status":"ok","kind":"activeAccounts","longShortRatio":2.2247,"timestampMs":1798528500000},
   {"exchange":"hyperliquid","status":"ok","kind":"takerVolume","longShortRatio":1.4768339768339767,"sample":{"trades":10,"fromMs":1798528887032},"timestampMs":1798528900039}]}
-> tools/call plan_delta_hedge {"exchange":"okx","symbol":"BTC","deltaBase":0.0007}
<- {"dryRun":true,"order":{"exchange":"okx","instrument":"BTC-USDT-SWAP","side":"sell","price":"48864.6","quantity":"0.07"},"baseQuantity":"0.0007","notionalUsd":"34.20522","tickSize":"0.1","lotSize":"0.01","capUsd":100,"maxOpenOrders":1}
-> tools/call plan_delta_hedge {"exchange":"binance","symbol":"BTC","deltaBase":0.001,"execute":true}
<- isError: "Execution requires --live"
-> tools/call get_open_interest {"symbol":"btc"}
<- isError: "MCP error -32602: Input validation error: Invalid arguments for tool get_open_interest: Invalid string: must match pattern /^[A-Z0-9]{1,16}$/ at symbol"
(stdin closed -> exit code 0 after 18 ms)
```

The same write tool end-to-end with `--live` against the repository's local loopback mock (fake keys, outbound sockets blocked). The second call hits the one-submission-per-process cap. The Binance SDK's own client order ID prefix reached the mock unchanged.

```text
stderr: Live execution enabled. @siebly/hyperliquid-api sets the Siebly referral code and can approve a 0.1% builder fee.
-> tools/call plan_delta_hedge {"exchange":"binance","symbol":"BTC","deltaBase":0.257,"execute":true}
<- {"dryRun":false,"order":{"exchange":"binance","instrument":"BTCUSDT","side":"sell","price":"100.1","quantity":"0.25"},"baseQuantity":"0.25","notionalUsd":"25.025","tickSize":"0.1","lotSize":"0.01","capUsd":100,"maxOpenOrders":1,"submitted":true,"orderId":"42"}
-> tools/call plan_delta_hedge (same arguments)
<- isError: "Live submission limit reached or another request is in progress"
mock saw POST /fapi/v1/order with newClientOrderId "x-AmC1cKnhoxcTPkbOOMO7Kmntg_M-fZ"
(stdin closed -> exit code 0 after 39 ms)
```

Over Streamable HTTP (`--transport http --port 3917`, curl), `initialize` and `tools/list` returned the same five tools, and `scan_oi_divergence` for SOL across binance, bybit, okx, bitget and hyperliquid returned five `ok` rows with funding, basis and concentration rankings (largest share: binance 0.366 of 5 venues). A request with `Origin: https://evil.example` got HTTP 403.

### How to interpret the results

- Each venue returns `ok`, `partial`, `unsupported` or `error`. Missing values can be null. A venue failure leaves other venues' results intact. Requests time out after eight seconds per SDK call. Different markets may be sampled at different times.
- `contracts` uses each venue's native size unit, including fractional base units on base-sized markets. Use `notionalUsd` for comparison. The server prefers reported USD value, otherwise it multiplies size by the linear contract multiplier and mark. USDT and USDC are treated at USD parity. Gate uses its latest five-minute statistics bucket.
- `basisBps = (markPrice - indexPrice) / indexPrice × 10000`. Hyperliquid uses the oracle and calculates the next hourly boundary. HTX uses the latest one-minute mark close. KuCoin countdowns are added to the server clock. Coinbase is reported as `unsupported`: the Coinbase International (INTX) public API that `coinbase-api` targets currently answers with an HTTP 301 redirect instead of instrument data, so there is no keyless perpetual open interest or funding for it. The server never follows redirects and says so in `reason`. Kraken uses relative funding when available and otherwise divides the linear absolute funding amount by the index. Missing funding schedules are null.
- Funding rates are fractions per venue period. Intervals can differ. The scan sorts funding and basis by absolute magnitude while retaining signs. Concentration is each venue's share of available USD OI for that symbol, with a coverage count. It requires two or more usable observations and a positive total.
- Account ratios use the latest five-minute observation. Taker-volume ratios divide buys by sells in the latest SDK trade sample. They include the trade count and sample start time. A sample with no sell volume has an undefined ratio. These samples cover different time spans and do not measure account counts.

## Exchanges and SDKs

The Siebly SDKs provide consistent TypeScript types, request signing, broker attribution and WebSocket reconnect support. This server uses their REST clients and keeps the SDKs' order ID, referral, builder and header defaults. No telemetry is collected.

| ID | SDK and source | BTC instrument | Ratio |
| --- | --- | --- | --- |
| gateio | [gateio-api](https://www.npmjs.com/package/gateio-api) · [GitHub](https://github.com/sieblyio/gateio-api) | BTC_USDT | Accounts |
| kucoin | [kucoin-api](https://www.npmjs.com/package/kucoin-api) · [GitHub](https://github.com/sieblyio/kucoin-api) | XBTUSDTM | Taker volume |
| coinbase | [coinbase-api](https://www.npmjs.com/package/coinbase-api) · [GitHub](https://github.com/sieblyio/coinbase-api) | BTC-PERP (INTX), currently unsupported (HTTP 301) | Unsupported |
| hyperliquid | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [GitHub](https://github.com/sieblyio/hyperliquid-api) | BTC | Taker volume |
| kraken | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) · [GitHub](https://github.com/sieblyio/kraken-api) | PF_XBTUSD | Taker volume on fills |
| htx | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) · [GitHub](https://github.com/sieblyio/htx-api) | BTC-USDT | Top accounts |
| binance | [binance](https://www.npmjs.com/package/binance) · [GitHub](https://github.com/sieblyio/binance) | BTCUSDT | Accounts |
| bybit | [bybit-api](https://www.npmjs.com/package/bybit-api) · [GitHub](https://github.com/sieblyio/bybit-api) | BTCUSDT | Accounts |
| okx | [okx-api](https://www.npmjs.com/package/okx-api) · [GitHub](https://github.com/sieblyio/okx-api) | BTC-USDT-SWAP | Accounts |
| bitget | [bitget-api](https://www.npmjs.com/package/bitget-api) · [GitHub](https://github.com/sieblyio/bitget-api) | BTCUSDT | Active accounts |

## Hedge safety

Supply the signed exposure in base units. Positive sells and negative buys. The server does not read your position or infer your delta. It rounds size down to a lot and rounds the mark up for sells or down for buys. Hyperliquid uses [its significant-digit and decimal limits](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size). Plans below the venue minimum or above the hard cap fail. Some instruments may have no valid size under the cap.

1. Review the dry run. The server never submits by default. To enable execution, launch a trusted local process with `npx -y github:LostInSpacexoxo/perp-open-interest-mcp --transport stdio --live` and provide credentials through its environment. Any connected client with access to that process can request execution.
2. Live submission additionally requires `"execute":true` on that call. The server recalculates the order using fresh rules and prices. The order can differ from an earlier preview. It checks a **100 USD** maximum at both mark and rounded limit, excluding fees, and a **one open order** cap. The relevant regular open-order list must be empty. It checks the product account or portfolio, including both live and partially filled orders on Bitget. Conditional orders, other product accounts and concurrent activity outside the process may not be visible.
3. At most one submission attempt is allowed per process, including timeouts and ambiguous results. Reconcile at the venue before restarting. A returned order ID acknowledges submission only. Orders may rest, partially fill or increase existing exposure. There is no cancellation or retry tool. Use the venue directly to manage your orders.

Use a dedicated trading account with appropriate permissions. The templates assume standard limit-order support. They use cross margin on OKX, HTX and Bitget, 1× leverage on KuCoin and HTX, and an opening order on HTX. Account mode, jurisdiction and instrument restrictions may prevent submission. These paths have only been exercised on loopback mocks.

| Venue | Required environment variables |
| --- | --- |
| All except Hyperliquid | Uppercase ID followed by `_API_KEY` and `_API_SECRET`, for example `BINANCE_API_KEY` and `BINANCE_API_SECRET` |
| KuCoin, Coinbase, OKX, Bitget | Also set the uppercase ID followed by `_API_PASSPHRASE` |
| Coinbase | Also set `COINBASE_PORTFOLIO` for INTX. While the INTX API redirects, Coinbase hedge plans return an `Unsupported on coinbase` error |
| Hyperliquid | `HYPERLIQUID_PRIVATE_KEY` |

Never paste credentials into tool arguments, chat or configuration files.

## Local verification

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm test
npm run verify:package
```

The offline suite starts built CLI processes, performs MCP initialization, discovery and calls on both transports, and checks signed order attribution with ephemeral test credentials and a loopback-only network fixture. Package verification requires npm registry access and tar. It inspects the archive and tests an isolated CLI, ESM and TypeScript installation.

`npm run test:live` exits 2 without opt-in. Where public exchange access is permitted, run `PERP_OI_MCP_LIVE_DATA=1 npm run test:live`. This opens a keyless stdio session for all four read tools across ten venues. It prints per-venue results, identifies restricted or rate-limited responses, and fails on unexpected errors or no usable coverage. Regional blocks can limit coverage. Coinbase rows count as expected only when reported `unsupported` with an `Unsupported on coinbase` reason. No sandbox credentials or orders are involved.

To exercise the same opt-in checks offline, run `PERP_OI_MCP_LIVE_DATA=1 npm run test:live -- --loopback`. This prints `Loopback fixtures only`, redirects SDK requests in the child process to the local fixture and blocks outbound sockets. Omit `--loopback` only on a host authorized to contact public exchanges.
