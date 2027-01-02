-- ============================================================================
-- Skip Client Open App — Add Knowledge Notes tab to Skip Admin application
--
-- Expands `DefaultNavItems` on the `Skip Admin` application
-- (`B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20`) to include the `Knowledge Notes`
-- tab (`SkipAdminKnowledgeResource`).
--
-- Literal GUIDs only (no DECLARE variables) so `npm run mj:migrate:convert`
-- generates a 0-gap PostgreSQL twin cleanly.
-- ============================================================================

UPDATE [${mjSchema}].[Application]
SET [DefaultNavItems] = N'[{"Label":"Data Access","Icon":"fa-solid fa-database","ResourceType":"Custom","DriverClass":"SkipAdminDataAccessResource","Status":"Active","isDefault":true},{"Label":"Access","Icon":"fa-solid fa-user-shield","ResourceType":"Custom","DriverClass":"SkipAdminAccessResource","Status":"Active"},{"Label":"Queries","Icon":"fa-solid fa-code","ResourceType":"Custom","DriverClass":"SkipAdminQueriesResource","Status":"Active"},{"Label":"Knowledge Notes","Icon":"fa-solid fa-book-open","ResourceType":"Custom","DriverClass":"SkipAdminKnowledgeResource","Status":"Active"},{"Label":"Settings","Icon":"fa-solid fa-gear","ResourceType":"Custom","DriverClass":"SkipAdminSettingsResource","Status":"Active"},{"Label":"AI Configuration","Icon":"fa-solid fa-sliders","ResourceType":"Custom","DriverClass":"SkipAdminAIConfigResource","Status":"Active"},{"Label":"Credentials","Icon":"fa-solid fa-key","ResourceType":"Custom","DriverClass":"SkipAdminCredentialsResource","Status":"Active"},{"Label":"API Keys","Icon":"fa-solid fa-shield-halved","ResourceType":"Custom","DriverClass":"SkipAdminAPIKeysResource","Status":"Active"},{"Label":"Members","Icon":"fa-solid fa-users","ResourceType":"Custom","DriverClass":"SkipAdminMembersResource","Status":"Active"}]'
WHERE [ID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
  AND [DefaultNavItems] NOT LIKE N'%"DriverClass":"SkipAdminKnowledgeResource"%';
GO
