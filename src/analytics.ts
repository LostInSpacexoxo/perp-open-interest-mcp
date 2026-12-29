import { market, numberOf, positive, required } from "./markets.js";
import { clients, instrument, VenueHttpError, type Venue } from "./venues.js";

// A sample of trades is not an account count. Report both the sample
// size and its time span, and leave the ratio undefined on a zero denominator.
function takers(
  trades: { side?: string | undefined; size: unknown; time: number }[],
) {
  let buys = 0,
    sells = 0,
    first = Infinity,
    last = -Infinity;
  for (const trade of trades) {
    if (trade.side === "buy" || trade.side === "B")
      buys += positive(trade.size);
    else if (trade.side === "sell" || trade.side === "A")
      sells += positive(trade.size);
    else throw Error("Unknown trade side");
    first = Math.min(first, positive(trade.time));
    last = Math.max(last, trade.time);
  }
  return {
    kind: "takerVolume",
    ratio: sells ? buys / sells : null,
    time: last,
    sample: { trades: trades.length, fromMs: first },
  };
}

async function ratio(exchange: Venue, base: string) {
  const symbol = instrument(exchange, base);
  switch (exchange) {
    case "kucoin": {
      const { data } = await clients.kucoin().getMarketTrades({ symbol });
      // The SDK declares a single trade, but the history endpoint returns a list.
      const trades: (typeof data)[] = Array.isArray(data) ? data : [data];
      return takers(
        trades.map((t) => ({
          side: t.side,
          size: t.size,
          time: Math.floor(t.ts / 1e6),
        })),
      );
    }
    case "kraken": {
      const { history } = await clients.kraken().getTradeHistory({ symbol });
      return takers(
        history
          .filter((t) => t.type === "fill")
          .map((t) => ({
            side: t.side,
            size: t.size,
            time: Date.parse(t.time),
          })),
      );
    }
    case "hyperliquid": {
      const trades = await clients
        .hyperliquid()
        .getRecentTrades({ coin: symbol });
      return takers(
        trades.map((t) => ({ side: t.side, size: t.sz, time: t.time })),
      );
    }
    case "binance": {
      const [m] = await clients
        .binance()
        .getGlobalLongShortAccountRatio({ symbol, period: "5m", limit: 1 });
      return { kind: "accounts", ratio: m.longShortRatio, time: m.timestamp };
    }
    case "bybit": {
      const { result } = await clients.bybit().getLongShortRatio({
        symbol,
        category: "linear",
        period: "5min",
        limit: 1,
      });
      const m = required(result.list[0]);
      return {
        kind: "accounts",
        ratio: numberOf(m.buyRatio) / positive(m.sellRatio),
        time: m.timestamp,
      };
    }
    case "gateio": {
      const m = required(
        (
          await clients.gateio().getFuturesStats({
            contract: symbol,
            settle: "usdt",
            interval: "5m",
            limit: 1,
          })
        )[0],
      );
      return { kind: "accounts", ratio: m.lsr_account, time: m.time * 1000 };
    }
    case "htx": {
      const { data } = await clients.htx().getLinearSwapNetAccountRatio({
        contract_code: symbol,
        period: "5min",
      });
      const m = required(data.list.sort((a, b) => b.ts - a.ts)[0]);
      return {
        kind: "topAccounts",
        ratio: numberOf(m.buy_ratio) / positive(m.sell_ratio),
        time: m.ts,
      };
    }
    case "okx": {
      const [[time, value]] = await clients.okx().getLongShortContractRatio({
        instId: symbol,
        period: "5m",
        limit: "1",
      });
      return { kind: "accounts", ratio: value, time };
    }
    case "bitget": {
      const { data } = await clients
        .bitget()
        .getFuturesActiveLongShortAccountData({ symbol, period: "5m" });
      const m = required(data.sort((a, b) => Number(b.ts) - Number(a.ts))[0]);
      return {
        kind: "activeAccounts",
        ratio: m.longShortAccountRatio,
        time: m.ts,
      };
    }
    default:
      return null;
  }
}

function optionalNumber(value: unknown) {
  try {
    return numberOf(value);
  } catch {
    return null;
  }
}

