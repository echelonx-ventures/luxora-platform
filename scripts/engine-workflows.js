/* LUXORA Platform — the UCOS engine's CI gates, run from this repository's root (WP-G step 1).

   GitHub runs only the workflows in the root .github/workflows. The UCOS engine lives at
   related/ucos-consolidation as a subtree, and its own gate workflows (UCON, UISD, UCL, the
   registration gate and the rest) sit in its own .github/workflows, where the engine also reads
   them as its CI projection. Moved, the engine would lose them; left alone, nothing ran them
   after the merge of 21 November.

   So the engine's files stay the one source, unchanged, and each is PROJECTED here as
   .github/workflows/ucos-<name>.yml with only what the change of location requires:

     · every run step works in the engine's directory (defaults.run.working-directory),
       except in a job that checks nothing out, which keeps the workspace root
     · artifact upload and download paths that are relative get the engine's prefix
     · setup-python's pip cache reads the engine's pyproject.toml
     · the workflow name says it is the engine's gate

   Nothing else changes: triggers, jobs, steps and commands are the engine's own. A projection is
   never edited by hand; test/engine-workflows.js fails when one drifts from its source.

     node scripts/engine-workflows.js          write the projections
     node scripts/engine-workflows.js --check  exit 1 when any projection is missing, stale or orphaned */
"use strict";
const fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, "..");
const ENGINE = "related/ucos-consolidation";
const SOURCE_DIR = path.join(ROOT, ENGINE, ".github/workflows");
const TARGET_DIR = path.join(ROOT, ".github/workflows");
const PREFIX = "ucos-";

const indentOf = line => line.length - line.trimStart().length;
/* a path an action resolves from the workspace root: relative, not a variable, not absolute */
const relative = p => p && !p.startsWith("/") && !p.startsWith("$") && !p.startsWith("~");
const prefixed = p => (relative(p) ? `${ENGINE}/${p}` : p);

function project(source, file) {
  const lines = source.split("\n"), out = [];
  let artifactStep = false, artifactIndent = -1, blockIndent = -1, named = false, defaulted = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const t = line.trim(), ind = indentOf(line);

    /* the workflow's own name, once, at the top level */
    if (!named && /^name:\s*/.test(line)) {
      const value = line.replace(/^name:\s*/, "").replace(/^["']|["']$/g, "");
      line = `name: ${JSON.stringify("UCOS engine · " + value)}`;
      named = true;
    }
    /* run steps work in the engine's directory: declared once, before the jobs */
    if (!defaulted && /^jobs:\s*$/.test(line)) {
      out.push("defaults:", "  run:", `    working-directory: ${ENGINE}`, "");
      defaulted = true;
    }

    /* inside a multi-line `path: |` block of an artifact step: prefix each relative entry */
    if (blockIndent >= 0) {
      if (t === "" || ind >= blockIndent) {
        if (t !== "" && !t.startsWith("#")) line = " ".repeat(ind) + prefixed(t);
        out.push(line);
        continue;
      }
      blockIndent = -1;
    }
    /* a step's `uses:` decides whether its `path:` is an artifact path */
    if (/^-?\s*uses:|^- uses:/.test(t) || /^\s*-\s+uses:/.test(line)) {
      artifactStep = /actions\/(upload|download)-artifact@/.test(t);
      artifactIndent = ind;
    } else if (/^\s*-\s/.test(line) && ind <= artifactIndent) {
      artifactStep = false;
    }
    if (artifactStep && /^path:\s*/.test(t)) {
      const value = t.replace(/^path:\s*/, "");
      if (value === "|" || value === ">") blockIndent = ind + 2;
      else line = " ".repeat(ind) + "path: " + prefixed(value);
    }
    out.push(line);

    /* setup-python's pip cache keys on the engine's own dependency declaration */
    if (/^cache:\s*["']?pip["']?\s*$/.test(t)) {
      const next = (lines[i + 1] || "").trim();
      if (!next.startsWith("cache-dependency-path")) out.push(" ".repeat(ind) + `cache-dependency-path: ${ENGINE}/pyproject.toml`);
    }
  }
  if (!named || !defaulted) throw new Error(`${file}: no top-level name or jobs, cannot project`);
  rootForJobsWithoutCheckout(out);
  const header = [
    `# GENERATED — do not edit. Projected from ${ENGINE}/.github/workflows/${file}`,
    "# by scripts/engine-workflows.js; the engine's file is the source (WP-G step 1).",
    ""
  ];
  return header.concat(out).join("\n");
}

/* A job that checks nothing out (a summary that only echoes, for example) has no engine directory
   to work in: on the runner the workspace is empty, so the projected default directory does not
   exist and the shell cannot start ("No such file or directory"). In the engine's own repository
   that job ran from the root, so it keeps the root here: a job-level default of ".". */
function rootForJobsWithoutCheckout(out) {
  const start = out.findIndex(l => /^jobs:\s*$/.test(l));
  if (start < 0) return;
  const jobs = [];
  for (let i = start + 1; i < out.length; i++) {
    if (/^\S/.test(out[i]) && out[i].trim() !== "") break;
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(out[i])) jobs.push(i);
  }
  for (let j = jobs.length - 1; j >= 0; j--) {
    const from = jobs[j], to = j + 1 < jobs.length ? jobs[j + 1] : out.length;
    const body = out.slice(from + 1, to);
    const checksOut = body.some(l => /uses:\s*actions\/checkout@/.test(l));
    const hasDefaults = body.some(l => /^ {4}defaults:\s*$/.test(l));
    if (!checksOut && !hasDefaults) out.splice(from + 1, 0, "    defaults:", "      run:", "        working-directory: .");
  }
}

function sources() { return fs.readdirSync(SOURCE_DIR).filter(f => /\.ya?ml$/.test(f)).sort(); }
function expected() { return Object.fromEntries(sources().map(f => [PREFIX + f, project(fs.readFileSync(path.join(SOURCE_DIR, f), "utf8"), f)])); }
function existing() { return fs.readdirSync(TARGET_DIR).filter(f => f.startsWith(PREFIX) && /\.ya?ml$/.test(f)).sort(); }

/* missing, stale and orphaned projections, each by file name */
function drift() {
  const want = expected(), have = existing();
  const missing = Object.keys(want).filter(f => !have.includes(f));
  const stale = Object.keys(want).filter(f => have.includes(f) && fs.readFileSync(path.join(TARGET_DIR, f), "utf8") !== want[f]);
  const orphaned = have.filter(f => !(f in want));
  return { missing, stale, orphaned, count: Object.keys(want).length };
}

function write() {
  const want = expected();
  for (const f of existing()) if (!(f in want)) fs.rmSync(path.join(TARGET_DIR, f));
  for (const [f, text] of Object.entries(want)) fs.writeFileSync(path.join(TARGET_DIR, f), text);
  return Object.keys(want).length;
}

module.exports = { project, drift, write, ENGINE, PREFIX };

if (require.main === module) {
  if (process.argv.includes("--check")) {
    const d = drift(), bad = d.missing.length + d.stale.length + d.orphaned.length;
    if (bad) { console.error("engine workflow projections drifted:", JSON.stringify(d)); process.exit(1); }
    console.log(`✓ ${d.count} engine workflows projected to the root, none drifted`);
  } else console.log(`${write()} engine workflows projected to .github/workflows/${PREFIX}*.yml`);
}
