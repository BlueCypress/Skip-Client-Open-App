-- ============================================================================
-- Skip Client Open App — Activate Skip Admin Data Access tab
--
-- Part of Skip-Client-Open-App#80 (#63 / #24).
--
-- Flips the Data Access navigation item (`SkipAdminDataAccessResource`) in the
-- Skip Admin application's `DefaultNavItems` from `"Status":"Pending"` to
-- `"Status":"Active"` now that `SkipAdminDataAccessResourceComponent` ships in
-- `@askskip/ng-client`.
--
-- Literal GUIDs only (no DECLARE variables) so `npm run mj:migrate:convert`
-- generates a 0-gap PostgreSQL twin cleanly.
-- ============================================================================

UPDATE [${mjSchema}].[Application]
SET [DefaultNavItems] = REPLACE(
    [DefaultNavItems],
    N'"DriverClass":"SkipAdminDataAccessResource","Status":"Pending"',
    N'"DriverClass":"SkipAdminDataAccessResource","Status":"Active"'
)
WHERE [ID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
  AND [DefaultNavItems] LIKE N'%"DriverClass":"SkipAdminDataAccessResource","Status":"Pending"%';
GO
