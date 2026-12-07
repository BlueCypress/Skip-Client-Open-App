/**
 * Skip Admin feature module barrel (`@askskip/ng-client/admin`, #64).
 *
 * Sub-issues #66 (Access), #67 (Skip Local), #68 (Queries), and #69 (Settings)
 * register their Angular resource components here and reference them from `LoadSkipAdminComponents()`.
 */
export {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    LoadSkipAdminComponents,
    type UserWithRoles,
} from './skip-admin.helpers.js';
export {
    CheckSettingsPageCapabilities,
    ComputeSettingsDiff,
    DATA_SHARING_LEVEL_OPTIONS,
    DEFAULT_SKIP_ADMIN_SETTINGS_STATE,
    GetSkipLocalDataSharingNotice,
    ParseSettingsFormState,
    SKIP_LOCAL_LIMIT_BOUNDS,
    SKIP_SETTING_ENTITY_NAME,
    SKIP_SETTING_KEYS,
    ValidateSettingsFormState,
    type DataSharingLevelOption,
    type SettingsEntityPermissions,
    type SettingsPageCapabilities,
    type SettingsSaveDiff,
    type SettingsValidationResult,
    type SkipAdminSettingsFormState,
    type SkipDataSharingLevelValue,
    type SkipSettingRowRecord,
} from './settings/skip-settings.service.js';
