/**
 * User Service
 *
 * Provides high-level user profile operations.
 * Password changes go through Better Auth in /api/user/password.
 *
 * Note: User settings (currency, display preferences) are now handled by
 * UserMetaService via the user_meta table.
 *
 * Error codes:
 * - USER_NOT_FOUND: User doesn't exist
 * - VALIDATION_ERROR: Input validation failed
 */

import { type Database, type IDatabase, getActiveSchema } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import { eq } from 'drizzle-orm';
import { maxLength, minLength, object, parse, pipe, regex, string, type InferInput } from 'valibot';
import { UserServiceError, ServiceErrorCode } from './service-errors';
import { softDeleteUserAndRevokeMcpTokens } from './mcp-token-revocation.service';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_REQUIREMENTS,
  PASSWORD_ERROR_MESSAGES,
} from '@/lib/validation';

const updateProfileSchema = object({
  name: pipe(
    string(),
    minLength(1, 'Name is required'),
    maxLength(255, 'Name must be less than 255 characters')
  ),
});

export const updatePasswordSchema = object({
  oldPassword: pipe(string(), minLength(1, 'Old password is required')),
  newPassword: pipe(
    string(),
    minLength(PASSWORD_MIN_LENGTH, PASSWORD_ERROR_MESSAGES.minLength),
    regex(PASSWORD_REQUIREMENTS.hasLetter, PASSWORD_ERROR_MESSAGES.hasLetter),
    regex(PASSWORD_REQUIREMENTS.hasNumberOrSpecial, PASSWORD_ERROR_MESSAGES.hasNumberOrSpecial)
  ),
});

export type UpdatePasswordInput = InferInput<typeof updatePasswordSchema>;

export class UserService {
  private get schema() {
    return getActiveSchema();
  }

  /**
   * Create a new UserService with database injection
   * @param db - Database instance (injected for testability)
   */
  constructor(private db: IDatabase) {}

  /**
   * Get user by ID
   *
   * @param userId - User ID to look up
   * @returns Promise resolving to user or null if not found
   */
  async getById(userId: string) {
    const user = await this.db.query.users.findFirst({
      where: eq(this.schema.users.id, userId),
    });

    return user ?? null;
  }

  /**
   * Update user profile (name only)
   *
   * @param userId - User ID to update
   * @param input - Profile update data
   * @returns Promise resolving to updated user
   * @throws {UserServiceError} If user not found or validation fails
   */
  async updateProfile(userId: string, input: { name: string }) {
    const validated = parse(updateProfileSchema, input);

    const name = validated.name.trim();

    const user = await this.db.query.users.findFirst({
      where: eq(this.schema.users.id, userId),
    });

    if (!user) {
      throw new UserServiceError(ServiceErrorCode.USER_NOT_FOUND, 'User not found', 404);
    }

    await this.db
      .update(this.schema.users)
      .set({
        name,
        updated_at: new Date(),
      })
      .where(eq(this.schema.users.id, userId));

    if (name !== user.name) {
      await this.invalidateWorkspacesShowingUser(userId, user.workspace_id);
    }

    const updatedUser = await this.db.query.users.findFirst({
      where: eq(this.schema.users.id, userId),
    });

    return updatedUser!;
  }

  private async invalidateWorkspacesShowingUser(
    userId: string,
    currentWorkspaceId: string | null
  ): Promise<void> {
    const { transactions } = this.schema;
    const authoredIn = await (this.db as Database)
      .selectDistinct({ workspaceId: transactions.workspace_id })
      .from(transactions)
      .where(eq(transactions.created_by_user_id, userId));

    const workspaceIds = authoredIn.map(({ workspaceId }) => workspaceId);
    if (currentWorkspaceId) workspaceIds.push(currentWorkspaceId);

    await invalidateTags(workspaceIds.map(CacheTags.workspace));
  }

  /**
   * Soft delete a user by setting deleted_at timestamp
   *
   * @param userId - User ID to soft delete
   * @throws {UserServiceError} If user not found
   */
  async softDelete(userId: string): Promise<void> {
    const user = await this.db.query.users.findFirst({
      where: eq(this.schema.users.id, userId),
    });

    if (!user) {
      throw new UserServiceError(ServiceErrorCode.USER_NOT_FOUND, 'User not found', 404);
    }

    if (user.deleted_at !== null) {
      return;
    }

    await softDeleteUserAndRevokeMcpTokens(this.db, userId);
  }
}
