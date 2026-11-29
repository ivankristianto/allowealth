import {
  COLOR_RENAMES,
  COMPONENT_RENAMES,
  CUSTOM_PROPERTY_PREFIX_RENAMES,
  CUSTOM_PROPERTY_RENAMES,
  FILL_PREFIXES,
  FILL_RENAMES,
  LINE_PREFIXES,
  LINE_RENAMES,
} from './token-map';

export interface TokenChange {
  line: number;
  from: string;
  to: string;
}

export interface RewriteResult {
  text: string;
  changes: TokenChange[];
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const longestFirst = (values: readonly string[]) =>
  [...values]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|');

// A class token starts after whitespace, a quote, a variant colon, `!`, `.` (selector) or a bracket
const TOKEN_START = String.raw`(?<=^|[\s"'\x60(\[,:!.>=|])`;
const TOKEN_END = String.raw`(?![\w-])`;

const COLOR_NAMES = [
  ...Object.keys(COLOR_RENAMES),
  ...Object.keys(FILL_RENAMES),
  ...Object.keys(LINE_RENAMES),
];
const FILL_PREFIX_SET = new Set<string>(FILL_PREFIXES);

const COLOR_UTILITY = new RegExp(
  `${TOKEN_START}(${longestFirst([...FILL_PREFIXES, ...LINE_PREFIXES])})-(${longestFirst(COLOR_NAMES)})${TOKEN_END}`,
  'gm'
);

const COMPONENT_CLASS = new RegExp(
  `${TOKEN_START}(${longestFirst(Object.keys(COMPONENT_RENAMES))})${TOKEN_END}`,
  'gm'
);

// `.btn` as a selector, but not `this.btn` or `el?.btn`
export const BTN_SELECTOR = /(?<![\w$)\]?])\.btn(?![\w-])/gm;

// Bare `btn` inside a class string. JS identifiers named btn are left alone: they follow a
// declaration keyword or `(`, or are followed by an operator, a member access or `as`.
export const BTN_CLASS = new RegExp(
  String.raw`(?<=^|[\s"'\x60])(?<!\b(?:const|let|var|of|in|return|await|typeof|new|yield)\s+)btn` +
    String.raw`(?=[\s"'\x60]|$)(?!\s*(?:[=.,);?:&|+\-*/<>!\]}]|as\b|instanceof\b|of\b|in\b))`,
  'gm'
);

const CUSTOM_PROPERTY = new RegExp(
  `(${longestFirst(Object.keys(CUSTOM_PROPERTY_RENAMES))})${TOKEN_END}`,
  'gm'
);

const CUSTOM_PROPERTY_PREFIX = new RegExp(
  `(${longestFirst(Object.keys(CUSTOM_PROPERTY_PREFIX_RENAMES))})(?=[\\w])`,
  'gm'
);

function renameColor(prefix: string, color: string): string {
  if (color in COLOR_RENAMES) return COLOR_RENAMES[color];
  return FILL_PREFIX_SET.has(prefix) ? FILL_RENAMES[color] : LINE_RENAMES[color];
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/** Rename every legacy token in `source`. Idempotent: new names never match a legacy pattern. */
export function rewriteSource(source: string): RewriteResult {
  const changes: TokenChange[] = [];

  const pass = (
    text: string,
    pattern: RegExp,
    replace: (match: string, ...groups: string[]) => string
  ) =>
    text.replace(pattern, (match: string, ...rest: unknown[]) => {
      const offset = rest.find((value) => typeof value === 'number') as number;
      const groups = rest.filter((value) => typeof value === 'string') as string[];
      const next = replace(match, ...groups);
      if (next !== match) changes.push({ line: lineAt(text, offset), from: match, to: next });
      return next;
    });

  let text = source;
  text = pass(text, CUSTOM_PROPERTY, (match) => CUSTOM_PROPERTY_RENAMES[match]);
  text = pass(text, CUSTOM_PROPERTY_PREFIX, (match) => CUSTOM_PROPERTY_PREFIX_RENAMES[match]);
  text = pass(
    text,
    COLOR_UTILITY,
    (_match, prefix, color) => `${prefix}-${renameColor(prefix, color)}`
  );
  text = pass(text, COMPONENT_CLASS, (match) => COMPONENT_RENAMES[match]);
  text = pass(text, BTN_SELECTOR, () => '.button');
  text = pass(text, BTN_CLASS, () => 'button');

  return { text, changes };
}
