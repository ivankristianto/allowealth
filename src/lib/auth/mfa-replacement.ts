import { getCurrentAdapter, type DBAdapter } from 'better-auth';
import {
  APIError,
  createAuthEndpoint,
  NO_STORE_HEADERS,
  sensitiveSessionMiddleware,
} from 'better-auth/api';
import {
  generateRandomString,
  symmetricDecodeJWT,
  symmetricEncodeJWT,
  symmetricEncrypt,
} from 'better-auth/crypto';
import type { twoFactor } from 'better-auth/plugins';
import { createOTP } from '@better-auth/utils/otp';
import * as v from 'valibot';

const REPLACEMENT_WINDOW_SECONDS = 10 * 60;
const REPLACEMENT_TOKEN_SALT = 'mfa-authenticator-replacement';

interface Replacement {
  sessionId: string;
  authenticatorId: string;
  previousSecret: string;
  secret: string;
}

function expiredReplacement() {
  return new APIError('BAD_REQUEST', {
    code: 'MFA_REPLACEMENT_EXPIRED',
    message: 'Start authenticator replacement again.',
  });
}

export type TotpVerifier = ReturnType<typeof twoFactor>['endpoints']['verifyTOTP'];

export function createMfaReplacementEndpoints(verifyTotp: TotpVerifier) {
  return {
    startMfaReplacement: createAuthEndpoint(
      '/two-factor/start-replacement',
      {
        method: 'POST',
        use: [sensitiveSessionMiddleware],
        body: v.object({ password: v.pipe(v.string(), v.minLength(1)) }),
      },
      async (ctx) => {
        const { session, user } = ctx.context.session;
        if (
          Date.now() - new Date(session.createdAt).getTime() >=
          REPLACEMENT_WINDOW_SECONDS * 1000
        ) {
          throw new APIError('FORBIDDEN', {
            code: 'MFA_FRESH_SIGN_IN_REQUIRED',
            message: 'Sign out and sign in again before replacing your authenticator.',
          });
        }
        await ctx.context.password.checkPassword(user.id, ctx);
        const adapter = await getCurrentAdapter(ctx.context.adapter);
        const authenticator = await adapter.findOne<{ id: string; secret: string }>({
          model: 'twoFactor',
          where: [
            { field: 'userId', value: user.id },
            { field: 'verified', value: true },
          ],
          select: ['id', 'secret'],
        });
        if (!authenticator) throw expiredReplacement();

        const secret = generateRandomString(32);
        const replacement: Replacement = {
          sessionId: session.id,
          authenticatorId: authenticator.id,
          previousSecret: authenticator.secret,
          secret,
        };
        const setupToken = await symmetricEncodeJWT(
          replacement,
          ctx.context.secretConfig,
          REPLACEMENT_TOKEN_SALT,
          REPLACEMENT_WINDOW_SECONDS
        );
        ctx.setHeader('cache-control', NO_STORE_HEADERS['Cache-Control']);
        return ctx.json({ setupToken, totpURI: createOTP(secret).url('Allowealth', user.email) });
      }
    ),
    finishMfaReplacement: createAuthEndpoint(
      '/two-factor/finish-replacement',
      {
        method: 'POST',
        use: [sensitiveSessionMiddleware],
        body: v.object({
          setupToken: v.pipe(v.string(), v.maxLength(4096)),
          code: v.pipe(v.string(), v.regex(/^\d{6}$/)),
        }),
      },
      async (ctx) => {
        const { session, user } = ctx.context.session;
        const replacement = await symmetricDecodeJWT<Replacement>(
          ctx.body.setupToken,
          ctx.context.secretConfig,
          REPLACEMENT_TOKEN_SALT
        );
        if (!replacement || replacement.sessionId !== session.id) throw expiredReplacement();
        const adapter = await getCurrentAdapter(ctx.context.adapter);
        const encryptedSecret = await symmetricEncrypt({
          key: ctx.context.secretConfig,
          data: replacement.secret,
        });
        const stagedFactor = {
          id: replacement.authenticatorId,
          secret: encryptedSecret,
          verified: true,
        };
        // The native verifier reads a staged factor in this call only. The live factor stays
        // available until verification and the conditional update both succeed.
        const findOne: DBAdapter['findOne'] = async <T>(
          query: Parameters<DBAdapter['findOne']>[0]
        ) => {
          if (
            query.model !== 'twoFactor' ||
            !query.where.some(({ field, value }) => field === 'userId' && value === user.id)
          )
            throw expiredReplacement();
          return stagedFactor as T;
        };
        await verifyTotp({
          body: { code: ctx.body.code },
          headers: ctx.headers,
          context: { ...ctx.context, adapter: { ...adapter, findOne } },
        });
        const updated = await adapter.update({
          model: 'twoFactor',
          where: [
            { field: 'id', value: replacement.authenticatorId },
            { field: 'userId', value: user.id },
            { field: 'secret', value: replacement.previousSecret },
            { field: 'verified', value: true },
          ],
          update: {
            secret: encryptedSecret,
            failedVerificationCount: 0,
            lockedUntil: null,
          },
        });
        if (!updated) throw expiredReplacement();
        return ctx.json({ status: true });
      }
    ),
  };
}
