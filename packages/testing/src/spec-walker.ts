/**
 * ComponentSpec walker for `@askskip/testing`.
 *
 * Recursively walks a delivered ComponentSpec and its `dependencies[]`, extracting:
 * - Every declared query in `dataRequirements.queries[]` (deduplicated by `categoryPath/name`).
 * - A structured digest for the rubric judge (omitting component `code` per §6.1).
 */

export interface SpecQueryParameter {
    name: string;
    type?: string;
    isRequired?: boolean;
    defaultValue?: unknown;
    description?: string;
    sampleValue?: unknown;
    testValue?: unknown;
}

export interface SpecQueryRef {
    name: string;
    categoryPath: string;
    sql?: string;
    parameters: SpecQueryParameter[];
    compositionDependencies: Record<string, unknown>[];
}

export interface ComponentSpecDigest {
    name: string;
    description: string;
    functionalRequirements: string;
    mode?: string;
    queries: SpecQueryRef[];
}

export interface ComponentSpecLike {
    name?: string;
    title?: string;
    description?: string;
    functionalRequirements?: string;
    code?: string;
    dataRequirements?: {
        mode?: string;
        description?: string;
        queries?: Array<{
            name?: string;
            categoryPath?: string;
            sql?: string;
            newQuerySQL?: string;
            parameters?: SpecQueryParameter[];
            compositionDependencies?: Record<string, unknown>[];
        }>;
    };
    dependencies?: ComponentSpecLike[];
}

/**
 * Extracts a ComponentSpec from an agent eval's `actualOutput` (checking `payload`,
 * `componentSpec`, `spec`, or the top-level object itself).
 */
export function ExtractComponentSpec(actualOutput: unknown): ComponentSpecLike | null {
    if (!actualOutput || typeof actualOutput !== 'object' || Array.isArray(actualOutput)) {
        return null;
    }
    const obj = actualOutput as Record<string, unknown>;
    const candidates: unknown[] = [
        obj.payload && typeof obj.payload === 'object' ? (obj.payload as Record<string, unknown>).componentSpec : undefined,
        obj.payload && typeof obj.payload === 'object' ? (obj.payload as Record<string, unknown>).spec : undefined,
        obj.payload,
        obj.componentSpec,
        obj.spec,
        obj,
    ];
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
        const spec = candidate as ComponentSpecLike;
        if (spec.dataRequirements || spec.dependencies || spec.functionalRequirements || (spec.name && (spec.description || spec.code))) {
            return spec;
        }
    }
    return null;
}

/**
 * Recursively collects all `dataRequirements.queries[]` across a ComponentSpec and its
 * nested `dependencies[]`, deduplicating by case-insensitive `categoryPath/name`.
 */
export function WalkSpecQueries(spec: ComponentSpecLike | null | undefined): SpecQueryRef[] {
    if (!spec) return [];
    const seen = new Set<string>();
    const collected: SpecQueryRef[] = [];

    const visit = (node: ComponentSpecLike, visitedNodes: Set<ComponentSpecLike>): void => {
        if (visitedNodes.has(node)) return;
        visitedNodes.add(node);

        const queries = node.dataRequirements?.queries;
        if (Array.isArray(queries)) {
            for (const q of queries) {
                const name = typeof q?.name === 'string' ? q.name.trim() : '';
                if (!name) continue;
                const categoryPath = typeof q.categoryPath === 'string' ? q.categoryPath.trim() : '';
                const key = `${categoryPath}/${name}`.toLowerCase();
                if (seen.has(key)) continue;
                seen.add(key);
                collected.push({
                    name,
                    categoryPath,
                    sql: typeof q.newQuerySQL === 'string' ? q.newQuerySQL : typeof q.sql === 'string' ? q.sql : undefined,
                    parameters: Array.isArray(q.parameters) ? q.parameters : [],
                    compositionDependencies: Array.isArray(q.compositionDependencies) ? q.compositionDependencies : [],
                });
            }
        }

        if (Array.isArray(node.dependencies)) {
            for (const dep of node.dependencies) {
                if (dep && typeof dep === 'object') {
                    visit(dep, visitedNodes);
                }
            }
        }
    };

    visit(spec, new Set<ComponentSpecLike>());
    return collected;
}

/**
 * Builds a judge-ready digest of a ComponentSpec, intentionally omitting component `code`.
 */
export function BuildComponentSpecDigest(spec: ComponentSpecLike | null | undefined): ComponentSpecDigest | null {
    if (!spec) return null;
    return {
        name: spec.name ?? spec.title ?? '(unnamed component)',
        description: spec.description ?? '',
        functionalRequirements: spec.functionalRequirements ?? '',
        mode: spec.dataRequirements?.mode,
        queries: WalkSpecQueries(spec),
    };
}
