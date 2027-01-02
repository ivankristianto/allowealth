const MOST_CAUSES = 3;
const MOST_FRAMES = 15;
const FRAME =
  /^\s*at (?:(?:async |new )*([\w$.<>]{1,80}) )?\(?(?:file:\/\/)?((?:\/|[A-Za-z]:\\|node:|bun:|native)[^\s()]*?)(?::(\d{1,7}))?(?::\d{1,7})?\)?$/;
const APP_FOLDER = /(?:^|\/)((?:src|dist|apps|docker|node_modules)\/[\w./@[\]~+-]+)$/;

function safePath(path: string): string | null {
  if (path.startsWith('node:') || path.startsWith('bun:') || path === 'native') {
    return /^[\w:./-]{1,60}$/.test(path) ? path : null;
  }
  return APP_FOLDER.exec(path)?.[1] ?? null;
}

interface Frame {
  call: string;
  location: string;
}

export function stackFrames(error: Error): Frame[] {
  const stack = typeof error.stack === 'string' ? error.stack : '';
  const message = String(error.message);
  const header = /^(?:[\w$.]+(?:: )?)?/.exec(stack)![0];
  const afterHeader = stack.slice(header.length);
  if (!afterHeader.startsWith(message)) return [];
  const frames = afterHeader.slice(message.length);
  if (frames && !frames.startsWith('\n')) return [];
  return frames.split('\n').flatMap((line) => {
    const match = FRAME.exec(line);
    const path = match && safePath(match[2]);
    if (!match || !path) return [];
    return [{ call: match[1] ?? '<anonymous>', location: `${path}:${match[3] ?? 0}` }];
  });
}

function errorChain(error: unknown): Error[] {
  const chain: Error[] = [];
  for (
    let next = error;
    next instanceof Error && chain.length <= MOST_CAUSES;
    next = (next as Error).cause
  ) {
    chain.push(next);
  }
  return chain;
}

export function errorFields(error: unknown) {
  const chain = errorChain(error);
  if (chain.length === 0) return {};
  const root = chain.at(-1)!;
  const code = chain.map((item) => (item as { code?: unknown }).code).findLast(Boolean);
  const stack = stackFrames(chain[0])
    .slice(0, MOST_FRAMES)
    .map(({ call, location }) => `at ${call} (${location})`)
    .join('\n');
  return {
    errorType: chain[0].name,
    causeType: root === chain[0] ? undefined : root.name,
    errorCode: code,
    stack: stack || undefined,
  };
}

const LOGGING_CODE = /consola|\/logger[_.]|\/events_|lib\/events\//;

export function callerLocation(): string | undefined {
  const frames = stackFrames(new Error('caller'));
  const logging = frames.findLastIndex(({ location }) => LOGGING_CODE.test(location));
  return frames[logging + 1]?.location;
}
