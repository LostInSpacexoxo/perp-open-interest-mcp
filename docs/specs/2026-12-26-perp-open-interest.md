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
