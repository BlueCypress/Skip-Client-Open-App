/**
 * Skip Admin feature module barrel (`@askskip/ng-client/admin`, #64).
 */
export {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    registerSkipAdmin,
    type UserWithRoles,
} from './skip-admin.helpers.js';
export {
    DATA_SHARING_LEVEL_OPTIONS,
    DEFAULT_SKIP_ADMIN_SETTINGS_STATE,
    SKIP_LOCAL_LIMIT_BOUNDS,
    SKIP_SETTING_DESCRIPTIONS,
    SKIP_SETTING_ENTITY_NAME,
    SKIP_SETTING_KEYS,
    CheckSettingsPageCapabilities,
    ComputeSettingsDiff,
    GetSkipLocalDataSharingNotice,
    NormalizeSkipLocalDependencies,
    ParseSettingsFormState,
    ValidateSettingsFormState,
    type DataSharingLevelOption,
    type ParsedSettingsFormResult,
    type SettingsEntityPermissions,
    type SettingsPageCapabilities,
    type SettingsSaveDiff,
    type SettingsValidationResult,
    type SkipAdminSettingsFormState,
    type SkipDataSharingLevelValue,
    type SkipSettingRowRecord,
} from './settings/skip-settings.logic.js';
