/********************************************************************************
* ALL ENTITIES - TypeGraphQL Type Class Definition - AUTO GENERATED FILE
* Generated Entities and Resolvers for Server
*
*   >>> DO NOT MODIFY THIS FILE!!!!!!!!!!!!
*   >>> YOUR CHANGES WILL BE OVERWRITTEN
*   >>> THE NEXT TIME THIS FILE IS GENERATED
*
**********************************************************************************/
import { Arg, Ctx, Int, Query, Resolver, Field, Float, ObjectType, FieldResolver, Root, InputType, Mutation,
            PubSub, PubSubEngine, ResolverBase, RunViewByIDInput, RunViewByNameInput, RunDynamicViewInput,
            AppContext, KeyValuePairInput, DeleteOptionsInput, GraphQLTimestamp as Timestamp,
            GetReadOnlyProvider, GetReadWriteProvider, RestoreContextInput } from '@memberjunction/server';
import { Metadata, EntityPermissionType, CompositeKey, UserInfo } from '@memberjunction/core'

import { MaxLength } from 'class-validator';
import * as mj_core_schema_server_object_types from '@memberjunction/server'


import { skipclientEntityCatalogRuleEntity, skipclientEntityFieldCatalogRuleEntity, skipclientSchemaCatalogRuleEntity } from '@askskip/core-entities';
    

//****************************************************************************
// ENTITY CLASS for Skip Client: Entity Catalog Rules
//****************************************************************************
@ObjectType()
export class skipclientEntityCatalogRule_ {
    @Field() 
    @MaxLength(36)
    ID: string;
        
    @Field() 
    @MaxLength(36)
    EntityID: string;
        
    @Field(() => Boolean) 
    IsIncluded: boolean;
        
    @Field({nullable: true}) 
    @MaxLength(500)
    Notes?: string;
        
    @Field() 
    _mj__CreatedAt: Date;
        
    @Field() 
    _mj__UpdatedAt: Date;
        
    @Field() 
    @MaxLength(255)
    Entity: string;
        
}

//****************************************************************************
// INPUT TYPE for Skip Client: Entity Catalog Rules
//****************************************************************************
@InputType()
export class CreateskipclientEntityCatalogRuleInput {
    @Field({ nullable: true })
    ID?: string;

    @Field({ nullable: true })
    EntityID?: string;

    @Field(() => Boolean, { nullable: true })
    IsIncluded?: boolean;

    @Field({ nullable: true })
    Notes: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    

//****************************************************************************
// INPUT TYPE for Skip Client: Entity Catalog Rules
//****************************************************************************
@InputType()
export class UpdateskipclientEntityCatalogRuleInput {
    @Field()
    ID: string;

    @Field({ nullable: true })
    EntityID?: string;

    @Field(() => Boolean, { nullable: true })
    IsIncluded?: boolean;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    
//****************************************************************************
// RESOLVER for Skip Client: Entity Catalog Rules
//****************************************************************************
@ObjectType()
export class RunskipclientEntityCatalogRuleViewResult {
    @Field(() => [skipclientEntityCatalogRule_])
    Results: skipclientEntityCatalogRule_[];

    @Field(() => String, {nullable: true})
    UserViewRunID?: string;

    @Field(() => Int, {nullable: true})
    RowCount: number;

    @Field(() => Int, {nullable: true})
    TotalRowCount: number;

    @Field(() => Int, {nullable: true})
    ExecutionTime: number;

    @Field({nullable: true})
    ErrorMessage?: string;

    @Field(() => Boolean, {nullable: false})
    Success: boolean;
}

@Resolver(skipclientEntityCatalogRule_)
export class skipclientEntityCatalogRuleResolver extends ResolverBase {
    @Query(() => RunskipclientEntityCatalogRuleViewResult)
    async RunskipclientEntityCatalogRuleViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientEntityCatalogRuleViewResult)
    async RunskipclientEntityCatalogRuleViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientEntityCatalogRuleViewResult)
    async RunskipclientEntityCatalogRuleDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Skip Client: Entity Catalog Rules';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }
    @Query(() => skipclientEntityCatalogRule_, { nullable: true })
    async skipclientEntityCatalogRule(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext, @PubSub() pubSub: PubSubEngine): Promise<skipclientEntityCatalogRule_ | null> {
        this.CheckUserReadPermissions('Skip Client: Entity Catalog Rules', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('skip_client', 'vwEntityCatalogRules')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Skip Client: Entity Catalog Rules', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Skip Client: Entity Catalog Rules', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result;
    }
    
    @Mutation(() => skipclientEntityCatalogRule_)
    async CreateskipclientEntityCatalogRule(
        @Arg('input', () => CreateskipclientEntityCatalogRuleInput) input: CreateskipclientEntityCatalogRuleInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Skip Client: Entity Catalog Rules', input, provider, userPayload, pubSub)
    }
        
    @Mutation(() => skipclientEntityCatalogRule_)
    async UpdateskipclientEntityCatalogRule(
        @Arg('input', () => UpdateskipclientEntityCatalogRuleInput) input: UpdateskipclientEntityCatalogRuleInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Skip Client: Entity Catalog Rules', input, provider, userPayload, pubSub);
    }
    
    @Mutation(() => skipclientEntityCatalogRule_)
    async DeleteskipclientEntityCatalogRule(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{FieldName: 'ID', Value: ID}]);
        return this.DeleteRecord('Skip Client: Entity Catalog Rules', key, options, provider, userPayload, pubSub);
    }
    
}

