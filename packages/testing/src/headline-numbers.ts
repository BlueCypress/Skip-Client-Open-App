/**
 * Headline-number checks (E1 step 2, plans/data-expert-planning-hardening.md §5).
 *
 * The LLM judge passes wrong numbers (a run rate off by half, a top-10 with 3 of 10 members different, scored 5). A case
 * declares a few headline numbers in its `.eval.json` (`headlineNumbers`): each names an optimal query and what to read
 * from it (a scalar, a column total, a row count, the value at a key, the top-N keys) with a tolerance. This module
 * computes each from the optimal query's rows, finds the same number in the candidate's delivered queries, and grades it.
 *
 * Code only: the rows and the numbers never reach the judge (judge-redaction.ts). Finding the candidate's number is
 * deliberately conservative: a column matches by name (case and punctuation ignored) or by the case's declared mapping,
 * and a number no candidate query carries is reported `not-found`, never guessed. Pure: no network, no LLM.
 */

// ---------------------------------------------------------------------------
// Declaration (the `headlineNumbers` list of an eval case file)
// ---------------------------------------------------------------------------

/** One condition on a row: a literal value, a year or month relative to the run date, or the largest/smallest value. */
export interface HeadlineRowSelector {
    column: string; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    equals?: string | number | boolean; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** A case-insensitive regular expression on the value, for labels worded differently ("Events" / "Event Registration"). */
    matches?: string; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** The row whose value is the year `yearsAgo` before the run date's (a year number or a date). */
    yearsAgo?: number; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** The row whose value falls in the month `monthsAgo` before the run date's (a date or `YYYY-MM`). */
    monthsAgo?: number; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    extreme?: 'max' | 'min'; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
}

/** What to read from a query's rows. */
export type HeadlineMeasure =
    /** The value of `column` in a one-row result. */
    | { kind: 'scalar'; column: string } // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** The sum of `column` over the rows (those matching `where`, when given). */
    | { kind: 'total'; column: string; where?: HeadlineRowSelector[] } // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** The number of rows, or of distinct values of `distinct` (rows matching `where`, when given). */
    | { kind: 'count'; distinct?: string; where?: HeadlineRowSelector[] } // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** The value of `column` in the one row `at` selects. */
    | { kind: 'valueAt'; column: string; at: HeadlineRowSelector[] } // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** The `n` values of `key` with the highest `orderBy`. */
    | { kind: 'topKeys'; key: string; orderBy: string; n: number }; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)

/** Numbers pass within `max(absolute, relative × |optimal|)` (exact when neither is given); top-N sets by `minOverlap` (default n). */
export interface HeadlineTolerance {
    relative?: number; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    absolute?: number; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    minOverlap?: number; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
}

/** Where the candidate's number is, when the case states it. Regular expressions are case-insensitive. */
export interface HeadlineCandidateMapping {
    /** Search only candidate queries whose name matches (also lets a query with required parameters be searched). */
    query?: string; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** Optimal column name → regular expression on the candidate's column names, for columns named differently. */
    columns?: Record<string, string>; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** Optimal columns a candidate query must also have to be searched (its grain, e.g. the group key). */
    withColumns?: string[]; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
}

export interface HeadlineNumberDeclaration {
    label: string; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /** The optimal query's name, exactly. */
    query: string; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    measure: HeadlineMeasure; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    tolerance?: HeadlineTolerance; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    candidate?: HeadlineCandidateMapping; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /**
     * Reference SQL (read-only SELECT, no parameters) the optimal number is read from, for a case whose optimal reuses a
     * catalog query instead of delivering its own; `query` then only names it.
     */
    sql?: string; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    /**
     * Variants the case's rulebook accepts (all members instead of active members, "if stated"), each the same measure
     * over its own reference SQL. A candidate within tolerance of one passes, and the result names the variant.
     */
    alternatives?: HeadlineAlternative[]; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
}

export interface HeadlineAlternative {
    label: string; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
    sql: string; // case-violation-ok-legacy-back-compat: eval case files on disk (headlineNumbers)
}

export interface HeadlineComputeOptions {
    /**
     * The candidate answered in views mode (entity views aggregated in the browser) and delivered no query: its numbers
     * are not in any query, so each is reported `unchecked`, not `not-found`.
     */
    CandidateDeliversViewsOnly?: boolean;
}

