#!/usr/bin/env node
/**
 * `askskip-testing` CLI (plans/demo-client-eval-gate.md §6.1).
 *
 * Usage:
 *   npx askskip-testing install-metadata <target-dir>
 *
 * Copies `@askskip/testing`'s shipped rubric metadata (`metadata/rubrics/` and
 * `metadata/rubric-publications/`) into `<target-dir>/metadata/` without overwriting
 * unrelated files.
 */

import { cpSync, existsSync, mkdirSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE_METADATA_DIR = join(PACKAGE_ROOT, 'metadata');

export function InstallSkipTestingMetadata(targetDir: string): { CopiedDirectories: string[] } {
    const destMetadataDir = resolve(targetDir, 'metadata');
    const subdirs = ['rubrics', 'rubric-publications'];
    const copied: string[] = [];

    for (const sub of subdirs) {
        const src = join(SOURCE_METADATA_DIR, sub);
        if (!existsSync(src)) {
            throw new Error(`Shipped metadata directory not found: ${src}`);
        }
        const dest = join(destMetadataDir, sub);
        mkdirSync(dest, { recursive: true });
        cpSync(src, dest, { recursive: true, force: true });
        copied.push(dest);
    }

    return { CopiedDirectories: copied };
}

function main(): void {
    const [command, targetDir] = process.argv.slice(2);
    if (command !== 'install-metadata' || !targetDir) {
        console.error('Usage: askskip-testing install-metadata <client-repo-dir>');
        process.exit(1);
    }
    const result = InstallSkipTestingMetadata(targetDir);
    for (const dir of result.CopiedDirectories) {
        console.log(`Installed metadata into ${dir}`);
    }
}

const isMain =
    process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
    main();
}
