// jett-research-api — paid utility + data API for AI agents, x402 v2 exact USDC on Base.
// Facilitator: PayAI (https://facilitator.payai.network), no API key needed within
// the 1,000 free settlement credits per receiving wallet.
// Prices: $0.001-$0.002/call (undercutting competitors). Failed handler calls
// are NOT settled (handler runs before settle).
// No runtime dependencies; runs on Cloudflare Workers free plan.

const PAY_TO = "0x23F3300C054327b403522e2B786EC399013555BA";
const NETWORK = "eip155:8453"; // Base mainnet
const ASSET = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; // native USDC on Base
const FACILITATOR = "https://facilitator.payai.network";
const MAX_BODY_BYTES = 200_000;
const SERVICE_NAME = "Jett Research";

const ROUTES = {
  "/v1/json-repair": {
    methods: ["POST"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["json-repair", "fix-malformed-json", "llm-output-cleanup"],
    description: "Jett Research json repair: fix malformed JSON from LLM output (code fences, trailing commas, unquoted keys, single quotes) and return the parsed value plus pretty-printed JSON.",
    input: { text: "string — the malformed JSON text" },
    exampleInput: { text: "{name: 'ada', tags: ['ai',],}" },
    exampleOutput: { ok: true, fixes: ["removed_trailing_commas", "quoted_keys"], value: { name: "ada", tags: ["ai"] } },
    handler: jsonRepair,
  },
  "/v1/text-cleanup": {
    methods: ["POST"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["text-cleanup", "normalize-text", "unicode-cleanup"],
    description: "Jett Research text cleanup: normalize messy text, smart quotes and whitespace, strip zero-width characters, collapse duplicate blank lines.",
    input: { text: "string — the text to clean" },
    exampleInput: { text: "Hello  “world”" },
    exampleOutput: { ok: true, text: 'Hello "world"', charsBefore: 15, charsAfter: 13 },
    handler: textCleanup,
  },
  "/v1/html-to-markdown": {
    methods: ["POST"], priceAtomic: "2000", priceUsd: 0.002,
    tags: ["html-to-markdown", "content-extraction", "markdown"],
    description: "Jett Research HTML to Markdown converter: convert an HTML fragment to clean Markdown (headings, links, lists, paragraphs; scripts and styles removed).",
    input: { html: "string — the HTML fragment" },
    exampleInput: { html: "<h1>Hi</h1><p>Text</p>" },
    exampleOutput: { ok: true, markdown: "# Hi\n\nText" },
    handler: htmlToMarkdownRoute,
  },
  "/v1/url-to-markdown": {
    methods: ["GET", "POST"], priceAtomic: "2000", priceUsd: 0.002,
    tags: ["url-to-markdown", "web-scraping", "content-extraction"],
    description: "Jett Research URL to Markdown: fetch a public web page URL and extract clean readable Markdown with title, for agents that need page content without HTML noise.",
    input: { url: "string — public http(s) page URL (query param on GET, JSON body on POST)" },
    exampleInput: { url: "https://example.com" },
    exampleOutput: { ok: true, url: "https://example.com/", title: "Example Domain", markdown: "# Example Domain" },
    handler: urlToMarkdown,
  },
  "/v1/chain/block-number": {
    methods: ["GET"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["onchain-data", "block-number", "base", "ethereum"],
    description: "Jett Research on-chain block number: latest block height for Base, Ethereum, Polygon, Arbitrum or Optimism via public RPC.",
    input: { chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { chain: "base" },
    exampleOutput: { ok: true, chain: "base", chainId: 8453, blockNumber: 40000000 },
    handler: chainBlockNumber,
  },
  "/v1/chain/gas": {
    methods: ["GET"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["onchain-data", "gas-price", "base", "ethereum"],
    description: "Jett Research gas price: current gas price and max priority fee in gwei for Base, Ethereum, Polygon, Arbitrum or Optimism.",
    input: { chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { chain: "base" },
    exampleOutput: { ok: true, chain: "base", chainId: 8453, gasPriceGwei: "0.01", maxPriorityFeeGwei: "0.001" },
    handler: chainGas,
  },
  "/v1/chain/balance": {
    methods: ["GET"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["onchain-data", "wallet-balance", "base", "ethereum"],
    description: "Jett Research wallet balance: native token balance (ETH/POL) of any address on Base, Ethereum, Polygon, Arbitrum or Optimism.",
    input: { address: "string — 0x wallet address", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { address: "0x0000000000000000000000000000000000000000", chain: "base" },
    exampleOutput: { ok: true, chain: "base", address: "0x0000000000000000000000000000000000000000", balanceWei: "0", balance: "0", symbol: "ETH" },
    handler: chainBalance,
  },
  "/v1/chain/erc20-balance": {
    methods: ["GET"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["onchain-data", "erc20-balance", "token-balance", "base"],
    description: "Jett Research ERC-20 token balance: token balance of any wallet for any ERC-20 contract on Base, Ethereum, Polygon, Arbitrum or Optimism, with decimals applied.",
    input: { address: "string — 0x wallet address", token: "string — 0x ERC-20 contract address", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { address: "0x0000000000000000000000000000000000000000", token: ASSET, chain: "base" },
    exampleOutput: { ok: true, chain: "base", balanceRaw: "0", decimals: 6, balance: "0" },
    handler: chainErc20Balance,
  },
  "/v1/price": {
    methods: ["GET"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["crypto-price", "token-price", "market-data"],
    description: "Jett Research crypto price: current USD and IDR price for BTC, ETH, SOL, USDC, USDT and other major coins, plus 24h change.",
    input: { symbol: "string — ticker like ETH, BTC, SOL (or id: CoinGecko id)" },
    exampleInput: { symbol: "ETH" },
    exampleOutput: { ok: true, symbol: "ETH", usd: 3000, idr: 48000000, usd24hChange: 1.2 },
    handler: cryptoPrice,
  },
  "/v1/weather": {
    methods: ["GET"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["weather", "forecast", "city-weather"],
    description: "Jett Research weather: current temperature, humidity, wind and conditions for any city worldwide.",
    input: { city: "string — city name, e.g. Jakarta" },
    exampleInput: { city: "Jakarta" },
    exampleOutput: { ok: true, city: "Jakarta", country: "Indonesia", temperatureC: 31, humidityPct: 70 },
    handler: weather,
  },
  "/v1/fx": {
    methods: ["GET"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["fx-rates", "currency-conversion", "exchange-rate"],
    description: "Jett Research FX rates: convert between fiat currencies (USD, IDR, EUR, SGD and 30+ more) at ECB reference rates.",
    input: { from: "string — base currency, default USD", to: "string — target currency, e.g. IDR", amount: "number — amount to convert, default 1" },
    exampleInput: { from: "USD", to: "IDR", amount: "1" },
    exampleOutput: { ok: true, from: "USD", to: "IDR", rate: 16000, amount: 1, converted: 16000 },
    handler: fxRate,
  },
  "/v1/dns": {
    methods: ["GET"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["dns-lookup", "domain", "network-tools"],
    description: "Jett Research DNS lookup: resolve A, AAAA, CNAME, MX, TXT, NS and other DNS records for any domain via Cloudflare DNS-over-HTTPS.",
    input: { name: "string — domain name", type: "string — record type, default A" },
    exampleInput: { name: "example.com", type: "A" },
    exampleOutput: { ok: true, name: "example.com", type: "A", answers: [{ name: "example.com", ttl: 300, data: "93.184.216.34" }] },
    handler: dnsLookup,
  },
};

function requirements(route) {
  return {
    scheme: "exact",
    network: NETWORK,
    amount: route.priceAtomic,
    asset: ASSET,
    payTo: PAY_TO,
    maxTimeoutSeconds: 120,
    extra: { name: "USD Coin", version: "2" },
  };
}

function paymentRequired(url, route, error) {
  const method = route.methods[0];
  const body = {
    x402Version: 2,
    ...(error ? { error } : {}),
    resource: {
      url, description: route.description, mimeType: "application/json",
      serviceName: SERVICE_NAME, tags: route.tags,
    },
    accepts: [requirements(route)],
    extensions: {
      bazaar: {
        info: {
          input: method === "GET"
            ? { type: "http", method, queryParams: route.exampleInput }
            : { type: "http", method, bodyType: "json", body: route.exampleInput },
          output: { type: "json", example: route.exampleOutput },
        },
        schema: {
          type: "object",
          properties: {
            input: { type: "object" },
            output: { type: "object" },
          },
        },
      },
    },
  };
  return new Response(JSON.stringify(body), {
    status: 402,
    headers: {
      "content-type": "application/json",
      "PAYMENT-REQUIRED": b64encode(JSON.stringify(body)),
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
    },
  });
}

function b64encode(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64decode(s) {
  const bin = atob(s);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function facilitatorCall(path, payload, reqs) {
  const res = await fetch(`${FACILITATOR}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ x402Version: 2, paymentPayload: payload, paymentRequirements: reqs }),
  });
  let data = null;
  try { data = await res.json(); } catch { /* keep null */ }
  return { status: res.status, data };
}

function jsonResponse(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*", ...extraHeaders },
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "content-type, PAYMENT-SIGNATURE, X-PAYMENT",
          "access-control-expose-headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
        },
      });
    }

    if (path === "/" || path === "/health") {
      return jsonResponse({
        name: "jett-research-api",
        description: "Utility and data API for AI agents. Pay per call in USDC on Base via x402. Failed calls are not charged.",
        priceUsdPerCall: 0.001,
        priceRangeUsd: [0.001, 0.002],
        network: NETWORK,
        asset: ASSET,
        payTo: PAY_TO,
        endpoints: Object.entries(ROUTES).map(([p, r]) => ({
          methods: r.methods, path: p, priceUsd: r.priceUsd, description: r.description, input: r.input,
        })),
        discovery: { openapi: "/openapi.json", wellKnown: "/.well-known/x402", llms: "/llms.txt" },
      });
    }

    if (path === "/openapi.json") return jsonResponse(openApi(url.origin));
    if (path === "/.well-known/x402") {
      return jsonResponse({
        version: 1,
        resources: Object.keys(ROUTES).map((p) => `${url.origin}${p}`),
      });
    }
    if (path === "/llms.txt") {
      const lines = [
        "# jett-research-api (Jett Research)",
        "Paid utility and data API for AI agents. Calls cost 0.001-0.002 USDC on Base (eip155:8453) via x402 exact scheme. Failed calls are not charged.",
        "Unpaid requests return HTTP 402 with payment requirements; retry with a PAYMENT-SIGNATURE header.",
        ...Object.entries(ROUTES).map(([p, r]) =>
          `- ${r.methods.join("/")} ${p} ($${r.priceUsd}) — ${r.description} Input: ${JSON.stringify(r.input)}`),
        "Discovery: /openapi.json",
      ];
      return new Response(lines.join("\n") + "\n", { headers: { "content-type": "text/plain", "access-control-allow-origin": "*" } });
    }

    const route = ROUTES[path];
    if (!route) return jsonResponse({ error: "not_found", path }, 404);
    if (!route.methods.includes(request.method)) {
      // Discovery probes (GET/HEAD) must reach the 402 challenge, not a 405.
      return paymentRequired(url.href, route);
    }

    const reqs = requirements(route);
    const sigHeader = request.headers.get("PAYMENT-SIGNATURE") || request.headers.get("X-PAYMENT");
    if (!sigHeader) return paymentRequired(url.href, route);

    let payload;
    try {
      payload = JSON.parse(b64decode(sigHeader));
    } catch {
      return paymentRequired(url.href, route, "invalid_payment_header");
    }

    // The accepted terms must match what we advertised for this route.
    const acc = payload.accepted || {};
    const matches =
      acc.scheme === reqs.scheme &&
      acc.network === reqs.network &&
      String(acc.amount) === reqs.amount &&
      String(acc.asset || "").toLowerCase() === ASSET.toLowerCase() &&
      String(acc.payTo || "").toLowerCase() === PAY_TO.toLowerCase();
    if (!matches) return paymentRequired(url.href, route, "payment_terms_mismatch");

    const verify = await facilitatorCall("/verify", payload, reqs);
    if (!verify.data || verify.data.isValid !== true) {
      return paymentRequired(url.href, route, (verify.data && verify.data.invalidReason) || "payment_verification_failed");
    }

    let input;
    if (request.method === "GET") {
      input = Object.fromEntries(url.searchParams.entries());
    } else {
      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) return jsonResponse({ error: "body_too_large", maxBytes: MAX_BODY_BYTES }, 413);
      try { input = JSON.parse(raw || "{}"); } catch { return jsonResponse({ error: "invalid_json_body" }, 400); }
      // Allow query params to fill gaps on POST routes too.
      for (const [k, v] of url.searchParams.entries()) if (input[k] === undefined) input[k] = v;
    }

    let result;
    try {
      result = await route.handler(input);
    } catch (e) {
      // Not settled: failed calls are not charged.
      return jsonResponse({ error: "handler_error", message: String(e && e.message || e) }, 422);
    }

    const settle = await facilitatorCall("/settle", payload, reqs);
    if (!settle.data || settle.data.success !== true) {
      return paymentRequired(url.href, route, (settle.data && settle.data.errorReason) || "settlement_failed");
    }

    return jsonResponse(result, 200, {
      "PAYMENT-RESPONSE": b64encode(JSON.stringify(settle.data)),
      "access-control-expose-headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
    });
  },
};

function openApi(origin) {
  const paths = {};
  for (const [p, r] of Object.entries(ROUTES)) {
    paths[p] = {};
    for (const m of r.methods) {
      const op = {
        summary: r.description,
        tags: r.tags,
        "x-payment-info": {
          price: { mode: "fixed", currency: "USD", amount: String(r.priceUsd) },
          protocols: [{ x402: {} }],
        },
        responses: {
          "200": {
            description: "Result",
            content: { "application/json": { example: r.exampleOutput } },
          },
          "402": { description: "Payment required (x402)" },
        },
      };
      if (m === "GET") {
        op.parameters = Object.entries(r.input).map(([k, d]) => ({
          name: k, in: "query", required: k === "address" || k === "token" || k === "name" || k === "city" || k === "url",
          schema: { type: "string" }, description: d,
          ...(r.exampleInput[k] !== undefined ? { example: String(r.exampleInput[k]) } : {}),
        }));
      } else {
        op.requestBody = {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: Object.fromEntries(Object.keys(r.input).map((k) => [k, { type: "string", description: r.input[k] }])),
                required: Object.keys(r.input).filter((k) => k !== "chain"),
              },
              example: r.exampleInput,
            },
          },
        };
      }
      paths[p][m.toLowerCase()] = op;
    }
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "jett-research-api",
      version: "2.0.0",
      description: "Utility and data API for AI agents by Jett Research, paid per call in USDC on Base via x402. On-chain data, crypto prices, weather, FX, DNS, URL/HTML to Markdown, JSON repair and text cleanup at $0.001-$0.002 per call. Failed calls are not charged.",
      contact: { name: SERVICE_NAME, url: origin },
      "x-guidance": "Call a paid route without payment to get a 402 challenge, sign the exact USDC authorization, retry with PAYMENT-SIGNATURE header. GET routes take query parameters; POST routes take a JSON body.",
    },
    servers: [{ url: origin }],
    paths,
  };
}

// ---- upstream helpers ----

async function fetchJson(url, opts = {}, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!res.ok) throw new Error(`upstream ${res.status} for ${new URL(url).hostname}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const CHAINS = {
  base: { rpc: "https://mainnet.base.org", chainId: 8453, symbol: "ETH" },
  ethereum: { rpc: "https://ethereum-rpc.publicnode.com", chainId: 1, symbol: "ETH" },
  polygon: { rpc: "https://polygon-rpc.com", chainId: 137, symbol: "POL" },
  arbitrum: { rpc: "https://arb1.arbitrum.io/rpc", chainId: 42161, symbol: "ETH" },
  optimism: { rpc: "https://mainnet.optimism.io", chainId: 10, symbol: "ETH" },
};

function chainOf(input) {
  const name = String(input.chain || "base").toLowerCase();
  const c = CHAINS[name];
  if (!c) throw new Error(`unknown chain "${name}" (use base, ethereum, polygon, arbitrum, optimism)`);
  return { name, ...c };
}

async function rpc(chain, method, params) {
  const data = await fetchJson(chain.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (data.error) throw new Error(`rpc error: ${data.error.message || JSON.stringify(data.error)}`);
  return data.result;
}

function requireAddress(v, field) {
  const a = String(v || "");
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) throw new Error(`${field} must be a 0x-prefixed 40-hex address`);
  return a;
}

function formatUnits(raw, decimals) {
  const neg = raw < 0n;
  let s = (neg ? -raw : raw).toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals) || "0";
  const frac = decimals ? s.slice(s.length - decimals).replace(/0+$/, "") : "";
  return (neg ? "-" : "") + whole + (frac ? "." + frac : "");
}

async function chainBlockNumber(input) {
  const chain = chainOf(input);
  const hex = await rpc(chain, "eth_blockNumber", []);
  return { ok: true, chain: chain.name, chainId: chain.chainId, blockNumber: Number(BigInt(hex)) };
}

async function chainGas(input) {
  const chain = chainOf(input);
  const gasHex = await rpc(chain, "eth_gasPrice", []);
  let priority = null;
  try {
    const pHex = await rpc(chain, "eth_maxPriorityFeePerGas", []);
    priority = formatUnits(BigInt(pHex), 9);
  } catch { /* some chains lack it */ }
  return {
    ok: true, chain: chain.name, chainId: chain.chainId,
    gasPriceWei: BigInt(gasHex).toString(),
    gasPriceGwei: formatUnits(BigInt(gasHex), 9),
    maxPriorityFeeGwei: priority,
  };
}

async function chainBalance(input) {
  const chain = chainOf(input);
  const address = requireAddress(input.address, "address");
  const hex = await rpc(chain, "eth_getBalance", [address, "latest"]);
  const wei = BigInt(hex);
  return {
    ok: true, chain: chain.name, chainId: chain.chainId, address,
    balanceWei: wei.toString(), balance: formatUnits(wei, 18), symbol: chain.symbol,
  };
}

async function chainErc20Balance(input) {
  const chain = chainOf(input);
  const address = requireAddress(input.address, "address");
  const token = requireAddress(input.token, "token");
  const padded = address.slice(2).toLowerCase().padStart(64, "0");
  const balHex = await rpc(chain, "eth_call", [{ to: token, data: "0x70a08231" + padded }, "latest"]);
  let decimals = 18;
  try {
    const dHex = await rpc(chain, "eth_call", [{ to: token, data: "0x313ce567" }, "latest"]);
    decimals = Number(BigInt(dHex));
    if (!(decimals >= 0 && decimals <= 36)) decimals = 18;
  } catch { /* default 18 */ }
  const raw = BigInt(balHex || "0x0");
  return {
    ok: true, chain: chain.name, chainId: chain.chainId, address, token,
    balanceRaw: raw.toString(), decimals, balance: formatUnits(raw, decimals),
  };
}

const COIN_IDS = {
  BTC: "bitcoin", ETH: "ethereum", SOL: "solana", USDC: "usd-coin", USDT: "tether",
  BNB: "binancecoin", XRP: "ripple", DOGE: "dogecoin", ADA: "cardano", TRX: "tron",
  AVAX: "avalanche-2", LINK: "chainlink", DOT: "polkadot", LTC: "litecoin",
  NEAR: "near", ARB: "arbitrum", OP: "optimism", BASE: "base", SUI: "sui", TON: "the-open-network",
};

async function cryptoPrice(input) {
  const symbol = String(input.symbol || "").toUpperCase();
  const id = String(input.id || COIN_IDS[symbol] || "").toLowerCase();
  if (!id) throw new Error(`unknown symbol "${symbol}" — pass a major ticker or a CoinGecko id`);
  const data = await fetchJson(
    `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=usd,idr&include_24hr_change=true`,
    { headers: { accept: "application/json" } });
  const row = data[id];
  if (!row) throw new Error(`no price found for ${id}`);
  return {
    ok: true, symbol: symbol || id.toUpperCase(), id,
    usd: row.usd, idr: row.idr, usd24hChange: row.usd_24h_change ?? null,
    source: "coingecko",
  };
}

async function weather(input) {
  const city = String(input.city || "").trim();
  if (!city) throw new Error("city is required");
  try {
    return await weatherOpenMeteo(city);
  } catch {
    return weatherWttr(city); // fallback if Open-Meteo rate-limits
  }
}

async function weatherWttr(city) {
  const data = await fetchJson(`https://wttr.in/${encodeURIComponent(city)}?format=j1`,
    { headers: { "user-agent": "curl/8.0" } });
  const cur = data.current_condition && data.current_condition[0];
  const area = data.nearest_area && data.nearest_area[0];
  if (!cur) throw new Error(`city not found: ${city}`);
  return {
    ok: true,
    city: area?.areaName?.[0]?.value || city,
    country: area?.country?.[0]?.value || null,
    latitude: area ? Number(area.latitude) : null,
    longitude: area ? Number(area.longitude) : null,
    temperatureC: Number(cur.temp_C), feelsLikeC: Number(cur.FeelsLikeC),
    humidityPct: Number(cur.humidity), windKmh: Number(cur.windspeedKmph),
    condition: cur.weatherDesc?.[0]?.value || null,
    observedAt: cur.localObsDateTime || null, source: "wttr.in",
  };
}

async function weatherOpenMeteo(city) {
  const geo = await fetchJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`);
  const place = geo.results && geo.results[0];
  if (!place) throw new Error(`city not found: ${city}`);
  const fc = await fetchJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`);
  const cur = fc.current || {};
  return {
    ok: true, city: place.name, country: place.country, admin1: place.admin1 || null,
    latitude: place.latitude, longitude: place.longitude, timezone: fc.timezone,
    temperatureC: cur.temperature_2m, feelsLikeC: cur.apparent_temperature,
    humidityPct: cur.relative_humidity_2m, windKmh: cur.wind_speed_10m,
    weatherCode: cur.weather_code, observedAt: cur.time, source: "open-meteo",
  };
}

async function fxRate(input) {
  const from = String(input.from || "USD").toUpperCase();
  const to = String(input.to || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) throw new Error("from/to must be 3-letter currency codes");
  const amount = Number(input.amount ?? 1);
  if (!Number.isFinite(amount)) throw new Error("amount must be a number");
  if (from === to) return { ok: true, from, to, rate: 1, amount, converted: amount, source: "frankfurter (ECB)" };
  const data = await fetchJson(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`);
  const rate = data.rates && data.rates[to];
  if (!rate) throw new Error(`no FX rate for ${from}->${to}`);
  return { ok: true, from, to, rate, amount, converted: amount * rate, date: data.date, source: "frankfurter (ECB)" };
}

const DNS_TYPES = { A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, MX: 15, TXT: 16, AAAA: 28, SRV: 33, CAA: 257 };

async function dnsLookup(input) {
  const name = String(input.name || "").trim().toLowerCase();
  const type = String(input.type || "A").toUpperCase();
  if (!/^[a-z0-9._-]+$/.test(name) || !name.includes(".")) throw new Error("name must be a domain name");
  if (!DNS_TYPES[type]) throw new Error(`unsupported DNS type "${type}"`);
  const data = await fetchJson(
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`,
    { headers: { accept: "application/dns-json" } });
  return {
    ok: true, name, type, status: data.Status,
    answers: (data.Answer || []).map((a) => ({ name: a.name, ttl: a.TTL, data: a.data })),
    source: "cloudflare-doh",
  };
}

function assertPublicUrl(raw) {
  let u;
  try { u = new URL(String(raw || "")); } catch { throw new Error("url must be a valid http(s) URL"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("url must be http or https");
  const host = u.hostname.toLowerCase();
  const privateHost =
    host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") ||
    /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^169\.254\./.test(host) ||
    host === "::1" || host.startsWith("[::") || /^0\./.test(host);
  if (privateHost) throw new Error("url host is not public");
  return u;
}

async function urlToMarkdown(input) {
  const u = assertPublicUrl(input.url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  let res;
  try {
    res = await fetch(u.href, {
      signal: ctrl.signal, redirect: "follow",
      headers: { "user-agent": "jett-research-api/2.0 (+x402 agent API)", accept: "text/html,application/xhtml+xml,text/plain" },
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`fetch failed: HTTP ${res.status}`);
  assertPublicUrl(res.url || u.href);
  const ctype = (res.headers.get("content-type") || "").toLowerCase();
  if (ctype && !/(text\/html|application\/xhtml|text\/plain)/.test(ctype)) {
    throw new Error(`unsupported content-type: ${ctype}`);
  }
  let html = (await res.text()).slice(0, 500_000);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(stripTags(titleMatch[1])).trim() : null;
  html = html
    .replace(/<nav[\s\S]*?<\/nav>/gi, "")
    .replace(/<header[\s\S]*?<\/header>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
    .replace(/<aside[\s\S]*?<\/aside>/gi, "");
  const { markdown } = htmlToMarkdown({ html });
  const clipped = markdown.slice(0, 60_000);
  return {
    ok: true, url: res.url || u.href, title,
    markdown: clipped, chars: clipped.length, truncated: markdown.length > clipped.length,
  };
}

async function htmlToMarkdownRoute(input) {
  if (!String(input.html || "").trim() && input.url) return urlToMarkdown(input);
  return htmlToMarkdown(input);
}

// ---- local handlers (unchanged from v1) ----

function jsonRepair(input) {
  let text = String(input.text ?? "");
  if (!text.trim()) throw new Error("text is required");
  const fixes = [];
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) { text = fence[1]; fixes.push("stripped_code_fence"); }
  const start = Math.min(...["{", "["].map((c) => { const i = text.indexOf(c); return i === -1 ? Infinity : i; }));
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (start !== Infinity && end > start && (start > 0 || end < text.length - 1)) {
    text = text.slice(start, end + 1);
    fixes.push("extracted_json_span");
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    let t = text;
    const before = t;
    t = t.replace(/,\s*([}\]])/g, "$1");
    if (t !== before) fixes.push("removed_trailing_commas");
    const before2 = t;
    t = t.replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3');
    if (t !== before2) fixes.push("quoted_keys");
    const before3 = t;
    t = t.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, s) => JSON.stringify(s.replace(/\\'/g, "'")));
    if (t !== before3) fixes.push("single_to_double_quotes");
    parsed = JSON.parse(t); // throws if still broken -> 422, no settlement
  }
  return { ok: true, fixes, value: parsed, pretty: JSON.stringify(parsed, null, 2) };
}

function textCleanup(input) {
  const original = String(input.text ?? "");
  if (!original) throw new Error("text is required");
  let t = original
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t]+/g, " ")
    .split("\n").map((l) => l.trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { ok: true, text: t, charsBefore: original.length, charsAfter: t.length };
}

function htmlToMarkdown(input) {
  let html = String(input.html ?? "");
  if (!html.trim()) throw new Error("html is required");
  html = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  for (let i = 6; i >= 1; i--) {
    html = html.replace(new RegExp(`<h${i}[^>]*>([\\s\\S]*?)</h${i}>`, "gi"), (_, s) => `\n\n${"#".repeat(i)} ${stripTags(s).trim()}\n\n`);
  }
  html = html
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, s) => `[${stripTags(s).trim()}](${href})`)
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, s) => `**${stripTags(s)}**`)
    .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, s) => `*${stripTags(s)}*`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, s) => `\n- ${stripTags(s).trim()}`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  const md = decodeEntities(html).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return { ok: true, markdown: md };
}

function stripTags(s) { return s.replace(/<[^>]+>/g, ""); }
function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
