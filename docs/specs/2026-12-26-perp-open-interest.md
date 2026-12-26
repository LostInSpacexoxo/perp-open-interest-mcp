# Perpetual analytics MCP v0.1.0

## Goal
Expose keyless perpetual market analytics and guarded delta hedges for ten Siebly SDKs through stdio and Streamable HTTP on Node 20+.

## Decisions
- Use the SDKs for public and signed calls. Report partial coverage explicitly and compare only compatible units. Keep failures isolated per market.
- Share strict MCP schemas and annotations across transports. Bind HTTP to loopback.
- Default to one dry-run limit order. Require explicit execution intent, --live, environment credentials, live market rules and hard caps. Fail closed on missing safeguards. Expose no cancellation.
- Keep secrets out of requests, results and diagnostics. Preserve SDK defaults for attribution.

## Acceptance criteria
All five tools work over both transports. Scans rank funding, mark/index divergence and OI concentration. Plans round to exchange increments. Signed loopback tests check SDK attribution across all ten venues. Publishable ESM, CLI and declarations work from the packed tarball. Document capabilities, limitations, installation and client configuration.

## Test plan
Run strict typecheck, lint, build, offline MCP client subprocess and SDK loopback tests, and package verification. Check the live test opt-in guard. Provide keyless MCP smoke checks for all venues but do not contact production during development.

## Implementation choices
Use base asset symbols and linear perpetuals. Approximate USDT and USDC at USD parity. Rank each metric separately and expose coverage. Cap each live plan at 100 USD equivalent and require an empty regular open order list in the relevant product account. Allow at most one submission attempt per process, including ambiguous outcomes. Live HTTP additionally requires a bearer credential. Exercise every signed order adapter through MCP using SDK fetch hooks redirected only in test processes.

## Release verification follow-up
- Preserve HTTP 403/451 and 429 classifications across all ten SDKs without exposing upstream error bodies. Unexpected errors must still fail public-data checks.
- Verify that the smoke runner exits 2 without explicit opt-in. Exercise its enabled path through a loopback-only rehearsal of all four read tools on all ten venues. Keep the default opted-in command keyless and reserved for an authorized host.
- Recheck the MIT license, client configurations, builder-fee notice, repository hygiene, full offline suite and installed tarball.
