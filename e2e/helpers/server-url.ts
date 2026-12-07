// Worktrees running E2E side by side set E2E_PORT, so each talks to its own server
// instead of reusing whichever checkout already holds the default port.
const DEFAULT_E2E_PORT = 4320;

function readE2ePort(value: string | undefined): number {
  if (value === undefined || value === '') return DEFAULT_E2E_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`E2E_PORT must be a port number, got "${value}"`);
  }
  return port;
}

export const E2E_PORT = readE2ePort(process.env.E2E_PORT);
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
