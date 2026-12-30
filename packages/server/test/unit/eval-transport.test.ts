/**
 * @fileoverview Unit tests for the eval transport: the dispatcher that outlasts undici's 300 s
 * header timeout, and the error message an eval caller receives when the run times out.
 */

import { describe, it, expect, vi } from 'vitest';
import { Agent } from 'undici';
import express from 'express';
import http from 'node:http';
import * as skipCore from '@askskip/core';
import { getEvalDispatcher, isEvalTimeout, describeEvalError } from '../../src/eval-transport.js';
import { SkipMiddleware } from '../../src/skip-middleware.js';

/** Builds the error shape fetch throws when undici gives up: TypeError('fetch failed') with a coded cause. */
function undiciFailure(code: string): Error {
    const cause = Object.assign(new Error('timeout'), { code });
    return Object.assign(new TypeError('fetch failed'), { cause });
}

describe('getEvalDispatcher', () => {
    it('returns an undici Agent, reused for the same timeout', () => {
        const first = getEvalDispatcher(900_000);
        expect(first).toBeInstanceOf(Agent);
        expect(getEvalDispatcher(900_000)).toBe(first);
    });

    it('returns a separate Agent for a different timeout', () => {
        expect(getEvalDispatcher(1_200_000)).not.toBe(getEvalDispatcher(900_000));
    });
});

describe('isEvalTimeout', () => {
    it('recognises an AbortSignal.timeout abort', () => {
        expect(isEvalTimeout(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))).toBe(true);
    });

    it('recognises undici header and body timeouts behind "fetch failed"', () => {
        expect(isEvalTimeout(undiciFailure('UND_ERR_HEADERS_TIMEOUT'))).toBe(true);
        expect(isEvalTimeout(undiciFailure('UND_ERR_BODY_TIMEOUT'))).toBe(true);
    });

    it('does not treat other failures as timeouts', () => {
        expect(isEvalTimeout(undiciFailure('ECONNREFUSED'))).toBe(false);
        expect(isEvalTimeout(new Error('Skip eval API returned 500: boom'))).toBe(false);
        expect(isEvalTimeout('fetch failed')).toBe(false);
    });
});

describe('describeEvalError', () => {
    it('names the timeout and the setting that controls it', () => {
        const message = describeEvalError(undiciFailure('UND_ERR_HEADERS_TIMEOUT'), 600_000);
        expect(message).toContain('600 s');
        expect(message).toContain('evalRunAgentTimeoutMs');
    });

    it('passes other errors through unchanged', () => {
        expect(describeEvalError(new Error('Skip eval API returned 500: boom'), 600_000))
            .toBe('Skip eval API returned 500: boom');
        expect(describeEvalError('plain string', 600_000)).toBe('plain string');
    });
});

describe('eval middleware authorization (2.3)', () => {
    it('returns 403 on /eval/run and /eval/run-prompt for signed-in users without Skip Administrator role', async () => {
        const cfgSpy = vi.spyOn(skipCore, 'getSkipConfig').mockReturnValue({
            enableEval: true,
        } as ReturnType<typeof skipCore.getSkipConfig>);

        const middleware = new SkipMiddleware();
        const handlers = middleware.GetPostAuthMiddleware();
        expect(handlers).toHaveLength(1);

        const app = express();
        app.use((req, _res, next) => {
            (req as unknown as Record<string, unknown>)['mjUser'] = {
                ID: 'u-1',
                Email: 'user@example.com',
                UserRoles: [{ Role: 'UI' }],
            };
            next();
        });
        app.use(handlers[0]);

        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        try {
            const port = (server.address() as { port: number }).port;
            for (const route of ['/eval/run', '/eval/run-prompt']) {
                const res = await fetch(`http://127.0.0.1:${port}${route}`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({}),
                });
                expect(res.status).toBe(403);
            }
        } finally {
            server.close();
            cfgSpy.mockRestore();
        }
    });
});
