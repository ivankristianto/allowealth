import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CATEGORY_COLOR_KEYS } from '@/lib/category-colors';
import { CATEGORY_ICON_KEYS } from '@/lib/utils/supportedCategoryIcons';

type RequestSchema = Record<string, { properties: Record<string, { enum?: string[] }> }>;

function requestEnum(file: string, schema: string, field: string): string[] | undefined {
  const doc = Bun.YAML.parse(readFileSync(`openapi/schemas/${file}`, 'utf8')) as RequestSchema;
  return doc[schema]?.properties[field]?.enum;
}

const REQUESTS = [
  ['CreateCategoryRequest.yml', 'CreateCategoryRequest'],
  ['UpdateCategoryRequest.yml', 'UpdateCategoryRequest'],
] as const;

describe('category request enums in OpenAPI', () => {
  for (const [file, schema] of REQUESTS) {
    test(`${schema} lists exactly the icons validation accepts`, () => {
      expect(requestEnum(file, schema, 'icon')).toEqual([...CATEGORY_ICON_KEYS]);
    });

    test(`${schema} lists exactly the colours validation accepts`, () => {
      expect(requestEnum(file, schema, 'color')).toEqual([...CATEGORY_COLOR_KEYS]);
    });
  }
});
