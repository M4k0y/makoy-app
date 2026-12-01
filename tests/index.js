// Node 22 resolves `node --test tests/` to this directory entry point.
const { readdirSync } = require("node:fs");
const path = require("node:path");

if (path.resolve(process.argv[1] || "") === __dirname) {
  for (const file of readdirSync(__dirname).filter(name => /^test_.*\.cjs$/.test(name)).sort()) {
    require(path.join(__dirname, file));
  }
}
