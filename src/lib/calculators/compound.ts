import { project } from './growth';
import type { CompoundInput, CompoundResult } from './types';

export function compound(input: CompoundInput): CompoundResult {
  return project(input).result;
}
