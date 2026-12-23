const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const OWN_FILES = [
  "manifest.json",
  "content.js",
  "README.md",
  "package.json",
  "lib/helpers.js",
  "lib/routing-config.js",
  "lib/routing.js",
  "lib/templates.js",
];

describe("manifest.json", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const scripts = manifest.content_scripts.flatMap((c) => c.js);

  test("is Manifest V3", () => {
    assert.equal(manifest.manifest_version, 3);
  });

  test("every content-script file exists", () => {
    for (const script of scripts) assert.ok(fs.existsSync(path.join(root, script)), `missing file: ${script}`);
  });

  test("libraries are loaded before the code that uses them", () => {
    const idx = (f) => scripts.indexOf(f);
    assert.ok(idx("lib/helpers.js") < idx("lib/routing-config.js"));
    assert.ok(idx("lib/helpers.js") < idx("lib/routing.js"));
    assert.ok(idx("lib/helpers.js") < idx("lib/templates.js"));
    assert.ok(idx("content.js") === scripts.length - 1);
  });

  test("every domain configured in content.js is covered by the manifest (regression)", () => {
    // The sample once shipped a manifest and a script that pointed at different hosts.
    const code = read("content.js");
    const domains = ["helpdeskDomain", "ordersDomain", "ticketingBackendDomain"].map((key) => {
      const m = code.match(new RegExp(`${key}:\\s*"([^"]+)"`));
      assert.ok(m, `${key} not found in content.js`);
      return m[1];
    });
    for (const domain of domains) {
      assert.ok(manifest.host_permissions.some((p) => p.includes(domain)), `host_permissions misses ${domain}`);
      assert.ok(manifest.content_scripts[0].matches.some((p) => p.includes(domain)), `content_scripts.matches misses ${domain}`);
    }
  });

  test("only https hosts are requested", () => {
    for (const p of [...manifest.host_permissions, ...manifest.content_scripts[0].matches]) {
      assert.ok(p.startsWith("https://"), `not https: ${p}`);
    }
  });

  test("only targets placeholder hosts (plus Outlook on the web)", () => {
    for (const p of manifest.host_permissions) {
      assert.match(p, /\.example\.com\/|outlook\.office\.com\//, `unexpected host: ${p}`);
    }
  });
});

describe("no internal data in the repository", () => {
  test("contains no real e-mail addresses", () => {
    const found = [];
    for (const file of OWN_FILES) {
      for (const m of read(file).matchAll(/[\w.+-]+@([\w-]+\.)+[a-z]{2,}/gi)) found.push(`${file}: ${m[0]}`);
    }
    const real = found.filter((e) => !/@([\w-]+\.)*example\.(com|org|net)|@users\.noreply\.github\.com/i.test(e));
    assert.deepEqual(real, []);
  });

  test("contains no URLs other than placeholders and well-known public sites", () => {
    const allowed = /(\.example\.com|github\.com|img\.shields\.io|outlook\.office\.com|nodejs\.org)$/i;
    const offenders = [];
    for (const file of OWN_FILES) {
      for (const m of read(file).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
        if (!allowed.test(m[1])) offenders.push(`${file}: ${m[0]}`);
      }
    }
    assert.deepEqual(offenders, []);
  });

  test("contains none of the terms listed in FORBIDDEN_TERMS (optional, set locally)", (t) => {
    const terms = (process.env.FORBIDDEN_TERMS || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (terms.length === 0) return t.skip("set FORBIDDEN_TERMS=term1,term2 to enable");
    const hits = [];
    for (const file of OWN_FILES) {
      const text = read(file).toLowerCase();
      for (const term of terms) if (text.includes(term.toLowerCase())) hits.push(`${file}: ${term}`);
    }
    assert.deepEqual(hits, []);
  });
});
