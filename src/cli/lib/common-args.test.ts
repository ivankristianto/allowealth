import { describe, expect, it } from 'bun:test';
import accountCategoriesCommand from '../commands/account-categories';
import accountsCommand from '../commands/accounts';
import budgetsCommand from '../commands/budgets';
import categoriesCommand from '../commands/categories';
import transactionsCommand from '../commands/transactions';
import { commonArgs } from './common-args';
import { targetArg } from './target';

describe('commonArgs', () => {
  it('reuses targetArg', () => {
    expect(commonArgs.target).toBe(targetArg);
  });

  it('defines json flag', () => {
    expect(commonArgs.json).toEqual({
      type: 'boolean',
      description: 'Output as JSON',
    });
  });

  it('defines yes flag with y alias', () => {
    expect(commonArgs.yes).toEqual({
      type: 'boolean',
      alias: 'y',
      description: 'Skip confirmation prompts',
    });
  });

  it('defines required workspace-id with w alias', () => {
    expect(commonArgs['workspace-id']).toEqual({
      type: 'string',
      alias: 'w',
      description: 'Workspace ID',
      required: true,
    });
  });
});

type CommandWithLeaves = { subCommands: Record<string, { args: Record<string, unknown> }> };

const RESOURCE_COMMANDS = {
  accounts: accountsCommand,
  'account-categories': accountCategoriesCommand,
  budgets: budgetsCommand,
  categories: categoriesCommand,
  transactions: transactionsCommand,
};

describe('resource commands', () => {
  for (const [name, command] of Object.entries(RESOURCE_COMMANDS)) {
    it(`${name} gives every leaf command the shared target, json and yes args`, () => {
      const leaves = Object.values((command as unknown as CommandWithLeaves).subCommands);

      expect(leaves.length).toBeGreaterThan(0);
      for (const leaf of leaves) {
        expect(leaf.args.target).toBe(targetArg);
        expect(leaf.args.json).toBeDefined();
        expect(leaf.args.yes).toBeDefined();
      }
    });
  }
});
