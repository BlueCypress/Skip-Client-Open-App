/**
 * Validates mj-app.json with MemberJunction's own Open App manifest loader, so CI
 * rejects exactly what `mj app install` would reject.
 */
import { LoadManifestFromFile } from '@memberjunction/open-app-engine';

const result = LoadManifestFromFile('mj-app.json');
if (!result.Success) {
    console.error('mj-app.json failed MJ manifest validation:');
    for (const error of result.Errors ?? []) {
        console.error(`  - ${error}`);
    }
    process.exit(1);
}
console.log('mj-app.json manifest validated OK');
