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


import { skipclientExposedQueryCategoryEntity, skipclientSettingEntity } from '@askskip/core-entities';
    

//****************************************************************************
// ENTITY CLASS for Skip Client: Exposed Query Categories
//****************************************************************************
@ObjectType()
export class skipclientExposedQueryCategory_ {
    @Field() 
    @MaxLength(36)
    ID: string;
        
    @Field() 
    @MaxLength(36)
    QueryCategoryID: string;
        
    @Field(() => Boolean) 
    IsExposed: boolean;
        
    @Field({nullable: true}) 
    @MaxLength(500)
    Notes?: string;
        
    @Field() 
    _mj__CreatedAt: Date;
        
    @Field() 
    _mj__UpdatedAt: Date;
        
    @Field() 
    @MaxLength(50)
    QueryCategory: string;
        
}

//****************************************************************************
// INPUT TYPE for Skip Client: Exposed Query Categories
//****************************************************************************
@InputType()
export class CreateskipclientExposedQueryCategoryInput {
    @Field({ nullable: true })
    ID?: string;

    @Field({ nullable: true })
    QueryCategoryID?: string;

    @Field(() => Boolean, { nullable: true })
    IsExposed?: boolean;

    @Field({ nullable: true })
    Notes: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    

//****************************************************************************
// INPUT TYPE for Skip Client: Exposed Query Categories
//****************************************************************************
@InputType()
export class UpdateskipclientExposedQueryCategoryInput {
    @Field()
    ID: string;

    @Field({ nullable: true })
    QueryCategoryID?: string;

    @Field(() => Boolean, { nullable: true })
    IsExposed?: boolean;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    
//****************************************************************************
// RESOLVER for Skip Client: Exposed Query Categories
//****************************************************************************
@ObjectType()
export class RunskipclientExposedQueryCategoryViewResult {
    @Field(() => [skipclientExposedQueryCategory_])
    Results: skipclientExposedQueryCategory_[];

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

@Resolver(skipclientExposedQueryCategory_)
export class skipclientExposedQueryCategoryResolver extends ResolverBase {
    @Query(() => RunskipclientExposedQueryCategoryViewResult)
    async RunskipclientExposedQueryCategoryViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientExposedQueryCategoryViewResult)
    async RunskipclientExposedQueryCategoryViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientExposedQueryCategoryViewResult)
    async RunskipclientExposedQueryCategoryDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Skip Client: Exposed Query Categories';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }
    @Query(() => skipclientExposedQueryCategory_, { nullable: true })
    async skipclientExposedQueryCategory(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext, @PubSub() pubSub: PubSubEngine): Promise<skipclientExposedQueryCategory_ | null> {
        this.CheckUserReadPermissions('Skip Client: Exposed Query Categories', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('skip_client', 'vwExposedQueryCategories')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Skip Client: Exposed Query Categories', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Skip Client: Exposed Query Categories', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result;
    }
    
    @Mutation(() => skipclientExposedQueryCategory_)
    async CreateskipclientExposedQueryCategory(
        @Arg('input', () => CreateskipclientExposedQueryCategoryInput) input: CreateskipclientExposedQueryCategoryInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Skip Client: Exposed Query Categories', input, provider, userPayload, pubSub)
    }
        
    @Mutation(() => skipclientExposedQueryCategory_)
    async UpdateskipclientExposedQueryCategory(
        @Arg('input', () => UpdateskipclientExposedQueryCategoryInput) input: UpdateskipclientExposedQueryCategoryInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Skip Client: Exposed Query Categories', input, provider, userPayload, pubSub);
    }
    
    @Mutation(() => skipclientExposedQueryCategory_)
    async DeleteskipclientExposedQueryCategory(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{FieldName: 'ID', Value: ID}]);
        return this.DeleteRecord('Skip Client: Exposed Query Categories', key, options, provider, userPayload, pubSub);
    }
    
}
//****************************************************************************
// ENTITY CLASS for Skip Client: Settings
//****************************************************************************
@ObjectType()
export class skipclientSetting_ {
    @Field() 
    @MaxLength(36)
    ID: string;
        
    @Field() 
    @MaxLength(100)
    Key: string;
        
    @Field({nullable: true}) 
    Value?: string;
        
    @Field({nullable: true}) 
    @MaxLength(500)
    Description?: string;
        
    @Field() 
    _mj__CreatedAt: Date;
        
    @Field() 
    _mj__UpdatedAt: Date;
        
}

//****************************************************************************
// INPUT TYPE for Skip Client: Settings
//****************************************************************************
@InputType()
export class CreateskipclientSettingInput {
    @Field({ nullable: true })
    ID?: string;

    @Field({ nullable: true })
    Key?: string;

    @Field({ nullable: true })
    Value: string | null;

    @Field({ nullable: true })
    Description: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    

//****************************************************************************
// INPUT TYPE for Skip Client: Settings
//****************************************************************************
@InputType()
export class UpdateskipclientSettingInput {
    @Field()
    ID: string;

    @Field({ nullable: true })
    Key?: string;

    @Field({ nullable: true })
    Value?: string | null;

    @Field({ nullable: true })
    Description?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}
    
//****************************************************************************
// RESOLVER for Skip Client: Settings
//****************************************************************************
@ObjectType()
export class RunskipclientSettingViewResult {
    @Field(() => [skipclientSetting_])
    Results: skipclientSetting_[];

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

@Resolver(skipclientSetting_)
export class skipclientSettingResolver extends ResolverBase {
    @Query(() => RunskipclientSettingViewResult)
    async RunskipclientSettingViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientSettingViewResult)
    async RunskipclientSettingViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunskipclientSettingViewResult)
    async RunskipclientSettingDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Skip Client: Settings';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }
    @Query(() => skipclientSetting_, { nullable: true })
    async skipclientSetting(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext, @PubSub() pubSub: PubSubEngine): Promise<skipclientSetting_ | null> {
        this.CheckUserReadPermissions('Skip Client: Settings', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('skip_client', 'vwSettings')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Skip Client: Settings', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Skip Client: Settings', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result;
    }
    
    @Mutation(() => skipclientSetting_)
    async CreateskipclientSetting(
        @Arg('input', () => CreateskipclientSettingInput) input: CreateskipclientSettingInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Skip Client: Settings', input, provider, userPayload, pubSub)
    }
        
    @Mutation(() => skipclientSetting_)
    async UpdateskipclientSetting(
        @Arg('input', () => UpdateskipclientSettingInput) input: UpdateskipclientSettingInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Skip Client: Settings', input, provider, userPayload, pubSub);
    }
    
    @Mutation(() => skipclientSetting_)
    async DeleteskipclientSetting(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{FieldName: 'ID', Value: ID}]);
        return this.DeleteRecord('Skip Client: Settings', key, options, provider, userPayload, pubSub);
    }
    
}