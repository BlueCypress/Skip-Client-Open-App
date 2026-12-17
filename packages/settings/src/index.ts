/**
 * @askskip/settings
 *
 * The org-wide Skip Client settings stored in `skip_client.Setting`: their keys, defaults and bounds, and the
 * one parser and validator that `@askskip/server` (enforcement), `@askskip/core-entities` (save-time validation)
 * and `@askskip/ng-client` (the Skip Admin Settings page) all use, so the three can't drift apart.
 */
export * from './definitions.js';
export * from './parse.js';
export * from './validate.js';