type Mode = "oi" | "funding" | "scan" | "ratio";
interface Row {
  exchange: Venue;
  symbol: string;
  instrument: string;
  status: "ok" | "error" | "unsupported" | "partial";
  reason?: string;
  supported?: boolean;
  kind?: string;
  longShortRatio?: number | null;
  sample?: { trades: number; fromMs: number };
  timestampMs?: number;
  contracts?: number | null;
  notionalUsd?: number | null;
  fundingRate?: number | null;
  nextFundingTimeMs?: number | null;
  markPrice?: number;
  indexPrice?: number | null;
  basisBps?: number | null;
}
export function movedReason(exchange: Venue, status: number) {
  return exchange === "coinbase"
    ? `Unsupported on coinbase: the Coinbase International (INTX) public API used by coinbase-api redirects (HTTP ${status}) instead of returning perpetual data`
    : `Unsupported on ${exchange}: the public API redirects (HTTP ${status}) instead of returning perpetual data`;
}
async function read(exchange: Venue, symbol: string, mode: Mode): Promise<Row> {
  const key = { exchange, symbol, instrument: instrument(exchange, symbol) };
  try {
    if (mode === "ratio") {
      const m = await ratio(exchange, symbol);
      if (!m)
        return {
          ...key,
          status: "unsupported",
          supported: false,
          reason: "No public account or taker ratio in this SDK",
        };
      const sample = "sample" in m ? { sample: m.sample } : {};
      if (m.ratio === null)
        return {
          ...key,
          status: "partial",
          supported: true,
          kind: m.kind,
          longShortRatio: null,
          reason: "No sell volume in sample",
          timestampMs: positive(m.time),
          ...sample,
        };
      const longShortRatio = numberOf(m.ratio);
      if (longShortRatio < 0) throw Error();
      return {
        ...key,
        status: "ok",
        supported: true,
        kind: m.kind,
        longShortRatio,
        ...sample,
        timestampMs: positive(m.time),
      };
    }
    const m = await market(exchange, symbol, mode);
    const markPrice = positive(m.mark);
    const indexPrice = optionalNumber(m.index);
    const fundingRate = optionalNumber(m.funding);
    const next = optionalNumber(m.next);
    const basisBps =
      indexPrice && indexPrice > 0
        ? numberOf((((markPrice - indexPrice) / indexPrice) * 10000).toFixed(8))
        : null;
    const funding = {
      markPrice,
      indexPrice,
      fundingRate,
      nextFundingTimeMs: next && next > 0 ? next : null,
      basisBps,
    };
    const hasFunding = fundingRate !== null && basisBps !== null;
    if (mode === "funding")
      return { ...key, status: hasFunding ? "ok" : "partial", ...funding };

    const contracts = optionalNumber(m.contracts);
    const direct = optionalNumber(m.usd);
    const needsUsd = exchange === "okx" || exchange === "htx";
    const multiplier = optionalNumber(m.multiplier);
    const needsMultiplier = ["kucoin", "gateio", "kraken"].includes(exchange);
    const usd =
      direct ??
      (contracts !== null && !needsUsd && (!needsMultiplier || multiplier)
        ? contracts * (multiplier ?? 1) * markPrice
        : null);
    const hasOi =
      contracts !== null &&
      contracts >= 0 &&
      usd !== null &&
      usd >= 0 &&
      Number.isFinite(usd);
    const interest = { contracts, notionalUsd: hasOi ? usd : null };
    if (mode === "oi")
      return { ...key, status: hasOi ? "ok" : "unsupported", ...interest };
    return {
      ...key,
      status: hasOi && hasFunding ? "ok" : "partial",
      ...interest,
      ...funding,
    };
  } catch (error) {
    const status = error instanceof VenueHttpError ? error.status : undefined;
    if (status !== undefined && status >= 300 && status < 400)
      return {
        ...key,
        status: "unsupported",
        supported: false,
        reason: movedReason(exchange, status),
      };
    const reason =
      status === 451 || status === 403
        ? "Access restricted"
        : status === 429
          ? "Rate limited"
          : "Request failed or market unavailable";
    return {
      ...key,
      status: "error",
      reason,
      ...(mode === "ratio" ? { supported: true } : {}),
    };
  }
}

export async function analytics(
  mode: Mode,
  symbols: string[],
  exchanges: readonly Venue[],
) {
  const results = [];
  // Bound fan-out to one asset at a time, keeping venue failures independent.
  for (const symbol of symbols)
    results.push(
      ...(await Promise.all(exchanges.map((e) => read(e, symbol, mode)))),
    );
  if (mode !== "scan") return { results };

  const funding = [],
    basis = [],
    concentration = [];
  for (const symbol of symbols) {
    const group = results.filter((r) => r.symbol === symbol);
    const covered = group.filter((r) => r.notionalUsd != null);
    const total = covered.reduce((n, r) => n + (r.notionalUsd ?? 0), 0);
    for (const r of group) {
      const key = { symbol, exchange: r.exchange };
      if (r.fundingRate != null)
        funding.push({ ...key, fundingRate: r.fundingRate });
      if (r.basisBps != null) basis.push({ ...key, basisBps: r.basisBps });
      if (total > 0 && covered.length >= 2 && r.notionalUsd != null)
        concentration.push({
          ...key,
          share: r.notionalUsd / total,
          venues: covered.length,
        });
    }
  }
  funding.sort((a, b) => Math.abs(b.fundingRate) - Math.abs(a.fundingRate));
  basis.sort((a, b) => Math.abs(b.basisBps) - Math.abs(a.basisBps));
  concentration.sort((a, b) => b.share - a.share);
  return { results, rankings: { funding, basis, concentration } };
}
