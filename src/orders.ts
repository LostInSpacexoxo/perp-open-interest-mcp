import { clients, type Venue } from "./venues.js";

export class GuardError extends Error {}

function env(name: string) {
  const value = process.env[name]?.trim();
  if (!value)
    throw new GuardError("Missing environment credentials for live order");
  return value;
}

function credentials(exchange: Venue) {
  const key = exchange.toUpperCase();
  return { apiKey: env(key + "_API_KEY"), apiSecret: env(key + "_API_SECRET") };
}
function empty(orders: unknown) {
  if (!Array.isArray(orders) || orders.length !== 0)
    throw new GuardError("Open-order cap requires a verified empty order list");
}
function check(success: boolean) {
  if (!success) throw Error("Invalid exchange response");
}
export interface Order {
  exchange: Venue;
  instrument: string;
  side: "buy" | "sell";
  price: string;
  quantity: string;
}

// Complete the private preflight before returning a single-use submission to the guard.
export async function prepare({
  exchange,
  instrument: symbol,
  side,
  price,
  quantity: size,
}: Order) {
  const upper = side === "buy" ? "BUY" : "SELL";
  switch (exchange) {
    case "gateio": {
      const c = clients.gateio(credentials(exchange));
      empty(await c.getFuturesOrders({ settle: "usdt", status: "open" }));
      return async () =>
        (
          await c.submitFuturesOrder({
            settle: "usdt",
            contract: symbol,
            size: Number(size) * (side === "buy" ? 1 : -1),
            price,
            tif: "gtc",
          })
        ).id;
    }
    case "kucoin": {
      const c = clients.kucoin({
        ...credentials(exchange),
        apiPassphrase: env("KUCOIN_API_PASSPHRASE"),
      });
      // The SDK types require side and type even though they are optional
      // endpoint filters. Omitting both checks all active orders.
      const active = { status: "active" } as Parameters<typeof c.getOrders>[0];
      const { code, data } = await c.getOrders(active);
      check(code === "200000" && data.totalNum === 0);
      empty(data.items);
      return async () =>
        (
          await c.submitOrder({
            clientOid: c.generateNewOrderID(),
            symbol,
            side,
            size: Number(size),
            price,
            type: "limit",
            leverage: 1,
          })
        ).data.orderId;
    }
    case "coinbase": {
      const portfolio = env("COINBASE_PORTFOLIO");
      const c = clients.coinbase({
        ...credentials(exchange),
        apiPassphrase: env("COINBASE_API_PASSPHRASE"),
      });
      const orders = await c.getOpenOrders({ portfolio });
      empty(orders.orders ?? orders);
      return async (): Promise<unknown> =>
        (
          await c.submitOrder({
            portfolio,
            instrument: symbol,
            side: upper,
            size,
            price,
            type: "LIMIT",
            tif: "GTC",
          })
        ).order_id;
    }
    case "hyperliquid": {
      const c = clients.hyperliquid({
        privateKey: env("HYPERLIQUID_PRIVATE_KEY"),
      });
      empty(await c.getOpenOrders());
      return async () => {
        const result = await c.submitLimitOrder({
          symbol,
          side,
          price,
          size,
          timeInForce: "Gtc",
        });
        if (result.status !== "ok") return;
        const s = result.response.data.statuses[0];
        if (s && typeof s === "object") {
          if ("resting" in s) return s.resting.oid;
          if ("filled" in s) return s.filled.oid;
        }
      };
    }
    case "kraken": {
      const c = clients.kraken(credentials(exchange));
      const open = await c.getOpenOrders();
      check(open.result === "success");
      empty(open.openOrders);
      return async () => {
        const { sendStatus } = await c.submitOrder({
          symbol,
          side,
          size: Number(size),
          orderType: "lmt",
          limitPrice: Number(price),
        });
        check(
          ["placed", "filled", "partiallyFilled"].includes(sendStatus.status),
        );
        return sendStatus.order_id;
      };
    }
    case "htx": {
      const c = clients.htx(credentials(exchange));
      const { status, data } = await c.getLinearSwapCrossOpenOrders({});
      check(status === "ok" && data.total_size === 0);
      empty(data.orders);
      return async () =>
        (
          await c.submitLinearSwapCrossOrder({
            contract_code: symbol,
            direction: side,
            volume: Number(size),
            lever_rate: 1,
            order_price_type: "limit",
            price,
            offset: "open",
          })
        ).data.order_id_str;
    }
    case "binance": {
      const { apiKey, apiSecret } = credentials(exchange);
      const c = clients.binance({ api_key: apiKey, api_secret: apiSecret });
      empty(await c.getAllOpenOrders());
      return async () =>
        (
          await c.submitNewOrder({
            symbol,
            side: upper,
            type: "LIMIT",
            quantity: Number(size),
            price: Number(price),
            timeInForce: "GTC",
          })
        ).orderId;
    }
    case "bybit": {
      const { apiKey, apiSecret } = credentials(exchange);
      const c = clients.bybit({ key: apiKey, secret: apiSecret });
      const open = await c.getActiveOrders({
        category: "linear",
        settleCoin: "USDT",
      });
      check(open.retCode === 0 && !open.result.nextPageCursor);
      empty(open.result.list);
      return async () => {
        const r = await c.submitOrder({
          category: "linear",
          symbol,
          side: side === "buy" ? "Buy" : "Sell",
          orderType: "Limit",
          qty: size,
          price,
          timeInForce: "GTC",
        });
        check(r.retCode === 0);
        return r.result.orderId;
      };
    }
    case "okx": {
      const c = clients.okx({
        ...credentials(exchange),
        apiPass: env("OKX_API_PASSPHRASE"),
      });
      empty(await c.getOrderList({ instType: "SWAP" }));
      return async () => {
        const [r] = await c.submitOrder({
          instId: symbol,
          side,
          sz: size,
          px: price,
          ordType: "limit",
          tdMode: "cross",
        });
        check(r?.sCode === "0");
        return r?.ordId;
      };
    }
    case "bitget": {
      const c = clients.bitget({
        ...credentials(exchange),
        apiPass: env("BITGET_API_PASSPHRASE"),
      });
      const productType = "USDT-FUTURES";
      for (const status of ["live", "partially_filled"] as const) {
        const { code, data } = await c.getFuturesOpenOrders({
          productType,
          status,
        });
        check(code === "00000");
        // Bitget documents both null and [] as empty in the SDK.
        empty(data.entrustedList === null ? [] : data.entrustedList);
      }
      return async () =>
        (
          await c.futuresSubmitOrder({
            symbol,
            productType,
            marginMode: "crossed",
            marginCoin: "USDT",
            side,
            size,
            price,
            orderType: "limit",
            force: "gtc",
          })
        ).data.orderId;
    }
  }
}
