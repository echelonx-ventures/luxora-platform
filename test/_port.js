/* A port no other process holds, chosen synchronously so a test can keep its
   `const PORT = port(88xx)` shape. The preferred port is used when it is free;
   when something already listens there (a server left behind by an earlier run,
   a second suite running in parallel) the OS hands out a free one instead.
   Without this a test that finds a stale server on its fixed port talks to that
   server, and fails on data it never seeded (GAP-28). */
const { execFileSync } = require("child_process");

const PROBE = `
const net = require("net");
const want = Number(process.argv[1]) || 0;
function tryListen(p, next) {
  const s = net.createServer();
  s.once("error", next);
  s.listen({ port: p, exclusive: true }, () => {
    const got = s.address().port;
    s.close(() => process.stdout.write(String(got)));
  });
}
tryListen(want, () => tryListen(0, e => { console.error(e.message); process.exit(1); }));
`;

const taken = new Set();
function port(preferred) {
  for (let i = 0; i < 5; i++) {
    const p = Number(execFileSync(process.execPath, ["-e", PROBE, String(taken.has(preferred) ? 0 : preferred || 0)], { encoding: "utf8" }).trim());
    if (p && !taken.has(p)) { taken.add(p); return p; }
  }
  throw new Error("no free port found");
}

module.exports = port;
