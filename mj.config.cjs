/**
 * MemberJunction CodeGen & migration configuration for the Skip Client Open App.
 *
 * Scopes CodeGen strictly to the `skip_client` schema so generated Entity/EntityField
 * metadata, base views, CRUD stored procedures, EntityPermission grants, TypeScript
 * entity subclasses (`@askskip/core-entities`), and GraphQL resolvers (`@askskip/server`)
 * ship cleanly with the Open App.
 *
 * Run against a dev database after applying a new `skip_client` DDL migration:
 *   1. `mj migrate`
 *   2. `mj codegen`
 *   3. Append `migrations/codegen/CodeGen_Run_<ts>.sql` to the DDL migration
 *   4. `npm run mj:migrate:convert` to generate the PostgreSQL twin in `migrations-pg/`
 */
module.exports = {
    dbHost: process.env.DB_HOST || 'localhost',
    dbPort: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 1433,
    dbDatabase: process.env.DB_DATABASE || 'MJ_Dev',
    dbUsername: process.env.DB_USERNAME || 'MJ_Connect',
    dbPassword: process.env.DB_PASSWORD || '',
    codeGenLogin: process.env.CODEGEN_DB_USERNAME || 'MJ_CodeGen',
    codeGenPassword: process.env.CODEGEN_DB_PASSWORD || '',
    mjCoreSchema: process.env.MJ_CORE_SCHEMA || '__mj',

    includeSchemas: ['skip_client'],

    schemaPrefixRules: [
        {
            schema: 'skip_client',
            prefix: 'Skip Client: ',
        },
    ],

    // Every skip_client entity is administered only by Skip Administrator (CRUD)
    // and read by the Skip Service account (Read). No grants for UI, Developer, or Integration.
    PermissionDefaults: {
        Roles: [
            {
                RoleName: 'Skip Administrator',
                CanCreate: true,
                CanRead: true,
                CanUpdate: true,
                CanDelete: true,
            },
            {
                RoleName: 'Skip Service',
                CanCreate: false,
                CanRead: true,
                CanUpdate: false,
                CanDelete: false,
            },
        ],
    },

    output: [
        {
            type: 'EntitySubclasses',
            directory: './packages/core-entities/src/generated',
            appendToFile: false,
        },
        {
            type: 'GraphQLServer',
            directory: './packages/server/src/generated',
            appendToFile: false,
        },
        {
            type: 'SQL',
            directory: './migrations/codegen',
            schemaPlaceholder: '${flyway:defaultSchema}',
            mjSchemaPlaceholder: '${mjSchema}',
        },
    ],

    commands: [
        {
            workingDirectory: './packages/core-entities',
            command: 'npm',
            args: ['run', 'build'],
            when: 'after',
        },
        {
            workingDirectory: './packages/server',
            command: 'npm',
            args: ['run', 'build'],
            when: 'after',
        },
    ],
};