//****************************************************************************
// ENTITY CLASS for Skip Client: Entity Field Catalog Rules
//****************************************************************************
@ObjectType()
export class skipclientEntityFieldCatalogRule_ {
    @Field() 
    @MaxLength(36)
    ID: string;
        
    @Field() 
    @MaxLength(36)
    EntityFieldID: string;
        
    @Field(() => Boolean) 
    IsIncluded: boolean;
        
    @Field({nullable: true}) 
    @MaxLength(500)
    Notes?: string;
        
    @Field() 
    _mj__CreatedAt: Date;
        
    @Field() 
    _mj__UpdatedAt: Date;
        
    @Field() 
    @MaxLength(255)
    EntityField: string;
        
}

//****************************************************************************
// INPUT TYPE for Skip Client: Entity Field Catalog Rules
//****************************************************************************
@InputType()
export class CreateskipclientEntityFieldCatalogRuleInput {
    @Field({ nullable: true })
    ID?: string;

    @Field({ nullable: true })
    EntityFieldID?: string;

    @Field(() => Boolean, { nullable: true })
    IsIncluded?: boolean;

    @Field({ nullable: true })
    Notes: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    

//****************************************************************************
// INPUT TYPE for Skip Client: Entity Field Catalog Rules
//****************************************************************************
@InputType()
export class UpdateskipclientEntityFieldCatalogRuleInput {
    @Field()
    ID: string;

    @Field({ nullable: true })
    EntityFieldID?: string;

    @Field(() => Boolean, { nullable: true })
    IsIncluded?: boolean;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    
//****************************************************************************
// RESOLVER for Skip Client: Entity Field Catalog Rules
//****************************************************************************
@ObjectType()
export class RunskipclientEntityFieldCatalogRuleViewResult {
    @Field(() => [skipclientEntityFieldCatalogRule_])
    Results: skipclientEntityFieldCatalogRule_[];

    @Field(() => String, {nullable: true})
    UserViewRunID?: string;

    @Field(() => Int, {nullable: true})
    RowCount: number;

    @Field(() => Int, {nullable: true})
    TotalRowCount: number;

    @Field(() => Int, {nullable: true})
    ExecutionTime: number;

    @Field({nullable: true})
    ErrorMessage?: string;

    @Field(() => Boolean, {nullable: false})
    Success: boolean;
}

@Resolver(skipclientEntityFieldCatalogRule_)
export class skipclientEntityFieldCatalogRuleResolver extends ResolverBase {
    @Query(() => RunskipclientEntityFieldCatalogRuleViewResult)
    async RunskipclientEntityFieldCatalogRuleViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientEntityFieldCatalogRuleViewResult)
    async RunskipclientEntityFieldCatalogRuleViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientEntityFieldCatalogRuleViewResult)
    async RunskipclientEntityFieldCatalogRuleDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Skip Client: Entity Field Catalog Rules';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }
    @Query(() => skipclientEntityFieldCatalogRule_, { nullable: true })
    async skipclientEntityFieldCatalogRule(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext, @PubSub() pubSub: PubSubEngine): Promise<skipclientEntityFieldCatalogRule_ | null> {
        this.CheckUserReadPermissions('Skip Client: Entity Field Catalog Rules', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('skip_client', 'vwEntityFieldCatalogRules')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Skip Client: Entity Field Catalog Rules', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Skip Client: Entity Field Catalog Rules', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result;
    }
    
    @Mutation(() => skipclientEntityFieldCatalogRule_)
    async CreateskipclientEntityFieldCatalogRule(
        @Arg('input', () => CreateskipclientEntityFieldCatalogRuleInput) input: CreateskipclientEntityFieldCatalogRuleInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Skip Client: Entity Field Catalog Rules', input, provider, userPayload, pubSub)
    }
        
    @Mutation(() => skipclientEntityFieldCatalogRule_)
    async UpdateskipclientEntityFieldCatalogRule(
        @Arg('input', () => UpdateskipclientEntityFieldCatalogRuleInput) input: UpdateskipclientEntityFieldCatalogRuleInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Skip Client: Entity Field Catalog Rules', input, provider, userPayload, pubSub);
    }
    
    @Mutation(() => skipclientEntityFieldCatalogRule_)
    async DeleteskipclientEntityFieldCatalogRule(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{FieldName: 'ID', Value: ID}]);
        return this.DeleteRecord('Skip Client: Entity Field Catalog Rules', key, options, provider, userPayload, pubSub);
    }
    
}

