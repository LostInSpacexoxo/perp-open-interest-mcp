# perp-open-interest-mcp

```sh
npm install perp-open-interest-mcp@0.1.0
npx -y perp-open-interest-mcp@0.1.0
```

Node.js 20+ · ESM · MIT. The default stdio server waits for an MCP client. All market data and dry runs are keyless.

**Live order notice.** With `--live`, a Hyperliquid order through `@siebly/hyperliquid-api` sets the Siebly referral code and can approve a **0.1% builder fee**. The SDK may submit referral and approval actions even if an order does not fill. Leave live execution disabled for analytics.

### Install from GitHub

```sh
git clone https://github.com/LostInSpacexoxo/perp-open-interest-mcp.git
cd perp-open-interest-mcp
npm ci
npm run build
node dist/cli.js --transport stdio
```

## Connect an MCP client

### Claude Code

```sh
claude mcp add --transport stdio perp-oi -- npx -y perp-open-interest-mcp@0.1.0
```

### Claude Desktop and Cursor

Use this in Claude Desktop's `claude_desktop_config.json` or Cursor's `.cursor/mcp.json`. Merge the `perp-oi` entry into any existing `mcpServers` object.

```json
{
  "mcpServers": {
    "perp-oi": {
      "command": "npx",
      "args": ["-y", "perp-open-interest-mcp@0.1.0", "--transport", "stdio"]
    }
  }
}
```

### Codex

Add to `~/.codex/config.toml`.

```toml
[mcp_servers.perp-oi]
command = "npx"
args = ["-y", "perp-open-interest-mcp@0.1.0"]
```

### Streamable HTTP

```sh
npx -y perp-open-interest-mcp@0.1.0 --transport http --port 3000
```

Point a native Streamable HTTP client at `http://127.0.0.1:3000/mcp`. The stateless transport uses JSON responses to POST requests. It has no persistent SSE stream. The server binds to loopback, checks Host, rejects browser Origin headers and limits bodies to 64 KiB. If `PERP_OI_MCP_HTTP_TOKEN` is set, send it as a bearer credential in the Authorization header. Live HTTP requires a random value of at least 32 characters. Keep this listener local.

### Embed in TypeScript

