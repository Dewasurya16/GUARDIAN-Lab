// Starts `next dev` so other devices on the same network can open the app, and prints the address to share.
//   pnpm run dev:lan        (PORT=3001 pnpm run dev:lan for another port; extra args are passed to `next dev`)
import { spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { createRequire } from "node:module";
import { networkInterfaces } from "node:os";

const port = process.env.PORT || "3000";
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");

/** The address this machine uses to reach other networks: the one peers on the same Wi-Fi/LAN can open. */
function primaryAddress() {
  return new Promise(resolve => {
    const socket = createSocket("udp4");
    socket.once("error", () => { socket.close(); resolve(null); });
    // A UDP connect only picks a route, nothing is sent. 192.0.2.1 is a reserved documentation address.
    socket.connect(9, "192.0.2.1", () => { const { address } = socket.address(); socket.close(); resolve(address); });
  });
}

const primary = await primaryAddress();
const addresses = Object.entries(networkInterfaces())
  .flatMap(([name, list]) => (list ?? []).filter(n => n.family === "IPv4" && !n.internal).map(n => ({ name, address: n.address })))
  .sort((a, b) => Number(b.address === primary) - Number(a.address === primary));

console.log("\nGUARDIAN dev server, reachable from other devices on the same network:\n");
for (const { name, address } of addresses) console.log(`  http://${address}:${port}  (${name})${address === primary ? "  <- share this one" : ""}`);
if (!addresses.length) console.log(`  No network connection found, only http://localhost:${port} will work.`);
if (process.platform === "win32") console.log('\nWindows blocks incoming connections by default. See README: "Run on the local network".');
console.log();

// 0.0.0.0 = listen on every network interface (plain `next dev -H 127.0.0.1` is reachable from this PC only).
const child = spawn(process.execPath, [nextBin, "dev", "--hostname", "0.0.0.0", "--port", port, ...process.argv.slice(2)], { stdio: "inherit" });
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