//****************************************************************************
// ENTITY CLASS for Skip Client: Schema Catalog Rules
//****************************************************************************
@ObjectType()
export class skipclientSchemaCatalogRule_ {
    @Field() 
    @MaxLength(36)
    ID: string;
        
    @Field() 
    @MaxLength(128)
    SchemaName: string;
        
    @Field(() => Boolean) 
    IsIncluded: boolean;
        
    @Field({nullable: true}) 
    @MaxLength(500)
    Notes?: string;
        
    @Field() 
    _mj__CreatedAt: Date;
        
    @Field() 
    _mj__UpdatedAt: Date;
        
}

//****************************************************************************
// INPUT TYPE for Skip Client: Schema Catalog Rules
//****************************************************************************
@InputType()
export class CreateskipclientSchemaCatalogRuleInput {
    @Field({ nullable: true })
    ID?: string;

    @Field({ nullable: true })
    SchemaName?: string;

    @Field(() => Boolean, { nullable: true })
    IsIncluded?: boolean;

    @Field({ nullable: true })
    Notes: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    

//****************************************************************************
// INPUT TYPE for Skip Client: Schema Catalog Rules
//****************************************************************************
@InputType()
export class UpdateskipclientSchemaCatalogRuleInput {
    @Field()
    ID: string;

    @Field({ nullable: true })
    SchemaName?: string;

    @Field(() => Boolean, { nullable: true })
    IsIncluded?: boolean;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    
//****************************************************************************
// RESOLVER for Skip Client: Schema Catalog Rules
//****************************************************************************
@ObjectType()
export class RunskipclientSchemaCatalogRuleViewResult {
    @Field(() => [skipclientSchemaCatalogRule_])
    Results: skipclientSchemaCatalogRule_[];

    @Field(() => String, {nullable: true})
    UserViewRunID?: string;

    @Field(() => Int, {nullable: true})
    RowCount: number;

    @Field(() => Int, {nullable: true})
    TotalRowCount: number;

    @Field(() => Int, {nullable: true})
    ExecutionTime: number;

    @Field({nullable: true})
    ErrorMessage?: string;

    @Field(() => Boolean, {nullable: false})
    Success: boolean;
}

@Resolver(skipclientSchemaCatalogRule_)
export class skipclientSchemaCatalogRuleResolver extends ResolverBase {
    @Query(() => RunskipclientSchemaCatalogRuleViewResult)
    async RunskipclientSchemaCatalogRuleViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientSchemaCatalogRuleViewResult)
    async RunskipclientSchemaCatalogRuleViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientSchemaCatalogRuleViewResult)
    async RunskipclientSchemaCatalogRuleDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Skip Client: Schema Catalog Rules';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }
    @Query(() => skipclientSchemaCatalogRule_, { nullable: true })
    async skipclientSchemaCatalogRule(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext, @PubSub() pubSub: PubSubEngine): Promise<skipclientSchemaCatalogRule_ | null> {
        this.CheckUserReadPermissions('Skip Client: Schema Catalog Rules', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('skip_client', 'vwSchemaCatalogRules')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Skip Client: Schema Catalog Rules', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Skip Client: Schema Catalog Rules', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result;
    }
    
    @Mutation(() => skipclientSchemaCatalogRule_)
    async CreateskipclientSchemaCatalogRule(
        @Arg('input', () => CreateskipclientSchemaCatalogRuleInput) input: CreateskipclientSchemaCatalogRuleInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Skip Client: Schema Catalog Rules', input, provider, userPayload, pubSub)
    }
        
    @Mutation(() => skipclientSchemaCatalogRule_)
    async UpdateskipclientSchemaCatalogRule(
        @Arg('input', () => UpdateskipclientSchemaCatalogRuleInput) input: UpdateskipclientSchemaCatalogRuleInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Skip Client: Schema Catalog Rules', input, provider, userPayload, pubSub);
    }
    
    @Mutation(() => skipclientSchemaCatalogRule_)
    async DeleteskipclientSchemaCatalogRule(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{FieldName: 'ID', Value: ID}]);
        return this.DeleteRecord('Skip Client: Schema Catalog Rules', key, options, provider, userPayload, pubSub);
    }
    
}