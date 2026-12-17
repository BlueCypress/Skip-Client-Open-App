/**
 * Structural oracle interfaces matching `@memberjunction/testing-engine`'s `IOracle` contract.
 * Kept self-contained so `@askskip/testing` compiles cleanly as a standalone dev-dependency package.
 */

export interface OracleInput {
    test?: {
        ID?: string;
        Name?: string;
        InputDefinition?: unknown;
        ExpectedOutcomes?: unknown;
        Configuration?: unknown;
    };
    expectedOutput?: unknown;
    actualOutput?: unknown;
    targetEntity?: {
        ID?: string;
        StartedAt?: string | Date | null;
        [key: string]: unknown;
    };
    contextUser?: unknown;
    [key: string]: unknown;
}

export interface OracleConfig {
    type?: string;
    weight?: number;
    config?: Record<string, unknown>;
    [key: string]: unknown;
}

export interface OracleResult {
    oracleType: string;
    passed: boolean;
    score: number;
    message: string;
    details?: Record<string, unknown>;
}

export interface IOracle {
    readonly type: string;
    evaluate(input: OracleInput, config: OracleConfig): Promise<OracleResult>;
}
