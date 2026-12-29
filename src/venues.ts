import { RestClient as Gate } from "gateio-api";
import { FuturesClient as Kucoin } from "kucoin-api";
import { CBInternationalClient } from "coinbase-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { DerivativesClient } from "@siebly/kraken-api";
import { FuturesClient as Htx } from "@siebly/htx-api";
import { USDMClient } from "binance";
import { RestClientV5 } from "bybit-api";
import { RestClient as Okx } from "okx-api";
import { RestClientV2 } from "bitget-api";

export const exchanges = [
  "gateio",
  "kucoin",
  "coinbase",
  "hyperliquid",
  "kraken",
  "htx",
  "binance",
  "bybit",
  "okx",
  "bitget",
] as const;
export type Venue = (typeof exchanges)[number];

export function instrument(venue: Venue, base: string) {
  const xbt = base === "BTC" ? "XBT" : base;
  switch (venue) {
    case "gateio":
      return base + "_USDT";
    case "kucoin":
      return xbt + "USDTM";
    case "coinbase":
      return base + "-PERP";
    case "hyperliquid":
      return base;
    case "kraken":
      return "PF_" + xbt + "USD";
    case "htx":
      return base + "-USDT";
    case "okx":
      return base + "-USDT-SWAP";
    default:
      return base + "USDT";
  }
}

// The SDK constructs the complete request including signatures and attribution.
export class VenueHttpError extends Error {
  constructor(readonly status: number) {
    super("Exchange HTTP request failed");
  }
}

const network = {
  customFetchFn: async (url: string, init: RequestInit) => {
    const response = await fetch(url, {
      ...init,
      // Never follow redirects. A moved public API surfaces as a 3xx status.
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    // Some SDKs only return the exchange's JSON error code, losing the HTTP
    // status. Preserve it here without carrying the URL, headers or body.
    if (!response.ok) {
      await response.body?.cancel();
      throw new VenueHttpError(response.status);
    }
    return response;
  },
};
export const clients = {
  gateio: (auth: ConstructorParameters<typeof Gate>[0] = {}) =>
    new Gate({ ...auth, ...network }),
  kucoin: (auth: ConstructorParameters<typeof Kucoin>[0] = {}) =>
    new Kucoin({ ...auth, ...network }),
  coinbase: (
    auth: ConstructorParameters<typeof CBInternationalClient>[0] = {},
  ) => new CBInternationalClient({ ...auth, ...network }),
  hyperliquid: (auth: ConstructorParameters<typeof Hyperliquid>[0] = {}) =>
    new Hyperliquid({ ...auth, ...network }),
  kraken: (auth: ConstructorParameters<typeof DerivativesClient>[0] = {}) =>
    new DerivativesClient({ ...auth, ...network }),
  htx: (auth: ConstructorParameters<typeof Htx>[0] = {}) =>
    new Htx({ ...auth, ...network }),
  binance: (auth: ConstructorParameters<typeof USDMClient>[0] = {}) =>
    new USDMClient({ ...auth, ...network }),
  bybit: (auth: ConstructorParameters<typeof RestClientV5>[0] = {}) =>
    new RestClientV5({ ...auth, ...network }),
  okx: (auth: ConstructorParameters<typeof Okx>[0] = {}) =>
    new Okx({ ...auth, ...network }),
  bitget: (auth: ConstructorParameters<typeof RestClientV2>[0] = {}) =>
    new RestClientV2({ ...auth, ...network }),
};
