/**
 * `--oracles-module` entrypoint for `mj test` (`@askskip/testing/oracles`).
 *
 * Exporting `SkipHeadlineNumbersOracle` and `SkipRunCleanupOracle` lets MJ's
 * `LoadOraclesModule` automatically instantiate and register both oracles.
 * Importing this module also attempts to register the `Skip: Gate Subject` content
 * shaper on `RubricContentRegistry.Instance` when `@memberjunction/rubrics` is installed.
 */

import { SkipHeadlineNumbersOracle } from './oracles/skip-headline-numbers.js';
import { SkipRunCleanupOracle } from './oracles/skip-run-cleanup.js';
import {
    RegisterSkipRubricContentShaper,
    type RubricContentRegistryLike,
} from './rubric/skip-content-shaper.js';

export { SkipHeadlineNumbersOracle, SkipRunCleanupOracle };

async function tryAutoRegisterContentShaper(): Promise<void> {
    try {
        const rubricsPackage = '@memberjunction/rubrics';
        const mod = (await import(rubricsPackage)) as {
            RubricContentRegistry?: { Instance?: RubricContentRegistryLike };
        };
        if (mod.RubricContentRegistry?.Instance) {
            RegisterSkipRubricContentShaper(mod.RubricContentRegistry.Instance);
        }
    } catch {
        // Optional peer dependency not loaded in this runtime; callers can register explicitly.
    }
}

void tryAutoRegisterContentShaper();
