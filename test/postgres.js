/* Postgres in production (lib/pg.js, lib/migrate.js, scripts/setup-pitr.js,
   setup-logical-replication.js, monitor-replica-lag.js), against real servers this test makes and
   removes: a primary that takes only TLS and SCRAM-SHA-256, a replica, and a copy recovered to a
   moment. It needs Postgres's own programs (initdb…), 15 or later; without them it says so and
   checks nothing — unless LX_REQUIRE_PG=1, which makes that a failure. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync, execFile, spawnSync } = require("child_process");
const port = require("./_port.js");
const ROOT = path.join(__dirname, "..");

function bin() {
  const dirs = [process.env.LX_PG_BIN, ...String(process.env.PATH).split(":")];
  for (const base of ["/usr/lib/postgresql", "/opt/homebrew/opt", "/usr/local/opt"]) if (fs.existsSync(base)) for (const d of fs.readdirSync(base).sort().reverse()) if (/^(postgresql@)?\d+$/.test(d)) dirs.push(path.join(base, d, "bin"));
  return dirs.find(d => {
    if (!d || !["initdb", "pg_ctl", "pg_basebackup", "pg_verifybackup", "pg_dump", "psql"].every(p => fs.existsSync(path.join(d, p)))) return false;
    return Number((/(\d+)/.exec(execFileSync(path.join(d, "initdb"), ["--version"], { encoding: "utf8" })) || [])[1]) >= 15;
  });
}
const BIN = bin();
if (!BIN || (process.getuid && process.getuid() === 0)) {
  console.log("  – not checked: " + (BIN ? "Postgres does not run as root" : "no Postgres 15+ programs on this machine"));
  process.exit(process.env.LX_REQUIRE_PG === "1" ? 1 : 0);
}
let passed = 0, failed = 0;
const ok = (c, n, x) => { c ? (passed++, console.log("  ✓ " + n)) : (failed++, console.log("  ✗ " + n + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 500) : ""))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(100); } };
const fails = async p => { try { await p; return null; } catch (e) { return e.message; } };

/* a short path: a Unix socket's may be no longer than about 100 characters */
const TMP = fs.mkdtempSync(path.join(fs.existsSync("/tmp") ? "/tmp" : os.tmpdir(), "lxpg-"));
const started = new Set();
const PASS = "p@ss:w/rd '\\ é";
const run = (cmd, args, env) => new Promise((resolve, reject) => execFile(path.join(BIN, cmd), args, { env: { ...process.env, LC_ALL: "C", ...(env || {}) } }, (e, out, err) => (e ? reject(new Error(cmd + ": " + err)) : resolve(out))));
const start = async (dir, p, extra = "") => { started.add(dir); await run("pg_ctl", ["-D", dir, "-w", "-l", dir + ".log", "-o", `-p ${p} -k ${TMP} -c listen_addresses=127.0.0.1 ${extra}`, "start"]).catch(e => { throw new Error(e.message + fs.readFileSync(dir + ".log", "utf8").slice(-600)); }); };
const stop = async dir => { await run("pg_ctl", ["-D", dir, "-m", "fast", "-w", "stop"]); started.delete(dir); };
async function cluster(name, p, conf) {
  const dir = path.join(TMP, name), pw = path.join(TMP, name + ".pw");
  fs.writeFileSync(pw, PASS + "\n");
  await run("initdb", ["-D", dir, "-U", "lux", "-E", "UTF8", "--auth=scram-sha-256", "--pwfile=" + pw]);
  fs.appendFileSync(path.join(dir, "postgresql.conf"), "\nfsync = off\n" + (conf || ""));
  return dir;
}
/* the scripts, as an operator runs them */
const script = (name, args, env) => { const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", name), ...args], { env: { ...process.env, PATH: BIN + ":" + process.env.PATH, ...env }, encoding: "utf8", timeout: 60000 }); return { code: r.status, out: (r.stdout || "") + (r.stderr || "") }; };

(async () => {
  const pg = require("../lib/pg.js"), M = require("../lib/migrate.js");
  const pools = [], mk = (url, o) => { const p = new pg.PgPool({ connectionString: url, min: 0, max: 4, connectionTimeoutMs: 5000, ...o }); pools.push(p); return p; };
  const [pp, rp, cp] = [port(8931), port(8932), port(8933)];
  const url = (p, q = "") => `postgres://lux:${encodeURIComponent(PASS)}@127.0.0.1:${p}/postgres${q}`;
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", path.join(TMP, "k.pem"), "-out", path.join(TMP, "c.pem")], { stdio: "ignore" });
    fs.chmodSync(path.join(TMP, "k.pem"), 0o600);
    const [A, B] = await Promise.all([
      cluster("a", pp, `ssl = on\nssl_cert_file = '${TMP}/c.pem'\nssl_key_file = '${TMP}/k.pem'\nmax_connections = 60\n`),
      cluster("b", rp)]);
    /* the primary takes no unencrypted connection */
    fs.writeFileSync(path.join(A, "pg_hba.conf"), "hostssl all all 127.0.0.1/32 scram-sha-256\nhostssl replication all 127.0.0.1/32 scram-sha-256\n");
    await Promise.all([start(A, pp), start(B, rp)]);
    const P = url(pp, "?sslmode=verify-full&sslrootcert=" + encodeURIComponent(path.join(TMP, "c.pem")));

    console.log("the pool");
    let pool = mk(P);
    const s = (await pool.query("SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()")).rows[0];
    ok(s.ssl === true, "signs in over a verified TLS connection with SCRAM and an awkward password", s);
    ok(/SSL|encryption|pg_hba/i.test(await fails(mk(url(pp)).query("SELECT 1"))), "and is refused without TLS");
    const t = (await pool.queryP("SELECT $1::int AS i, $2::text AS t, $3::bool AS b, $4::text AS n, 9007199254740993::int8 AS big, 1.5::numeric AS d", [7, "é'\"\\", true, null])).rows[0];
    ok(t.i === 7 && t.t === "é'\"\\" && t.b === true && t.n === null && t.big === "9007199254740993" && t.d === 1.5, "rows are objects of typed values, and an integer too big for a double stays exact", t);
    const many = await Promise.all([...Array(200)].map((_, i) => pool.queryP("SELECT $1::int AS n, pg_backend_pid() AS pid", [i])));
    ok(many.every((r, i) => r.rows[0].n === i) && new Set(many.map(r => r.rows[0].pid)).size <= 4, "200 queries at once share 4 connections, each with its own answer");
    ok((await pool.query("SELECT repeat('x', 1000) AS x FROM generate_series(1, 5000)")).rows.length === 5000, "a result of many packets arrives whole");
    const held = await Promise.all([0, 1, 2, 3].map(() => pool.acquire()));
    ok(new Set(held).size === 4 && new Set((await Promise.all(held.map(c => c.query("SELECT pg_backend_pid() AS p")))).map(r => r.rows[0].p)).size === 4, "no connection is handed to two callers");
    const line = pool.query("SELECT 5 AS n"); held[0].release(); held[0].release();
    ok((await line).rows[0].n === 5 && pool.getStats().inUse === 3, "one in line gets the next released, and releasing twice does nothing", pool.getStats());
    held.slice(1).forEach(c => c.release());
    const full = mk(P, { max: 1, connectionTimeoutMs: 300 }), only = await full.acquire();
    ok(/none of 1/.test(await fails(full.query("SELECT 1"))), "a full pool says so after its timeout"); only.release();
    ok((await full.query("SELECT 1 AS n")).rows[0].n === 1, "and serves again");
    const before = pool.getStats().totalCreated;
    ok(/nope/.test(await fails(pool.query("SELECT nope"))) && (await pool.query("SELECT 1 AS n")).rows[0].n === 1 && pool.getStats().totalCreated === before, "an SQL error costs no connection");
    let c = await full.acquire(); await c.query("BEGIN"); await c.query("CREATE TABLE left_open (x int)"); c.release();
    ok((await full.query("SELECT to_regclass('left_open') AS t")).rows[0].t === null, "a transaction left open is rolled back before the connection is used again");
    c = await full.acquire(); const pid = (await c.query("SELECT pg_backend_pid() AS p")).rows[0].p; c.release();
    await pool.query("SELECT pg_terminate_backend($1::int)", [pid]); await sleep(200);
    ok((await full.query("SELECT 1 AS n")).rows[0].n === 1, "a connection the server closed is replaced");
    ok(/timeout/.test(await fails(full.query("SELECT pg_sleep(5)", [], { timeoutMs: 200 }))) && (await full.query("SELECT 2 AS n")).rows[0].n === 2, "a query past its time fails, and its late answer reaches nobody");
    const idle = mk(P, { min: 1, max: 5, idleTimeoutMs: 150 }); await Promise.all([1, 2, 3, 4, 5].map(() => idle.query("SELECT pg_sleep(0.05)"))); await sleep(700);
    ok(idle.getStats().total === 1, "idle connections close, down to min", idle.getStats());
    const used = mk(P, { max: 1, maxUses: 3 }), pids = []; for (let i = 0; i < 7; i++) pids.push((await used.query("SELECT pg_backend_pid() AS p")).rows[0].p);
    ok(new Set(pids).size === 3, "a connection is replaced after maxUses", pids);
    ok((await pool.healthCheck()).healthy && !(await mk(url(1), { connectionTimeoutMs: 500 }).healthCheck()).healthy, "health is true only when a query comes back");

    console.log("prepared statements");
    const st = mk(P, { max: 1, statementCacheSize: 3 }), names = async () => (await st.query("SELECT statement FROM pg_prepared_statements WHERE NOT from_sql ORDER BY prepare_time")).rows.map(r => r.statement);
    for (const q of ["1", "2", "3", "1", "4"]) await st.queryP(`SELECT ${q} + $1::int AS n`, [1]);
    const kept = await names();
    ok(kept.length === 3 && !kept.some(q => /SELECT 2 /.test(q)) && kept.some(q => /SELECT 1 /.test(q)), "the least recently used goes when the cache is full", kept);
    ok(await fails(st.queryP("SELECT $1::int / 0 AS n", [1])) && await fails(st.queryP("SELECT bad syntax $1", [1])) && (await names()).length <= 3, "a failed statement is not kept");
    await st.query("CREATE TABLE shape (a int)"); await st.query("INSERT INTO shape VALUES (1)"); await st.queryP("SELECT * FROM shape WHERE a = $1", [1]); await pool.query("ALTER TABLE shape ADD b text DEFAULT 'new'");
    const reshaped = await st.queryP("SELECT * FROM shape WHERE a = $1", [1]);
    ok(reshaped.rows[0].b === "new", "a statement a schema change made stale is prepared again, unseen", reshaped.rows);

    console.log("transactions and locks");
    await pool.query("CREATE TABLE tx (n int UNIQUE)");
    await pool.transaction(async x => { await x.query("INSERT INTO tx VALUES (1)"); });
    ok(/stop/.test(await fails(pool.transaction(async x => { await x.query("INSERT INTO tx VALUES (2)"); throw new Error("stop"); }))), "a throw reaches the caller");
    ok(/rolled back/.test(await fails(pool.transaction(async x => { await x.query("INSERT INTO tx VALUES (3)"); await fails(x.query("INSERT INTO tx VALUES (1)")); }))), "a failed statement the caller ignored is not reported as committed");
    ok((await pool.query("SELECT count(*) AS n FROM tx")).rows[0].n === 1, "only the committed row is there");
    const other = mk(P);
    ok(await pool.tryAdvisoryLock("job") === true && await other.tryAdvisoryLock("job") === false && await pool.tryAdvisoryLock("job") === false, "a lock is one holder's, across pools and within one");
    await Promise.all([...Array(20)].map(() => pool.query("SELECT 1")));
    ok(await other.tryAdvisoryLock("job") === false && await pool.advisoryUnlock("job") === true && await other.tryAdvisoryLock("job") === true, "it is held through other work until its holder releases it");
    ok(await pool.advisoryUnlock("job") === false, "one that does not hold it cannot release it"); await other.advisoryUnlock("job");
    let inside = 0, most = 0; await Promise.all([pool, other, pool, other].map(p => p.withAdvisoryLock("one", async () => { most = Math.max(most, ++inside); await sleep(20); inside--; })));
    ok(most === 1, "work under one lock runs one at a time");
    ok(pg.getGlobalPool({ connectionString: P }) !== pg.getGlobalPool({ connectionString: url(rp) }) && pg.getGlobalPool({ connectionString: P }) === pg.getGlobalPool({ connectionString: P }), "each database has its own shared pool");

    console.log("migrations");
    const D = u => u.replace("/postgres", "/mig"); await pool.query("CREATE DATABASE mig");
    const cfg = { connectionString: D(P) }, mig = mk(D(P));
    const ddl = (table, body, identity) => ({ kind: "ddl", table, sql: `CREATE TABLE "${table}" (${body})`, identity: identity || null });
    const plan = [ddl("parent", "id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, n TEXT", "id"), { kind: "data", table: "parent", sql: 'INSERT INTO "parent" (id, n) OVERRIDING SYSTEM VALUE VALUES ($1,$2)', params: [41, "a"] }, ddl("child", "id BIGINT PRIMARY KEY, p BIGINT REFERENCES parent(id)"), { kind: "index", table: "child", sql: "CREATE INDEX ix_child ON child (p)" }];
    const bad = await M.apply([...plan, { kind: "data", table: "child", sql: 'INSERT INTO "child" VALUES ($1,$2)', params: [1, 999] }], cfg);
    ok(bad.failed.length === 1 && bad.failed[0].table === "child" && bad.ok === 0 && (await mig.query("SELECT to_regclass('parent') AS t")).rows[0].t === null, "one bad row leaves the database as it was", bad);
    const both = await Promise.all([M.apply(plan, cfg), M.apply(plan, cfg)]);
    ok(both.every(r => !r.failed.length) && both.filter(r => r.alreadyApplied).length === 1, "two servers applying at once: one does it, the other finds it done", both);
    ok((await mig.query("INSERT INTO parent (n) VALUES ('b') RETURNING id")).rows[0].id === 42, "new ids follow the copied ones");
    const changed = plan.map(x => (x.kind === "data" ? { ...x, params: [41, "different"] } : x)), again = await M.apply(changed, cfg);
    ok(again.failed.length === 1 && /already holds/.test(again.failed[0].error), "a different load into a full database is refused, not skipped", again);
    ok((await M.applied(cfg))[0].id === both[0].migrationId, "the database knows what it was given");
    ok(!(await M.rollbackMigration(cfg, both[0].migrationId)).ok, "a rollback that would lose rows must be asked for");
    ok((await M.rollbackMigration(cfg, both[0].migrationId, { discardData: true })).ok && (await mig.query("SELECT to_regclass('parent') AS t")).rows[0].t === null && (await M.apply(changed, cfg)).failed.length === 0, "a rollback removes what the migration made, and another can follow");

    console.log("archiving and backups (setup-pitr.js)");
    const envA = { DATABASE_URL: P, BACKUP_DIR: path.join(TMP, "base"), WAL_ARCHIVE_DIR: path.join(TMP, "wal"), S3_BACKUP_BUCKET: "", GCS_BACKUP_BUCKET: "" };
    const conf = script("setup-pitr.js", ["configure"], envA);
    ok(conf.code === 0 && /restart/.test(conf.out), "configures the primary and says a restart is due", conf.out.slice(-400));
    await stop(A); await start(A, pp);
    const v = await pg.validatePostgresConfig({ connectionString: P });
    ok(v.wal_level_ok && v.archive_mode_ok && v.track_commit_timestamp_ok && !v.max_connections_ok && !v.pass, "the primary starts with it, and the production check sees what is still short", v);
    pool = mk(P);
    await pool.query("CREATE TABLE ledger (id int PRIMARY KEY, note text)"); await pool.query("INSERT INTO ledger VALUES (1, 'before the backup')");
    const bk = script("setup-pitr.js", ["base-backup"], envA), name = (fs.existsSync(envA.BACKUP_DIR) ? fs.readdirSync(envA.BACKUP_DIR) : [])[0];
    ok(bk.code === 0 && name, "takes a base backup that verifies", bk.out.slice(-500));
    const copy = path.join(TMP, "copy"); fs.cpSync(path.join(envA.BACKUP_DIR, name), copy, { recursive: true }); fs.chmodSync(copy, 0o700);
    fs.appendFileSync(path.join(envA.BACKUP_DIR, name, "PG_VERSION"), "x");
    ok(script("setup-pitr.js", ["verify-backup", name], envA).code === 1, "a damaged backup does not verify");
    const ages = path.join(TMP, "ages"), day = n => new Date(Date.now() - n * 86400000).toISOString();
    for (const n of [1, 6, 9, 12, 20]) { const d = path.join(ages, "base_" + n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "backup_manifest.json"), JSON.stringify({ startedAt: day(n) })); }
    script("setup-pitr.js", ["cleanup"], { ...envA, BACKUP_DIR: ages, PITR_RETENTION_DAYS: "7" });
    ok(fs.readdirSync(ages).sort().join() === "base_1,base_6,base_9", "cleanup keeps the backup a restore to the oldest promised day starts from", fs.readdirSync(ages));

    console.log("recovery to a moment");
    await pool.query("INSERT INTO ledger VALUES (2, 'after the backup')"); await sleep(1100);
    const moment = (await pool.query("SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS t")).rows[0].t; await sleep(1100);
    await pool.query("DROP TABLE ledger"); const seg = (await pool.query("SELECT pg_walfile_name(pg_switch_wal()) AS f")).rows[0].f;
    ok(await until(() => fs.existsSync(path.join(envA.WAL_ARCHIVE_DIR, seg))), "the WAL reaches the archive", seg);
    ok(script("setup-pitr.js", ["recovery-config", moment], { ...envA, PGDATA: A }).code === 1, "a running server's directory is refused");
    const rc = script("setup-pitr.js", ["recovery-config", moment], { ...envA, PGDATA: copy }), from = Date.now();
    await start(copy, cp);
    const rec = mk(P.replace(":" + pp + "/", ":" + cp + "/"));
    ok(await until(async () => (await rec.query("SELECT pg_is_in_recovery() AS r")).rows[0].r === false), "the copy recovers and opens for writing (" + (Date.now() - from) + " ms)", rc.out);
    ok((await rec.query("SELECT id FROM ledger ORDER BY id")).rows.map(r => r.id).join() === "1,2", "it holds the table dropped after that moment, and the row written before it");

    console.log("a replica (setup-logical-replication.js, monitor-replica-lag.js)");
    await pool.query("CREATE TABLE keyed (id int PRIMARY KEY, v text)"); await pool.query("CREATE TABLE keyless (rowid bigint GENERATED BY DEFAULT AS IDENTITY UNIQUE, v text)"); await pool.query("CREATE TABLE bare (v text)");
    for (const x of ["keyed (id, v) VALUES (1, 'old')", "keyless (v) VALUES ('old')", "bare VALUES ('old')"]) await pool.query("INSERT INTO " + x);
    const envR = { PRIMARY_DATABASE_URL: P.replace("verify-full", "require"), REPLICA_DATABASE_URL: url(rp), REPLICA_PASS: "it's \\ a secret" };
    const early = script("setup-logical-replication.js", ["setup-replica"], envR);
    ok(early.code === 1 && /schema/.test(early.out), "a replica without the tables is told to load them", early.out.slice(-300));
    const lib = { ...process.env, PGPASSWORD: PASS, PGSSLMODE: "require" };
    const schema = execFileSync(path.join(BIN, "pg_dump"), ["--schema-only", "-h", "127.0.0.1", "-p", String(pp), "-U", "lux", "postgres"], { env: lib });
    execFileSync(path.join(BIN, "psql"), ["-q", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(rp), "-U", "lux", "postgres"], { env: { ...lib, PGSSLMODE: "prefer" }, input: schema, stdio: ["pipe", "ignore", "inherit"] });
    const lone = script("monitor-replica-lag.js", ["check-primary"], envR);
    ok(lone.code === 1, "with no replica connected the monitor does not call it healthy", lone.out.slice(-300));
    const set = script("setup-logical-replication.js", ["setup-all"], envR), twice = script("setup-logical-replication.js", ["setup-all"], envR);
    ok(set.code === 0 && twice.code === 0, "both sides are set up, and a second run changes nothing", (set.out + twice.out).slice(-500));
    ok(!(set.out + twice.out).includes("a secret") && !fs.readFileSync(A + ".log", "utf8").includes("a secret"), "the replica's password is in neither the output nor the server's log");
    const R = mk(url(rp));
    ok(await until(() => script("setup-logical-replication.js", ["verify-replica"], envR).code === 0), "every table is copied");
    for (const q of ["UPDATE keyed SET v = 'new'", "UPDATE keyless SET v = 'new'", "UPDATE bare SET v = 'new'"]) await pool.query(q);
    const got = async () => (await R.query("SELECT v FROM keyed UNION ALL SELECT v FROM keyless UNION ALL SELECT v FROM bare")).rows.map(r => r.v).join();
    ok(await until(async () => await got() === "new,new,new"), "updates arrive, also of tables without a primary key", await got());
    const near = await until(() => { const r = script("monitor-replica-lag.js", ["metrics"], envR); return r.code === 0 && r; });
    ok(near && /pg_replica_state\{replica="luxora_sub"\} 1/.test(near.out) && /pg_replica_up 1/.test(near.out), "the monitor sees it streaming, within a second", near && near.out.slice(0, 600));
    const L = require("../scripts/monitor-replica-lag.js");
    ok(L.lsnToBytes("16/B374D848") === 0x16B374D848, "a WAL position past 4 GB is read whole", L.lsnToBytes("16/B374D848"));
    await stop(B);
    ok(await until(async () => (await pg.replicaLag(pool)).healthy !== true) && script("monitor-replica-lag.js", ["check-primary"], envR).code === 1, "a replica that goes away is not healthy");
    await start(B, rp);
    ok(script("setup-logical-replication.js", ["remove-replica"], envR).code === 0 && script("setup-logical-replication.js", ["remove-primary"], envR).code === 0 && (await pool.query("SELECT count(*) AS n FROM pg_replication_slots")).rows[0].n === 0, "removed on both sides, leaving no slot to hold WAL");

    console.log("the benchmark");
    const b = await pg.runPgbench({ connectionString: P }, { duration: 1, clients: 4, scale: 1 });
    const sums = (await pool.query("SELECT (SELECT sum(abalance) FROM pgbench_accounts) = (SELECT sum(delta) FROM pgbench_history) AS same, (SELECT count(*) FROM pgbench_history) AS n")).rows[0];
    ok(b.transactions > 0 && b.errors === 0 && sums.same && sums.n === b.transactions, "runs whole transactions and counts them right (" + Math.round(b.tps) + " a second here)", { b, sums });
  } catch (e) { failed++; console.log("  ✗ threw → " + e.stack); }
  finally {
    await Promise.all(pools.map(p => p.close())); await pg.closeGlobalPool();
    for (const d of [...started]) await stop(d).catch(e => console.log("  could not stop " + d + ": " + e.message));
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(`\n${failed ? "✗" : "✓"} postgres: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
