# Run several local clients

Extend revision 289 Play with Add test client. Let a designer sign in as two disposable players and observe shared world behavior without compiling twice.

In `apps/desktop/playtest.ts`, one child currently owns one window and closing it kills the world. Keep a session containing one child, its loopback address and a collection of windows.

## Implementation

- Give each window an isolated temporary session partition, numbered title and the current sandbox restrictions. Reuse the compiled world. Limit the first version to four windows.
- Show connected windows and a Stop all action. Closing a single window leaves the others running. Closing the last one or replacing the world cleans up the session exactly once.
- Handle failed launches, child crashes and late close events without stopping a newer session. Keep login manual and avoid recording credentials.

## Acceptance checks

Open two clients, sign in separately and complete a trade. Close the first and verify the second stays connected. Exercise startup failure, the window limit, restart and editor exit. Check for leftover child processes.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
