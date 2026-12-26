import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "perp-verify-"));
const run = (cmd, args, cwd = root) =>
  execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
try {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const [pack] = JSON.parse(
    run("npm", ["pack", "--json", "--pack-destination", root], process.cwd()),
  );
  const archive = join(root, pack.filename);
  const files = run("tar", ["-tzf", archive]).trim().split("\n");
  for (const file of files) {
    assert.match(
      file,
      /^package\/(LICENSE|README\.md|package\.json|server\.json|dist\/[\w-]+\.(js|d\.ts))$/,
    );
    const data = run("tar", ["-xOzf", archive, file]);
    const unsafe =
      /-----BEGIN [\w ]*PRIVATE KEY-----|(?:npm_|gh[pousr]_)[a-zA-Z0-9]{25,}|AKIA[A-Z0-9]{16}|(?:api[_-]?(?:secret|key|passphrase)|privateKey|password|token)\s*[:=]\s*["'][^"']{8,}["']|\/(?:workspace|home|Users|tmp)\//i;
    assert.ok(
      !unsafe.test(data) && !data.includes(process.cwd()),
      "Check packed file " + file,
    );
  }
  const manifest = JSON.parse(
    run("tar", ["-xOzf", archive, "package/server.json"]),
  );
  assert.equal(manifest.name, pkg.mcpName);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.packages[0].identifier, pkg.name);
  assert.equal(manifest.packages[0].version, pkg.version);
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  run("npm", [
    "install",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
    archive,
    "@types/node@20",
    "typescript@5",
  ]);
  const bin = (name) => join(root, "node_modules", ".bin", name);
  assert.equal(run(bin(pkg.name), ["--version"]).trim(), pkg.version);
  assert.match(run(bin(pkg.name), ["--help"]), /--transport/);
  const consumer =
    'import { createServer, exchanges } from "perp-open-interest-mcp";\n' +
    "const instance = createServer(); if (exchanges.length !== 10) throw Error(); await instance.close();\n";
  run(process.execPath, ["--input-type=module", "-e", consumer]);
  writeFileSync(
    join(root, "consumer.ts"),
    consumer +
      'import type { Venue } from "perp-open-interest-mcp"; const venue: Venue = exchanges[0];',
  );
  run(bin("tsc"), [
    "--strict",
    "--module",
    "NodeNext",
    "--target",
    "ES2022",
    "--noEmit",
    "consumer.ts",
  ]);
  console.log(
    pack.filename,
    files.length,
    "files. Archive, CLI, ESM and TypeScript checks passed.",
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
