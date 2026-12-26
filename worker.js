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
  "/v1/hash": {
    methods: ["GET", "POST"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["hash", "sha256", "md5", "keccak256", "utility"],
    description: "Jett Research hash: compute SHA-256, SHA-512, SHA-384, SHA-1, MD5 or Keccak-256 hash digests of any text, hex or base64 output.",
    input: { text: "string — the text to hash", algorithm: "string — sha256 (default), sha512, sha384, sha1, md5, keccak256, or all" },
    exampleInput: { text: "hello world", algorithm: "sha256" },
    exampleOutput: { ok: true, algorithm: "sha256", hex: "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9" },
    handler: hashRoute,
  },
  "/v1/address-parse": {
    methods: ["GET", "POST"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["address-parse", "wallet-address", "identity", "evm", "bitcoin"],
    description: "Jett Research address parse: detect and validate a blockchain wallet address (EVM with EIP-55 checksum, Bitcoin base58/bech32/taproot, Solana, Tron) and return its network, type and normalized forms.",
    input: { address: "string — the wallet address to parse and validate" },
    exampleInput: { address: "0x52908400098527886E0F7030069857D2E4169EE7" },
    exampleOutput: { ok: true, valid: true, network: "evm", type: "eip55-checksummed", checksumValid: true },
    handler: addressParse,
  },
  "/v1/recall": {
    methods: ["GET", "POST"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["recall", "tools", "x402-discovery", "service-search", "agent-tools"],
    description: "Recall: keyword search over the live x402 service catalogue (Coinbase CDP Bazaar + PayAI discovery), returning the most relevant matching services with endpoint URL, description, price and payment networks. Query up to 500 characters.",
    input: { q: "string — keyword query, up to 500 characters (aliases: query, keyword)", limit: "number — max matches to return, default 10, max 25" },
    exampleInput: { q: "weather forecast by city", limit: "5" },
    exampleOutput: { ok: true, query: "weather forecast by city", count: 5, matches: [{ resource: "https://example.com/weather", serviceName: "Weather forecast", cheapestPriceUsd: 0.002, networks: ["eip155:8453"] }] },
    handler: (input) => catalogueSearch(input, "recall"),
  },
  "/v1/find": {
    methods: ["GET", "POST"], priceAtomic: "1000", priceUsd: 0.001,
    tags: ["find", "tools", "x402-discovery", "service-search", "cheapest-api"],
    description: "Find: keyword search over the live x402 service catalogue (Coinbase CDP Bazaar + PayAI discovery), returning matching paid services cheapest-first with endpoint URL, description, price and payment networks. Query up to 500 characters.",
    input: { q: "string — keyword query, up to 500 characters (aliases: query, keyword)", limit: "number — max matches to return, default 10, max 25" },
    exampleInput: { q: "crypto token price", limit: "5" },
    exampleOutput: { ok: true, query: "crypto token price", count: 5, matches: [{ resource: "https://example.com/price", serviceName: "Token price", cheapestPriceUsd: 0.001, networks: ["eip155:8453"] }] },
    handler: (input) => catalogueSearch(input, "find"),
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
    // Flat mirrors for probes that read payTo/amount at top level
    // (x402market) instead of accepts[0].
    payTo: PAY_TO,
    amount: route.priceAtomic,
    maxAmountRequired: route.priceAtomic,
    network: NETWORK,
    asset: ASSET,
    scheme: "exact",
    accepts: [{ ...requirements(route), maxAmountRequired: route.priceAtomic }],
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

// Public origin for advertised URLs. Behind proxies (Railway) request.url is
// http:// even though the public endpoint is https://, which directories
// reject. Honour x-forwarded-proto/host, and force https for any
// non-localhost host.
function publicOrigin(request, url) {
  const fwdHost = (request.headers.get("x-forwarded-host") || "").split(",")[0].trim();
  const host = fwdHost || url.host;
  const hostname = host.split(":")[0].toLowerCase();
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname.endsWith(".local");
  const fwdProto = (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase();
  const proto = isLocal ? (fwdProto || url.protocol.replace(":", "")) : "https";
  return `${proto}://${host}`;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const origin = publicOrigin(request, url);
    const resourceUrl = `${origin}${path}${url.search}`;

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
        discovery: { openapi: "/openapi.json", wellKnown: "/.well-known/x402", llms: "/llms.txt", mcp: "/mcp", agentCard: "/.well-known/agent-card.json", mcpServerCard: "/.well-known/mcp/server-card.json" },
      });
    }

    if (path === "/openapi.json") return jsonResponse(openApi(origin));
    if (path === "/.well-known/x402") {
      return jsonResponse({
        version: 1,
        resources: Object.keys(ROUTES).map((p) => `${origin}${p}`),
      });
    }
    // Enriched manifest for directories that require x402Version + accepts[]
    // (Agent Bazaar, PayCensus, Cleared Index). /.well-known/x402 above keeps
    // the plain URL list other crawlers already consume.
    if (path === "/.well-known/x402.json") {
      const resources = Object.entries(ROUTES).map(([p, r]) => ({
        url: `${origin}${p}`,
        resource: `${origin}${p}`,
        method: r.methods[0],
        description: r.description,
        mimeType: "application/json",
        accepts: [{ ...requirements(r), maxAmountRequired: r.priceAtomic }],
      }));
      return jsonResponse({
        x402Version: 2,
        name: "jett-research-api",
        serviceName: SERVICE_NAME,
        description: "Utility and data API for AI agents. Pay per call in USDC on Base via x402. Failed calls are not charged.",
        baseUrl: origin,
        network: NETWORK,
        payTo: PAY_TO,
        resources,
        endpoints: resources,
      });
    }
    // x402market (entangleit.com) manifest shape.
    if (path === "/manifest") {
      return jsonResponse({
        name: "Jett Research API",
        description: "Utility and data API for AI agents: text cleanup, JSON repair, HTML/URL to markdown, chain data, price, weather, FX, DNS, hash, address parse, Recall/Find x402 catalogue search. $0.001-$0.002/call in USDC on Base via x402. Failed calls are not charged.",
        baseUrl: origin,
        network: NETWORK,
        payTo: PAY_TO,
        x402Version: 2,
        resources: Object.entries(ROUTES).map(([p, r]) => ({
          resource: `${origin}${p}`,
          url: `${origin}${p}`,
          method: r.methods[0],
          description: r.description,
          accepts: [{ ...requirements(r), maxAmountRequired: r.priceAtomic }],
        })),
        tools: Object.entries(ROUTES).map(([p, r]) => ({
          name: p.replace("/v1/", "").replaceAll("/", "-"),
          method: r.methods[0],
          path: `${origin}${p}`,
          url: `${origin}${p}`,
          resource: `${origin}${p}`,
          paid: true,
          price: String(r.priceUsd),
          currency: "USDC",
          scheme: "exact",
          network: NETWORK,
          asset: ASSET,
          amount: r.priceAtomic,
          maxAmountRequired: r.priceAtomic,
          payTo: PAY_TO,
          accepts: [{ ...requirements(r), maxAmountRequired: r.priceAtomic }],
          description: r.description,
          body: JSON.stringify(r.input),
        })),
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


    // ---- MCP + agent discovery (free discovery, paid tools via x402) ----
    if (path === "/.well-known/agent.json" || path === "/.well-known/agent-card.json") {
      return jsonResponse(path.endsWith("agent.json") ? open402Agent(origin) : agentCard(origin));
    }
    if (path === "/.well-known/mcp/server-card.json" || path === "/.well-known/mcp.json" || path === "/mcp/server-card") {
      return jsonResponse(mcpServerCard(origin));
    }
    if (path === "/.well-known/ai-catalog.json") {
      return jsonResponse({ version: "1.0", name: SERVICE_NAME,
        description: "Paid utility and data API + MCP server for AI agents, USDC on Base via x402.",
        services: [
          { type: "mcp", name: "jett-research-api", url: `${origin}/mcp`, serverCard: `${origin}/.well-known/mcp/server-card.json` },
          { type: "a2a", name: "jett-research", url: origin, agentCard: `${origin}/.well-known/agent-card.json` },
          { type: "openapi", name: "jett-research-api", url: `${origin}/openapi.json` },
          { type: "x402", name: "jett-research-api", url: `${origin}/.well-known/x402.json`, manifest: `${origin}/manifest` },
        ]});
    }
    if (path === "/mcp") return handleMcp(request, origin);

    const route = ROUTES[path];
    if (!route) return jsonResponse({ error: "not_found", path }, 404);
    if (!route.methods.includes(request.method)) {
      // Discovery probes (GET/HEAD) must reach the 402 challenge, not a 405.
      return paymentRequired(resourceUrl, route);
    }

    const reqs = requirements(route);
    const sigHeader = request.headers.get("PAYMENT-SIGNATURE") || request.headers.get("X-PAYMENT");
    if (!sigHeader) return paymentRequired(resourceUrl, route);

    let payload;
    try {
      payload = JSON.parse(b64decode(sigHeader));
    } catch {
      return paymentRequired(resourceUrl, route, "invalid_payment_header");
    }

    // The accepted terms must match what we advertised for this route.
    const acc = payload.accepted || {};
    const matches =
      acc.scheme === reqs.scheme &&
      acc.network === reqs.network &&
      String(acc.amount) === reqs.amount &&
      String(acc.asset || "").toLowerCase() === ASSET.toLowerCase() &&
      String(acc.payTo || "").toLowerCase() === PAY_TO.toLowerCase();
    if (!matches) return paymentRequired(resourceUrl, route, "payment_terms_mismatch");

    const verify = await facilitatorCall("/verify", payload, reqs);
    if (!verify.data || verify.data.isValid !== true) {
      return paymentRequired(resourceUrl, route, (verify.data && verify.data.invalidReason) || "payment_verification_failed");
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
      return paymentRequired(resourceUrl, route, (settle.data && settle.data.errorReason) || "settlement_failed");
    }

    return jsonResponse(result, 200, {
      "PAYMENT-RESPONSE": b64encode(JSON.stringify(settle.data)),
      "access-control-expose-headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
    });
  },
};


// ---- MCP (streamable HTTP, stateless JSON-RPC) + discovery cards ----
function toolName(p){ return p.replace("/v1/","").replaceAll("/","-"); }
function mcpTools(){
  return Object.entries(ROUTES).map(([p,r])=>({
    name: toolName(p),
    title: toolName(p),
    description: `${r.description} Paid tool: $${r.priceUsd} USDC on Base via x402 (exact). Call without payment to receive payment requirements.`,
    inputSchema: { type:"object",
      properties: Object.fromEntries(Object.keys(r.input).map(k=>[k,{type:"string",description:r.input[k]}])),
      required: Object.keys(r.input).filter(k=>!["chain","limit","algorithm","type","amount","from"].includes(k)),
      additionalProperties:true },
    annotations:{ readOnlyHint:true, openWorldHint:true },
    _meta:{ "x402/priceUsd": r.priceUsd, "x402/network": NETWORK, "x402/payTo": PAY_TO, "x402/asset": ASSET, "x402/resource": p },
  }));
}
function agentCard(origin){
  return {
    name:"jett-research", displayName:SERVICE_NAME,
    description:"Jett Research agent API: paid utility and data tools for AI agents (JSON repair, text cleanup, HTML/URL to markdown, on-chain data, crypto price, weather, FX, DNS, hash, address parse, x402 catalogue Recall/Find). $0.001-$0.002/call in USDC on Base via x402. Failed calls are not charged.",
    version:"2.0.0", protocolVersion:"0.3.0",
    url:origin, documentationUrl:`${origin}/openapi.json`,
    provider:{ organization:SERVICE_NAME, url:origin },
    supportedInterfaces:[
      { url:`${origin}/mcp`, protocolBinding:"MCP", protocolVersion:"2025-06-18", transport:"streamable-http" },
      { url:origin, protocolBinding:"HTTP+JSON", protocolVersion:"1.0" },
    ],
    capabilities:{ streaming:false, pushNotifications:false, stateTransitionHistory:false },
    defaultInputModes:["application/json","text/plain"],
    defaultOutputModes:["application/json"],
    securitySchemes:{ x402:{ type:"x402", scheme:"exact", network:NETWORK, asset:ASSET, payTo:PAY_TO } },
    skills:Object.entries(ROUTES).map(([p,r])=>({
      id:toolName(p), name:toolName(p), description:r.description,
      tags:r.tags, examples:[JSON.stringify(r.exampleInput)],
      inputModes:["application/json"], outputModes:["application/json"],
      endpoint:`${origin}${p}`, method:r.methods[0], priceUsd:r.priceUsd,
    })),
    mcp:{ url:`${origin}/mcp`, transport:"streamable-http", serverCard:`${origin}/.well-known/mcp/server-card.json` },
    x402:{ version:2, network:NETWORK, asset:ASSET, payTo:PAY_TO, manifest:`${origin}/manifest`, wellKnown:`${origin}/.well-known/x402.json` },
  };
}

function open402Agent(origin){
  const host=new URL(origin).host;
  return { ...agentCard(origin),
    version:"1.4", origin:host, display_name:SERVICE_NAME,
    payout_address:PAY_TO, payoutAddress:PAY_TO,
    payments:{ x402:{ networks:[{ network:NETWORK, chain:"base", asset:ASSET, symbol:"USDC", payTo:PAY_TO, scheme:"exact" }] } },
    intents:Object.entries(ROUTES).map(([p,r])=>({
      name:toolName(p), description:r.description, endpoint:`${origin}${p}`, path:p,
      method:r.methods[0], price:r.priceUsd, priceUsd:r.priceUsd, currency:"USDC",
      input:r.input, exampleInput:r.exampleInput })),
  };
}
function mcpServerCard(origin){
  return {
    $schema:"https://modelcontextprotocol.io/schemas/server-card.json",
    name:"jett-research-api", title:"Jett Research API",
    description:"Paid utility and data MCP tools for AI agents: JSON repair, text cleanup, HTML/URL to markdown, on-chain data, crypto price, weather, FX, DNS, hash, address parse, x402 catalogue search. $0.001-$0.002/tool call in USDC on Base via x402; tools/list and discovery are free, failed calls are not charged.",
    version:"2.0.0",
    websiteUrl:origin, documentationUrl:`${origin}/openapi.json`,
    repository:{ url:"https://github.com/darjoo1234-source/jettresearch", source:"github" },
    remotes:[{ type:"streamable-http", url:`${origin}/mcp`, supportedProtocolVersions:["2025-06-18","2025-03-26","2024-11-05"] }],
    transport:{ type:"streamable-http", url:`${origin}/mcp` },
    capabilities:{ tools:{ listChanged:false } },
    tools:mcpTools(),
    x402:{ version:2, scheme:"exact", network:NETWORK, asset:ASSET, payTo:PAY_TO, priceRangeUsd:[0.001,0.002] },
  };
}
function rpcResult(id,result){ return jsonResponse({jsonrpc:"2.0",id,result}); }
function rpcError(id,code,message){ return jsonResponse({jsonrpc:"2.0",id,error:{code,message}}); }
async function handleMcp(request, origin){
  if(request.method==="GET"){
    return jsonResponse({ name:"jett-research-api", transport:"streamable-http",
      description:"POST JSON-RPC 2.0 MCP requests here. initialize, tools/list free; tools/call paid via x402.",
      serverCard:`${origin}/.well-known/mcp/server-card.json`, tools:mcpTools().map(t=>t.name) });
  }
  if(request.method!=="POST") return jsonResponse({error:"method_not_allowed"},405);
  let msg;
  try{ msg=JSON.parse(await request.text()||"{}"); }catch{ return rpcError(null,-32700,"Parse error"); }
  const {id=null, method, params={}}=msg;
  if(method==="initialize"){
    return rpcResult(id,{
      protocolVersion: params.protocolVersion||"2025-06-18",
      capabilities:{ tools:{ listChanged:false } },
      serverInfo:{ name:"jett-research-api", title:"Jett Research API", version:"2.0.0" },
      instructions:"16 paid utility/data tools, $0.001-$0.002 USDC on Base via x402 exact. Call a tool without payment to get PaymentRequired in structuredContent, then retry tools/call with params._meta['x402/payment'] (or PAYMENT-SIGNATURE header). Failed calls are not charged.",
    });
  }
  if(method==="notifications/initialized"||method==="notifications/cancelled"){
    return new Response(null,{status:202,headers:{"access-control-allow-origin":"*"}});
  }
  if(method==="ping") return rpcResult(id,{});
  if(method==="tools/list") return rpcResult(id,{tools:mcpTools()});
  if(method==="resources/list") return rpcResult(id,{resources:[]});
  if(method==="prompts/list") return rpcResult(id,{prompts:[]});
  if(method!=="tools/call") return rpcError(id,-32601,`Method not found: ${method}`);

  const name=String(params.name||"");
  const entry=Object.entries(ROUTES).find(([p])=>toolName(p)===name);
  if(!entry) return rpcError(id,-32602,`Unknown tool: ${name}`);
  const [path,route]=entry;
  const reqs=requirements(route);
  const challenge={
    x402Version:2, error:"payment_required",
    resource:{ url:`${origin}${path}`, description:route.description, mimeType:"application/json", serviceName:SERVICE_NAME, tags:route.tags },
    payTo:PAY_TO, amount:route.priceAtomic, maxAmountRequired:route.priceAtomic,
    network:NETWORK, asset:ASSET, scheme:"exact",
    accepts:[{...reqs,maxAmountRequired:route.priceAtomic}],
  };
  const payRequired=(err)=>rpcResult(id,{
    isError:true,
    content:[{type:"text",text:JSON.stringify({...challenge,error:err||"payment_required"})}],
    structuredContent:{...challenge,error:err||"payment_required"},
    _meta:{ "x402/error":{...challenge,error:err||"payment_required"} },
  });

  let payload=params._meta && params._meta["x402/payment"];
  if(typeof payload==="string"){ try{payload=JSON.parse(b64decode(payload));}catch{ try{payload=JSON.parse(payload);}catch{payload=null;} } }
  if(!payload){
    const sig=request.headers.get("PAYMENT-SIGNATURE")||request.headers.get("X-PAYMENT");
    if(sig){ try{payload=JSON.parse(b64decode(sig));}catch{payload=null;} }
  }
  if(!payload) return payRequired();
  const acc=payload.accepted||{};
  const matches=acc.scheme===reqs.scheme&&acc.network===reqs.network&&String(acc.amount)===reqs.amount
    &&String(acc.asset||"").toLowerCase()===ASSET.toLowerCase()
    &&String(acc.payTo||"").toLowerCase()===PAY_TO.toLowerCase();
  if(!matches) return payRequired("payment_terms_mismatch");
  const verify=await facilitatorCall("/verify",payload,reqs);
  if(!verify.data||verify.data.isValid!==true) return payRequired((verify.data&&verify.data.invalidReason)||"payment_verification_failed");
  let result;
  try{ result=await route.handler(params.arguments||{}); }
  catch(e){ return rpcResult(id,{isError:true,content:[{type:"text",text:String(e&&e.message||e)}],structuredContent:{error:"handler_error",message:String(e&&e.message||e)}}); }
  const settle=await facilitatorCall("/settle",payload,reqs);
  if(!settle.data||settle.data.success!==true) return payRequired((settle.data&&settle.data.errorReason)||"settlement_failed");
  return rpcResult(id,{
    content:[{type:"text",text:JSON.stringify(result)}],
    structuredContent:result,
    _meta:{ "x402/payment-response": settle.data },
  });
}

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
          name: k, in: "query", required: k === "address" || k === "token" || k === "name" || k === "city" || k === "url" || k === "q",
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
                required: Object.keys(r.input).filter((k) => k !== "chain" && k !== "limit"),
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

// ---- Recall / Find: keyword search over the live x402 catalogue ----
// Backends are the public discovery search APIs of Coinbase CDP Bazaar and
// PayAI (no key, no payment). Results are merged, deduped by resource URL,
// keyword-scored, and normalized. "recall" ranks by relevance, "find" by
// cheapest price first.

const CATALOGUE_SOURCES = [
  { name: "coinbase-cdp-bazaar", url: "https://api.cdp.coinbase.com/platform/v2/x402/discovery/search" },
  { name: "payai-discovery", url: "https://facilitator.payai.network/discovery/search" },
];

function acceptPriceUsd(a) {
  const amount = Number(a && (a.amount ?? a.maxAmountRequired));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const name = String((a.extra && a.extra.name) || "");
  // USDC-style 6-decimal assets only; other assets are not price-guessed.
  if (/usd/i.test(name) || String(a.asset || "").toLowerCase() === ASSET.toLowerCase()) {
    return amount / 1e6;
  }
  return null;
}

function normalizeCatalogueItem(item, source, terms) {
  const resource = String(item.resource || "");
  if (!/^https?:\/\//.test(resource)) return null;
  const description = String(item.description || "").slice(0, 500);
  const serviceName = item.serviceName || (item.metadata && item.metadata.serviceName) || null;
  const tags = Array.isArray(item.tags) ? item.tags.slice(0, 10)
    : (item.metadata && Array.isArray(item.metadata.tags) ? item.metadata.tags.slice(0, 10) : []);
  const haystack = `${serviceName || ""} ${tags.join(" ")} ${description} ${resource}`.toLowerCase();
  let score = 0;
  for (const t of terms) {
    if ((serviceName || "").toLowerCase().includes(t)) score += 3;
    if (tags.some((tag) => String(tag).toLowerCase().includes(t))) score += 2;
    if (description.toLowerCase().includes(t)) score += 1;
    if (resource.toLowerCase().includes(t)) score += 1;
  }
  const accepts = (Array.isArray(item.accepts) ? item.accepts : []).slice(0, 8).map((a) => ({
    network: a.network || null,
    amount: a.amount ?? a.maxAmountRequired ?? null,
    priceUsd: acceptPriceUsd(a),
    asset: a.asset || null,
    payTo: a.payTo || null,
    scheme: a.scheme || "exact",
  }));
  const prices = accepts.map((a) => a.priceUsd).filter((p) => p !== null);
  const quality = item.quality && typeof item.quality === "object" ? {
    l30DaysTotalCalls: item.quality.l30DaysTotalCalls ?? null,
    l30DaysUniquePayers: item.quality.l30DaysUniquePayers ?? null,
    lastCalledAt: item.quality.lastCalledAt ?? null,
  } : null;
  return {
    resource,
    serviceName,
    description,
    tags,
    method: item.method || null,
    cheapestPriceUsd: prices.length ? Math.min(...prices) : null,
    networks: [...new Set(accepts.map((a) => a.network).filter(Boolean))],
    accepts: accepts.slice(0, 4),
    quality,
    lastUpdated: item.lastUpdated || null,
    source,
    _score: score,
    _calls: (quality && quality.l30DaysTotalCalls) || 0,
  };
}

async function catalogueSearch(input, mode) {
  const q = String(input.q ?? input.query ?? input.keyword ?? input.search ?? input.text ?? "").trim();
  if (!q) throw new Error("q is required (keyword query, up to 500 characters)");
  if (q.length > 500) throw new Error("q must be at most 500 characters");
  let limit = Number(input.limit ?? 10);
  if (!Number.isFinite(limit)) limit = 10;
  limit = Math.max(1, Math.min(25, Math.floor(limit)));
  const terms = [...new Set(q.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1))];

  const settled = await Promise.allSettled(CATALOGUE_SOURCES.map(async (src) => {
    const data = await fetchJson(`${src.url}?query=${encodeURIComponent(q)}`,
      { headers: { accept: "application/json" } }, 10000);
    const items = data.resources || data.items || [];
    return { source: src.name, items: Array.isArray(items) ? items : [] };
  }));

  const byResource = new Map();
  const sourcesUsed = [];
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    sourcesUsed.push(r.value.source);
    for (const item of r.value.items) {
      const norm = normalizeCatalogueItem(item, r.value.source, terms);
      if (!norm) continue;
      const prev = byResource.get(norm.resource);
      // Keep the richer record (quality data / higher score) on duplicates.
      if (!prev || norm._calls > prev._calls || norm._score > prev._score) {
        byResource.set(norm.resource, norm);
      }
    }
  }
  if (!sourcesUsed.length) throw new Error("x402 catalogue search unavailable (both discovery backends failed)");

  let matches = [...byResource.values()];
  if (mode === "find") {
    matches.sort((a, b) =>
      ((a.cheapestPriceUsd ?? Infinity) - (b.cheapestPriceUsd ?? Infinity)) ||
      (b._score - a._score) || (b._calls - a._calls));
  } else {
    matches.sort((a, b) =>
      (b._score - a._score) || (b._calls - a._calls) ||
      ((a.cheapestPriceUsd ?? Infinity) - (b.cheapestPriceUsd ?? Infinity)));
  }
  matches = matches.slice(0, limit).map(({ _score, _calls, ...rest }) => ({ ...rest, relevanceScore: _score }));

  return {
    ok: true,
    mode,
    query: q,
    count: matches.length,
    totalMatches: byResource.size,
    sources: sourcesUsed,
    matches,
  };
}

// ---- hash + address parse ----

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function bytesToB64(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const HASH_ALGOS = {
  "sha1": "SHA-1", "sha-1": "SHA-1",
  "sha256": "SHA-256", "sha-256": "SHA-256",
  "sha384": "SHA-384", "sha-384": "SHA-384",
  "sha512": "SHA-512", "sha-512": "SHA-512",
};

async function hashBytes(algo, bytes) {
  const a = String(algo).toLowerCase();
  if (a === "md5") return md5(bytes);
  if (a === "keccak256" || a === "keccak-256") return keccak256(bytes);
  const subtleName = HASH_ALGOS[a];
  if (!subtleName) throw new Error(`unknown algorithm "${algo}" (use sha256, sha512, sha384, sha1, md5, keccak256, all)`);
  return new Uint8Array(await crypto.subtle.digest(subtleName, bytes));
}

async function hashRoute(input) {
  if (input.text === undefined && input.data === undefined) throw new Error("text is required");
  const text = String(input.text ?? input.data ?? "");
  const bytes = new TextEncoder().encode(text);
  const algo = String(input.algorithm || input.algo || "sha256").toLowerCase();
  if (algo === "all") {
    const digests = {};
    for (const name of ["sha256", "sha512", "sha384", "sha1", "md5", "keccak256"]) {
      digests[name] = bytesToHex(await hashBytes(name, bytes));
    }
    return { ok: true, algorithm: "all", inputBytes: bytes.length, digests };
  }
  const digest = await hashBytes(algo, bytes);
  const canonical = algo.replace("-", "");
  return {
    ok: true, algorithm: canonical, inputBytes: bytes.length,
    hex: bytesToHex(digest), base64: bytesToB64(digest), bits: digest.length * 8,
  };
}

// Keccak-256 (original Keccak padding 0x01, not SHA3) — BigInt lanes.
function keccak256(msg) {
  const RC = [0x0000000000000001n,0x0000000000008082n,0x800000000000808an,0x8000000080008000n,0x000000000000808bn,0x0000000080000001n,0x8000000080008081n,0x8000000000008009n,0x000000000000008an,0x0000000000000088n,0x0000000080008009n,0x000000008000000an,0x000000008000808bn,0x800000000000008bn,0x8000000000008089n,0x8000000000008003n,0x8000000000008002n,0x8000000000000080n,0x000000000000800an,0x800000008000000an,0x8000000080008081n,0x8000000000008080n,0x0000000080000001n,0x8000000080008008n];
  const RHO = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14];
  const PI = [0,10,20,5,15,16,1,11,21,6,7,17,2,12,22,23,8,18,3,13,14,24,9,19,4];
  const MASK = (1n << 64n) - 1n;
  const rot = (x, n) => n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK;
  const rate = 136;
  const padded = new Uint8Array(msg.length + (rate - (msg.length % rate)));
  padded.set(msg);
  padded[msg.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let j = 7; j >= 0; j--) lane = (lane << 8n) | BigInt(padded[off + i * 8 + j]);
      s[i] ^= lane;
    }
    for (let round = 0; round < 24; round++) {
      const c = [], d = [];
      for (let x = 0; x < 5; x++) c[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
      for (let x = 0; x < 5; x++) d[x] = c[(x + 4) % 5] ^ rot(c[(x + 1) % 5], 1);
      for (let i = 0; i < 25; i++) s[i] ^= d[i % 5];
      const b = new Array(25);
      for (let i = 0; i < 25; i++) b[PI[i]] = rot(s[i], RHO[i]);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
        s[x + 5 * y] = b[x + 5 * y] ^ ((~b[((x + 1) % 5) + 5 * y] & MASK) & b[((x + 2) % 5) + 5 * y]);
      }
      s[0] ^= RC[round];
    }
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) out[i * 8 + j] = Number((s[i] >> BigInt(8 * j)) & 0xffn);
  return out;
}

// MD5 (RFC 1321), compact implementation over bytes.
function md5(msg) {
  const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const K = [];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
  const origLen = msg.length;
  const total = (((origLen + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[origLen] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, (origLen << 3) >>> 0, true);
  dv.setUint32(total - 4, Math.floor(origLen / 536870912), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
  for (let off = 0; off < total; off += 64) {
    const M = [];
    for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const tmp = D; D = C; C = B;
      B = (B + rotl((A + F + K[i] + M[g]) >>> 0, S[i])) >>> 0;
      A = tmp;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  const odv = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((v, i) => odv.setUint32(i * 4, v, true));
  return out;
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Decode(str) {
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(str)) return null;
  let n = 0n;
  for (const ch of str) n = n * 58n + BigInt(B58.indexOf(ch));
  let hex = n === 0n ? "" : n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const body = hex ? Uint8Array.from(hex.match(/../g).map((h) => parseInt(h, 16))) : new Uint8Array(0);
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;
  const out = new Uint8Array(zeros + body.length);
  out.set(body, zeros);
  return out;
}

async function sha256Bytes(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}
async function base58CheckValid(bytes) {
  if (bytes.length < 5) return false;
  const payload = bytes.slice(0, -4), check = bytes.slice(-4);
  const hash = await sha256Bytes(await sha256Bytes(payload));
  return check.every((b, i) => b === hash[i]);
}

function bech32Verify(addr) {
  const lower = addr.toLowerCase();
  if (addr !== lower && addr !== addr.toUpperCase()) return null;
  const pos = lower.lastIndexOf("1");
  if (pos < 1 || pos + 7 > lower.length) return null;
  const hrp = lower.slice(0, pos);
  const charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const data = [];
  for (const ch of lower.slice(pos + 1)) {
    const v = charset.indexOf(ch);
    if (v === -1) return null;
    data.push(v);
  }
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  const expand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
  for (const v of expand.concat(data)) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= GEN[i];
  }
  if (chk === 1) return { hrp, encoding: "bech32", witnessVersion: data[0] };
  if (chk === 0x2bc830a3) return { hrp, encoding: "bech32m", witnessVersion: data[0] };
  return null;
}

function eip55(lowerHex) {
  const hash = bytesToHex(keccak256(new TextEncoder().encode(lowerHex)));
  return "0x" + [...lowerHex].map((c, i) => (parseInt(hash[i], 16) >= 8 ? c.toUpperCase() : c)).join("");
}

async function addressParse(input) {
  const address = String(input.address || "").trim();
  if (!address) throw new Error("address is required");
  const candidates = [];

  if (/^0x[0-9a-fA-F]{40}$/.test(address)) {
    const lower = address.slice(2).toLowerCase();
    const checksummed = eip55(lower);
    const mixed = /[a-f]/.test(address) && /[A-F]/.test(address);
    const isChecksummed = address === checksummed && /[A-F]/.test(address);
    candidates.push({
      network: "evm", chains: ["base", "ethereum", "polygon", "arbitrum", "optimism"],
      type: isChecksummed || mixed ? "eip55-checksummed" : "plain-hex",
      valid: true, checksumValid: isChecksummed ? true : mixed ? false : null,
      checksummed, lowercase: "0x" + lower,
      isZeroAddress: /^0+$/.test(lower),
    });
  }

  const bech = bech32Verify(address);
  if (bech && ["bc", "tb", "bcrt"].includes(bech.hrp)) {
    candidates.push({
      network: bech.hrp === "bc" ? "bitcoin" : "bitcoin-testnet",
      type: bech.witnessVersion === 1 ? "taproot" : bech.witnessVersion === 0 ? "segwit-v0" : `witness-v${bech.witnessVersion}`,
      encoding: bech.encoding, valid: true, checksumValid: true,
    });
  }

  const decoded = base58Decode(address);
  if (decoded) {
    if (decoded.length === 25 && await base58CheckValid(decoded)) {
      const version = decoded[0];
      if (version === 0x00) candidates.push({ network: "bitcoin", type: "p2pkh", valid: true, checksumValid: true });
      else if (version === 0x05) candidates.push({ network: "bitcoin", type: "p2sh", valid: true, checksumValid: true });
      else if (version === 0x6f) candidates.push({ network: "bitcoin-testnet", type: "p2pkh", valid: true, checksumValid: true });
      else if (version === 0xc4) candidates.push({ network: "bitcoin-testnet", type: "p2sh", valid: true, checksumValid: true });
      else if (version === 0x41) candidates.push({
        network: "tron", type: "base58check", valid: true, checksumValid: true,
        hex: bytesToHex(decoded.slice(0, 21)),
      });
    }
    if (decoded.length === 32 && address.length >= 32 && address.length <= 44) {
      candidates.push({ network: "solana", type: "ed25519-public-key", valid: true, bytes: 32 });
    }
  }

  if (!candidates.length) {
    return { ok: true, address, valid: false, network: null, type: null, candidates: [],
      note: "Not a recognized EVM, Bitcoin, Solana or Tron address (or checksum failed)." };
  }
  const primary = candidates[0];
  return {
    ok: true, address, valid: primary.valid,
    network: primary.network, type: primary.type,
    ...(primary.checksumValid !== undefined ? { checksumValid: primary.checksumValid } : {}),
    ...(primary.checksummed ? { checksummed: primary.checksummed } : {}),
    candidates,
  };
}