```ts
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

### How to interpret the results

- Each venue returns `ok`, `partial`, `unsupported` or `error`. Missing values can be null. A venue failure leaves other venues' results intact. Requests time out after eight seconds per SDK call. Different markets may be sampled at different times.
- `contracts` uses each venue's native size unit, including fractional base units on base-sized markets. Use `notionalUsd` for comparison. The server prefers reported USD value, otherwise it multiplies size by the linear contract multiplier and mark. USDT and USDC are treated at USD parity. Gate uses its latest five-minute statistics bucket.
- `basisBps = (markPrice - indexPrice) / indexPrice × 10000`. Hyperliquid uses the oracle and calculates the next hourly boundary. HTX uses the latest one-minute mark close. KuCoin countdowns are added to the server clock. Coinbase INTX uses predicted funding. Kraken uses relative funding when available and otherwise divides the linear absolute funding amount by the index. Missing funding schedules are null.
- Funding rates are fractions per venue period. Intervals can differ. The scan sorts funding and basis by absolute magnitude while retaining signs. Concentration is each venue's share of available USD OI for that symbol, with a coverage count. It requires two or more usable observations and a positive total.
- Account ratios use the latest five-minute observation. Taker-volume ratios divide buys by sells in the latest SDK trade sample. They include the trade count and sample start time. A sample with no sell volume has an undefined ratio. These samples cover different time spans and do not measure account counts.

## Exchanges and SDKs

The Siebly SDKs provide consistent TypeScript types, request signing, broker attribution and WebSocket reconnect support. This server uses their REST clients and keeps the SDKs' order ID, referral, builder and header defaults. No telemetry is collected.

| ID | SDK and source | BTC instrument | Ratio |
| --- | --- | --- | --- |
| gateio | [gateio-api](https://www.npmjs.com/package/gateio-api) · [GitHub](https://github.com/sieblyio/gateio-api) | BTC_USDT | Accounts |
| kucoin | [kucoin-api](https://www.npmjs.com/package/kucoin-api) · [GitHub](https://github.com/sieblyio/kucoin-api) | XBTUSDTM | Taker volume |
| coinbase | [coinbase-api](https://www.npmjs.com/package/coinbase-api) · [GitHub](https://github.com/sieblyio/coinbase-api) | BTC-PERP (INTX) | Unsupported |
| hyperliquid | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [GitHub](https://github.com/sieblyio/hyperliquid-api) | BTC | Taker volume |
| kraken | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) · [GitHub](https://github.com/sieblyio/kraken-api) | PF_XBTUSD | Taker volume on fills |
| htx | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) · [GitHub](https://github.com/sieblyio/htx-api) | BTC-USDT | Top accounts |
| binance | [binance](https://www.npmjs.com/package/binance) · [GitHub](https://github.com/sieblyio/binance) | BTCUSDT | Accounts |
| bybit | [bybit-api](https://www.npmjs.com/package/bybit-api) · [GitHub](https://github.com/sieblyio/bybit-api) | BTCUSDT | Accounts |
| okx | [okx-api](https://www.npmjs.com/package/okx-api) · [GitHub](https://github.com/sieblyio/okx-api) | BTC-USDT-SWAP | Accounts |
| bitget | [bitget-api](https://www.npmjs.com/package/bitget-api) · [GitHub](https://github.com/sieblyio/bitget-api) | BTCUSDT | Active accounts |

## Hedge safety

Supply the signed exposure in base units. Positive sells and negative buys. The server does not read your position or infer your delta. It rounds size down to a lot and rounds the mark up for sells or down for buys. Hyperliquid uses [its significant-digit and decimal limits](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size). Plans below the venue minimum or above the hard cap fail. Some instruments may have no valid size under the cap.

1. Review the dry run. The server never submits by default. To enable execution, launch a trusted local process with `npx -y perp-open-interest-mcp@0.1.0 --transport stdio --live` and provide credentials through its environment. Any connected client with access to that process can request execution.
2. Live submission additionally requires `"execute":true` on that call. The server recalculates the order using fresh rules and prices. The order can differ from an earlier preview. It checks a **100 USD** maximum at both mark and rounded limit, excluding fees, and a **one open order** cap. The relevant regular open-order list must be empty. It checks the product account or portfolio, including both live and partially filled orders on Bitget. Conditional orders, other product accounts and concurrent activity outside the process may not be visible.
3. At most one submission attempt is allowed per process, including timeouts and ambiguous results. Reconcile at the venue before restarting. A returned order ID acknowledges submission only. Orders may rest, partially fill or increase existing exposure. There is no cancellation or retry tool. Use the venue directly to manage your orders.

Use a dedicated trading account with appropriate permissions. The templates assume standard limit-order support. They use cross margin on OKX, HTX and Bitget, 1× leverage on KuCoin and HTX, and an opening order on HTX. Account mode, jurisdiction and instrument restrictions may prevent submission. These paths have only been exercised on loopback mocks.

| Venue | Required environment variables |
| --- | --- |
| All except Hyperliquid | Uppercase ID followed by `_API_KEY` and `_API_SECRET`, for example `BINANCE_API_KEY` and `BINANCE_API_SECRET` |
| KuCoin, Coinbase, OKX, Bitget | Also set the uppercase ID followed by `_API_PASSPHRASE` |
| Coinbase | Also set `COINBASE_PORTFOLIO` for INTX |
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

`npm run test:live` exits 2 without opt-in. Where public exchange access is permitted, run `PERP_OI_MCP_LIVE_DATA=1 npm run test:live`. This opens a keyless stdio session for all four read tools across ten venues. It prints per-venue results, identifies restricted or rate-limited responses, and fails on unexpected errors or no usable coverage. Regional blocks and INTX availability can limit coverage. No sandbox credentials or orders are involved.

To exercise the same opt-in checks offline, run `PERP_OI_MCP_LIVE_DATA=1 npm run test:live -- --loopback`. This prints `Loopback fixtures only`, redirects SDK requests in the child process to the local fixture and blocks outbound sockets. Omit `--loopback` only on a host authorized to contact public exchanges.
