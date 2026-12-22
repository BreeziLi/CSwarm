import type { Server } from "node:http";
import { once } from "node:events";

// Some Windows installations allocate ephemeral ports from a low range.
// Ports blocked by Fetch can bind successfully but cannot serve a browser.
const reserved = new Set([1719,1720,1723,2049,3659,4045,5060,5061,6000,6566,
  6665,6666,6667,6668,6669,6697,10080]);

export async function listenInBrowser(server: Server): Promise<string> {
  for (let attempt = 0; attempt < 16; attempt++) {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const bound = server.address();
    if (bound && typeof bound !== "string" && bound.port >= 1024 && !reserved.has(bound.port)) {
      return "http://127.0.0.1:" + bound.port;
    }
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
  throw new Error("未能取得可用于浏览器的本机端口。");
}
