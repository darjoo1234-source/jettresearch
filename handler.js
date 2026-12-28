// jett-research-api — paid utility + data API for AI agents, x402 v2 exact USDC on Base.
// Facilitator: PayAI (https://facilitator.payai.network), no API key needed within
// the 1,000 free settlement credits per receiving wallet.
// Prices: $0.001-$0.01/call (undercutting competitors). Failed handler calls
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
  "/v1/chain/tx": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["transaction-status", "tx-receipt", "onchain-data", "base", "ethereum"],
    description: "Jett Research transaction status: look up any EVM transaction hash and return status (success/failed/pending/not-found), confirmations, from/to, value, gas used, block and decoded ERC-20 Transfer logs. Read-only, never signs or sends.",
    input: { hash: "string — 0x transaction hash (66 hex)", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { hash: "0xb0abf2275def5e5fc2cb4c63ce627acff80a2146c806baaebba0297774e5ecbb", chain: "base" },
    exampleOutput: { ok: true, chain: "base", found: true, status: "success", confirmations: 100, tokenTransfers: [] },
    handler: chainTx,
  },
  "/v1/chain/token-transfers": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["token-transfers", "transfer-history", "erc20", "onchain-data", "wallet-activity"],
    description: "Jett Research token transfer history: recent ERC-20 Transfer events in and out of a wallet over the last N blocks (default 10000, max 20000), defaults to USDC on that chain, or pass any token contract. Read-only via eth_getLogs.",
    input: { address: "string — 0x wallet address", token: "string — optional 0x ERC-20 contract (default: USDC on that chain)", blocks: "number — lookback blocks, default 10000, max 20000", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { address: "0x23F3300C054327b403522e2B786EC399013555BA", chain: "base", blocks: "10000" },
    exampleOutput: { ok: true, chain: "base", count: 1, transfers: [{ direction: "in", amountRaw: "1000" }] },
    handler: chainTokenTransfers,
  },
  "/v1/chain/gas-estimate": {
    methods: ["GET", "POST"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["gas-estimate", "estimate-gas", "transaction-cost", "onchain-data"],
    description: "Jett Research gas estimate: eth_estimateGas for a would-be transaction (to/from/value/data) plus current gas price and estimated native-token cost. Simulation only — nothing is signed or sent.",
    input: { to: "string — 0x destination address", from: "string — optional 0x sender", value: "string — optional wei amount (decimal or 0x hex)", data: "string — optional 0x calldata", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", data: "0x313ce567", chain: "base" },
    exampleOutput: { ok: true, chain: "base", gasEstimate: "30000", estimatedCostNative: "0.0000003", symbol: "ETH" },
    handler: chainGasEstimate,
  },
  "/v1/chain/contract-read": {
    methods: ["GET", "POST"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["contract-read", "eth-call", "smart-contract", "onchain-data"],
    description: "Jett Research contract read: read-only eth_call to any contract with raw 0x calldata, returning raw result plus best-effort decoded uint256/address/bool/string. Never sends a transaction.",
    input: { to: "string — 0x contract address", data: "string — 0x calldata (4-byte selector + args)", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", data: "0x313ce567", chain: "base" },
    exampleOutput: { ok: true, chain: "base", result: "0x0000000000000000000000000000000000000000000000000000000000000006", decoded: { uint256: "6" } },
    handler: chainContractRead,
  },
  "/v1/chain/ens": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["ens", "ens-resolve", "reverse-ens", "ethereum-identity"],
    description: "Jett Research ENS resolve: resolve an ENS name (vitalik.eth) to its Ethereum address, or reverse-resolve a 0x address to its primary ENS name. Read-only on Ethereum mainnet.",
    input: { name: "string — ENS name like vitalik.eth (or pass address instead)", address: "string — 0x address for reverse lookup" },
    exampleInput: { name: "vitalik.eth" },
    exampleOutput: { ok: true, name: "vitalik.eth", address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" },
    handler: chainEns,
  },
  "/v1/chain/token-info": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["token-info", "erc20-metadata", "token-name", "onchain-data"],
    description: "Jett Research ERC-20 token info: name, symbol, decimals and total supply of any token contract on Base, Ethereum, Polygon, Arbitrum or Optimism. Read-only.",
    input: { token: "string — 0x ERC-20 contract address", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { token: ASSET, chain: "base" },
    exampleOutput: { ok: true, chain: "base", name: "USD Coin", symbol: "USDC", decimals: 6 },
    handler: chainTokenInfo,
  },
  "/v1/chain/address-info": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["address-info", "wallet-info", "is-contract", "nonce", "onchain-data"],
    description: "Jett Research address info: native balance, transaction count (nonce), whether the address is a contract (code size) on Base, Ethereum, Polygon, Arbitrum or Optimism. Read-only.",
    input: { address: "string — 0x address", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { address: "0x23F3300C054327b403522e2B786EC399013555BA", chain: "base" },
    exampleOutput: { ok: true, chain: "base", isContract: false, nonce: 0, balance: "0", symbol: "ETH" },
    handler: chainAddressInfo,
  },
  "/v1/chain/block": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["block-info", "block-lookup", "onchain-data", "base", "ethereum"],
    description: "Jett Research block lookup: block header info (number, hash, timestamp, tx count, gas used/limit, base fee) by number, hash, or latest, on Base, Ethereum, Polygon, Arbitrum or Optimism. Read-only.",
    input: { block: "string — block number, 0x block hash, or latest (default)", chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { block: "latest", chain: "base" },
    exampleOutput: { ok: true, chain: "base", number: 40000000, txCount: 120 },
    handler: chainBlock,
  },

  "/v1/chain/chain-id": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["chain-id","network-info","onchain-data"],
    description: "Jett Research chain ID: live eth_chainId and net_version for Base, Ethereum, Polygon, Arbitrum or Optimism. Read-only.",
    input: { chain: "string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { chain: "base" }, exampleOutput: { ok:true, chain:"base", chainId:8453, networkVersion:"8453" }, handler: chainIdInfo,
  },
  "/v1/chain/logs": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["event-logs","eth-getlogs","onchain-data"],
    description: "Jett Research event logs: recent eth_getLogs by contract address and/or topic0 over a bounded block window (default 1000, max 5000, max 100 logs). Read-only.",
    input: { address:"string — optional contract address", topic0:"string — optional 0x 32-byte event topic", blocks:"number — lookback blocks, default 1000, max 5000", chain:"string — base (default), ethereum, polygon, arbitrum, optimism" },
    exampleInput: { address:ASSET, blocks:"1000", chain:"base" }, exampleOutput:{ok:true,chain:"base",count:1,logs:[]}, handler: chainLogs,
  },
  "/v1/chain/allowance": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["erc20-allowance","token-allowance","approval-check"],
    description: "Jett Research ERC-20 allowance: check how much a spender may spend from an owner for any token, with decimals applied and unlimited flag. Read-only.",
    input:{owner:"string — owner 0x address",spender:"string — spender 0x address",token:"string — ERC-20 contract",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{owner:"0x23F3300C054327b403522e2B786EC399013555BA",spender:"0x0000000000000000000000000000000000000000",token:ASSET,chain:"base"},exampleOutput:{ok:true,chain:"base",allowanceRaw:"0",allowance:"0",unlimited:false},handler:chainAllowance,
  },
  "/v1/chain/nft-info": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["nft-info","erc721","erc1155","token-uri","nft-owner"],
    description: "Jett Research NFT info: ERC-721/1155 detection, collection name/symbol/total supply, plus owner and tokenURI for a tokenId and balance for an address when supplied. Read-only.",
    input:{contract:"string — NFT contract address",tokenId:"string — optional token id",address:"string — optional holder address for balance",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{contract:"0x0000000000000000000000000000000000000000",tokenId:"1",chain:"ethereum"},exampleOutput:{ok:true,chain:"ethereum",isErc721:true,owner:null,tokenUri:null},handler:chainNftInfo,
  },
  "/v1/chain/storage": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["storage-read","eth-getstorageat","contract-storage"],
    description: "Jett Research contract storage read: eth_getStorageAt for any contract and slot (decimal or 0x), decoded as uint256/address/bool when possible. Read-only.",
    input:{address:"string — contract address",slot:"string — storage slot decimal or 0x hex",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{address:ASSET,slot:"0",chain:"base"},exampleOutput:{ok:true,chain:"base",slot:"0",value:"0x0000000000000000000000000000000000000000000000000000000000000000"},handler:chainStorage,
  },
  "/v1/chain/fee-history": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["fee-history","eip1559","base-fee","gas-history"],
    description: "Jett Research EIP-1559 fee history: base fees, gas-used ratios and reward percentiles (10/50/90) for recent blocks. Read-only.",
    input:{blocks:"number — blocks, default 10, max 100",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{blocks:"10",chain:"base"},exampleOutput:{ok:true,chain:"base",oldestBlock:40000000,baseFeePerGasWei:[]},handler:chainFeeHistory,
  },
  "/v1/chain/block-txs": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["block-transactions","block-txs","onchain-data"],
    description: "Jett Research block transactions: transaction hashes in a block by number, hash or latest (capped at 500 hashes). Read-only.",
    input:{block:"string — block number, 0x hash, or latest",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{block:"latest",chain:"base"},exampleOutput:{ok:true,chain:"base",txCount:120,transactions:[]},handler:chainBlockTxs,
  },
  "/v1/chain/contract-code": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["contract-code","bytecode","is-contract","code-hash"],
    description: "Jett Research contract code: whether an address is a contract, bytecode size and keccak256 code hash (bytecode itself not returned). Read-only.",
    input:{address:"string — 0x address",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{address:ASSET,chain:"base"},exampleOutput:{ok:true,chain:"base",isContract:true,codeSizeBytes:1000,codeHash:"0x00"},handler:chainContractCode,
  },
  "/v1/chain/multicall-read": {
    methods: ["GET","POST"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["multicall-read","batch-eth-call","contract-read"],
    description: "Jett Research batch contract read: up to 10 read-only eth_call requests in one paid call, each result decoded best-effort. Never sends a transaction.",
    input:{calls:"array/string — JSON array of {to,data}, max 10",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{calls:[{to:ASSET,data:"0x313ce567"}],chain:"base"},exampleOutput:{ok:true,chain:"base",count:1,results:[]},handler:chainMulticallRead,
  },
  "/v1/chain/simulate-call": {
    methods: ["GET","POST"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["simulate-call","eth-call","revert-check","transaction-simulation"],
    description: "Jett Research call simulation: simulate a would-be contract call with from/to/value/data via eth_call and report success or revert error. Nothing is signed or sent.",
    input:{to:"string — destination contract",from:"string — optional sender",value:"string — optional wei amount",data:"string — optional 0x calldata",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{to:ASSET,data:"0x313ce567",chain:"base"},exampleOutput:{ok:true,chain:"base",success:true,result:"0x06"},handler:chainSimulateCall,
  },
  "/v1/chain/access-list": {
    methods: ["GET","POST"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["access-list","eip2930","gas-optimization"],
    description: "Jett Research access list: eth_createAccessList for a would-be transaction, returning accessed addresses/storage keys and gas used. Simulation only.",
    input:{to:"string — destination",from:"string — optional sender",value:"string — optional wei amount",data:"string — optional 0x calldata",chain:"string — base (default), ethereum, polygon, arbitrum, optimism"},
    exampleInput:{to:ASSET,data:"0x313ce567",chain:"base"},exampleOutput:{ok:true,chain:"base",gasUsed:"30000",accessList:[]},handler:chainAccessList,
  },
  "/v1/chain/ens-text": {
    methods: ["GET"], priceAtomic: "10000", priceUsd: 0.01,
    tags: ["ens-text","ens-records","ethereum-identity"],
    description: "Jett Research ENS text record: read a text record (avatar, url, com.twitter, description, etc.) for an ENS name on Ethereum mainnet. Read-only.",
    input:{name:"string — ENS name like vitalik.eth",key:"string — text record key, default avatar"},
    exampleInput:{name:"vitalik.eth",key:"avatar"},exampleOutput:{ok:true,name:"vitalik.eth",key:"avatar",value:null,found:false},handler:chainEnsText,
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

    if (path === "/" || path === "/docs" || path === "/health") {
      const accept = (request.headers.get("accept") || "").toLowerCase();
      const wantsHtml = path === "/docs"
        ? !accept.includes("application/json") || accept.includes("text/html")
        : accept.includes("text/html");
      if (path !== "/health" && wantsHtml && url.searchParams.get("format") !== "json") {
        return new Response(landingHtml(origin), {
          headers: { "content-type": "text/html; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=300", "vary": "Accept" },
        });
      }
      return jsonResponse({
        name: "jett-research-api",
        description: "Utility and data API for AI agents. Pay per call in USDC on Base via x402. Failed calls are not charged.",
        priceUsdPerCall: 0.001,
        priceRangeUsd: [0.001, 0.01],
        network: NETWORK,
        asset: ASSET,
        payTo: PAY_TO,
        endpoints: Object.entries(ROUTES).map(([p, r]) => ({
          methods: r.methods, path: p, priceUsd: r.priceUsd, description: r.description, input: r.input,
        })),
        discovery: { docs: "/docs", openapi: "/openapi.json", wellKnown: "/.well-known/x402", wellKnownJson: "/.well-known/x402.json", x402Service: "/.well-known/x402-service.json", manifest: "/manifest", llms: "/llms.txt", mcp: "/mcp", a2a: "/a2a", messageSend: "/message:send", agentCard: "/.well-known/agent-card.json", agentJson: "/.well-known/agent.json", mcpServerCard: "/.well-known/mcp/server-card.json" },
      });
    }

    if (path === "/robots.txt") {
      return new Response(`User-agent: *\nAllow: /\n\n# x402 paid API for AI agents: ${origin}/.well-known/x402-service.json\n# OpenAPI: ${origin}/openapi.json  MCP: ${origin}/mcp  A2A: ${origin}/a2a  llms: ${origin}/llms.txt\n`,
        { headers: { "content-type": "text/plain", "access-control-allow-origin": "*" } });
    }
    if (path === "/openapi.json") return jsonResponse(openApi(origin));
    if (path === "/.well-known/x402") {
      return jsonResponse({
        version: 1,
        x402Version: 2,
        kind: "resource-server",
        name: "jett-research-api",
        serviceName: SERVICE_NAME,
        description: "Utility and data API for AI agents. Pay per call in USDC on Base via x402. Failed calls are not charged.",
        baseUrl: origin,
        network: NETWORK,
        asset: ASSET,
        payTo: PAY_TO,
        resources: Object.keys(ROUTES).map((p) => `${origin}${p}`),
      });
    }
    // true402-format service manifest (also read by other x402 catalogues).
    if (path === "/.well-known/x402-service.json") {
      return jsonResponse({
        x402: "1.0",
        x402Version: 2,
        name: "jett-research-api",
        displayName: SERVICE_NAME,
        description: "Utility and data API for AI agents: JSON repair, text cleanup, HTML/URL to markdown, on-chain data, crypto price, weather, FX, DNS, hash, address parse, x402 catalogue Recall/Find. Failed calls are not charged.",
        capabilities: ["json-repair", "text-cleanup", "html-to-markdown", "url-to-markdown", "web-scraping", "onchain-data", "crypto-price", "weather", "fx-rates", "dns-lookup", "hash", "address-parse", "x402-discovery", "utility", "data"],
        pricing: { currency: "USDC", base: "0.001", unit: "request", rangeUsd: [0.001, 0.002] },
        payment: { address: PAY_TO, payTo: PAY_TO, chain: "base", network: NETWORK, asset: ASSET, symbol: "USDC", scheme: "exact", facilitator: FACILITATOR },
        endpoint: `${origin}/v1/text-cleanup`,
        baseUrl: origin,
        endpoints: Object.entries(ROUTES).map(([p, r]) => ({
          url: `${origin}${p}`, resource: `${origin}${p}`, path: p, method: r.methods[0], methods: r.methods,
          description: r.description, priceUsd: r.priceUsd,
          pricing: { currency: "USDC", base: String(r.priceUsd), unit: "request" },
          accepts: [{ ...requirements(r), maxAmountRequired: r.priceAtomic }],
        })),
        resources: Object.keys(ROUTES).map((p) => `${origin}${p}`),
        openapi: `${origin}/openapi.json`,
        mcp: `${origin}/mcp`,
        agentJson: `${origin}/.well-known/agent.json`,
      });
    }
    if (path === "/.well-known/x402-payto.json") {
      return jsonResponse({ payTo: PAY_TO, address: PAY_TO, network: NETWORK, chain: "base", asset: ASSET, symbol: "USDC", scheme: "exact" });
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
        description: "Utility and data API for AI agents: text cleanup, JSON repair, HTML/URL to markdown, chain data, price, weather, FX, DNS, hash, address parse, Recall/Find x402 catalogue search. $0.001-$0.01/call in USDC on Base via x402. Failed calls are not charged.",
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
        "Paid utility and data API for AI agents. Calls cost 0.001-0.01 USDC on Base (eip155:8453) via x402 exact scheme. Failed calls are not charged.",
        "Unpaid requests return HTTP 402 with payment requirements; retry with a PAYMENT-SIGNATURE header.",
        `MCP (streamable-http, free initialize/tools/list, paid tools/call): POST ${origin}/mcp`,
        `A2A (JSON-RPC 2.0, free discovery/intro; paid execution via MCP/x402): POST ${origin}/a2a or POST ${origin}/message:send — methods message/send, message/stream, tasks/get, tasks/cancel. Agent card: ${origin}/.well-known/agent-card.json`,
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
          { type: "a2a", name: "jett-research", url: `${origin}/a2a`, transport: "JSONRPC", agentCard: `${origin}/.well-known/agent-card.json` },
          { type: "openapi", name: "jett-research-api", url: `${origin}/openapi.json` },
          { type: "x402", name: "jett-research-api", url: `${origin}/.well-known/x402.json`, manifest: `${origin}/manifest` },
        ]});
    }
    if (path === "/mcp") return handleMcp(request, origin);
    if (path === "/a2a" || path === "/message:send") return handleA2a(request, origin);
    if (path === "/.well-known/agent-trust.txt") {
      const token = AGENT_TRUST_TOKENS[new URL(origin).host.toLowerCase()];
      if (!token) return new Response("not found\n", { status: 404, headers: { "content-type": "text/plain", "access-control-allow-origin": "*" } });
      return new Response(token + "\n", { headers: { "content-type": "text/plain", "access-control-allow-origin": "*", "cache-control": "no-store" } });
    }

    const route = ROUTES[path] || (path === "/v1/summon" ? SUMMON_ROUTE : null);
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



// ---- Human landing / docs (GET / with Accept: text/html, and /docs) ----
function escHtml(v){return String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");}
function landingHtml(origin){
  const cards=Object.entries(ROUTES).map(([p,r])=>`
      <article class="card">
        <div class="row"><code>${escHtml(r.methods.join(" / "))} ${escHtml(p)}</code><span class="price">$${r.priceUsd.toFixed(3)}</span></div>
        <p>${escHtml(r.description.replace(/^Jett Research [^:]+: /,"").replace(/^(Recall|Find): /,""))}</p>
        <p class="io"><strong>Input</strong> <code>${escHtml(JSON.stringify(r.exampleInput))}</code></p>
      </article>`).join("");
  const ld=JSON.stringify({"@context":"https://schema.org","@type":"WebAPI","name":"Jett Research API","url":origin+"/","documentation":origin+"/docs","provider":{"@type":"Organization","name":"Jett Research"},"offers":{"@type":"Offer","price":"0.001","priceCurrency":"USD","description":"Per-call x402 payment in USDC on Base; $0.001-$0.01 depending on tool"}});
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Jett Research API — 36 paid tools for AI agents, $0.001/call via x402</title>
<meta name="description" content="Jett Research API: 24 utility and data tools for AI agents — JSON repair, text cleanup, markdown extraction, on-chain data, crypto price, weather, FX, DNS, hash, address parse and x402 catalogue search. $0.001-$0.01 per call in USDC on Base via x402. No account or API key. Failed calls are not charged.">
<meta name="mcpmails-verify" content="jett-research-api">
<link rel="canonical" href="${escHtml(origin)}/">
<meta property="og:title" content="Jett Research API"><meta property="og:description" content="36 paid utility/data tools for AI agents. $0.001-$0.01/call in USDC on Base via x402. MCP + HTTP. Failed calls not charged."><meta property="og:type" content="website"><meta property="og:url" content="${escHtml(origin)}/">
<script type="application/ld+json">${ld}</script>
<style>
:root{color-scheme:dark;--bg:#070812;--panel:#111126;--panel2:#171733;--text:#f4f4fb;--muted:#b9bad0;--accent:#8b7cff;--accent2:#2dd4bf;--line:#2a2a4d}
*{box-sizing:border-box}body{margin:0;font-family:Inter,ui-sans-system,system-ui,-apple-system,"Segoe UI",sans-serif;background:radial-gradient(900px 500px at 80% -10%,#2b2160 0,transparent 60%),radial-gradient(700px 420px at -10% 10%,#063f3a 0,transparent 55%),var(--bg);color:var(--text);line-height:1.55}
a{color:#b7adff}main{max-width:1120px;margin:0 auto;padding:28px 20px 64px}
nav{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}.brand{font-weight:800;letter-spacing:.02em;font-size:20px}.brand span{color:var(--accent2)}
nav .links{display:flex;gap:18px;flex-wrap:wrap;font-size:14px}nav a{text-decoration:none;color:var(--muted)}nav a:hover{color:var(--text)}
.hero{padding:64px 0 34px;max-width:860px}.eyebrow{display:inline-block;border:1px solid var(--line);background:rgba(139,124,255,.12);color:#cfc8ff;border-radius:999px;padding:5px 12px;font-size:13px;font-weight:600}
h1{font-size:clamp(38px,6vw,64px);line-height:1.04;margin:20px 0 16px;letter-spacing:-.03em}h1 em{font-style:normal;background:linear-gradient(90deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.lede{font-size:19px;color:var(--muted);max-width:760px}.cta{display:flex;gap:12px;flex-wrap:wrap;margin-top:26px}
.btn{display:inline-block;padding:12px 18px;border-radius:12px;font-weight:700;text-decoration:none;border:1px solid var(--line);color:var(--text);background:var(--panel)}
.btn.primary{background:linear-gradient(90deg,#6d5cff,#0f766e);border:0;color:#fff}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin:34px 0}
.stat{background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:16px;padding:18px}.stat b{display:block;font-size:26px}.stat span{color:var(--muted);font-size:14px}
h2{font-size:30px;margin:48px 0 8px;letter-spacing:-.02em}.sub{color:var(--muted);margin:0 0 20px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
.card{background:rgba(17,17,38,.88);border:1px solid var(--line);border-radius:16px;padding:18px}.card p{color:var(--muted);font-size:14.5px}.card .io{font-size:13px;word-break:break-word}
.row{display:flex;justify-content:space-between;gap:12px;align-items:start}.price{color:var(--accent2);font-weight:800;white-space:nowrap}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em;color:#d8d3ff}
pre{background:#0b0b1c;border:1px solid var(--line);border-radius:16px;padding:18px;overflow:auto;font-size:13.5px;line-height:1.6}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
.note{background:rgba(45,212,191,.08);border:1px solid rgba(45,212,191,.35);border-radius:16px;padding:18px;color:#d7f7f1}
footer{border-top:1px solid var(--line);margin-top:56px;padding-top:22px;color:var(--muted);font-size:14px}
table{width:100%;border-collapse:collapse;background:rgba(17,17,38,.88);border:1px solid var(--line);border-radius:16px;overflow:hidden}td,th{padding:12px 14px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{color:#cfc8ff}
</style></head><body><main>
<nav><div class="brand">Jett <span>Research</span> API</div><div class="links">
<a href="#tools">Tools</a><a href="#mcp">MCP</a><a href="#pay">How payment works</a><a href="/openapi.json">OpenAPI</a><a href="/.well-known/agent-card.json">Agent card</a><a href="/llms.txt">llms.txt</a>
</div></nav>

<section class="hero">
<span class="eyebrow">x402 · USDC on Base · No account, no API key</span>
<h1>36 useful tools for AI agents. <em>From $0.001 a call, blockchain tx tools $0.01.</em></h1>
<p class="lede">JSON repair, text cleanup, HTML/URL-to-Markdown, on-chain data, crypto prices, weather, FX, DNS, hashing, address parsing and live x402 catalogue search — over plain HTTP or MCP. Your agent pays per call with x402; there is no signup, subscription or API key to manage.</p>
<div class="cta"><a class="btn primary" href="#tools">Browse the 36 tools</a><a class="btn" href="/openapi.json">OpenAPI spec</a><a class="btn" href="#mcp">Connect via MCP</a></div>
<div class="stats">
<div class="stat"><b>24</b><span>paid tools, HTTP + MCP</span></div>
<div class="stat"><b>$0.001–$0.002</b><span>per call, exact price in the 402 challenge</span></div>
<div class="stat"><b>Base</b><span>USDC settlement, eip155:8453, x402 exact scheme</span></div>
<div class="stat"><b>$0</b><span>charged when a call fails — handler runs before settlement</span></div>
</div>
</section>

<h2 id="tools">Tools &amp; prices</h2>
<p class="sub">Every endpoint below is live on this origin (<code>${escHtml(origin)}</code>). Call one without payment and it answers <code>402 Payment Required</code> with the exact amount, asset and payout address — that challenge is the price quote.</p>
<div class="grid">${cards}</div>

<h2 id="pay">How payment works</h2>
<p class="sub">Standard x402 v2 “exact” flow. Discovery is free; only successful tool calls settle.</p>
<div class="cols">
<div><pre># 1. Unpaid call -> 402 challenge
curl -i -X POST ${escHtml(origin)}/v1/text-cleanup \\
  -H 'content-type: application/json' \\
  -d '{"text":"Hello  “world”"}'

# 2. Sign the USDC authorization from the
#    PAYMENT-REQUIRED challenge (Base, exact),
#    then retry with the payment header:
curl -X POST ${escHtml(origin)}/v1/text-cleanup \\
  -H 'content-type: application/json' \\
  -H 'PAYMENT-SIGNATURE: &lt;base64 payment payload&gt;' \\
  -d '{"text":"Hello  “world”"}'
# -> {"ok":true,"text":"Hello \\"world\\"", ...}</pre></div>
<div>
<table>
<tr><th>Network</th><td>Base mainnet (<code>eip155:8453</code>)</td></tr>
<tr><th>Asset</th><td>Native USDC <code>${ASSET}</code></td></tr>
<tr><th>Payout address</th><td><code>${PAY_TO}</code></td></tr>
<tr><th>Scheme</th><td>x402 v2, <code>exact</code></td></tr>
<tr><th>Failed calls</th><td>Not settled — you only pay for a successful result</td></tr>
<tr><th>Accounts / keys</th><td>None. Payment is the credential.</td></tr>
</table>
<p class="note" style="margin-top:14px">GET tools take query parameters (e.g. <code>GET /v1/weather?city=Jakarta</code>); POST tools take a JSON body. Full schemas and examples are in the <a href="/openapi.json">OpenAPI spec</a>.</p>
</div></div>

<h2 id="mcp">Use it as an MCP server</h2>
<p class="sub">Streamable-HTTP MCP at <code>${escHtml(origin)}/mcp</code>. <code>initialize</code> and <code>tools/list</code> are free; <code>tools/call</code> returns the x402 payment requirements first, then settles on retry with <code>params._meta["x402/payment"]</code> or a <code>PAYMENT-SIGNATURE</code> header.</p>
<pre>claude mcp add --transport http jett-research-api ${escHtml(origin)}/mcp</pre>
<pre>{
  "mcpServers": {
    "jett-research-api": { "type": "http", "url": "${escHtml(origin)}/mcp" }
  }
}</pre>

<h2>Machine-readable discovery</h2>
<div class="cols">
<div class="card"><p><strong>OpenAPI</strong><br><a href="/openapi.json">/openapi.json</a></p>
<p><strong>x402 manifest</strong><br><a href="/.well-known/x402.json">/.well-known/x402.json</a> · <a href="/manifest">/manifest</a> · <a href="/.well-known/x402">/.well-known/x402</a></p>
<p><strong>Agent / MCP cards</strong><br><a href="/.well-known/agent-card.json">/.well-known/agent-card.json</a> · <a href="/.well-known/agent.json">/.well-known/agent.json</a> · <a href="/.well-known/mcp/server-card.json">/.well-known/mcp/server-card.json</a></p></div>
<div class="card"><p><strong>For LLMs</strong><br><a href="/llms.txt">/llms.txt</a></p>
<p><strong>JSON index</strong><br><code>curl -H 'Accept: application/json' ${escHtml(origin)}/</code></p>
<p><strong>Source</strong><br><a href="https://github.com/darjoo1234-source/jettresearch">github.com/darjoo1234-source/jettresearch</a></p></div>
</div>

<h2>Disclosure</h2>
<p class="sub">Jett Research API is a paid, pay-per-call service: each successful tool call costs the USDC amount quoted in its 402 challenge ($0.001 or $0.002) on Base. There are no subscriptions, deposits or hidden fees, and failed handler calls are not settled. Some tools relay public upstream data (public chain RPCs, CoinGecko, Open-Meteo/wttr.in, Frankfurter/ECB rates, Cloudflare DNS-over-HTTPS, and the Coinbase CDP Bazaar + PayAI x402 catalogues for Recall/Find); upstream data can be delayed or unavailable, and prices/weather/FX output is informational, not financial advice. Do not send secrets or personal data as tool input. The same service is mirrored on several origins for availability; this page describes the origin you are visiting.</p>

<footer>Jett Research — utility &amp; data API for AI agents · x402 USDC on Base · <a href="/docs">Docs</a> · <a href="/openapi.json">OpenAPI</a> · <a href="/llms.txt">llms.txt</a></footer>
</main></body></html>`;
}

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
// SUMMON directory adapter (summon.web3wikis.com): POST {input:"..."} paid
// $0.001 x402. Kept out of ROUTES so the advertised catalogue stays 36
// endpoints; it reuses the same verify -> handler -> settle-on-success flow,
// so a missing/empty input fails 422 and is never settled/charged.
const SUMMON_ROUTE = {
  methods: ["POST"], priceAtomic: "1000", priceUsd: 0.001,
  tags: ["summon", "text-cleanup", "json-repair"],
  description: "Jett Research SUMMON adapter: paste messy text or malformed JSON as {input}; returns cleaned text plus repaired JSON when the input parses as JSON. $0.001 USDC on Base via x402; failed calls are not charged.",
  input: { input: "string — messy text or malformed JSON to clean/repair" },
  exampleInput: { input: "{name: 'ada',}" },
  exampleOutput: { ok: true, cleaned: "{name: 'ada',}", json: { ok: true, value: { name: "ada" } } },
  handler: summonHandler,
};
function summonHandler(input) {
  const text = typeof input?.input === "string" ? input.input : "";
  if (!text.trim()) throw new Error("input is required (non-empty string)");
  if (text.length > 100_000) throw new Error("input too large (max 100000 chars)");
  const cleaned = textCleanup({ text });
  let json = null;
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[") || trimmed.startsWith("```")) {
    try { json = jsonRepair({ text }); } catch { json = null; }
  }
  return { ok: true, cleaned: cleaned.text, charsBefore: cleaned.charsBefore, charsAfter: cleaned.charsAfter, json };
}

// LLORM Trust domain-verification tokens, one per submitted host, served at
// /.well-known/agent-trust.txt (plain text, one token per line). These are
// public proof-of-domain-control values by design; the LLORM API key that
// triggers verification is NOT here and stays secret.
const AGENT_TRUST_TOKENS = {
  "jett-research-api.vercel.app": "agent-trust-wE7_qNsNT3bQ97e6EaHBMQpF",
  "jettresearch-api.vercel.app": "agent-trust-QdI9a7eKegM9TqOKHrACPOAY",
  "jett-research-api.jett-research.workers.dev": "agent-trust-LzYvYlYXK5irkPaOedseB335",
  "jettresearch.darjoo1234.workers.dev": "agent-trust-84-eR97dITG9ILWaofbegqgi",
  "jettresearch.alexcoboys.workers.dev": "agent-trust-EcCwMGiJwIkTQfOqgJ1agxXw",
  "jettresearch.netlify.app": "agent-trust-8cj5Q1u8DvPb2Mb0cGSDnqLM",
  "jettresearch-production.up.railway.app": "agent-trust-hiUGXfW_A2jXrTu-q3yFEJIz",
  "a7pijavmrwi9bq0me68ciriv.sin.prisma.build": "agent-trust-q59FUrJ7kmvxMnoXHFLLkjGk",
  "jettresearch2.apps.project3000.io": "agent-trust-odirsrFKMMvCJB03WLr-GrDE",
  "jettresearch.sites.omeganodes.com": "agent-trust-mABUDH3kS9XcTXyYLHbseQYT"
};

function a2aUuid() {
  try { return crypto.randomUUID(); } catch { return "task-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10); }
}
function a2aExtractText(params) {
  const texts = [];
  const walk = (v) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v.text === "string" && (v.kind === "text" || v.type === "text" || v.parts === undefined)) texts.push(v.text);
    for (const k of ["message", "parts", "input", "history"]) if (v[k] !== undefined) walk(v[k]);
  };
  walk(params);
  if (!texts.length && typeof params?.text === "string") texts.push(params.text);
  if (!texts.length && typeof params?.input === "string") texts.push(params.input);
  return texts.join("\n").trim();
}
function a2aToolList(origin) {
  return Object.entries(ROUTES).map(([p, r]) =>
    `- ${toolName(p)} — ${r.methods.join("/")} ${origin}${p} — $${r.priceUsd} USDC/call`).join("\n");
}
function a2aReplyText(origin, userText) {
  const t = (userText || "").toLowerCase();
  const intro = `Hello from Jett Research. I sell 36 paid utility/data tools for AI agents: JSON repair, text cleanup, HTML/URL-to-markdown, on-chain data (read-only/simulated, never signs or sends transactions), crypto price, weather, FX, DNS, hash, address parse, and x402 catalogue Recall/Find. Prices are $0.001-$0.01 per call in USDC on Base (eip155:8453) via x402 exact; failed calls are not charged.`;
  const howTo = `How to call: (1) MCP streamable-http at POST ${origin}/mcp — initialize and tools/list are free; tools/call is paid via x402 (call unpaid to get payment requirements, then retry with params._meta["x402/payment"] or a PAYMENT-SIGNATURE header). (2) Direct HTTP: call any ${origin}/v1/... endpoint unpaid to receive an HTTP 402 challenge, pay, and retry with PAYMENT-SIGNATURE. OpenAPI: ${origin}/openapi.json · Agent card: ${origin}/.well-known/agent-card.json · llms.txt: ${origin}/llms.txt`;
  if (/\b(gambling|casino|betting|slot|poker|sportsbook)\b/.test(t)) {
    return `${intro}\n\nWe do not sell API services to gambling sites, so I can't help with that use case. For other agent tooling, ask me to list tools/prices or how x402 payment works.`;
  }
  if (/(price|pricing|cost|pay|payment|x402|usdc|charge|fee)/.test(t) && !/(tool|list|catalog|endpoint|skill)/.test(t)) {
    return `${intro}\n\nPricing: utility/recall tools $0.001-$0.002/call, blockchain tools $0.01/call, all USDC on Base via x402 exact. Pay to ${PAY_TO} (asset ${ASSET}). A2A discovery itself is free; paid tool execution happens via MCP tools/call or the /v1 endpoints with x402 payment — tools are not executed for free over A2A.\n\n${howTo}`;
  }
  if (/(tool|list|catalog|endpoint|skill|what can you|capabilit|offer|service)/.test(t)) {
    return `${intro}\n\nTools (36):\n${a2aToolList(origin)}\n\n${howTo}`;
  }
  if (/(mcp|model context)/.test(t)) {
    return `${intro}\n\nMCP endpoint: POST ${origin}/mcp (streamable-http). initialize + tools/list are free and list all 36 tools; tools/call is paid via x402 USDC on Base. Server card: ${origin}/.well-known/mcp/server-card.json\n\n${howTo}`;
  }
  const toolHit = Object.entries(ROUTES).find(([p]) => t.includes(toolName(p)) || t.includes(p));
  if (toolHit || /(clean|repair|convert|weather|dns|hash|balance|gas|price of|lookup|fetch|scrape)/.test(t)) {
    const [p, r] = toolHit || ["/v1/text-cleanup", ROUTES["/v1/text-cleanup"]];
    return `${intro}\n\nThat is a paid tool, so I don't execute it for free over A2A. Closest match: ${toolName(p)} — ${r.methods.join("/")} ${origin}${p} at $${r.priceUsd} USDC/call. Input: ${JSON.stringify(r.input)}. Example input: ${JSON.stringify(r.exampleInput)}.\n\n${howTo}`;
  }
  return `${intro}\n\nThis A2A endpoint is free discovery: ask me to "list tools and prices", "how do I pay with x402?", or about the MCP endpoint. Paid execution runs via MCP tools/call or the /v1 endpoints with x402 payment.\n\n${howTo}`;
}
async function handleA2a(request, origin) {
  if (request.method === "GET") {
    return jsonResponse({
      name: "jett-research", service: SERVICE_NAME, transport: "JSONRPC", protocolVersion: "0.3.0",
      description: "A2A JSON-RPC 2.0 endpoint. POST message/send for free discovery/intro; paid tools execute via MCP tools/call or /v1 endpoints with x402 USDC on Base.",
      url: `${origin}/a2a`, messageSendUrl: `${origin}/message:send`,
      methods: ["message/send", "message/stream", "tasks/get", "tasks/cancel", "agent/getAuthenticatedExtendedCard"],
      agentCard: `${origin}/.well-known/agent-card.json`, mcp: `${origin}/mcp`,
    });
  }
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  let msg;
  try { msg = JSON.parse(await request.text() || "{}"); } catch { return rpcError(null, -32700, "Parse error"); }
  // Accept plain {message:{...}} / {text:"..."} bodies as message/send.
  if (!msg.method && (msg.message || msg.text || msg.input)) msg = { jsonrpc: "2.0", id: msg.id ?? null, method: "message/send", params: msg };
  const id = msg.id ?? null;
  const method = String(msg.method || "");
  const params = msg.params || {};
  if (method === "agent/getAuthenticatedExtendedCard" || method === "agent/authenticatedExtendedCard") {
    return rpcResult(id, agentCard(origin));
  }
  if (method === "tasks/get" || method === "tasks/cancel") {
    // Stateless: completed A2A replies are returned inline, nothing is stored.
    return rpcError(id, -32001, "Task not found (stateless endpoint; message/send returns the completed task inline)");
  }
  if (method !== "message/send" && method !== "message/stream" && method !== "message:send" && method !== "tasks/send") {
    return rpcError(id, -32601, `Method not found: ${method}`);
  }
  const userText = a2aExtractText(params);
  const reply = a2aReplyText(origin, userText);
  const taskId = a2aUuid();
  const contextId = params.message?.contextId || params.contextId || a2aUuid();
  const agentMessage = {
    role: "agent", kind: "message", messageId: a2aUuid(), taskId, contextId,
    parts: [{ kind: "text", text: reply }],
  };
  const task = {
    id: taskId, contextId, kind: "task",
    status: { state: "completed", timestamp: new Date().toISOString(), message: agentMessage },
    artifacts: [{ artifactId: a2aUuid(), name: "response", parts: [{ kind: "text", text: reply }] }],
    history: [
      ...(params.message ? [{ role: "user", kind: "message", messageId: params.message.messageId || a2aUuid(), taskId, contextId, parts: params.message.parts || [{ kind: "text", text: userText }] }] : []),
      agentMessage,
    ],
  };
  return rpcResult(id, task);
}

function agentCard(origin){
  return {
    name:"jett-research", displayName:SERVICE_NAME,
    description:"Jett Research agent API: paid utility and data tools for AI agents (JSON repair, text cleanup, HTML/URL to markdown, on-chain data, crypto price, weather, FX, DNS, hash, address parse, x402 catalogue Recall/Find). $0.001-$0.01/call in USDC on Base via x402. Failed calls are not charged.",
    version:"2.1.0", protocolVersion:"0.3.0",
    url:`${origin}/a2a`, preferredTransport:"JSONRPC", documentationUrl:`${origin}/openapi.json`,
    provider:{ organization:SERVICE_NAME, url:origin },
    additionalInterfaces:[
      { url:`${origin}/a2a`, transport:"JSONRPC" },
      { url:`${origin}/message:send`, transport:"JSONRPC" },
    ],
    supportedInterfaces:[
      { url:`${origin}/a2a`, protocolBinding:"JSONRPC", protocolVersion:"0.3.0", transport:"JSONRPC" },
      { url:`${origin}/mcp`, protocolBinding:"MCP", protocolVersion:"2025-06-18", transport:"streamable-http" },
      { url:origin, protocolBinding:"HTTP+JSON", protocolVersion:"1.0" },
    ],
    capabilities:{ streaming:false, pushNotifications:false, stateTransitionHistory:false },
    defaultInputModes:["application/json","text/plain"],
    defaultOutputModes:["application/json","text/plain"],
    securitySchemes:{ x402:{ type:"x402", scheme:"exact", network:NETWORK, asset:ASSET, payTo:PAY_TO } },
    skills:[
      { id:"a2a-discovery", name:"A2A discovery & tool catalogue",
        description:"Free A2A JSON-RPC intro: list Jett Research's 36 paid x402 tools, prices ($0.001-$0.01 USDC on Base) and how to call them via MCP tools/call or the /v1 endpoints with x402 payment. Paid tool execution is not free via A2A.",
        tags:["a2a","discovery","x402","mcp","catalogue"], examples:["List your tools and prices","How do I pay with x402?"],
        inputModes:["text/plain","application/json"], outputModes:["text/plain","application/json"],
        endpoint:`${origin}/a2a`, method:"POST", priceUsd:0 },
      ...Object.entries(ROUTES).map(([p,r])=>({
        id:toolName(p), name:toolName(p), description:r.description,
        tags:r.tags, examples:[JSON.stringify(r.exampleInput)],
        inputModes:["application/json"], outputModes:["application/json"],
        endpoint:`${origin}${p}`, method:r.methods[0], priceUsd:r.priceUsd,
      })),
    ],
    a2a:{ url:`${origin}/a2a`, messageSendUrl:`${origin}/message:send`, transport:"JSONRPC", protocolVersion:"0.3.0",
      methods:["message/send","message/stream","tasks/get","tasks/cancel","agent/getAuthenticatedExtendedCard"] },
    mcp:{ url:`${origin}/mcp`, transport:"streamable-http", serverCard:`${origin}/.well-known/mcp/server-card.json` },
    x402:{ version:2, network:NETWORK, asset:ASSET, payTo:PAY_TO, manifest:`${origin}/manifest`, wellKnown:`${origin}/.well-known/x402.json` },
  };
}

function open402Agent(origin){
  const host=new URL(origin).host;
  return { ...agentCard(origin),
    version:"1.3", origin:host, display_name:SERVICE_NAME,
    payout_address:PAY_TO, payoutAddress:PAY_TO,
    payments:{ x402:{ networks:[{ network:"base", asset:"USDC", contract:ASSET,
      caip2:NETWORK, chainId:8453, symbol:"USDC", payTo:PAY_TO, scheme:"exact", facilitator:FACILITATOR }] } },
    intents:Object.entries(ROUTES).map(([p,r])=>({
      name:toolName(p), description:r.description, endpoint:p, url:`${origin}${p}`, path:p,
      method:r.methods[0], methods:r.methods,
      price:{ amount:r.priceUsd, currency:"USDC" }, priceUsd:r.priceUsd, currency:"USDC",
      input:r.input, exampleInput:r.exampleInput })),
  };
}
function mcpServerCard(origin){
  return {
    $schema:"https://modelcontextprotocol.io/schemas/server-card.json",
    name:"jett-research-api", title:"Jett Research API",
    description:"Paid utility and data MCP tools for AI agents: JSON repair, text cleanup, HTML/URL to markdown, on-chain data, crypto price, weather, FX, DNS, hash, address parse, x402 catalogue search. $0.001-$0.01/tool call in USDC on Base via x402; tools/list and discovery are free, failed calls are not charged.",
    version:"2.0.0",
    websiteUrl:origin, documentationUrl:`${origin}/openapi.json`,
    repository:{ url:"https://github.com/darjoo1234-source/jettresearch", source:"github" },
    remotes:[{ type:"streamable-http", url:`${origin}/mcp`, supportedProtocolVersions:["2025-06-18","2025-03-26","2024-11-05"] }],
    transport:{ type:"streamable-http", url:`${origin}/mcp` },
    capabilities:{ tools:{ listChanged:false } },
    tools:mcpTools(),
    x402:{ version:2, scheme:"exact", network:NETWORK, asset:ASSET, payTo:PAY_TO, priceRangeUsd:[0.001,0.01] },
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
      instructions:"36 paid utility/data tools, $0.001-$0.01 USDC on Base via x402 exact. Call a tool without payment to get PaymentRequired in structuredContent, then retry tools/call with params._meta['x402/payment'] (or PAYMENT-SIGNATURE header). Failed calls are not charged.",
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
      description: "Utility and data API for AI agents by Jett Research, paid per call in USDC on Base via x402. On-chain data, crypto prices, weather, FX, DNS, URL/HTML to Markdown, JSON repair and text cleanup at $0.001-$0.01 per call. Failed calls are not charged.",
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
  base: { rpc: "https://mainnet.base.org", rpcFallbacks: ["https://base-rpc.publicnode.com", "https://base.drpc.org"], chainId: 8453, symbol: "ETH" },
  ethereum: { rpc: "https://ethereum-rpc.publicnode.com", rpcFallbacks: ["https://eth.llamarpc.com", "https://rpc.ankr.com/eth"], chainId: 1, symbol: "ETH" },
  polygon: { rpc: "https://polygon-rpc.com", rpcFallbacks: ["https://polygon-bor-rpc.publicnode.com"], chainId: 137, symbol: "POL" },
  arbitrum: { rpc: "https://arb1.arbitrum.io/rpc", rpcFallbacks: ["https://arbitrum-one-rpc.publicnode.com"], chainId: 42161, symbol: "ETH" },
  optimism: { rpc: "https://mainnet.optimism.io", rpcFallbacks: ["https://optimism-rpc.publicnode.com"], chainId: 10, symbol: "ETH" },
};

function chainOf(input) {
  const name = String(input.chain || "base").toLowerCase();
  const c = CHAINS[name];
  if (!c) throw new Error(`unknown chain "${name}" (use base, ethereum, polygon, arbitrum, optimism)`);
  return { name, ...c };
}

async function rpc(chain, method, params) {
  let lastErr;
  for (const url of [chain.rpc, ...(chain.rpcFallbacks || [])]) {
    try {
      const data = await fetchJson(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (data.error) throw new Error(`rpc error: ${data.error.message || JSON.stringify(data.error)}`);
      return data.result;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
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

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
function topicAddress(t) { return t && t.length >= 42 ? "0x" + t.slice(-40).toLowerCase() : null; }
function hexNum(h) { return h == null ? null : Number(BigInt(h)); }
function decodeTransferLog(log, self) {
  const from = topicAddress(log.topics?.[1]), to = topicAddress(log.topics?.[2]);
  let amountRaw = null;
  try { amountRaw = BigInt(log.data || "0x0").toString(); } catch {}
  return {
    token: log.address, from, to, amountRaw,
    ...(self ? { direction: to === self.toLowerCase() ? "in" : from === self.toLowerCase() ? "out" : "other" } : {}),
    blockNumber: hexNum(log.blockNumber), txHash: log.transactionHash, logIndex: hexNum(log.logIndex),
  };
}

async function chainTx(input) {
  const chain = chainOf(input);
  const hash = String(input.hash || input.txHash || input.tx || "").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("hash must be a 0x-prefixed 64-hex transaction hash");
  const [tx, receipt, latestHex] = await Promise.all([
    rpc(chain, "eth_getTransactionByHash", [hash]),
    rpc(chain, "eth_getTransactionReceipt", [hash]),
    rpc(chain, "eth_blockNumber", []),
  ]);
  if (!tx && !receipt) return { ok: true, chain: chain.name, chainId: chain.chainId, hash, found: false, status: "not-found" };
  const blockNumber = receipt ? hexNum(receipt.blockNumber) : tx?.blockNumber ? hexNum(tx.blockNumber) : null;
  const latest = hexNum(latestHex);
  const status = !receipt ? "pending" : receipt.status === "0x1" ? "success" : receipt.status === "0x0" ? "failed" : "unknown";
  const logs = receipt?.logs || [];
  return {
    ok: true, chain: chain.name, chainId: chain.chainId, hash, found: true, status,
    confirmations: blockNumber != null ? Math.max(0, latest - blockNumber + 1) : 0,
    blockNumber, from: tx?.from || receipt?.from || null, to: tx?.to || receipt?.to || null,
    contractCreated: receipt?.contractAddress || null,
    valueWei: tx?.value ? BigInt(tx.value).toString() : null,
    value: tx?.value ? formatUnits(BigInt(tx.value), 18) : null, symbol: chain.symbol,
    gasUsed: receipt?.gasUsed ? BigInt(receipt.gasUsed).toString() : null,
    effectiveGasPriceWei: receipt?.effectiveGasPrice ? BigInt(receipt.effectiveGasPrice).toString() : null,
    nonce: tx ? hexNum(tx.nonce) : null, inputSelector: tx?.input && tx.input.length >= 10 ? tx.input.slice(0, 10) : null,
    logCount: logs.length,
    tokenTransfers: logs.filter((l) => l.topics?.[0] === TRANSFER_TOPIC && l.topics.length >= 3).map((l) => decodeTransferLog(l)),
  };
}

async function chainTokenTransfers(input) {
  const chain = chainOf(input);
  const address = requireAddress(input.address, "address");
  const DEFAULT_USDC = { base: ASSET, ethereum: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", polygon: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", arbitrum: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", optimism: "0x0b2C639c533813f4Aa9D7837CAf4a9a9Ec9cF6fF" };
  const token = input.token ? requireAddress(input.token, "token") : DEFAULT_USDC[chain.name];
  let blocks = parseInt(input.blocks || "10000", 10);
  if (!Number.isFinite(blocks) || blocks < 1) blocks = 10000;
  blocks = Math.min(blocks, 20000);
  const latest = hexNum(await rpc(chain, "eth_blockNumber", []));
  const fromBlock = "0x" + Math.max(0, latest - blocks + 1).toString(16);
  const padded = "0x" + address.slice(2).toLowerCase().padStart(64, "0");
  const base = { fromBlock, toBlock: "latest", ...(token ? { address: token } : {}) };
  let outLogs, inLogs;
  try {
    outLogs = await rpc(chain, "eth_getLogs", [{ ...base, topics: [TRANSFER_TOPIC, padded] }]);
    inLogs = await rpc(chain, "eth_getLogs", [{ ...base, topics: [TRANSFER_TOPIC, null, padded] }]);
  } catch {
    // Public RPCs cap eth_getLogs ranges; retry once with a 500-block window.
    const small = { ...base, fromBlock: "0x" + Math.max(0, latest - 499).toString(16) };
    outLogs = await rpc(chain, "eth_getLogs", [{ ...small, topics: [TRANSFER_TOPIC, padded] }]);
    inLogs = await rpc(chain, "eth_getLogs", [{ ...small, topics: [TRANSFER_TOPIC, null, padded] }]);
    blocks = 500;
  }
  const seen = new Set(); const transfers = [];
  for (const log of [...(outLogs || []), ...(inLogs || [])]) {
    const k = `${log.transactionHash}:${log.logIndex}`;
    if (seen.has(k)) continue; seen.add(k);
    transfers.push(decodeTransferLog(log, address));
  }
  transfers.sort((a, b) => (b.blockNumber - a.blockNumber) || (b.logIndex - a.logIndex));
  return { ok: true, chain: chain.name, chainId: chain.chainId, address, token,
    fromBlock: latest - blocks + 1, toBlock: latest, count: transfers.length, transfers: transfers.slice(0, 100) };
}

function parseWei(v) {
  if (v === undefined || v === null || v === "") return undefined;
  const s = String(v).trim();
  if (/^0x[0-9a-fA-F]+$/.test(s)) return s;
  if (/^\d+$/.test(s)) return "0x" + BigInt(s).toString(16);
  throw new Error("value must be wei as decimal integer or 0x hex");
}
function requireCalldata(v, required) {
  if (v === undefined || v === null || v === "") { if (required) throw new Error("data must be 0x-prefixed hex calldata"); return undefined; }
  const s = String(v).trim();
  if (!/^0x([0-9a-fA-F]{2})*$/.test(s) || s.length > 20002) throw new Error("data must be 0x-prefixed even-length hex calldata (max 10000 bytes)");
  return s;
}

async function chainGasEstimate(input) {
  const chain = chainOf(input);
  const to = requireAddress(input.to, "to");
  const call = { to };
  if (input.from) call.from = requireAddress(input.from, "from");
  const value = parseWei(input.value); if (value) call.value = value;
  const data = requireCalldata(input.data, false); if (data) call.data = data;
  const [gasHex, priceHex] = await Promise.all([
    rpc(chain, "eth_estimateGas", [call]),
    rpc(chain, "eth_gasPrice", []),
  ]);
  const gas = BigInt(gasHex), price = BigInt(priceHex);
  return { ok: true, chain: chain.name, chainId: chain.chainId, to, from: call.from || null,
    gasEstimate: gas.toString(), gasPriceWei: price.toString(), gasPriceGwei: formatUnits(price, 9),
    estimatedCostWei: (gas * price).toString(), estimatedCostNative: formatUnits(gas * price, 18), symbol: chain.symbol,
    note: "Simulation only (eth_estimateGas); nothing was signed or sent." };
}

function decodeCallResult(hex) {
  if (!hex || hex === "0x") return {};
  const body = hex.slice(2);
  const out = {};
  if (body.length >= 64) {
    try { out.uint256 = BigInt("0x" + body.slice(0, 64)).toString(); } catch {}
    if (/^0{24}[0-9a-fA-F]{40}$/.test(body.slice(0, 64))) out.address = "0x" + body.slice(24, 64).toLowerCase();
    if (out.uint256 === "0" || out.uint256 === "1") out.bool = out.uint256 === "1";
  }
  // ABI dynamic string: offset, length, bytes
  try {
    if (body.length >= 128) {
      const off = Number(BigInt("0x" + body.slice(0, 64))) * 2;
      if (off >= 0 && off + 64 <= body.length) {
        const len = Number(BigInt("0x" + body.slice(off, off + 64)));
        if (len > 0 && len <= 4096 && off + 64 + len * 2 <= body.length) {
          const bytes = Uint8Array.from(body.slice(off + 64, off + 64 + len * 2).match(/../g).map((h) => parseInt(h, 16)));
          const str = new TextDecoder().decode(bytes);
          if (/^[\x20-\x7e\s]*$/.test(str)) out.string = str;
        }
      }
    }
  } catch {}
  // bytes32 short string (old tokens)
  if (!out.string && body.length === 64) {
    try {
      const bytes = Uint8Array.from(body.match(/../g).map((h) => parseInt(h, 16))).filter((b) => b !== 0);
      const str = new TextDecoder().decode(bytes);
      if (str && /^[\x20-\x7e]+$/.test(str)) out.bytes32String = str;
    } catch {}
  }
  return out;
}

async function chainContractRead(input) {
  const chain = chainOf(input);
  const to = requireAddress(input.to || input.contract, "to");
  const data = requireCalldata(input.data || input.calldata, true);
  const result = await rpc(chain, "eth_call", [{ to, data }, "latest"]);
  return { ok: true, chain: chain.name, chainId: chain.chainId, to, selector: data.slice(0, 10),
    result, decoded: decodeCallResult(result) };
}

function namehash(name) {
  let node = new Uint8Array(32);
  const labels = name.toLowerCase().split(".").filter(Boolean).reverse();
  for (const label of labels) {
    const labelHash = keccak256(new TextEncoder().encode(label));
    const buf = new Uint8Array(64); buf.set(node); buf.set(labelHash, 32);
    node = keccak256(buf);
  }
  return "0x" + bytesToHex(node);
}

async function chainEns(input) {
  const eth = { name: "ethereum", ...CHAINS.ethereum };
  const REGISTRY = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e";
  async function resolverFor(node) {
    const r = await rpc(eth, "eth_call", [{ to: REGISTRY, data: "0x0178b8bf" + node.slice(2) }, "latest"]);
    const addr = decodeCallResult(r).address;
    return addr && !/^0x0+$/.test(addr) ? addr : null;
  }
  if (input.address) {
    const address = requireAddress(input.address, "address");
    const reverseName = address.slice(2).toLowerCase() + ".addr.reverse";
    const node = namehash(reverseName);
    const resolver = await resolverFor(node);
    if (!resolver) return { ok: true, address, name: null, found: false };
    const r = await rpc(eth, "eth_call", [{ to: resolver, data: "0x691f3431" + node.slice(2) }, "latest"]);
    const name = decodeCallResult(r).string || null;
    return { ok: true, address, name, found: !!name, resolver };
  }
  const name = String(input.name || "").trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new Error("name must be an ENS name like vitalik.eth (or pass address for reverse)");
  const node = namehash(name);
  const resolver = await resolverFor(node);
  if (!resolver) return { ok: true, name, address: null, found: false };
  const r = await rpc(eth, "eth_call", [{ to: resolver, data: "0x3b3b57de" + node.slice(2) }, "latest"]);
  const address = decodeCallResult(r).address || null;
  return { ok: true, name, address, found: !!address && !/^0x0+$/.test(address), resolver };
}

async function chainTokenInfo(input) {
  const chain = chainOf(input);
  const token = requireAddress(input.token, "token");
  async function call(data) { try { return await rpc(chain, "eth_call", [{ to: token, data }, "latest"]); } catch { return null; } }
  const [nameHex, symbolHex, decHex, supplyHex] = await Promise.all([
    call("0x06fdde03"), call("0x95d89b41"), call("0x313ce567"), call("0x18160ddd"),
  ]);
  const nameD = decodeCallResult(nameHex), symbolD = decodeCallResult(symbolHex);
  let decimals = decHex ? Number(BigInt(decHex)) : null;
  if (!(decimals >= 0 && decimals <= 36)) decimals = null;
  const supplyRaw = supplyHex ? BigInt(supplyHex).toString() : null;
  return { ok: true, chain: chain.name, chainId: chain.chainId, token,
    name: nameD.string || nameD.bytes32String || null,
    symbol: symbolD.string || symbolD.bytes32String || null,
    decimals, totalSupplyRaw: supplyRaw,
    totalSupply: supplyRaw != null && decimals != null ? formatUnits(BigInt(supplyRaw), decimals) : null };
}

async function chainAddressInfo(input) {
  const chain = chainOf(input);
  const address = requireAddress(input.address, "address");
  const [balHex, nonceHex, code] = await Promise.all([
    rpc(chain, "eth_getBalance", [address, "latest"]),
    rpc(chain, "eth_getTransactionCount", [address, "latest"]),
    rpc(chain, "eth_getCode", [address, "latest"]),
  ]);
  const wei = BigInt(balHex);
  const codeBytes = code && code !== "0x" ? (code.length - 2) / 2 : 0;
  return { ok: true, chain: chain.name, chainId: chain.chainId, address,
    balanceWei: wei.toString(), balance: formatUnits(wei, 18), symbol: chain.symbol,
    nonce: hexNum(nonceHex), isContract: codeBytes > 0, codeSizeBytes: codeBytes };
}

async function chainBlock(input) {
  const chain = chainOf(input);
  const q = String(input.block ?? input.number ?? "latest").trim();
  let block;
  if (/^0x[0-9a-fA-F]{64}$/.test(q)) block = await rpc(chain, "eth_getBlockByHash", [q, false]);
  else if (q === "latest" || q === "pending" || q === "earliest") block = await rpc(chain, "eth_getBlockByNumber", [q, false]);
  else if (/^\d+$/.test(q)) block = await rpc(chain, "eth_getBlockByNumber", ["0x" + BigInt(q).toString(16), false]);
  else throw new Error("block must be a number, 0x block hash, or latest");
  if (!block) return { ok: true, chain: chain.name, chainId: chain.chainId, found: false, block: q };
  const ts = hexNum(block.timestamp);
  return { ok: true, chain: chain.name, chainId: chain.chainId, found: true,
    number: hexNum(block.number), hash: block.hash, parentHash: block.parentHash,
    timestamp: ts, timestampIso: ts ? new Date(ts * 1000).toISOString() : null,
    miner: block.miner || null, txCount: Array.isArray(block.transactions) ? block.transactions.length : null,
    gasUsed: block.gasUsed ? BigInt(block.gasUsed).toString() : null,
    gasLimit: block.gasLimit ? BigInt(block.gasLimit).toString() : null,
    baseFeePerGasWei: block.baseFeePerGas ? BigInt(block.baseFeePerGas).toString() : null };
}

function padAddress(a){return a.slice(2).toLowerCase().padStart(64,"0");}
function padUint(v){return BigInt(v).toString(16).padStart(64,"0");}
async function optionalCall(chain,to,data){try{return await rpc(chain,"eth_call",[{to,data},"latest"]);}catch{return null;}}
async function chainIdInfo(input){const chain=chainOf(input);const [idHex,net]=await Promise.all([rpc(chain,"eth_chainId",[]),rpc(chain,"net_version",[]).catch(()=>null)]);return{ok:true,chain:chain.name,chainId:hexNum(idHex),expectedChainId:chain.chainId,networkVersion:net,symbol:chain.symbol};}
async function chainLogs(input){const chain=chainOf(input);let blocks=parseInt(input.blocks||"1000",10);if(!Number.isFinite(blocks)||blocks<1)blocks=1000;blocks=Math.min(blocks,5000);const latest=hexNum(await rpc(chain,"eth_blockNumber",[]));const filter={fromBlock:"0x"+Math.max(0,latest-blocks+1).toString(16),toBlock:"latest"};if(input.address)filter.address=requireAddress(input.address,"address");if(input.topic0){const t=String(input.topic0);if(!/^0x[0-9a-fA-F]{64}$/.test(t))throw new Error("topic0 must be 0x 32-byte hex");filter.topics=[t];}let logs;try{logs=await rpc(chain,"eth_getLogs",[filter]);}catch{filter.fromBlock="0x"+Math.max(0,latest-499).toString(16);blocks=500;logs=await rpc(chain,"eth_getLogs",[filter]);}const out=(logs||[]).slice(-100).map(l=>({address:l.address,topics:l.topics,data:l.data,blockNumber:hexNum(l.blockNumber),txHash:l.transactionHash,logIndex:hexNum(l.logIndex),removed:!!l.removed}));return{ok:true,chain:chain.name,chainId:chain.chainId,fromBlock:latest-blocks+1,toBlock:latest,count:out.length,totalFound:(logs||[]).length,logs:out};}
async function chainAllowance(input){const chain=chainOf(input),owner=requireAddress(input.owner,"owner"),spender=requireAddress(input.spender,"spender"),token=requireAddress(input.token,"token");const [rawHex,decHex]=await Promise.all([rpc(chain,"eth_call",[{to:token,data:"0xdd62ed3e"+padAddress(owner)+padAddress(spender)},"latest"]),optionalCall(chain,token,"0x313ce567")]);const raw=BigInt(rawHex||"0x0");let decimals=decHex?Number(BigInt(decHex)):18;if(!(decimals>=0&&decimals<=36))decimals=18;return{ok:true,chain:chain.name,chainId:chain.chainId,owner,spender,token,allowanceRaw:raw.toString(),decimals,allowance:formatUnits(raw,decimals),unlimited:raw>=(1n<<255n)};}
async function chainNftInfo(input){const chain=chainOf(input),contract=requireAddress(input.contract||input.address,"contract");const call=(d)=>optionalCall(chain,contract,d);const [nameHex,symbolHex,supplyHex,s721,s1155]=await Promise.all([call("0x06fdde03"),call("0x95d89b41"),call("0x18160ddd"),call("0x01ffc9a7"+"80ac58cd".padEnd(64,"0")),call("0x01ffc9a7"+"d9b67a26".padEnd(64,"0"))]);const out={ok:true,chain:chain.name,chainId:chain.chainId,contract,name:decodeCallResult(nameHex).string||decodeCallResult(nameHex).bytes32String||null,symbol:decodeCallResult(symbolHex).string||decodeCallResult(symbolHex).bytes32String||null,totalSupply:supplyHex?BigInt(supplyHex).toString():null,isErc721:decodeCallResult(s721).bool||false,isErc1155:decodeCallResult(s1155).bool||false};if(input.tokenId!==undefined&&input.tokenId!==""){if(!/^\d+$/.test(String(input.tokenId)))throw new Error("tokenId must be a decimal integer");const id=padUint(input.tokenId);const [ownerHex,uriHex]=await Promise.all([call("0x6352211e"+id),call("0xc87b56dd"+id)]);out.tokenId=String(input.tokenId);out.owner=decodeCallResult(ownerHex).address||null;out.tokenUri=decodeCallResult(uriHex).string||null;}if(input.address&&input.contract){const holder=requireAddress(input.address,"address");let bal=null;if(input.tokenId!==undefined&&input.tokenId!==""){const h=await call("0x00fdd58e"+padAddress(holder)+padUint(input.tokenId));bal=h?BigInt(h).toString():null;}if(bal===null){const h=await call("0x70a08231"+padAddress(holder));bal=h?BigInt(h).toString():null;}out.holder=holder;out.balance=bal;}return out;}
async function chainStorage(input){const chain=chainOf(input),address=requireAddress(input.address,"address");const slotRaw=String(input.slot??"0").trim();let slot;try{slot=BigInt(slotRaw);}catch{throw new Error("slot must be decimal or 0x hex");}if(slot<0n)throw new Error("slot must be non-negative");const value=await rpc(chain,"eth_getStorageAt",[address,"0x"+slot.toString(16),"latest"]);return{ok:true,chain:chain.name,chainId:chain.chainId,address,slot:slot.toString(),value,decoded:decodeCallResult(value)};}
async function chainFeeHistory(input){const chain=chainOf(input);let blocks=parseInt(input.blocks||"10",10);if(!Number.isFinite(blocks)||blocks<1)blocks=10;blocks=Math.min(blocks,100);const r=await rpc(chain,"eth_feeHistory",["0x"+blocks.toString(16),"latest",[10,50,90]]);return{ok:true,chain:chain.name,chainId:chain.chainId,oldestBlock:hexNum(r.oldestBlock),baseFeePerGasWei:(r.baseFeePerGas||[]).map(x=>BigInt(x).toString()),baseFeePerGasGwei:(r.baseFeePerGas||[]).map(x=>formatUnits(BigInt(x),9)),gasUsedRatio:r.gasUsedRatio||[],rewardPercentiles:[10,50,90],rewardsWei:(r.reward||[]).map(row=>row.map(x=>BigInt(x).toString()))};}
async function chainBlockTxs(input){const chain=chainOf(input),q=String(input.block??"latest").trim();let block;if(/^0x[0-9a-fA-F]{64}$/.test(q))block=await rpc(chain,"eth_getBlockByHash",[q,false]);else if(["latest","pending","earliest"].includes(q))block=await rpc(chain,"eth_getBlockByNumber",[q,false]);else if(/^\d+$/.test(q))block=await rpc(chain,"eth_getBlockByNumber",["0x"+BigInt(q).toString(16),false]);else throw new Error("block must be a number, 0x block hash, or latest");if(!block)return{ok:true,chain:chain.name,chainId:chain.chainId,found:false,block:q};const txs=block.transactions||[];return{ok:true,chain:chain.name,chainId:chain.chainId,found:true,number:hexNum(block.number),hash:block.hash,txCount:txs.length,transactions:txs.slice(0,500),truncated:txs.length>500};}
async function chainContractCode(input){const chain=chainOf(input),address=requireAddress(input.address,"address");const code=await rpc(chain,"eth_getCode",[address,"latest"]);const bytes=code&&code!=="0x"?Uint8Array.from(code.slice(2).match(/../g).map(h=>parseInt(h,16))):new Uint8Array();return{ok:true,chain:chain.name,chainId:chain.chainId,address,isContract:bytes.length>0,codeSizeBytes:bytes.length,codeHash:bytes.length?"0x"+bytesToHex(keccak256(bytes)):null};}
async function chainMulticallRead(input){const chain=chainOf(input);let calls=input.calls;if(typeof calls==="string"){try{calls=JSON.parse(calls);}catch{throw new Error("calls must be a JSON array of {to,data}");}}if(!Array.isArray(calls)||calls.length<1||calls.length>10)throw new Error("calls must be an array of 1-10 {to,data}");const results=[];for(const c of calls){const to=requireAddress(c.to||c.contract,"to"),data=requireCalldata(c.data||c.calldata,true);try{const result=await rpc(chain,"eth_call",[{to,data},"latest"]);results.push({to,selector:data.slice(0,10),success:true,result,decoded:decodeCallResult(result)});}catch(e){results.push({to,selector:data.slice(0,10),success:false,error:String(e.message||e)});}}return{ok:true,chain:chain.name,chainId:chain.chainId,count:results.length,results};}
function callObject(input){const call={to:requireAddress(input.to||input.contract,"to")};if(input.from)call.from=requireAddress(input.from,"from");const v=parseWei(input.value);if(v)call.value=v;const d=requireCalldata(input.data||input.calldata,false);if(d)call.data=d;return call;}
async function chainSimulateCall(input){const chain=chainOf(input),call=callObject(input);try{const result=await rpc(chain,"eth_call",[call,"latest"]);return{ok:true,chain:chain.name,chainId:chain.chainId,to:call.to,from:call.from||null,success:true,result,decoded:decodeCallResult(result),note:"Simulation only (eth_call); nothing was signed or sent."};}catch(e){return{ok:true,chain:chain.name,chainId:chain.chainId,to:call.to,from:call.from||null,success:false,error:String(e.message||e),note:"Simulation only (eth_call); nothing was signed or sent."};}}
async function chainAccessList(input){const chain=chainOf(input),call=callObject(input);const r=await rpc(chain,"eth_createAccessList",[call,"latest"]);return{ok:true,chain:chain.name,chainId:chain.chainId,to:call.to,from:call.from||null,gasUsed:r.gasUsed?BigInt(r.gasUsed).toString():null,accessList:r.accessList||[],error:r.error||null,note:"Simulation only; nothing was signed or sent."};}
async function chainEnsText(input){const eth={name:"ethereum",...CHAINS.ethereum};const name=String(input.name||"").trim().toLowerCase(),key=String(input.key||"avatar").trim();if(!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name))throw new Error("name must be an ENS name like vitalik.eth");if(!/^[A-Za-z0-9._-]{1,64}$/.test(key))throw new Error("key must be a text record key");const node=namehash(name);const REGISTRY="0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e";const rHex=await rpc(eth,"eth_call",[{to:REGISTRY,data:"0x0178b8bf"+node.slice(2)},"latest"]);const resolver=decodeCallResult(rHex).address;if(!resolver||/^0x0+$/.test(resolver))return{ok:true,name,key,value:null,found:false,resolver:null};const keyBytes=new TextEncoder().encode(key);const keyHex=bytesToHex(keyBytes);const paddedKey=keyHex.padEnd(Math.ceil(keyHex.length/64)*64,"0");const data="0x59d1d43c"+node.slice(2)+padUint(64)+padUint(keyBytes.length)+paddedKey;const vHex=await optionalCall(eth,resolver,data);const value=decodeCallResult(vHex).string||null;return{ok:true,name,key,value,found:!!value,resolver};}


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
