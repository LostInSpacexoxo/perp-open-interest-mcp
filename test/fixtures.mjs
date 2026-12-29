import { createServer } from "node:http";
import { once } from "node:events";

const next = 1900000000000;
const symbol = "BTCUSDT";
const markPrice = "100.03",
  indexPrice = "100",
  fundingRate = "0.001";
const linear = {
  symbol,
  markPrice,
  indexPrice,
  fundingRate,
  nextFundingTime: next,
  openInterest: "20",
};
const contract_code = "BTC-USDT";
const instId = "BTC-USDT-SWAP";
const success = { result: "success", serverTime: new Date().toISOString() };
const perp = { name: "BTC", szDecimals: 2, maxLeverage: 10 };
const meta = { universe: [perp] };
const ratio = { longShortRatio: "2", timestamp: next };
const trades = [
  { side: "buy", size: 4 },
  { side: "sell", size: 2 },
];
const pending = [{ id: 7 }];

function reply({ host, path, method, body }, busy) {
  const open = busy ? pending : [];
  if (host.includes("gateio")) {
    if (path.endsWith("BTC_USDT"))
      return {
        name: "BTC_USDT",
        mark_price: markPrice,
        index_price: indexPrice,
        funding_rate: fundingRate,
        funding_next_apply: next / 1000,
        quanto_multiplier: "0.01",
        order_price_round: "0.1",
        order_size_min: 1,
        type: "direct",
        in_delisting: false,
      };
    if (path.endsWith("contract_stats"))
      return [
        {
          open_interest: 200,
          open_interest_usd: 200,
          lsr_account: 2,
          time: next / 1000,
        },
      ];
    if (path.endsWith("orders")) return method === "GET" ? open : { id: 42 };
  }
  if (host.includes("kucoin")) {
    const wrap = (data) => ({ code: "200000", data });
    if (path.endsWith("trade/history"))
      return wrap(trades.map((t) => ({ ...t, ts: next * 1e6 })));
    if (path.endsWith("XBTUSDTM"))
      return wrap({
        ...linear,
        symbol: "XBTUSDTM",
        fundingFeeRate: fundingRate,
        nextFundingRateTime: next,
        multiplier: 0.01,
        tickSize: 0.1,
        lotSize: 1,
        status: "Open",
      });
    if (path.endsWith("orders"))
      return wrap(
        method === "GET"
          ? { totalNum: open.length, items: open }
          : { orderId: "42" },
      );
  }
  if (host.includes("coinbase")) {
    if (path.endsWith("BTC-PERP"))
      return {
        symbol: "BTC-PERP",
        open_interest: "30",
        base_increment: "0.01",
        quote_increment: "0.1",
        trading_state: "TRADING",
        quote: {
          mark_price: markPrice,
          index_price: indexPrice,
          predicted_funding: fundingRate,
        },
      };
    if (path.endsWith("orders"))
      return method === "GET" ? { orders: open } : { order_id: "42" };
  }
  if (host.includes("hyperliquid")) {
    switch (body.type) {
      case "recentTrades":
        return [
          { side: "A", sz: "0.5", time: next },
          { side: "B", sz: "1", time: next },
        ];
      case "metaAndAssetCtxs":
        return [
          meta,
          [
            {
              markPx: markPrice,
              oraclePx: indexPrice,
              funding: fundingRate,
              openInterest: "5",
            },
          ],
        ];
      case "meta":
        return meta;
      case "allPerpMetas":
        return [meta];
      case "perpDexs":
        return [null];
      case "spotMeta":
        return { universe: [], tokens: [] };
      case "userRole":
        return { role: "user" };
      case "openOrders":
        return open;
      case "maxBuilderFee":
        return 100;
    }
    if (body.action?.type === "setReferrer")
      return { status: "ok", response: { type: "default" } };
    if (body.action?.type === "order")
      return {
        status: "ok",
        response: {
          type: "order",
          data: { statuses: [{ resting: { oid: 42 } }] },
        },
      };
  }
  if (host.includes("kraken")) {
    if (path.endsWith("history"))
      return {
        ...success,
        history: trades.map((t) => ({
          ...t,
          type: "fill",
          time: new Date(next).toISOString(),
        })),
      };
    const symbol = "PF_XBTUSD";
    if (path.endsWith(symbol))
      return {
        ...success,
        ticker: {
          ...linear,
          symbol: symbol.toLowerCase(),
          fundingRate: 0.1,
          suspended: false,
        },
      };
    if (path.endsWith("instruments"))
      return {
        ...success,
        instruments: [
          {
            symbol,
            contractSize: 1,
            tickSize: 0.1,
            contractValueTradePrecision: 2,
            tradeable: true,
          },
        ],
      };
    if (path.endsWith("openorders")) return { ...success, openOrders: open };
    if (path.endsWith("sendorder"))
      return { ...success, sendStatus: { status: "placed", order_id: "42" } };
  }
  if (host.includes("hbdm")) {
    const data = {
      swap_elite_account_ratio: {
        list: [{ buy_ratio: 0.6, sell_ratio: 0.3, ts: next }],
      },
      swap_contract_info: [
        {
          contract_code,
          contract_size: 0.01,
          price_tick: 0.1,
          contract_status: 1,
        },
      ],
      swap_open_interest: [{ contract_code, volume: 400, value: 400 }],
      swap_index: [{ index_price: indexPrice }],
      linear_swap_mark_price_kline: [{ close: markPrice }],
      swap_funding_rate: { funding_rate: fundingRate, funding_time: next },
      swap_cross_openorders: { orders: open, total_size: open.length },
      swap_cross_order: { order_id_str: "42" },
    }[path.split("/").at(-1)];
    if (data) return { status: "ok", data, ts: next };
  }
  if (host.includes("binance")) {
    if (path.endsWith("premiumIndex"))
      return { ...linear, lastFundingRate: "-0.003" };
    if (path.endsWith("openInterest")) return linear;
    if (path.endsWith("globalLongShortAccountRatio")) return [ratio];
    if (path.endsWith("exchangeInfo"))
      return {
        symbols: [
          {
            symbol,
            status: "TRADING",
            contractType: "PERPETUAL",
            filters: [
              { filterType: "PRICE_FILTER", tickSize: "0.1" },
              { filterType: "LOT_SIZE", stepSize: "0.01", minQty: "0.01" },
              { filterType: "MIN_NOTIONAL", notional: "5" },
            ],
          },
        ],
      };
    if (path.endsWith("openOrders")) return open;
    if (path.endsWith("order")) return { orderId: 42 };
  }
  if (host.includes("bybit")) {
    const result = {
      tickers: { list: [{ ...linear, openInterestValue: "2000" }] },
      "account-ratio": {
        list: [{ buyRatio: "0.6", sellRatio: "0.3", timestamp: next }],
      },
      "instruments-info": {
        list: [
          {
            symbol,
            status: "Trading",
            priceFilter: { tickSize: "0.1" },
            lotSizeFilter: { qtyStep: "0.01", minOrderQty: "0.01" },
          },
        ],
      },
      realtime: { list: open },
      create: { orderId: "42" },
    }[path.split("/").at(-1)];
    if (result) return { retCode: 0, retMsg: "OK", result, time: next };
  }
  if (host.includes("okx")) {
    const data = {
      "long-short-account-ratio-contract": [[String(next), "2"]],
      "open-interest": [{ oi: "900", oiUsd: "900" }],
      "funding-rate": [{ fundingRate, fundingTime: next }],
      "mark-price": [{ instId, markPx: markPrice }],
      "index-tickers": [{ idxPx: indexPrice }],
      instruments: [
        {
          instId,
          state: "live",
          ctValCcy: "BTC",
          ctVal: "0.01",
          tickSz: "0.1",
          lotSz: "1",
          minSz: "1",
        },
      ],
      "orders-pending": open,
      order: [{ sCode: "0", ordId: "42" }],
    }[path.split("/").at(-1)];
    if (data) return { code: "0", msg: "", data };
  }
  if (host.includes("bitget")) {
    const data = {
      ticker: [{ ...linear, holdingAmount: "7" }],
      "account-long-short": [{ longShortAccountRatio: "2", ts: next }],
      "funding-time": [{ nextFundingTime: next }],
      contracts: [
        {
          symbol,
          symbolStatus: "normal",
          pricePlace: "1",
          priceEndStep: "1",
          sizeMultiplier: "0.01",
          minTradeNum: "0.01",
        },
      ],
      "orders-pending": { entrustedList: open },
      "place-order": { orderId: "42" },
    }[path.split("/").at(-1)];
    if (data) return { code: "00000", msg: "success", data };
  }
}

