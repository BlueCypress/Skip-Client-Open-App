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
 *   4. `npm run mj:migrate:convert:bake` to generate the PostgreSQL twin in `migrations-pg/`, with
 *      `DB_PLATFORM=postgresql` and `PG_*` pointing at a PostgreSQL database migrated up to the
 *      previous migration. The plain `mj:migrate:convert` leaves out the base view and CRUD
 *      functions and writes 0/1 into MJ core boolean columns, so its output fails on PostgreSQL
 *      for any migration that creates an entity or seeds MJ core tables.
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

    // Import generated TypeScript entity subclasses in GraphQL resolvers from @askskip/core-entities
    entityPackageName: '@askskip/core-entities',

    includeSchemas: ['skip_client'],

    newEntityDefaults: {
        NameRulesBySchema: [
            {
                SchemaName: 'skip_client',
                EntityNamePrefix: 'Skip Client: ',
                EntityNameSuffix: '',
            },
        ],
        // Every skip_client entity is administered only by Skip Administrator (CRUD)
        // and read by the Skip Service account (Read). No grants for UI, Developer, or Integration.
        PermissionDefaults: {
            AutoAddPermissionsForNewEntities: true,
            Permissions: [
                {
                    RoleName: 'Skip Administrator',
                    CanRead: true,
                    CanCreate: true,
                    CanUpdate: true,
                    CanDelete: true,
                },
                {
                    RoleName: 'Skip Service',
                    CanRead: true,
                    CanCreate: false,
                    CanUpdate: false,
                    CanDelete: false,
                },
            ],
        },
    },

    SQLOutput: {
        enabled: true,
        folderPath: './migrations/codegen',
        convertCoreSchemaToFlywayMigrationFile: true,
        schemaPlaceholders: [
            { schema: '__mj', placeholder: '${mjSchema}' },
            { schema: 'skip_client', placeholder: '${flyway:defaultSchema}' },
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
