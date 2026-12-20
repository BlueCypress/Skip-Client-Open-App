import { BaseEntity, EntitySaveOptions, EntityDeleteOptions, CompositeKey, ValidationResult, ValidationErrorInfo, ValidationErrorType, Metadata, ProviderType, DatabaseProviderBase } from "@memberjunction/core";
import { RegisterClass } from "@memberjunction/global";
import { z } from "zod";

export const loadModule = () => {
  // no-op, only used to ensure this file is a valid module and to allow easy loading
}

     
 
/**
 * zod schema definition for the entity Skip Client: Entity Catalog Rules
 */
export const skipclientEntityCatalogRuleSchema = z.object({
    ID: z.string().describe(`
        * * Field Name: ID
        * * Display Name: ID
        * * SQL Data Type: uniqueidentifier
        * * Default Value: newsequentialid()`),
    EntityID: z.string().describe(`
        * * Field Name: EntityID
        * * Display Name: Entity ID
        * * SQL Data Type: uniqueidentifier
        * * Related Entity/Foreign Key: MJ: Entities (vwEntities.ID)`),
    IsIncluded: z.boolean().describe(`
        * * Field Name: IsIncluded
        * * Display Name: Is Included
        * * SQL Data Type: bit`),
    Notes: z.string().nullable().describe(`
        * * Field Name: Notes
        * * Display Name: Notes
        * * SQL Data Type: nvarchar(500)`),
    __mj_CreatedAt: z.date().describe(`
        * * Field Name: __mj_CreatedAt
        * * Display Name: Created At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
    __mj_UpdatedAt: z.date().describe(`
        * * Field Name: __mj_UpdatedAt
        * * Display Name: Updated At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
    Entity: z.string().describe(`
        * * Field Name: Entity
        * * Display Name: Entity
        * * SQL Data Type: nvarchar(255)`),
});

export type skipclientEntityCatalogRuleEntityType = z.infer<typeof skipclientEntityCatalogRuleSchema>;

/**
 * zod schema definition for the entity Skip Client: Entity Field Catalog Rules
 */
export const skipclientEntityFieldCatalogRuleSchema = z.object({
    ID: z.string().describe(`
        * * Field Name: ID
        * * Display Name: ID
        * * SQL Data Type: uniqueidentifier
        * * Default Value: newsequentialid()`),
    EntityFieldID: z.string().describe(`
        * * Field Name: EntityFieldID
        * * Display Name: Entity Field ID
        * * SQL Data Type: uniqueidentifier
        * * Related Entity/Foreign Key: MJ: Entity Fields (vwEntityFields.ID)`),
    IsIncluded: z.boolean().describe(`
        * * Field Name: IsIncluded
        * * Display Name: Is Included
        * * SQL Data Type: bit`),
    Notes: z.string().nullable().describe(`
        * * Field Name: Notes
        * * Display Name: Notes
        * * SQL Data Type: nvarchar(500)`),
    __mj_CreatedAt: z.date().describe(`
        * * Field Name: __mj_CreatedAt
        * * Display Name: Created At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
    __mj_UpdatedAt: z.date().describe(`
        * * Field Name: __mj_UpdatedAt
        * * Display Name: Updated At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
    EntityField: z.string().describe(`
        * * Field Name: EntityField
        * * Display Name: Entity Field
        * * SQL Data Type: nvarchar(255)`),
});

export type skipclientEntityFieldCatalogRuleEntityType = z.infer<typeof skipclientEntityFieldCatalogRuleSchema>;

/**
 * zod schema definition for the entity Skip Client: Exposed Query Categories
 */
export const skipclientExposedQueryCategorySchema = z.object({
    ID: z.string().describe(`
        * * Field Name: ID
        * * Display Name: ID
        * * SQL Data Type: uniqueidentifier
        * * Default Value: newsequentialid()`),
    QueryCategoryID: z.string().describe(`
        * * Field Name: QueryCategoryID
        * * Display Name: Query Category ID
        * * SQL Data Type: uniqueidentifier
        * * Related Entity/Foreign Key: MJ: Query Categories (vwQueryCategories.ID)`),
    IsExposed: z.boolean().describe(`
        * * Field Name: IsExposed
        * * Display Name: Is Exposed
        * * SQL Data Type: bit
        * * Default Value: 1`),
    Notes: z.string().nullable().describe(`
        * * Field Name: Notes
        * * Display Name: Notes
        * * SQL Data Type: nvarchar(500)`),
    __mj_CreatedAt: z.date().describe(`
        * * Field Name: __mj_CreatedAt
        * * Display Name: Created At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
    __mj_UpdatedAt: z.date().describe(`
        * * Field Name: __mj_UpdatedAt
        * * Display Name: Updated At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
    QueryCategory: z.string().describe(`
        * * Field Name: QueryCategory
        * * Display Name: Query Category
        * * SQL Data Type: nvarchar(50)`),
});

export type skipclientExposedQueryCategoryEntityType = z.infer<typeof skipclientExposedQueryCategorySchema>;

/**
 * zod schema definition for the entity Skip Client: Schema Catalog Rules
 */
export const skipclientSchemaCatalogRuleSchema = z.object({
    ID: z.string().describe(`
        * * Field Name: ID
        * * Display Name: ID
        * * SQL Data Type: uniqueidentifier
        * * Default Value: newsequentialid()`),
    SchemaName: z.string().describe(`
        * * Field Name: SchemaName
        * * Display Name: Schema Name
        * * SQL Data Type: nvarchar(128)`),
    IsIncluded: z.boolean().describe(`
        * * Field Name: IsIncluded
        * * Display Name: Is Included
        * * SQL Data Type: bit`),
    Notes: z.string().nullable().describe(`
        * * Field Name: Notes
        * * Display Name: Notes
        * * SQL Data Type: nvarchar(500)`),
    __mj_CreatedAt: z.date().describe(`
        * * Field Name: __mj_CreatedAt
        * * Display Name: Created At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
    __mj_UpdatedAt: z.date().describe(`
        * * Field Name: __mj_UpdatedAt
        * * Display Name: Updated At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
});

export type skipclientSchemaCatalogRuleEntityType = z.infer<typeof skipclientSchemaCatalogRuleSchema>;

/**
 * zod schema definition for the entity Skip Client: Settings
 */
export const skipclientSettingSchema = z.object({
    ID: z.string().describe(`
        * * Field Name: ID
        * * Display Name: ID
        * * SQL Data Type: uniqueidentifier
        * * Default Value: newsequentialid()`),
    Key: z.string().describe(`
        * * Field Name: Key
        * * Display Name: Key
        * * SQL Data Type: nvarchar(100)`),
    Value: z.string().nullable().describe(`
        * * Field Name: Value
        * * Display Name: Value
        * * SQL Data Type: nvarchar(MAX)`),
    Description: z.string().nullable().describe(`
        * * Field Name: Description
        * * Display Name: Description
        * * SQL Data Type: nvarchar(500)`),
    __mj_CreatedAt: z.date().describe(`
        * * Field Name: __mj_CreatedAt
        * * Display Name: Created At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
    __mj_UpdatedAt: z.date().describe(`
        * * Field Name: __mj_UpdatedAt
        * * Display Name: Updated At
        * * SQL Data Type: datetimeoffset
        * * Default Value: getutcdate()`),
});

export type skipclientSettingEntityType = z.infer<typeof skipclientSettingSchema>;

 

/**
 * Skip Client: Entity Catalog Rules - strongly typed entity sub-class
 * * Schema: skip_client
 * * Base Table: EntityCatalogRule
 * * Base View: vwEntityCatalogRules
 * * Primary Key: ID
 * @extends {BaseEntity}
 * @class
 * @public
 */
@RegisterClass(BaseEntity, 'Skip Client: Entity Catalog Rules')
export class skipclientEntityCatalogRuleEntity extends BaseEntity<skipclientEntityCatalogRuleEntityType> {
    /**
    * Loads the Skip Client: Entity Catalog Rules record from the database
    * @param ID: string - primary key value to load the Skip Client: Entity Catalog Rules record.
    * @param EntityRelationshipsToLoad - (optional) the relationships to load
    * @returns {Promise<boolean>} - true if successful, false otherwise
    * @public
    * @async
    * @memberof skipclientEntityCatalogRuleEntity
    * @method
    * @override
    */
    public async Load(ID: string, EntityRelationshipsToLoad?: string[]) : Promise<boolean> {
        const compositeKey: CompositeKey = new CompositeKey();
        compositeKey.KeyValuePairs.push({ FieldName: 'ID', Value: ID });
        return await super.InnerLoad(compositeKey, EntityRelationshipsToLoad);
    }

    /**
    * * Field Name: ID
    * * Display Name: ID
    * * SQL Data Type: uniqueidentifier
    * * Default Value: newsequentialid()
    */
    get ID(): string {
        return this.Get('ID');
    }
    set ID(value: string) {
        this.Set('ID', value);
    }

    /**
    * * Field Name: EntityID
    * * Display Name: Entity ID
    * * SQL Data Type: uniqueidentifier
    * * Related Entity/Foreign Key: MJ: Entities (vwEntities.ID)
    */
    get EntityID(): string {
        return this.Get('EntityID');
    }
    set EntityID(value: string) {
        this.Set('EntityID', value);
    }

    /**
    * * Field Name: IsIncluded
    * * Display Name: Is Included
    * * SQL Data Type: bit
    */
    get IsIncluded(): boolean {
        return this.Get('IsIncluded');
    }
    set IsIncluded(value: boolean) {
        this.Set('IsIncluded', value);
    }

    /**
    * * Field Name: Notes
    * * Display Name: Notes
    * * SQL Data Type: nvarchar(500)
    */
    get Notes(): string | null {
        return this.Get('Notes');
    }
    set Notes(value: string | null) {
        this.Set('Notes', value);
    }

    /**
    * * Field Name: __mj_CreatedAt
    * * Display Name: Created At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_CreatedAt(): Date {
        return this.Get('__mj_CreatedAt');
    }

    /**
    * * Field Name: __mj_UpdatedAt
    * * Display Name: Updated At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_UpdatedAt(): Date {
        return this.Get('__mj_UpdatedAt');
    }

    /**
    * * Field Name: Entity
    * * Display Name: Entity
    * * SQL Data Type: nvarchar(255)
    */
    get Entity(): string {
        return this.Get('Entity');
    }
}

/**
 * Skip Client: Entity Field Catalog Rules - strongly typed entity sub-class
 * * Schema: skip_client
 * * Base Table: EntityFieldCatalogRule
 * * Base View: vwEntityFieldCatalogRules
 * * Primary Key: ID
 * @extends {BaseEntity}
 * @class
 * @public
 */
@RegisterClass(BaseEntity, 'Skip Client: Entity Field Catalog Rules')
export class skipclientEntityFieldCatalogRuleEntity extends BaseEntity<skipclientEntityFieldCatalogRuleEntityType> {
    /**
    * Loads the Skip Client: Entity Field Catalog Rules record from the database
    * @param ID: string - primary key value to load the Skip Client: Entity Field Catalog Rules record.
    * @param EntityRelationshipsToLoad - (optional) the relationships to load
    * @returns {Promise<boolean>} - true if successful, false otherwise
    * @public
    * @async
    * @memberof skipclientEntityFieldCatalogRuleEntity
    * @method
    * @override
    */
    public async Load(ID: string, EntityRelationshipsToLoad?: string[]) : Promise<boolean> {
        const compositeKey: CompositeKey = new CompositeKey();
        compositeKey.KeyValuePairs.push({ FieldName: 'ID', Value: ID });
        return await super.InnerLoad(compositeKey, EntityRelationshipsToLoad);
    }

    /**
    * * Field Name: ID
    * * Display Name: ID
    * * SQL Data Type: uniqueidentifier
    * * Default Value: newsequentialid()
    */
    get ID(): string {
        return this.Get('ID');
    }
    set ID(value: string) {
        this.Set('ID', value);
    }

    /**
    * * Field Name: EntityFieldID
    * * Display Name: Entity Field ID
    * * SQL Data Type: uniqueidentifier
    * * Related Entity/Foreign Key: MJ: Entity Fields (vwEntityFields.ID)
    */
    get EntityFieldID(): string {
        return this.Get('EntityFieldID');
    }
    set EntityFieldID(value: string) {
        this.Set('EntityFieldID', value);
    }

    /**
    * * Field Name: IsIncluded
    * * Display Name: Is Included
    * * SQL Data Type: bit
    */
    get IsIncluded(): boolean {
        return this.Get('IsIncluded');
    }
    set IsIncluded(value: boolean) {
        this.Set('IsIncluded', value);
    }

    /**
    * * Field Name: Notes
    * * Display Name: Notes
    * * SQL Data Type: nvarchar(500)
    */
    get Notes(): string | null {
        return this.Get('Notes');
    }
    set Notes(value: string | null) {
        this.Set('Notes', value);
    }

    /**
    * * Field Name: __mj_CreatedAt
    * * Display Name: Created At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_CreatedAt(): Date {
        return this.Get('__mj_CreatedAt');
    }

    /**
    * * Field Name: __mj_UpdatedAt
    * * Display Name: Updated At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_UpdatedAt(): Date {
        return this.Get('__mj_UpdatedAt');
    }

    /**
    * * Field Name: EntityField
    * * Display Name: Entity Field
    * * SQL Data Type: nvarchar(255)
    */
    get EntityField(): string {
        return this.Get('EntityField');
    }
}

/**
 * Skip Client: Exposed Query Categories - strongly typed entity sub-class
 * * Schema: skip_client
 * * Base Table: ExposedQueryCategory
 * * Base View: vwExposedQueryCategories
 * * Primary Key: ID
 * @extends {BaseEntity}
 * @class
 * @public
 */
@RegisterClass(BaseEntity, 'Skip Client: Exposed Query Categories')
export class skipclientExposedQueryCategoryEntity extends BaseEntity<skipclientExposedQueryCategoryEntityType> {
    /**
    * Loads the Skip Client: Exposed Query Categories record from the database
    * @param ID: string - primary key value to load the Skip Client: Exposed Query Categories record.
    * @param EntityRelationshipsToLoad - (optional) the relationships to load
    * @returns {Promise<boolean>} - true if successful, false otherwise
    * @public
    * @async
    * @memberof skipclientExposedQueryCategoryEntity
    * @method
    * @override
    */
    public async Load(ID: string, EntityRelationshipsToLoad?: string[]) : Promise<boolean> {
        const compositeKey: CompositeKey = new CompositeKey();
        compositeKey.KeyValuePairs.push({ FieldName: 'ID', Value: ID });
        return await super.InnerLoad(compositeKey, EntityRelationshipsToLoad);
    }

    /**
    * * Field Name: ID
    * * Display Name: ID
    * * SQL Data Type: uniqueidentifier
    * * Default Value: newsequentialid()
    */
    get ID(): string {
        return this.Get('ID');
    }
    set ID(value: string) {
        this.Set('ID', value);
    }

    /**
    * * Field Name: QueryCategoryID
    * * Display Name: Query Category ID
    * * SQL Data Type: uniqueidentifier
    * * Related Entity/Foreign Key: MJ: Query Categories (vwQueryCategories.ID)
    */
    get QueryCategoryID(): string {
        return this.Get('QueryCategoryID');
    }
    set QueryCategoryID(value: string) {
        this.Set('QueryCategoryID', value);
    }

    /**
    * * Field Name: IsExposed
    * * Display Name: Is Exposed
    * * SQL Data Type: bit
    * * Default Value: 1
    */
    get IsExposed(): boolean {
        return this.Get('IsExposed');
    }
    set IsExposed(value: boolean) {
        this.Set('IsExposed', value);
    }

    /**
    * * Field Name: Notes
    * * Display Name: Notes
    * * SQL Data Type: nvarchar(500)
    */
    get Notes(): string | null {
        return this.Get('Notes');
    }
    set Notes(value: string | null) {
        this.Set('Notes', value);
    }

    /**
    * * Field Name: __mj_CreatedAt
    * * Display Name: Created At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_CreatedAt(): Date {
        return this.Get('__mj_CreatedAt');
    }

    /**
    * * Field Name: __mj_UpdatedAt
    * * Display Name: Updated At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_UpdatedAt(): Date {
        return this.Get('__mj_UpdatedAt');
    }

    /**
    * * Field Name: QueryCategory
    * * Display Name: Query Category
    * * SQL Data Type: nvarchar(50)
    */
    get QueryCategory(): string {
        return this.Get('QueryCategory');
    }
}

/**
 * Skip Client: Schema Catalog Rules - strongly typed entity sub-class
 * * Schema: skip_client
 * * Base Table: SchemaCatalogRule
 * * Base View: vwSchemaCatalogRules
 * * Primary Key: ID
 * @extends {BaseEntity}
 * @class
 * @public
 */
@RegisterClass(BaseEntity, 'Skip Client: Schema Catalog Rules')
export class skipclientSchemaCatalogRuleEntity extends BaseEntity<skipclientSchemaCatalogRuleEntityType> {
    /**
    * Loads the Skip Client: Schema Catalog Rules record from the database
    * @param ID: string - primary key value to load the Skip Client: Schema Catalog Rules record.
    * @param EntityRelationshipsToLoad - (optional) the relationships to load
    * @returns {Promise<boolean>} - true if successful, false otherwise
    * @public
    * @async
    * @memberof skipclientSchemaCatalogRuleEntity
    * @method
    * @override
    */
    public async Load(ID: string, EntityRelationshipsToLoad?: string[]) : Promise<boolean> {
        const compositeKey: CompositeKey = new CompositeKey();
        compositeKey.KeyValuePairs.push({ FieldName: 'ID', Value: ID });
        return await super.InnerLoad(compositeKey, EntityRelationshipsToLoad);
    }

    /**
    * * Field Name: ID
    * * Display Name: ID
    * * SQL Data Type: uniqueidentifier
    * * Default Value: newsequentialid()
    */
    get ID(): string {
        return this.Get('ID');
    }
    set ID(value: string) {
        this.Set('ID', value);
    }

    /**
    * * Field Name: SchemaName
    * * Display Name: Schema Name
    * * SQL Data Type: nvarchar(128)
    */
    get SchemaName(): string {
        return this.Get('SchemaName');
    }
    set SchemaName(value: string) {
        this.Set('SchemaName', value);
    }

    /**
    * * Field Name: IsIncluded
    * * Display Name: Is Included
    * * SQL Data Type: bit
    */
    get IsIncluded(): boolean {
        return this.Get('IsIncluded');
    }
    set IsIncluded(value: boolean) {
        this.Set('IsIncluded', value);
    }

    /**
    * * Field Name: Notes
    * * Display Name: Notes
    * * SQL Data Type: nvarchar(500)
    */
    get Notes(): string | null {
        return this.Get('Notes');
    }
    set Notes(value: string | null) {
        this.Set('Notes', value);
    }

    /**
    * * Field Name: __mj_CreatedAt
    * * Display Name: Created At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_CreatedAt(): Date {
        return this.Get('__mj_CreatedAt');
    }

    /**
    * * Field Name: __mj_UpdatedAt
    * * Display Name: Updated At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_UpdatedAt(): Date {
        return this.Get('__mj_UpdatedAt');
    }
}

/**
 * Skip Client: Settings - strongly typed entity sub-class
 * * Schema: skip_client
 * * Base Table: Setting
 * * Base View: vwSettings
 * * Primary Key: ID
 * @extends {BaseEntity}
 * @class
 * @public
 */
@RegisterClass(BaseEntity, 'Skip Client: Settings')
export class skipclientSettingEntity extends BaseEntity<skipclientSettingEntityType> {
    /**
    * Loads the Skip Client: Settings record from the database
    * @param ID: string - primary key value to load the Skip Client: Settings record.
    * @param EntityRelationshipsToLoad - (optional) the relationships to load
    * @returns {Promise<boolean>} - true if successful, false otherwise
    * @public
    * @async
    * @memberof skipclientSettingEntity
    * @method
    * @override
    */
    public async Load(ID: string, EntityRelationshipsToLoad?: string[]) : Promise<boolean> {
        const compositeKey: CompositeKey = new CompositeKey();
        compositeKey.KeyValuePairs.push({ FieldName: 'ID', Value: ID });
        return await super.InnerLoad(compositeKey, EntityRelationshipsToLoad);
    }

    /**
    * * Field Name: ID
    * * Display Name: ID
    * * SQL Data Type: uniqueidentifier
    * * Default Value: newsequentialid()
    */
    get ID(): string {
        return this.Get('ID');
    }
    set ID(value: string) {
        this.Set('ID', value);
    }

    /**
    * * Field Name: Key
    * * Display Name: Key
    * * SQL Data Type: nvarchar(100)
    */
    get Key(): string {
        return this.Get('Key');
    }
    set Key(value: string) {
        this.Set('Key', value);
    }

    /**
    * * Field Name: Value
    * * Display Name: Value
    * * SQL Data Type: nvarchar(MAX)
    */
    get Value(): string | null {
        return this.Get('Value');
    }
    set Value(value: string | null) {
        this.Set('Value', value);
    }

    /**
    * * Field Name: Description
    * * Display Name: Description
    * * SQL Data Type: nvarchar(500)
    */
    get Description(): string | null {
        return this.Get('Description');
    }
    set Description(value: string | null) {
        this.Set('Description', value);
    }

    /**
    * * Field Name: __mj_CreatedAt
    * * Display Name: Created At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_CreatedAt(): Date {
        return this.Get('__mj_CreatedAt');
    }

    /**
    * * Field Name: __mj_UpdatedAt
    * * Display Name: Updated At
    * * SQL Data Type: datetimeoffset
    * * Default Value: getutcdate()
    */
    get __mj_UpdatedAt(): Date {
        return this.Get('__mj_UpdatedAt');
    }
}
