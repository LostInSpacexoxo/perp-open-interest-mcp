import { Decimal } from "decimal.js";
import { market, positive, required } from "./markets.js";
import { GuardError, prepare, type Order } from "./orders.js";
import { instrument, type Venue } from "./venues.js";

export interface Request {
  exchange: Venue;
  symbol: string;
  deltaBase: number;
  execute: boolean;
}

// Do not inherit mutable precision settings from an embedding application.
const Exact = Decimal.clone({ precision: 60 });
function decimal(raw: unknown) {
  positive(raw);
  return new Exact(String(raw));
}
const capUsd = 100;
let reserved = false;

async function calculate({ exchange, symbol, deltaBase }: Request) {
  const m = await market(exchange, symbol, "plan");
  const rules = required(m.rules);
  if (!rules.active)
    throw new GuardError("Trading rules unavailable or market inactive");
  const multiplier = ["gateio", "okx", "htx", "kucoin", "kraken"].includes(
    exchange,
  )
    ? decimal(m.multiplier)
    : 1;
  const tick = decimal(rules.tick);
  const lot = decimal(rules.lot);
  const mark = decimal(m.mark);
  const sell = deltaBase > 0;
  const price = mark
    .div(tick)
    .toDecimalPlaces(0, sell ? Decimal.ROUND_CEIL : Decimal.ROUND_FLOOR)
    .mul(tick);
  const quantity = new Exact(deltaBase)
    .abs()
    .div(multiplier)
    .div(lot)
    .floor()
    .mul(lot);
  const baseQuantity = quantity.mul(multiplier);
  const notional = baseQuantity.mul(price);
  if (
    price.lte(0) ||
    quantity.lt(lot) ||
    baseQuantity.gt(Math.abs(deltaBase)) ||
    (rules.min !== undefined && quantity.lt(positive(rules.min))) ||
    (rules.max !== undefined && quantity.gt(positive(rules.max))) ||
    (rules.minUsd !== undefined && notional.lt(positive(rules.minUsd)))
  )
    throw new GuardError(
      "Rounded order outside exchange size or notional limits",
    );
  if (notional.gt(capUsd) || baseQuantity.mul(mark).gt(capUsd))
    throw new GuardError("Order exceeds 100 USD cap");
  if (!price.eq(price.toNumber()) || !quantity.eq(quantity.toNumber()))
    throw new GuardError("Order precision unavailable");
  const order: Order = {
    exchange,
    instrument: instrument(exchange, symbol),
    side: sell ? "sell" : "buy",
    price: price.toFixed(),
    quantity: quantity.toFixed(),
  };
  return {
    order,
    baseQuantity: baseQuantity.toFixed(),
    notionalUsd: notional.toFixed(),
    tickSize: tick.toFixed(),
    lotSize: lot.toFixed(),
    capUsd,
    maxOpenOrders: 1,
  };
}

export async function hedge(
  request: Request,
  live: boolean,
  signal: AbortSignal,
) {
  if (!request.execute) return { dryRun: true, ...(await calculate(request)) };
  if (!live) throw new GuardError("Execution requires --live");
  if (reserved)
    throw new GuardError(
      "Live submission limit reached or another request is in progress",
    );
  reserved = true;
  let attempted = false;
  try {
    const started = performance.now();
    const plan = await calculate(request);
    signal.throwIfAborted();
    const submit = await prepare(plan.order);
    signal.throwIfAborted();
    if (performance.now() - started > 15000)
      throw new GuardError("Stale order preflight");
    // Keep the reservation even on timeout. Never retry an ambiguous submission.
    attempted = true;
    const id = await submit();
    if (!(
      (typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id)) ||
      (typeof id === "number" && Number.isSafeInteger(id) && id > 0)
    ))
      throw Error();
    return { dryRun: false, ...plan, submitted: true, orderId: String(id) };
  } catch (error) {
    if (attempted)
      throw new GuardError(
        "Order unconfirmed. Reconcile with the venue before retrying.",
      );
    reserved = false;
    throw error;
  }
}
