# Workspace access

Each household member has one workspace. A workspace admin has the same access to shared household data as a member, plus the administrative actions below. The platform role (`super_admin`) has a separate administrative surface.

| Operation                                                                                                | Member (`member`) | Workspace admin (`admin`)             | Platform admin (`super_admin`)                               |
| -------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------- | ------------------------------------------------------------ |
| Read and manage shared transactions, accounts, categories, budgets and recurring items                   | Own workspace     | Own workspace                         | Denied                                                       |
| Read reports and forecast, run household onboarding                                                      | Own workspace     | Own workspace                         | Denied                                                       |
| Read workspace settings, roster and pending invitations through the API                                  | Own workspace     | Own workspace                         | Denied                                                       |
| Update currency, week start, income, forecast and timezone preferences                                   | Own workspace     | Own workspace                         | Denied                                                       |
| Rename workspace                                                                                         | Denied            | Own workspace                         | Denied                                                       |
| Invite as member or workspace admin, cancel invitations and remove members                               | Denied            | Own workspace, excluding self-removal | Denied                                                       |
| Reopen accounts, transfer account ownership or use the accounts JSON API owner filter for another member | Denied            | Own workspace                         | Denied                                                       |
| Attribute a new transaction to another household member                                                  | Denied            | Own workspace                         | Denied                                                       |
| View platform administration, diagnostics and platform audit logs                                        | Denied            | Denied                                | Allowed                                                      |
| Manage workspace lifecycle and deactivate or reactivate household users in platform administration       | Denied            | Denied                                | Allowed, except deactivating the last active workspace admin |
| Change an existing household user's role between member and workspace admin                              | Denied            | Denied                                | Allowed, subject to the last-active-admin check              |

Shared records are workspace-scoped. For example, members can work on transactions created by other members in their household, and account ownership changes require the account and the new owner to belong to the acting admin's workspace. The accounts page can filter its shared view by household owner. Each service keeps its resource and business checks, such as currency restrictions once transactions exist.

Server routes authorize using the actor supplied in [Astro request locals](https://docs.astro.build/en/guides/middleware/#storing-data-in-contextlocals). Use `getWorkspaceUser` for workspace APIs and `isWorkspaceAdmin` for admin-only actions. Apply the admin check to the protected field or action before writing. Pass the actor's workspace ID to service queries and mutations. Request IDs select resources within that scope.

App password and MCP scopes further restrict operations available through those interfaces. A scope does not grant a household role or access to another workspace. Identity verification happens before these authorization decisions.