// ---------------------------------------------------------------------------
// Inputs and results
// ---------------------------------------------------------------------------

export type HeadlineCell = string | number | boolean | null;
export type HeadlineRow = Record<string, HeadlineCell>;

/** One query's rows as run in its default state. `Rows` is null when the run failed. */
export interface HeadlineQueryRows {
    Name: string;
    Rows: HeadlineRow[] | null;
    HasRequiredParameters: boolean;
    /** The run hit its row cap: totals and counts over it are not measurements. */
    Capped?: boolean;
    Error?: string;
}

export type HeadlineValue = number | string[];
/** `unchecked`: the optimal side could not produce the number (a harness problem, excluded from the share). */
export type HeadlineStatus = 'pass' | 'fail' | 'not-found' | 'unchecked';

export interface HeadlineMatch {
    Query: string;
    Columns: Record<string, string>;
    Value: HeadlineValue | null;
    WithinTolerance: boolean;
    /** The accepted variant (`alternatives`) the value matches, when it matches one and not the optimal. */
    MatchedVariant?: string;
}

/** A value the candidate may match: the optimal's (no label) or an accepted variant's. */
interface AcceptedValue {
    Label?: string;
    Value: HeadlineValue;
}

export interface HeadlineNumberResult {
    Label: string;
    Query: string;
    Kind: HeadlineMeasure['kind'];
    Optimal: HeadlineValue | null;
    Candidate: HeadlineValue | null;
    CandidateQuery?: string;
    Status: HeadlineStatus;
    Detail: string;
    /** Every candidate query that carries the number, with its value. */
    Matches: HeadlineMatch[];
    /** The accepted variants' values, when the case declares any. */
    Variants?: Array<{ Label: string; Value: HeadlineValue }>;
}

export interface HeadlineSummary {
    Declared: number;
    Pass: number;
    Fail: number;
    NotFound: number;
    Unchecked: number;
    /** Pass / (pass + fail + not-found); null when nothing was checked. */
    Share: number | null;
}

// ---------------------------------------------------------------------------
// Reading values
// ---------------------------------------------------------------------------

/** Column name → the row key that holds it, resolved per query. */
type ColumnMap = Record<string, string>;

const normalize = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

function toNumber(cell: HeadlineCell | undefined): number | null {
    if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
    if (typeof cell === 'boolean') return cell ? 1 : 0;
    if (typeof cell !== 'string' || !cell.trim()) return null;
    const value = Number(cell.trim());
    return Number.isFinite(value) ? value : null;
}

const keyText = (cell: HeadlineCell | undefined): string => (cell === null || cell === undefined ? '' : String(cell).trim().toLowerCase());

function yearOf(cell: HeadlineCell | undefined): number | null {
    const n = toNumber(cell ?? null);
    if (n !== null && Number.isInteger(n) && n >= 1900 && n <= 2200) return n;
    const match = typeof cell === 'string' ? cell.match(/^(\d{4})-\d{2}/) : null;
    return match ? Number(match[1]) : null;
}

function monthOf(cell: HeadlineCell | undefined): string | null {
    const match = typeof cell === 'string' ? cell.match(/^(\d{4}-\d{2})/) : null;
    return match ? match[1] : null;
}

