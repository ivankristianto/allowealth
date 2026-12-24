import { PASSKEY_ERROR_CODES, type passkey } from '@better-auth/passkey';
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import * as v from 'valibot';
import { passkeyNameError } from '@/lib/passkey-name';

type PasskeyPlugin = ReturnType<typeof passkey>;

interface OwnedPasskey {
  id: string;
  name?: string | null;
}

export interface PasskeyRename {
  userId: string;
  passkeyId: string;
  oldName: string | null;
  newName: string;
}

const renameBodySchema = v.object({
  id: v.string(),
  name: v.pipe(v.string(), v.trim()),
});

export function withOwnerScopedRename(
  plugin: PasskeyPlugin,
  logRename: (rename: PasskeyRename) => Promise<void>
) {
  const updatePasskey = createAuthEndpoint(
    '/passkey/update-passkey',
    { method: 'POST', body: renameBodySchema, use: [sessionMiddleware] },
    async (ctx) => {
      const { id, name } = ctx.body;
      const nameError = passkeyNameError(name);
      if (nameError) {
        throw new APIError('BAD_REQUEST', { message: nameError, code: 'INVALID_PASSKEY_NAME' });
      }

      const userId = ctx.context.session.user.id;
      const { adapter } = ctx.context;
      const ownedByUser = {
        model: 'passkey',
        where: [
          { field: 'id', value: id },
          { field: 'userId', value: userId },
        ],
      };
      const current = await adapter.findOne<OwnedPasskey>(ownedByUser);
      const renamed =
        current && (await adapter.update<OwnedPasskey>({ ...ownedByUser, update: { name } }));
      if (!renamed) throw APIError.from('NOT_FOUND', PASSKEY_ERROR_CODES.PASSKEY_NOT_FOUND);

      const oldName = current.name ?? null;
      if (oldName !== name) await logRename({ userId, passkeyId: id, oldName, newName: name });
      return ctx.json({ passkey: { id, name } });
    }
  );

  return { ...plugin, endpoints: { ...plugin.endpoints, updatePasskey } };
}
