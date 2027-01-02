import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..');
const { parse } = createRequire(import.meta.resolve('astro'))(
  '@astrojs/compiler-rs'
) as typeof import('@astrojs/compiler-rs');

interface Element {
  tag: string;
  attributes: Map<string, string | null>;
  children: Element[];
}

const RULES = ['required', 'minlength', 'maxlength', 'pattern', 'min', 'max', 'step'];
const CHECKED_TYPES = ['email', 'url', 'number', 'date', 'month', 'time'];

function elementsIn(node: unknown, source: string): Element[] {
  if (Array.isArray(node)) return node.flatMap((child) => elementsIn(child, source));
  if (!node || typeof node !== 'object') return [];
  const { type, openingElement, children, ...rest } = node as Record<string, any>;
  if (type !== 'JSXElement') {
    return [...elementsIn(Object.values(rest), source), ...elementsIn(children, source)];
  }
  const text = (part: { start: number; end: number }) => source.slice(part.start, part.end);
  const attributes = new Map<string, string | null>(
    openingElement.attributes
      .filter((attribute: any) => attribute.name)
      .map(({ name, value }: any) => [text(name), value ? text(value) : null])
  );
  return [
    {
      tag: text(openingElement.name),
      attributes,
      children: elementsIn(children, source),
    },
  ];
}

const flatten = (elements: Element[]): Element[] =>
  elements.flatMap((element) => [element, ...flatten(element.children)]);

function elementsOf(source: string): Element[] {
  const { ast } = parse(source, {}) as unknown as { ast: { body: unknown } };
  return elementsIn(ast.body, source);
}

const formsIn = (source: string) => flatten(elementsOf(source)).filter(({ tag }) => tag === 'form');

const literal = (value: string | null | undefined) => value?.replace(/^['"{]+|['"}]+$/g, '');

const isOn = ({ attributes }: Element, name: string) =>
  attributes.has(name) && literal(attributes.get(name)) !== 'false';

function hasRule(element: Element): boolean {
  const { tag, attributes } = element;
  if (tag === 'form' || (attributes.has('disabled') && attributes.get('disabled') === null)) {
    return false;
  }
  return (
    RULES.some((rule) => isOn(element, rule)) ||
    CHECKED_TYPES.includes(literal(attributes.get('type')) ?? '')
  );
}

const isFixed = (value: string | null | undefined) => !value?.startsWith('{');

function hasFixedRule(element: Element): boolean {
  const fixed = [...element.attributes].filter(([, value]) => isFixed(value));
  return hasRule({ ...element, attributes: new Map(fixed) });
}

function componentHasRule(tag: string, source: string, file: string): boolean {
  const path = source.match(new RegExp(`import ${tag} from '([^']+\\.astro)'`))?.[1];
  if (!path) return false;
  const target = path.startsWith('.')
    ? join(ROOT, dirname(file), path)
    : join(ROOT, path.replace(/^@components\//, 'src/components/').replace(/^@\//, 'src/'));
  if (!existsSync(target)) return false;
  const inner = readFileSync(target, 'utf8');
  return elementsOutsideForms(elementsOf(inner)).some(
    (element) =>
      hasFixedRule(element) || componentHasRule(element.tag, inner, relative(ROOT, target))
  );
}

const elementsOutsideForms = (elements: Element[]): Element[] =>
  elements
    .filter(({ tag }) => tag !== 'form')
    .flatMap((element) => [element, ...elementsOutsideForms(element.children)]);

const ruledFields = (form: Element) => flatten(form.children).filter(hasRule);

const reliesOnTheBrowser = (form: Element, source: string, file: string) =>
  !isOn(form, 'novalidate') &&
  (ruledFields(form).length > 0 ||
    flatten(form.children).some(({ tag }) => componentHasRule(tag, source, file)));

const pages = Array.from(new Glob('src/**/*.astro').scanSync({ cwd: ROOT }))
  .sort()
  .map((file) => ({ file, source: readFileSync(join(ROOT, file), 'utf8') }));

describe('forms answer a refused press themselves', () => {
  test('recognises a form that leaves the refusal to the browser', () => {
    const found = (markup: string) =>
      formsIn(markup).filter((form) => reliesOnTheBrowser(form, markup, 'src/pages/a.astro'))
        .length;
    expect(found('<form><input name="a" required /></form>')).toBe(1);
    expect(found('<form>{list.map((x) => <AmountInput required />)}</form>')).toBe(1);
    expect(found('<form><input type="email" /></form>')).toBe(1);
    expect(found('<form novalidate={false}><input required /></form>')).toBe(1);
    expect(found('<form><input required disabled={x} /></form>')).toBe(1);
    const nested = "import DatePicker from '@/components/atoms/DatePicker.astro';";
    expect(found(`---\n${nested}\n---\n<form><DatePicker /></form>`)).toBe(1);
    expect(found('<form><input required disabled /></form>')).toBe(0);
    expect(found('<form novalidate><input name="a" required /></form>')).toBe(0);
    expect(found('<form><Select required={false} /></form>')).toBe(0);
  });

  test('every form with field rules turns the browser bubble off', () => {
    const offenders = pages
      .filter(({ file, source }) =>
        formsIn(source).some((form) => reliesOnTheBrowser(form, source, file))
      )
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  test('every ruled field that fieldRules checks has a place for its message', () => {
    const offenders = pages.flatMap(({ file, source }) =>
      formsIn(source).flatMap((form) => {
        const elements = flatten(form.children);
        const slots = new Set(
          elements
            .filter(({ tag }) => tag === 'FieldError')
            .map((slot) => literal(slot.attributes.get('name')))
        );
        if (!usesFieldRules(file, source)) return [];
        return elements
          .filter((element) => hasRule(element) || componentHasRule(element.tag, source, file))
          .map(({ attributes }) => literal(attributes.get('name') ?? attributes.get('id')))
          .filter((name) => name && !slots.has(name))
          .map((name) => `${file}: ${name}`);
      })
    );
    expect(offenders).toEqual([]);
  });
});

function usesFieldRules(file: string, source: string): boolean {
  const scripts = [...source.matchAll(/import '(@\/[^']+\.client)'/g)].map(([, path]) =>
    path.replace('@/', 'src/')
  );
  const own = file.replace('.astro', '.client');
  const loaded = [...readScript(own).matchAll(/import\('\.\/([^']+\.client)'\)/g)].map(([, name]) =>
    join(dirname(own), name!)
  );
  return [source, ...[...scripts, own, ...loaded].map(readScript)].some((text) =>
    text.includes('forms/field-rules.client')
  );
}

function readScript(path: string): string {
  const file = join(ROOT, `${path}.ts`);
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}
