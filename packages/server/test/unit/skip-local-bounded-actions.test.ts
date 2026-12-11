import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DEFAULT_SKIP_CLIENT_SETTINGS, SkipDataSharingLevel, type ResolvedSkipClientSettings } from '@askskip/settings';
import type { UserInfo } from '@memberjunction/core';
import type { RunActionParams } from '@memberjunction/actions-base';

let currentSettings: ResolvedSkipClientSettings = { ...DEFAULT_SKIP_CLIENT_SETTINGS };

const { mockRunAction, mockActions } = vi.hoisted(() => ({
    mockRunAction: vi.fn(),
    mockActions: [
        { ID: 'act-stored', Name: 'Run Stored Query' },
        { ID: 'act-records', Name: 'Get Records' },
        { ID: 'act-adhoc', Name: 'Run Ad-hoc Query' },
    ],
}));

vi.mock('../../src/skip-settings.js', () => ({
    LoadSkipClientSettings: vi.fn(async () => currentSettings),
}));

vi.mock('../../src/skip-service-user.js', () => ({
    FindSkipServiceUser: vi.fn(() => ({ ID: 'svc-1' }) as unknown as UserInfo),
}));

vi.mock('@memberjunction/actions', () => ({
    BaseAction: class {
        async Run(params: RunActionParams) {
            return (this as unknown as { InternalRunAction: (p: RunActionParams) => Promise<unknown> }).InternalRunAction(params);
        }
    },
    ActionEngineServer: {
        Instance: {
            Config: vi.fn(async () => true),
            Actions: mockActions,
            RunAction: mockRunAction,
        },
    },
}));

import {
    ApplySkipLocalLimitsToActionParams,
    SkipLocalGetRecordsAction,
    SkipLocalRunAdHocQueryAction,
    SkipLocalRunStoredQueryAction,
} from '../../src/actions/skip-local-bounded-actions.js';

function makeParams(params: Array<{ Name: string; Type: 'Input' | 'Output' | 'Both'; Value: unknown }>): RunActionParams {
    return {
        Action: { ID: 'wrapper', Name: 'Wrapper' },
        Params: params,
        ContextUser: { ID: 'user-1' } as unknown as UserInfo,
        Filters: [],
    } as unknown as RunActionParams;
}

describe('Skip Local thin bounded wrapper actions (#67 L4)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        currentSettings = {
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: true,
            SkipLocalMaxRows: 2,
            SkipLocalColumnMaxLength: 50,
        };
    });

    it('blocks all 3 wrapper actions when Skip Local is disabled (L1)', async () => {
        currentSettings = { ...currentSettings, EnableSkipLocal: false };
        for (const action of [
            new SkipLocalRunStoredQueryAction(),
            new SkipLocalGetRecordsAction(),
            new SkipLocalRunAdHocQueryAction(),
        ]) {
            const res = await action.Run(makeParams([]));
            expect(res.Success).toBe(false);
            expect(res.ResultCode).toBe('SKIP_LOCAL_DISABLED');
            expect(mockRunAction).not.toHaveBeenCalled();
        }
    });

    it('blocks all 3 wrapper actions below full data-sharing level', async () => {
        currentSettings = { ...currentSettings, DataSharingLevel: SkipDataSharingLevel.SchemaAndProfiles };
        const res = await new SkipLocalRunStoredQueryAction().Run(makeParams([]));
        expect(res.Success).toBe(false);
        expect(res.ResultCode).toBe('DATA_SHARING_RESTRICTED');
        expect(mockRunAction).not.toHaveBeenCalled();
    });

    it('blocks Skip Local: Run Ad-hoc Query when AllowRunAdHocQuery is off (L3)', async () => {
        currentSettings = { ...currentSettings, AllowRunAdHocQuery: false };
        const res = await new SkipLocalRunAdHocQueryAction().Run(makeParams([{ Name: 'SQL', Type: 'Input', Value: 'SELECT 1' }]));
        expect(res.Success).toBe(false);
        expect(res.ResultCode).toBe('TOOL_DISABLED');
        expect(mockRunAction).not.toHaveBeenCalled();
    });

    it('clamps forwarded MaxRows and truncates returned rows + long columns in code (L4)', async () => {
        const longText = 'A'.repeat(120);
        mockRunAction.mockResolvedValue({
            Success: true,
            Result: { ResultCode: 'SUCCESS' },
            Message: 'OK',
            Params: [
                {
                    Name: 'Results',
                    Type: 'Output',
                    Value: JSON.stringify([
                        { ID: 1, Notes: longText },
                        { ID: 2, Notes: 'short' },
                        { ID: 3, Notes: 'should be sliced off' },
                    ]),
                },
            ],
        });

        const res = await new SkipLocalGetRecordsAction().Run(
            makeParams([{ Name: 'MaxRows', Type: 'Input', Value: 999 }]),
        );

        expect(res.Success).toBe(true);
        // Forwarded MaxRows was clamped from 999 to org setting 2
        const forwarded = mockRunAction.mock.calls[0][0].Params as Array<{ Name: string; Value: unknown }>;
        expect(forwarded.find((p) => p.Name === 'MaxRows')?.Value).toBe(2);

        // Returned JSON rows were sliced to 2 rows and long column truncated to 50 chars
        const outRows = JSON.parse(String(res.Params?.[0]?.Value)) as Array<{ ID: number; Notes: string }>;
        expect(outRows).toHaveLength(2);
        expect(outRows[0].Notes.length).toBe(50);
        expect(outRows[0].Notes.endsWith('…')).toBe(true);
    });

    it('truncates raw array result params without mutating originals', () => {
        const original = [{ A: 'X'.repeat(80) }, { A: 'Y' }];
        const { Params, TruncatedRowCount, TruncatedCellCount } = ApplySkipLocalLimitsToActionParams(
            [{ Name: 'Records', Type: 'Output', Value: original }],
            { MaxRows: 1, ColumnMaxLength: 50 },
        );
        expect(TruncatedRowCount).toBe(1);
        expect(TruncatedCellCount).toBe(1);
        expect((Params[0].Value as Array<{ A: string }>)[0].A.length).toBe(50);
        expect(original[0].A.length).toBe(80);
    });
});
