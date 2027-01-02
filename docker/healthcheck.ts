#!/usr/bin/env bun
export {};

const port = process.env.PORT ?? '3000';

try {
  const response = await fetch(`http://localhost:${port}/api/ready`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(9_000),
  });
  if (response.status !== 200) throw new Error(`status ${response.status}`);
} catch (error) {
  console.error(`Not ready: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
