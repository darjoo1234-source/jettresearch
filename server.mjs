import { createServer } from "node:http";
import worker from "./handler.js";
const port = process.env.PORT || 8080;
createServer(async (req, res) => {
  const url = `http://${req.headers.host || "localhost"}${req.url}`;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const request = new Request(url, {
    method: req.method,
    headers: req.headers,
    body: ["GET", "HEAD"].includes(req.method) || body.length === 0 ? undefined : body,
  });
  const response = await worker.fetch(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log("listening", port));
