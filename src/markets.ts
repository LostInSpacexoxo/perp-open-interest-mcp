import { Decimal } from "decimal.js";
import { clients, instrument, type Venue } from "./venues.js";

export function numberOf(value: unknown): number {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(value))
  )
    throw Error("Missing number");
  const n = Number(value);
  if (!Number.isFinite(n)) throw Error("Invalid number");
  return n;
}
export function positive(value: unknown) {
  const n = numberOf(value);
  if (n <= 0) throw Error("Expected positive value");
  return n;
}

export function required<T>(item: T | undefined | null): T {
  if (item == null) throw Error("Missing market");
  return item;
}

export interface Rules {
  tick: unknown;
  lot: unknown;
  min?: unknown;
  minUsd?: unknown;
  max?: unknown;
  active: boolean;
}
interface Market {
  mark: unknown;
  index?: unknown;
  funding?: unknown;
  next?: unknown;
  contracts?: unknown;
  multiplier?: unknown;
  usd?: unknown;
  rules?: Rules;
}
type Mode = "oi" | "funding" | "scan" | "plan";

export async function market(
  venue: Venue,
  base: string,
  mode: Mode,
): Promise<Market> {
  const symbol = instrument(venue, base);
  const plan = mode === "plan";
  const oi = mode === "oi" || mode === "scan";
  const rates = mode === "funding" || mode === "scan";
  switch (venue) {
    case "gateio": {
      const c = clients.gateio();
      const p = { settle: "usdt", contract: symbol } as const;
      const [m, stats] = await Promise.all([
        c.getFuturesContract(p),
        oi ? c.getFuturesStats({ ...p, interval: "5m", limit: 1 }) : undefined,
      ]);
      const s = stats?.[0];
      return {
        mark: m.mark_price,
        index: m.index_price,
        funding: m.funding_rate,
        next: Number(m.funding_next_apply) * 1000,
        contracts: s?.open_interest,
        usd: s?.open_interest_usd,
        multiplier: m.quanto_multiplier,
        rules: {
          tick: m.order_price_round,
          lot: m.enable_decimal ? m.order_size_min : 1,
          min: m.order_size_min,
          max: m.order_size_max,
          active:
            m.name === symbol &&
            m.type === "direct" &&
            m.in_delisting === false,
        },
      };
    }
    case "kucoin": {
      const { data: m } = await clients.kucoin().getSymbol({ symbol });
      const time = Number(m.nextFundingRateTime);
      return {
        mark: m.markPrice,
        index: m.indexPrice,
        funding: m.fundingFeeRate,
        next: time >= 0 && time < 86400000 ? Date.now() + time : time,
        contracts: m.openInterest,
        multiplier: m.multiplier,
        rules: {
          tick: m.tickSize,
          lot: m.lotSize,
          max: m.maxOrderQty,
          active: m.symbol === symbol && m.status === "Open" && !m.isInverse,
        },
      };
    }
    case "coinbase": {
      const m = await clients
        .coinbase()
        .getInstrumentDetails({ instrument: symbol });
      return {
        mark: m.quote.mark_price,
        index: m.quote.index_price,
        funding: m.quote.predicted_funding,
        contracts: m.open_interest,
        rules: {
          tick: m.quote_increment,
          lot: m.base_increment,
          minUsd: m.min_notional_value,
          active: m.symbol === symbol && m.trading_state === "TRADING",
        },
      };
    }
    case "hyperliquid": {
      const [meta, contexts] = await clients
        .hyperliquid()
        .getPerpAssetContexts();
      const i = meta.universe.findIndex(
        (a) => a.name === symbol && !a.isDelisted,
      );
      const m = required(contexts[i]);
      const decimals = required(meta.universe[i]).szDecimals;
      // Hyperliquid permits integer prices and limits fractional prices to five significant digits.
      const exponent = Math.min(
        0,
        Math.max(decimals - 6, new Decimal(m.markPx).e - 4),
      );
      return {
        mark: m.markPx,
        index: m.oraclePx,
        funding: m.funding,
        next: (Math.floor(Date.now() / 3600000) + 1) * 3600000,
        contracts: m.openInterest,
        rules: {
          tick: Number("1e" + exponent),
          lot: Number("1e" + -decimals),
          minUsd: 10,
          active: Number.isInteger(decimals) && decimals >= 0 && decimals <= 6,
        },
      };
    }
    case "kraken": {
      const c = clients.kraken();
      const [{ ticker: m }, info] = await Promise.all([
        c.getTicker({ symbol }),
        c.getInstruments(),
      ]);
      const r = required(
        info.instruments.find((a) => a.symbol.toUpperCase() === symbol),
      );
      // PF contracts are linear. Convert the absolute rate if no relative rate was returned.
      return {
        mark: m.markPrice,
        index: m.indexPrice,
        funding:
          m.relativeFundingRate ??
          (m.fundingRate === undefined ? null : m.fundingRate / m.indexPrice),
        contracts: m.openInterest,
        multiplier: r.contractSize,
        rules: {
          tick: r.tickSize,
          lot: Number("1e" + -Number(r.contractValueTradePrecision)),
          active:
            r.tradeable &&
            m.symbol.toUpperCase() === symbol &&
            m.suspended === false,
        },
      };
    }
    case "htx": {
      const c = clients.htx();
      const p = { contract_code: symbol };
      const [o, f, m, i, r] = await Promise.all([
        oi ? c.getLinearSwapOpenInterest(p) : undefined,
        rates ? c.getLinearSwapFundingRate(p) : undefined,
        c.getLinearSwapMarkKlines({ ...p, period: "1min", size: 1 }),
        rates ? c.getLinearSwapIndexPrice(p) : undefined,
        plan ? c.getLinearSwapContractInfo(p) : undefined,
      ]);
      const contract = r?.data.find((a) => a.contract_code === symbol);
      const interest = o?.data.find((a) => a.contract_code === symbol);
      return {
        mark: m.data[0]?.close,
        index: i?.data[0]?.index_price,
        contracts: interest?.volume,
        usd: interest?.value,
        funding: f?.data.funding_rate,
        next: f?.data.funding_time,
        multiplier: contract?.contract_size,
        rules: {
          tick: contract?.price_tick,
          lot: 1,
          active: contract?.contract_status === 1,
        },
      };
    }
    case "binance": {
      const c = clients.binance();
      const [m, o, info] = await Promise.all([
        c.getMarkPrice({ symbol }),
        oi ? c.getOpenInterest({ symbol }) : undefined,
        plan ? c.getExchangeInfo() : undefined,
      ]);
      const r = info?.symbols.find((a) => a.symbol === symbol);
      const price = r?.filters.find((a) => a.filterType === "PRICE_FILTER");
      const size = r?.filters.find((a) => a.filterType === "LOT_SIZE");
      const min = r?.filters.find((a) => a.filterType === "MIN_NOTIONAL");
      return {
        mark: m.markPrice,
        index: m.indexPrice,
        funding: m.lastFundingRate,
        next: m.nextFundingTime,
        contracts: o?.openInterest,
        rules: {
          tick: price?.tickSize,
          lot: size?.stepSize,
          min: size?.minQty,
          max: size?.maxQty,
          minUsd: min?.notional,
          active:
            m.symbol === symbol &&
            r?.contractType === "PERPETUAL" &&
            r.status === "TRADING",
        },
      };
    }
    case "bybit": {
      const c = clients.bybit();
      const p = { symbol, category: "linear" } as const;
      const [t, info] = await Promise.all([
        c.getTickers(p),
        plan ? c.getInstrumentsInfo(p) : undefined,
      ]);
      const m = required(t.result.list.find((a) => a.symbol === symbol));
      const r = info?.result.list.find((a) => a.symbol === symbol);
      return {
        mark: m.markPrice,
        index: m.indexPrice,
        funding: m.fundingRate,
        next: m.nextFundingTime,
        contracts: m.openInterest,
        usd: m.openInterestValue,
        rules: {
          tick: r?.priceFilter.tickSize,
          lot: r?.lotSizeFilter.qtyStep,
          min: r?.lotSizeFilter.minOrderQty,
          max: r?.lotSizeFilter.maxOrderQty,
          minUsd: r?.lotSizeFilter.minNotionalValue,
          active: r?.status === "Trading",
        },
      };
    }
    case "okx": {
      const c = clients.okx();
      const p = { instType: "SWAP", instId: symbol } as const;
      const [o, f, m, i, r] = await Promise.all([
        oi ? c.getOpenInterest(p) : undefined,
        rates ? c.getFundingRate({ instId: symbol }) : undefined,
        c.getMarkPrice(p),
        rates ? c.getIndexTickers({ instId: base + "-USDT" }) : undefined,
        plan ? c.getInstruments(p) : undefined,
      ]);
      const rule = r?.find((a) => a.instId === symbol);
      return {
        mark: m[0]?.markPx,
        index: i?.[0]?.idxPx,
        funding: f?.[0]?.fundingRate,
        next: f?.[0]?.fundingTime,
        contracts: o?.[0]?.oi,
        usd: o?.[0]?.oiUsd,
        multiplier: rule?.ctVal,
        rules: {
          tick: rule?.tickSz,
          lot: rule?.lotSz,
          min: rule?.minSz,
          max: rule?.maxLmtSz,
          active:
            rule?.state === "live" &&
            rule.ctValCcy === base &&
            m[0]?.instId === symbol,
        },
      };
    }
    case "bitget": {
      const c = clients.bitget();
      const p = { symbol, productType: "USDT-FUTURES" } as const;
      const [t, f, info] = await Promise.all([
        c.getFuturesTicker(p),
        rates ? c.getFuturesNextFundingTime(p) : undefined,
        plan ? c.getFuturesContractConfig(p) : undefined,
      ]);
      const m = required(t.data.find((a) => a.symbol === symbol));
      const r = info?.data.find((a) => a.symbol === symbol);
      return {
        mark: m.markPrice,
        index: m.indexPrice,
        funding: m.fundingRate,
        next: f?.data[0]?.nextFundingTime,
        contracts: m.holdingAmount,
        rules: {
          tick:
            r &&
            new Decimal(r.priceEndStep)
              .div(new Decimal(10).pow(r.pricePlace))
              .toFixed(),
          lot: r?.sizeMultiplier,
          min: r?.minTradeNum,
          minUsd: r?.minTradeUSDT,
          active: r?.symbolStatus === "normal",
        },
      };
    }
  }
}