export async function fixture(t) {
  const state = { requests: [], busy: false, fail: false };
  const misses = (state.misses = []);
  const mock = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString();
    const url = new URL(req.url, "http://localhost");
    const [, host, ...rest] = url.pathname.split("/");
    const path = "/" + rest.join("/");
    const request = {
      host,
      path,
      method: req.method,
      headers: req.headers,
      query: Object.fromEntries(url.searchParams),
      body: text.startsWith("{")
        ? JSON.parse(text)
        : Object.fromEntries(new URLSearchParams(text)),
    };
    state.requests.push(request);
    let data = reply(request, state.busy);
    if (state.change) data = state.change(request, data);
    if (data === undefined) misses.push(host + path);
    res.writeHead(
      state.status ?? (state.fail ? 503 : data === undefined ? 404 : 200),
      {
        "content-type": "application/json",
        ...(state.status >= 300 && state.status < 400
          ? { location: "http://127.0.0.1:9/moved" }
          : {}),
      },
    );
    res.end(
      JSON.stringify(
        state.fail || state.status
          ? { message: "sensitive diagnostic" }
          : (data ?? {}),
      ),
    );
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  state.port = String(mock.address().port);
  state.close = () => {
    mock.close();
    mock.closeAllConnections();
  };
  t?.after(state.close);
  return state;
}
