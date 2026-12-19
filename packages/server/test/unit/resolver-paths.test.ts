/**
 * @fileoverview MJAPI loads an Open App's generated CRUD resolvers only from the package's `RESOLVER_PATHS`.
 * Without them, every Skip Admin save fails with `Unknown type "Createskipclient…Input"`.
 */
import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { RESOLVER_PATHS } from '../../src/index.js';

describe('RESOLVER_PATHS', () => {
    it('points MJAPI at the generated skip_client resolvers', () => {
        expect(RESOLVER_PATHS).toHaveLength(1);
        const [glob] = RESOLVER_PATHS;
        expect(path.basename(glob)).toBe('generated.{js,ts}');
        const dir = path.dirname(glob);
        expect(existsSync(path.join(dir, 'generated.ts')) || existsSync(path.join(dir, 'generated.js'))).toBe(true);
    });
});