function monthsBefore(now: Date, months: number): string {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function compareCells(a: HeadlineCell | undefined, b: HeadlineCell | undefined): number {
    const x = toNumber(a ?? null);
    const y = toNumber(b ?? null);
    if (x !== null && y !== null) return x - y;
    return keyText(a).localeCompare(keyText(b));
}

/** The rows one selector keeps. */
function applySelector(rows: HeadlineRow[], selector: HeadlineRowSelector, key: string, now: Date): HeadlineRow[] {
    if (selector.extreme) {
        const sorted = rows.filter(r => r[key] !== null && r[key] !== undefined).sort((a, b) => compareCells(a[key], b[key]));
        const pick = selector.extreme === 'max' ? sorted[sorted.length - 1] : sorted[0];
        return pick ? rows.filter(r => compareCells(r[key], pick[key]) === 0) : [];
    }
    if (selector.yearsAgo !== undefined) return rows.filter(r => yearOf(r[key]) === now.getUTCFullYear() - selector.yearsAgo!);
    if (selector.monthsAgo !== undefined) return rows.filter(r => monthOf(r[key]) === monthsBefore(now, selector.monthsAgo!));
    if (selector.matches !== undefined) {
        const pattern = new RegExp(selector.matches, 'i');
        return rows.filter(r => r[key] !== null && r[key] !== undefined && pattern.test(String(r[key])));
    }
    const wanted = keyText(selector.equals ?? null);
    return rows.filter(r => keyText(r[key]) === wanted || (toNumber(r[key]) !== null && toNumber(r[key]) === toNumber(selector.equals ?? null)));
}

function selectRows(rows: HeadlineRow[], selectors: HeadlineRowSelector[] | undefined, columns: ColumnMap, now: Date): HeadlineRow[] {
    return (selectors ?? []).reduce((kept, s) => applySelector(kept, s, columns[s.column], now), rows);
}

/** The measure over rows, or a reason it cannot be read. */
function readMeasure(measure: HeadlineMeasure, rows: HeadlineRow[], columns: ColumnMap, now: Date): HeadlineValue | string {
    switch (measure.kind) {
        case 'scalar':
            if (rows.length !== 1) return `${rows.length} rows, not one`;
            return toNumber(rows[0][columns[measure.column]]) ?? `${measure.column} is not a number`;
        case 'total':
            return selectRows(rows, measure.where, columns, now).reduce((sum, r) => sum + (toNumber(r[columns[measure.column]]) ?? 0), 0);
        case 'count': {
            const kept = selectRows(rows, measure.where, columns, now);
            return measure.distinct ? new Set(kept.map(r => keyText(r[columns[measure.distinct!]]))).size : kept.length;
        }
        case 'valueAt': {
            const kept = selectRows(rows, measure.at, columns, now);
            if (kept.length !== 1) return `${kept.length} rows at the key, not one`;
            return toNumber(kept[0][columns[measure.column]]) ?? `${measure.column} is not a number`;
        }
        case 'topKeys':
            if (!columns[measure.orderBy] && rows.length > measure.n) return `no ${measure.orderBy} column to rank ${rows.length} rows by`;
            return topKeys(rows, columns[measure.key], columns[measure.orderBy], measure.n);
    }
}

/** The first `n` keys ranked by `orderBy` (highest first); a query of at most `n` rows without that column is its own top-N. */
function topKeys(rows: HeadlineRow[], key: string, orderBy: string | undefined, n: number): string[] {
    const ranked = orderBy ? [...rows].sort((a, b) => compareCells(b[orderBy], a[orderBy])) : rows;
    return ranked.slice(0, n).map(r => keyText(r[key]));
}

/** The optimal's top-N with ties: every key ranked at or above the n-th key's value, so a different tie-break still counts. */
function topKeysWithTies(rows: HeadlineRow[], key: string, orderBy: string, n: number): string[] {
    const ranked = [...rows].sort((a, b) => compareCells(b[orderBy], a[orderBy]));
    const cutoff = ranked[Math.min(n, ranked.length) - 1]?.[orderBy];
    return ranked.filter((r, i) => i < n || compareCells(r[orderBy], cutoff) === 0).map(r => keyText(r[key]));
}

/** The columns a measure reads (the ranking column of a top-N is optional on the candidate side). */
function measureColumns(declaration: HeadlineNumberDeclaration): { Required: string[]; Optional: string[] } {
    const m = declaration.measure;
    const selectors = m.kind === 'valueAt' ? m.at : m.kind === 'total' || m.kind === 'count' ? (m.where ?? []) : [];
    const own = m.kind === 'topKeys' ? [m.key] : m.kind === 'count' ? (m.distinct ? [m.distinct] : []) : [m.column];
    return {
        Required: [...new Set([...own, ...selectors.map(s => s.column), ...(declaration.candidate?.withColumns ?? [])])],
        Optional: m.kind === 'topKeys' ? [m.orderBy] : [],
    };
}

// ---------------------------------------------------------------------------
// Resolving columns
// ---------------------------------------------------------------------------

/** Exact names on the optimal side; a missing column leaves the map without it. */
function optimalColumns(rows: HeadlineRow[], names: string[]): ColumnMap {
    const present = Object.keys(rows[0] ?? {});
    return Object.fromEntries(names.map(n => [n, present.find(p => p === n) ?? present.find(p => normalize(p) === normalize(n))]).filter(e => !!e[1]));
}

/** A candidate column for an optimal one: the case's mapping when it has one, otherwise the same name. */
function candidateColumn(name: string, present: string[], mapping: HeadlineCandidateMapping | undefined): string | undefined {
    const pattern = mapping?.columns?.[name];
    if (pattern) return present.find(p => new RegExp(pattern, 'i').test(p));
    return present.find(p => normalize(p) === normalize(name));
}

function columnsOf(rows: HeadlineRow[]): string[] {
    return [...new Set(rows.flatMap(r => Object.keys(r)))];
}

// ---------------------------------------------------------------------------
// Grading
// ---------------------------------------------------------------------------

/** How many of the candidate's keys are in the optimal's top-N (ties included), at most N. */
function keyOverlap(optimal: string[], candidate: string[]): number {
    const ours = new Set(optimal);
    return new Set(candidate.filter(k => ours.has(k))).size;
}

function withinTolerance(optimal: HeadlineValue, candidate: HeadlineValue, declaration: HeadlineNumberDeclaration): boolean {
    const tolerance = declaration.tolerance;
    if (Array.isArray(optimal) || Array.isArray(candidate)) {
        if (!Array.isArray(optimal) || !Array.isArray(candidate)) return false;
        const n = declaration.measure.kind === 'topKeys' ? declaration.measure.n : optimal.length;
        return keyOverlap(optimal, candidate) >= (tolerance?.minOverlap ?? n);
    }
    const allowed = Math.max(tolerance?.absolute ?? 0, (tolerance?.relative ?? 0) * Math.abs(optimal));
    return Math.abs(candidate - optimal) <= allowed + 1e-9;
}

/** Candidate queries that can be searched for this number: ran fully, carry every required column, match the mapping. */
/** The first accepted value the candidate's is within tolerance of (the optimal first), or null. */
function matchAccepted(value: HeadlineValue, accepted: AcceptedValue[], declaration: HeadlineNumberDeclaration): AcceptedValue | null {
    return accepted.find(a => withinTolerance(a.Value, value, declaration)) ?? null;
}

function candidateMatches(declaration: HeadlineNumberDeclaration, accepted: AcceptedValue[], candidates: HeadlineQueryRows[], now: Date): HeadlineMatch[] {
    const { Required, Optional } = measureColumns(declaration);
    const nameFilter = declaration.candidate?.query ? new RegExp(declaration.candidate.query, 'i') : null;
    const matches: HeadlineMatch[] = [];
    for (const q of candidates) {
        if (!q.Rows || q.Capped || (nameFilter ? !nameFilter.test(q.Name) : q.HasRequiredParameters)) continue;
        const present = columnsOf(q.Rows);
        const columns: ColumnMap = {};
        for (const name of [...Required, ...Optional]) {
            const found = candidateColumn(name, present, declaration.candidate);
            if (found) columns[name] = found;
        }
        if (Required.length === 0 && !nameFilter) continue;
        if (Required.some(name => !columns[name])) continue;
        const value = readMeasure(declaration.measure, q.Rows, columns, now);
        if (typeof value === 'string') continue;
        const hit = matchAccepted(value, accepted, declaration);
        matches.push({ Query: q.Name, Columns: columns, Value: value, WithinTolerance: !!hit, ...(hit?.Label ? { MatchedVariant: hit.Label } : {}) });
    }
    return matches;
}

function unchecked(declaration: HeadlineNumberDeclaration, detail: string): HeadlineNumberResult {
    return { Label: declaration.label, Query: declaration.query, Kind: declaration.measure.kind, Optimal: null, Candidate: null, Status: 'unchecked', Detail: `optimal: ${detail}`, Matches: [] };
}

/** The number from a reference query (the optimal's, or an accepted variant's), or why it could not be read. */
function optimalValue(declaration: HeadlineNumberDeclaration, optimal: HeadlineQueryRows[], now: Date, name: string = declaration.query): HeadlineValue | string {
    const query = optimal.find(q => q.Name === name);
    if (!query) return `no optimal query named "${name}"`;
    if (!query.Rows) return `query failed: ${query.Error ?? 'no rows'}`;
    if (query.Capped) return 'the run hit its row cap';
    const { Required, Optional } = measureColumns(declaration);
    const own = Required.filter(c => !(declaration.candidate?.withColumns ?? []).includes(c));
    const columns = optimalColumns(query.Rows, [...own, ...Optional]);
    const missing = query.Rows.length ? [...own, ...Optional].filter(c => !columns[c]) : [];
    if (missing.length) return `columns not in the result: ${missing.join(', ')}`;
    const m = declaration.measure;
    if (m.kind === 'topKeys') return topKeysWithTies(query.Rows, columns[m.key], columns[m.orderBy], m.n);
    return readMeasure(m, query.Rows, columns, now);
}

const show = (v: HeadlineValue | null): string => (v === null ? 'none' : Array.isArray(v) ? `${v.length} keys` : String(Math.round(v * 100) / 100));

/** One candidate value against the optimal, as the detail line says it. */
function describe(match: HeadlineMatch, optimal: HeadlineValue): string {
    const value = match.Value;
    const variant = match.MatchedVariant ? ` (matches the accepted variant "${match.MatchedVariant}")` : '';
    if (Array.isArray(value) && Array.isArray(optimal)) return `${keyOverlap(optimal, value)} of ${value.length} keys in the optimal's top ${optimal.length === value.length ? value.length : `(${optimal.length} with ties)`}${variant}`;
    return `${show(value)} vs optimal ${show(optimal)}${variant}`;
}

function grade(declaration: HeadlineNumberDeclaration, optimal: HeadlineValue, matches: HeadlineMatch[]): HeadlineNumberResult {
    const base = { Label: declaration.label, Query: declaration.query, Kind: declaration.measure.kind, Optimal: optimal, Matches: matches };
    if (matches.length === 0) return { ...base, Candidate: null, Status: 'not-found', Detail: 'no delivered query carries this number' };
    const first = matches.find(m => !m.WithinTolerance) ?? matches[0];
    const pass = matches.every(m => m.WithinTolerance);
    const detail = matches.length === 1
        ? `${first.Query}: ${describe(first, optimal)}`
        : `${matches.length} delivered queries carry it: ${matches.map(m => `${m.Query}: ${describe(m, optimal)}`).join('; ')}`;
    return { ...base, Candidate: first.Value, CandidateQuery: first.Query, Status: pass ? 'pass' : 'fail', Detail: detail };
}

/** Each declared headline number, from the optimal queries' rows and the candidate's delivered queries' rows. */
export function ComputeHeadlineNumbers(
    declarations: HeadlineNumberDeclaration[],
    optimal: HeadlineQueryRows[],
    candidate: HeadlineQueryRows[],
    now: Date,
    options: HeadlineComputeOptions = {}
): HeadlineNumberResult[] {
    return declarations.map(declaration => {
        const value = optimalValue(declaration, optimal, now);
        if (typeof value === 'string') return unchecked(declaration, value);
        if (options.CandidateDeliversViewsOnly && candidate.length === 0) {
            return { ...unchecked(declaration, ''), Optimal: value, Detail: 'the candidate delivered views and no query: its numbers are computed in the browser' };
        }
        const variants = variantValues(declaration, optimal, now);
        const accepted: AcceptedValue[] = [{ Value: value }, ...variants];
        const result = grade(declaration, value, candidateMatches(declaration, accepted, candidate, now));
        return variants.length ? { ...result, Variants: variants } : result;
    });
}

/** The accepted variants' values; a variant whose reference cannot be read is left out. */
function variantValues(declaration: HeadlineNumberDeclaration, optimal: HeadlineQueryRows[], now: Date): Array<{ Label: string; Value: HeadlineValue }> {
    const values: Array<{ Label: string; Value: HeadlineValue }> = [];
    for (const alt of declaration.alternatives ?? []) {
        const value = optimalValue(declaration, optimal, now, alt.label);
        if (typeof value !== 'string') values.push({ Label: alt.label, Value: value });
    }
    return values;
}

export function SummarizeHeadlineNumbers(results: HeadlineNumberResult[]): HeadlineSummary {
    return CountHeadlineStatuses(results.map(r => r.Status));
}

/** The counts and share of a list of statuses (a run's, a case's or a suite's). */
export function CountHeadlineStatuses(statuses: HeadlineStatus[]): HeadlineSummary {
    const count = (status: HeadlineStatus) => statuses.filter(s => s === status).length;
    const checked = count('pass') + count('fail') + count('not-found');
    return {
        Declared: statuses.length, Pass: count('pass'), Fail: count('fail'), NotFound: count('not-found'), Unchecked: count('unchecked'),
        Share: checked ? count('pass') / checked : null,
    };
}

// ---------------------------------------------------------------------------
// Parsing the declaration (it arrives as JSON from the case file)
// ---------------------------------------------------------------------------

const MEASURE_KINDS: ReadonlySet<string> = new Set(['scalar', 'total', 'count', 'valueAt', 'topKeys']);

type JSONRecord = Record<string, string | number | boolean | null | object>;

const isRecord = (value: object | string | number | boolean | null | undefined): value is JSONRecord =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

function requireText(record: JSONRecord, field: string, where: string): void {
    if (typeof record[field] !== 'string' || !(record[field] as string).trim()) throw new Error(`${where}: "${field}" must be a non-empty string`);
}

function checkSelectors(value: JSONRecord[string] | undefined, where: string, required: boolean): void {
    if (value === undefined && !required) return;
    if (!Array.isArray(value) || (required && value.length === 0)) throw new Error(`${where}: must be a list of row selectors`);
    for (const selector of value) {
        if (!isRecord(selector)) throw new Error(`${where}: a row selector must be an object`);
        requireText(selector, 'column', where);
    }
}

function checkMeasure(measure: JSONRecord[string] | undefined, where: string): void {
    if (!isRecord(measure)) throw new Error(`${where}: "measure" must be an object`);
    const kind = measure.kind;
    if (typeof kind !== 'string' || !MEASURE_KINDS.has(kind)) throw new Error(`${where}: measure "kind" must be one of ${[...MEASURE_KINDS].join(', ')}`);
    if (kind === 'scalar' || kind === 'total' || kind === 'valueAt') requireText(measure, 'column', `${where} measure`);
    if (kind === 'valueAt') checkSelectors(measure.at, `${where} measure "at"`, true);
    if (kind === 'total' || kind === 'count') checkSelectors(measure.where, `${where} measure "where"`, false);
    if (kind === 'topKeys') {
        requireText(measure, 'key', `${where} measure`);
        requireText(measure, 'orderBy', `${where} measure`);
        if (typeof measure.n !== 'number' || measure.n < 1) throw new Error(`${where}: topKeys "n" must be a positive number`);
    }
}

function checkAlternatives(value: JSONRecord[string] | undefined, where: string): void {
    if (value === undefined) return;
    if (!Array.isArray(value)) throw new Error(`${where}: "alternatives" must be a list`);
    for (const alt of value) {
        if (!isRecord(alt)) throw new Error(`${where}: an alternative must be an object`);
        requireText(alt, 'label', `${where} alternative`);
        requireText(alt, 'sql', `${where} alternative`);
    }
}

/**
 * The case's `headlineNumbers`, checked. Throws a message naming the bad entry: a malformed declaration must not pass
 * silently as "no headline numbers".
 */
export function ParseHeadlineDeclarations(value: object | null | undefined): HeadlineNumberDeclaration[] {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) throw new Error('headlineNumbers must be a list');
    value.forEach((entry: JSONRecord[string], i: number) => {
        const where = `headlineNumbers[${i}]`;
        if (!isRecord(entry)) throw new Error(`${where}: must be an object`);
        requireText(entry, 'label', where);
        requireText(entry, 'query', where);
        checkMeasure(entry.measure, where);
        if (entry.candidate !== undefined && !isRecord(entry.candidate)) throw new Error(`${where}: "candidate" must be an object`);
        if (entry.sql !== undefined) requireText(entry, 'sql', where);
        checkAlternatives(entry.alternatives, where);
    });
    return value as HeadlineNumberDeclaration[];
}
