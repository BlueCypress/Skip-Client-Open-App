import type {
    ManageSkipAIConfigurationOutput,
    SkipAdminAIConfigOptionItem,
} from '@askskip/core-entities';

export interface AIConfigViewState {
    readonly Options: readonly SkipAdminAIConfigOptionItem[];
    readonly StoredConfigurationID: string | null;
    readonly SelectedConfigurationID: string | null;
    readonly UpdatedAt: string | null;
    readonly HasPendingChange: boolean;
}

export function BuildAIConfigViewState(
    output: ManageSkipAIConfigurationOutput,
    selectedID: string | null,
): AIConfigViewState {
    const effectiveSelected = selectedID ?? output.ActiveConfigurationID ?? output.AvailableConfigurations[0]?.ID ?? null;
    return {
        Options: output.AvailableConfigurations,
        StoredConfigurationID: output.ActiveConfigurationID,
        SelectedConfigurationID: effectiveSelected,
        UpdatedAt: output.UpdatedAt,
        HasPendingChange: Boolean(effectiveSelected && effectiveSelected !== output.ActiveConfigurationID),
    };
}
