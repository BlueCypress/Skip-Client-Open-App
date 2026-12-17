import { describe, it, expect } from 'vitest';
import { SKIP_LOCAL_WRAPPER_ACTION_NAMES } from '@askskip/core';
import { SkipDataSharingLevel } from '@askskip/types';
import {
    DEFAULT_SKIP_CLIENT_SETTINGS,
    ParseSkipClientSettings,
} from '../../src/skip-settings.js';
import {
    BuildSkipLocalExecutionOverrides,
    BuildSkipLocalModelSummaries,
    CanRunSkipLocalSubAgent,
    CanUseSkipLocalTool,
    EnforceSkipLocalQueryLimits,
    EnforceSkipLocalResultLimits,
    GetSkipLocalSubAgentStatuses,
    IsRowReadingSkipLocalSubAgent,
    IsSkipLocalEnabled,
    SKIP_LOCAL_ROW_READING_SUB_AGENTS,
    SKIP_LOCAL_SCHEMA_ONLY_SUB_AGENTS,
    SKIP_LOCAL_SUB_AGENTS,
    SKIP_LOCAL_TOOL_ACTION_NAMES,
} from '../../src/skip-local-settings.js';

describe('skip-local-settings (#67)', () => {
    it('L1/L3 defaults: fresh install and upgrade have Skip Local, Run Ad-hoc Query, and Execute Code all off', () => {
        expect(DEFAULT_SKIP_CLIENT_SETTINGS.EnableSkipLocal).toBe(false);
        expect(DEFAULT_SKIP_CLIENT_SETTINGS.AllowRunAdHocQuery).toBe(false);
        expect(DEFAULT_SKIP_CLIENT_SETTINGS.AllowExecuteCode).toBe(false);
        expect(IsSkipLocalEnabled(DEFAULT_SKIP_CLIENT_SETTINGS)).toBe(false);

        // Simulated upgrade: existing #69 settings rows only, no Skip Local rows yet
        const upgraded = ParseSkipClientSettings([
            { Key: 'dataSharingLevel', Value: 'schema-profiles-and-sample-rows' },
            { Key: 'includeCanon', Value: 'true' },
        ]);
        expect(upgraded.EnableSkipLocal).toBe(false);
        expect(upgraded.AllowRunAdHocQuery).toBe(false);
        expect(upgraded.AllowExecuteCode).toBe(false);

        for (const agent of SKIP_LOCAL_SUB_AGENTS) {
            expect(CanRunSkipLocalSubAgent(agent, upgraded).Allowed).toBe(false);
        }
        expect(CanUseSkipLocalTool('Run Ad-hoc Query', upgraded).Allowed).toBe(false);
        expect(CanUseSkipLocalTool('Execute Code', upgraded).Allowed).toBe(false);
    });

    it('L3: turning on Skip Local does not turn on Run Ad-hoc Query or Execute Code', () => {
        const localOnly = ParseSkipClientSettings([
            { Key: 'enableSkipLocal', Value: 'true' },
        ]);

        expect(localOnly.EnableSkipLocal).toBe(true);
        expect(localOnly.AllowRunAdHocQuery).toBe(false);
        expect(localOnly.AllowExecuteCode).toBe(false);
        expect(CanUseSkipLocalTool('Run Ad-hoc Query', localOnly).Allowed).toBe(false);
        expect(CanUseSkipLocalTool('Execute Code', localOnly).Allowed).toBe(false);

        // Turning each on independently works
        const withAdHoc = { ...localOnly, AllowRunAdHocQuery: true };
        expect(CanUseSkipLocalTool('Run Ad-hoc Query', withAdHoc).Allowed).toBe(true);
        expect(CanUseSkipLocalTool('Execute Code', withAdHoc).Allowed).toBe(false);

        const withCode = { ...localOnly, AllowExecuteCode: true };
        expect(CanUseSkipLocalTool('Run Ad-hoc Query', withCode).Allowed).toBe(false);
        expect(CanUseSkipLocalTool('Execute Code', withCode).Allowed).toBe(true);
    });

    it('data-sharing level: below top level, row-reading sub-agents and ad-hoc query are unavailable even with Skip Local on', () => {
        for (const level of [SkipDataSharingLevel.Schema, SkipDataSharingLevel.SchemaAndProfiles]) {
            const settings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                DataSharingLevel: level,
                EnableSkipLocal: true,
                AllowRunAdHocQuery: true,
                AllowExecuteCode: true,
            };

            for (const rowAgent of SKIP_LOCAL_ROW_READING_SUB_AGENTS) {
                expect(IsRowReadingSkipLocalSubAgent(rowAgent)).toBe(true);
                const decision = CanRunSkipLocalSubAgent(rowAgent, settings);
                expect(decision.Allowed).toBe(false);
                expect(decision.Reason).toContain('Schema + profiles + sample rows');
            }

            for (const schemaAgent of SKIP_LOCAL_SCHEMA_ONLY_SUB_AGENTS) {
                expect(IsRowReadingSkipLocalSubAgent(schemaAgent)).toBe(false);
                expect(CanRunSkipLocalSubAgent(schemaAgent, settings).Allowed).toBe(true);
            }

            expect(IsRowReadingSkipLocalSubAgent('Skip: Visualizer')).toBe(true);
            expect(CanUseSkipLocalTool('Run Ad-hoc Query', settings).Allowed).toBe(false);
            expect(CanUseSkipLocalTool('Execute Code', settings).Allowed).toBe(false);
            expect(CanUseSkipLocalTool('Run Ad-hoc Query', settings).Allowed).toBe(false);
            expect(CanUseSkipLocalTool('Execute Code', settings).Allowed).toBe(false);

            const statuses = GetSkipLocalSubAgentStatuses(settings);
            expect(statuses.filter(s => s.ReadsRows).every(s => !s.Allowed)).toBe(true);
            expect(statuses.filter(s => !s.ReadsRows).every(s => s.Allowed)).toBe(true);
        }
    });

    it('L4: enforces MaxRows and ColumnMaxLength in code against configured settings and hard caps', () => {
        const settings = {
            SkipLocalMaxRows: 100,
            SkipLocalColumnMaxLength: 80,
        };

        // Caller requesting above configured limits is clamped down
        expect(EnforceSkipLocalQueryLimits({ MaxRows: 500, ColumnMaxLength: 250 }, settings)).toEqual({
            MaxRows: 100,
            ColumnMaxLength: 80,
        });

        // Caller requesting below configured limits is respected
        expect(EnforceSkipLocalQueryLimits({ MaxRows: 25, ColumnMaxLength: 60 }, settings)).toEqual({
            MaxRows: 25,
            ColumnMaxLength: 60,
        });

        // Omitted or invalid caller values default to configured limits
        expect(EnforceSkipLocalQueryLimits(undefined, settings)).toEqual({
            MaxRows: 100,
            ColumnMaxLength: 80,
        });
        expect(EnforceSkipLocalQueryLimits({ MaxRows: -5, ColumnMaxLength: Number.NaN }, settings)).toEqual({
            MaxRows: 100,
            ColumnMaxLength: 80,
        });

        // Even misconfigured settings above hard caps are clamped to 500 / 250
        expect(
            EnforceSkipLocalQueryLimits(
                { MaxRows: 1000, ColumnMaxLength: 1000 },
                { SkipLocalMaxRows: 2000, SkipLocalColumnMaxLength: 1000 },
            ),
        ).toEqual({
            MaxRows: 500,
            ColumnMaxLength: 250,
        });
    });

    it('L4: slices returned rows and truncates oversized string cells without mutating inputs', () => {
        const originalRows = [
            { id: 1, name: 'short', notes: 'abcdefghij' },
            { id: 2, name: 'also ok', notes: '1234567890' },
            { id: 3, name: 'dropped', notes: 'will be sliced' },
        ];

        const result = EnforceSkipLocalResultLimits(originalRows, { MaxRows: 2, ColumnMaxLength: 6 });

        expect(result.TruncatedRowCount).toBe(1);
        expect(result.TruncatedCellCount).toBe(3); // notes[0], name[1], notes[1]
        expect(result.Rows).toEqual([
            { id: 1, name: 'short', notes: 'abcde…' },
            { id: 2, name: 'also …', notes: '12345…' },
        ]);
        // Original objects were not mutated
        expect(originalRows[0].notes).toBe('abcdefghij');
        expect(originalRows).toHaveLength(3);
    });

    it('L5: groups existing AI Prompt Model records by Skip Local sub-agent sorted by priority', () => {
        const summaries = BuildSkipLocalModelSummaries([
            {
                AgentName: 'Skip: Data Answerer',
                PromptID: 'p-1',
                PromptName: 'Data Answerer Prompt',
                PromptModelID: 'pm-2',
                ModelID: 'm-2',
                ModelName: 'GPT-4.1',
                VendorName: 'OpenAI',
                Priority: 2,
            },
            {
                AgentName: 'Skip: Data Answerer',
                PromptID: 'p-1',
                PromptName: 'Data Answerer Prompt',
                PromptModelID: 'pm-1',
                ModelID: 'm-1',
                ModelName: 'Claude Sonnet 4',
                VendorName: 'Anthropic',
                Priority: 1,
            },
            {
                AgentName: 'Skip: Schema Guide',
                PromptID: 'p-2',
                PromptName: 'Schema Guide Prompt',
                PromptModelID: 'pm-3',
                ModelID: 'm-3',
                ModelName: 'Gemini 2.5 Flash',
                VendorName: 'Google',
                Priority: 1,
            },
            {
                AgentName: 'Unrelated Agent',
                PromptID: 'p-9',
                PromptName: 'Ignored',
                PromptModelID: 'pm-9',
                ModelID: 'm-9',
                ModelName: 'Ignored Model',
                Priority: 1,
            },
        ]);

        expect(summaries.map(s => s.AgentName)).toEqual([...SKIP_LOCAL_SUB_AGENTS]);
        const answerer = summaries.find(s => s.AgentName === 'Skip: Data Answerer')!;
        expect(answerer.ReadsRows).toBe(true);
        expect(answerer.PromptModels.map(m => m.ModelName)).toEqual(['Claude Sonnet 4', 'GPT-4.1']);

        const guide = summaries.find(s => s.AgentName === 'Skip: Schema Guide')!;
        expect(guide.ReadsRows).toBe(false);
        expect(guide.PromptModels.map(m => m.ModelName)).toEqual(['Gemini 2.5 Flash']);

        const analyst = summaries.find(s => s.AgentName === 'Skip: Analyst')!;
        expect(analyst.PromptModels).toEqual([]);
    });

    it('BuildSkipLocalExecutionOverrides includes both raw and wrapper Run Ad-hoc Query names in ActionRemovals when disallowed', () => {
        // 1. Skip Local disabled -> RouteToSkipBrainOnly + all 4 sub-agents + both ad-hoc names + Execute Code
        const offOverrides = BuildSkipLocalExecutionOverrides({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: false,
            AllowRunAdHocQuery: true,
            AllowExecuteCode: true,
        });
        expect(offOverrides.RouteToSkipBrainOnly).toBe(true);
        expect(offOverrides.SubAgentRemovals).toEqual([...SKIP_LOCAL_SUB_AGENTS]);
        expect(offOverrides.ActionRemovals).toEqual([
            SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery,
            SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery,
            SKIP_LOCAL_TOOL_ACTION_NAMES.ExecuteCode,
        ]);

        // 2. Skip Local enabled below full data sharing -> row-reading sub-agents + all 3 tool actions removed
        const schemaOverrides = BuildSkipLocalExecutionOverrides({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.Schema,
            AllowRunAdHocQuery: true,
            AllowExecuteCode: true,
        });
        expect(schemaOverrides.RouteToSkipBrainOnly).toBe(false);
        expect(schemaOverrides.SubAgentRemovals).toEqual([...SKIP_LOCAL_ROW_READING_SUB_AGENTS]);
        expect(schemaOverrides.ActionRemovals).toEqual([
            SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery,
            SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery,
            SKIP_LOCAL_TOOL_ACTION_NAMES.ExecuteCode,
        ]);

        // 3. Skip Local enabled with full sharing, Run Ad-hoc Query off, Execute Code on -> both ad-hoc names removed
        const noAdHocOverrides = BuildSkipLocalExecutionOverrides({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: true,
        });
        expect(noAdHocOverrides.RouteToSkipBrainOnly).toBe(false);
        expect(noAdHocOverrides.SubAgentRemovals).toEqual([]);
        expect(noAdHocOverrides.ActionRemovals).toEqual([
            SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery,
            SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery,
        ]);

        // 4. Skip Local enabled with full sharing, Run Ad-hoc Query on, Execute Code off -> only Execute Code removed
        const noCodeOverrides = BuildSkipLocalExecutionOverrides({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: true,
            AllowExecuteCode: false,
            SkipLocalMaxRows: 75,
            SkipLocalColumnMaxLength: 120,
        });
        expect(noCodeOverrides.SubAgentRemovals).toEqual([]);
        expect(noCodeOverrides.ActionRemovals).toEqual([SKIP_LOCAL_TOOL_ACTION_NAMES.ExecuteCode]);
        expect(noCodeOverrides.QueryLimits).toEqual({ MaxRows: 75, ColumnMaxLength: 120 });

        // 5. Skip Local enabled with full sharing and both tools on -> no removals
        const allEnabledOverrides = BuildSkipLocalExecutionOverrides({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: true,
            AllowExecuteCode: true,
        });
        expect(allEnabledOverrides.RouteToSkipBrainOnly).toBe(false);
        expect(allEnabledOverrides.SubAgentRemovals).toEqual([]);
        expect(allEnabledOverrides.ActionRemovals).toEqual([]);
    });
});
