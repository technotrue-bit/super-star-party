# @ssp/mg-runtime (S1 stub)

Minigame runtime core, transport-agnostic: `createMgRuntime({ post, games })` returns `{ receive, frame, localInput }`.
S3 wires it into `mg/index.html` (postMessage to the board) with the renderer, avatars and pads. S1 has no real game wired in;
`createStubGame(mode)` exercises the contract (ok, crash-setup, crash-sim, bad-result, never-finish, double-finish).

Tests: `npx vitest run packages/mg-runtime`. Typecheck: `npx tsc -p packages/mg-runtime`.
