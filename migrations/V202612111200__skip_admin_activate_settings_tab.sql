-- ============================================================================
-- Skip Client Open App — Activate Skip Admin Settings tab
--
-- Part of Skip-Client-Open-App#80 (#63 / #67 / #69).
--
-- Flips the Settings navigation item (`SkipAdminSettingsResource`) in the Skip
-- Admin application's `DefaultNavItems` from `"Status":"Pending"` to
-- `"Status":"Active"` now that `SkipAdminSettingsResourceComponent` ships in
-- `@askskip/ng-client`.
--
-- Literal GUIDs only (no DECLARE variables) so `npm run mj:migrate:convert`
-- generates a 0-gap PostgreSQL twin cleanly.
-- ============================================================================

UPDATE [${mjSchema}].[Application]
SET [DefaultNavItems] = REPLACE(
    [DefaultNavItems],
    N'"DriverClass":"SkipAdminSettingsResource","Status":"Pending"',
    N'"DriverClass":"SkipAdminSettingsResource","Status":"Active"'
)
WHERE [ID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
  AND [DefaultNavItems] LIKE N'%"DriverClass":"SkipAdminSettingsResource","Status":"Pending"%';
GO
