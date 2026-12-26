import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("live checks require an explicit opt-in before building or starting MCP", () => {
  for (const setting of [undefined, "0", "true"]) {
    const env = setting === undefined ? {} : { PERP_OI_MCP_LIVE_DATA: setting };
    const result = spawnSync(process.execPath, ["scripts/live.mjs"], {
      encoding: "utf8",
      env,
      timeout: 10000,
    });
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /PERP_OI_MCP_LIVE_DATA=1/);
  }
});
