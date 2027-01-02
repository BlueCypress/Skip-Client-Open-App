/**
 * @askskip/core-entities
 *
 * MemberJunction Entity subclasses generated for the `skip_client` schema, and the Remote Operations the Skip Admin
 * pages call. Imported by `@askskip/server` and `@askskip/ng-client` to trigger the `@RegisterClass` side effects.
 */
export const SKIP_CLIENT_ENTITIES_PACKAGE = '@askskip/core-entities' as const;
export * from './generated/entity_subclasses.js';
// After the generated classes: the later registration for the same entity name is the one MJ creates.
export * from './custom/SkipClientSettingEntityExtended.js';
export * from './operations/GetEntityCatalogResolutionOperation.js';
export * from './operations/GetExposedQueryCategoryResolutionOperation.js';
export * from './operations/GetSkipLocalModelSummariesOperation.js';
export * from './operations/PromoteSkipQueryOperation.js';
export * from './operations/ExportSkipKnowledgeToCanonOperation.js';
export * from './operations/ManageSkipAIConfigurationOperation.js';
export * from './operations/ManageSkipCredentialsOperation.js';
export * from './operations/ManageSkipAPIKeysOperation.js';
export * from './operations/ManageSkipMembersOperation.js';
export * from './operations/ManageSkipKnowledgeNotesOperation.js';
export * from './skip-admin.js';
