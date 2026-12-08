/* LUXORA Platform — the units a store weighs and measures its parcels in (Measure).
   Every fact is derived, none is a store's saved setting:
     - the units are the master's (the uomUnits projection: dimension and factor);
     - the store's mass and length units are settings on the kernel (lib/seed/parcel-units.json),
       resolved from the store's node: its own value, else one set for a place it serves, else the
       platform's default set from the Master Platform;
     - a carrier declares the units it takes in its adapter (`parcel`); a parcel entered in the
       store's units is converted to the carrier's on the way out. */
"use strict";
const SEED = require("./seed/parcel-units.json");
const K = () => require("./kernel.js");
const C = () => require("./kernel-context.js");
const stores = () => require("./stores.js");
const ST = SEED.settings;
const NS = () => stores().NAMESPACE;
const H = () => stores().HIERARCHY;
const fail = (m, status) => Object.assign(new Error(m), { status: status || 400 });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function declare() {
  K().ensureTables(); C().ensureTables();
  for (const d of Object.values(ST)) {
    const cur = C().settingOf(d.name, NS());
    if (!cur || cur.owner !== d.owner || cur.type !== d.type) C().declareSetting({ name: d.name, owner: d.owner, type: d.type, label: d.label, namespace: NS() }, SEED.actor);
    if (d.platformDefault !== undefined && C().assignedAt(d.name, { namespace: NS() }) === undefined) C().assign(d.name, d.platformDefault, { namespace: NS() }, SEED.actor);
  }
}
/* the master's units of one dimension */
const units = dim => (require("./registry.js").list(SEED.units) || []).filter(u => u && u.dim === dim);
const unitOf = (dim, key) => units(dim).find(u => u.key === String(key || "")) || null;
const storeNode = tid => { try { return K().resolveIdentifier(stores().SCHEME, String(tid), {}); } catch (e) { require("./logger.js").failed("lib/parcel-units.js", e); return null; } };

function resolved(tid, key) {
  const d = ST[key], uid = storeNode(tid);
  const r = C().resolve(d.name, { context: uid ? { [H()]: uid } : {}, namespaces: [NS()] });
  if (!r.resolved) return { value: d.platformDefault, origin: "none", label: SEED.origins.none };
  const origin = !r.from.node ? "platform" : r.from.node === uid ? "store" : "place";
  return { value: r.value, origin, label: SEED.origins[origin] };
}
/* the store's two units, where each came from, and the units it may choose from */
function forStore(tid) {
  const out = {};
  for (const [k, d] of Object.entries(ST)) out[k] = { ...resolved(tid, k), choices: units(d.dimension).map(u => ({ key: u.key, name: u.name, symbol: u.symbol })) };
  return out;
}
const platform = () => Object.fromEntries(Object.entries(ST).map(([k, d]) => [k, C().assignedAt(d.name, { namespace: NS() })]));

/* a unit set for the store (or, with platform, the platform's default); null clears the store's own */
function set(tid, key, value, o, actor) {
  const d = ST[key]; if (!d) throw fail("Unknown parcel unit setting: " + key);
  o = o || {};
  const scope = o.platform ? null : storeNode(tid);
  if (!o.platform && !scope) throw fail("This store is not on the kernel yet", 409);
  if (value === null || value === undefined || value === "") {
    if (o.platform) throw fail("The platform's default cannot be cleared — set another unit");
    return C().end(d.name, { namespace: NS(), scope }, actor || SEED.actor);
  }
  const u = unitOf(d.dimension, value);
  if (!u) throw fail("Unknown " + d.dimension + " unit " + value + " — pick one of " + units(d.dimension).map(x => x.key).join(", "));
  if (same(C().assignedAt(d.name, { namespace: NS(), scope }), u.key)) return 0;
  return C().assign(d.name, u.key, { namespace: NS(), scope }, actor || SEED.actor);
}

/* an amount from one unit to another of the same dimension, through the dimension's base */
function convert(dim, amount, from, to) {
  const a = unitOf(dim, from), b = unitOf(dim, to);
  if (!a) throw fail("Unknown " + dim + " unit " + from);
  if (!b) throw fail("Unknown " + dim + " unit " + to);
  const base = Number(amount) * a.factor + (a.offset || 0);
  return (base - (b.offset || 0)) / b.factor;
}
/* a parcel as entered — weight and sides in the given units, or the store's — in a carrier's units,
   within the carrier's limits. `weight_oz` is the older form, an explicit weight in ounces. */
function toCarrier(tid, p, carrier) {
  const spec = (carrier && carrier.parcel) || {};
  if (!spec.mass || !spec.length) throw fail("This carrier does not say which units it takes", 500);
  const mine = forStore(tid);
  const legacy = p && p.weight_oz != null && p.weight == null;
  const massUnit = legacy ? "oz" : (p && p.mass_unit) || mine.mass.value;
  const lengthUnit = (p && p.length_unit) || (legacy ? "in" : mine.length.value);
  const w = convert("mass", Number(legacy ? p.weight_oz : p && p.weight), massUnit, spec.mass);
  if (!(w > 0) || (spec.maxWeight && w > spec.maxWeight)) {
    const most = spec.maxWeight ? +convert("mass", spec.maxWeight, spec.mass, massUnit).toFixed(1) : null;
    throw fail("Enter the parcel's weight in " + massUnit + (most ? " (up to " + most + " " + massUnit + ")" : ""));
  }
  const out = { weight: +w.toFixed(1) };
  for (const k of ["length", "width", "height"]) {
    const v = Number(p && p[k]); if (!(v > 0)) continue;
    const c = convert("length", v, lengthUnit, spec.length);
    if (!spec.maxSide || c <= spec.maxSide) out[k] = +c.toFixed(1);
  }
  return out;
}

module.exports = { declare, forStore, platform, set, convert, toCarrier, units, SETTINGS: ST, SEED };
