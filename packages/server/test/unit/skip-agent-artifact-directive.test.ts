/**
 * @fileoverview SkipProxyAgent must forward Skip's artifactRequest to the MJ framework as an
 * artifactDirective on BOTH response phases (#529). Without it, MJ versions whatever
 * sourceArtifactId the client sent — a new-topic build becomes vN of the previous artifact.
 */
import { describe, it, expect, vi } from 'vitest';
import { SkipResponsePhase } from '@askskip/types';
import type {
    SkipAPIAnalysisCompleteResponse,
    SkipAPIClarifyingQuestionResponse,
    SkipAPIArtifactRequest,
} from '@askskip/types';

vi.mock('@memberjunction/ai-agents', () => ({ BaseAgent: class MockBaseAgent {} }));
vi.mock('@memberjunction/global', () => ({ RegisterClass: () => (target: unknown) => target }));
vi.mock('@memberjunction/core', () => ({ LogStatus: vi.fn(), LogError: vi.fn(), RunView: class {}, UserInfo: class {} }));
vi.mock('@memberjunction/data-context', () => ({ DataContext: class {} }));
vi.mock('./skip-sdk.js', () => ({ SkipSDK: class {} }));

import { SkipProxyAgent, mapArtifactRequestToDirective, requirementsSummary } from '../../src/skip-agent.js';

type Directive = { behavior: string; targetArtifactId?: string; name?: string; description?: string } | undefined;
type Handlers = {
    handleAnalysisComplete(r: SkipAPIAnalysisCompleteResponse): { step: string; artifactDirective?: Directive };
    handleClarifyingQuestion(r: SkipAPIClarifyingQuestionResponse): { step: string; artifactDirective?: Directive; newPayload?: unknown };
};

const DRAFT_PRD = '# Entity Catalog Explorer\n\nBrowse every entity Skip can see,\nwith its fields.\n\n## Mockup\n\n<div>mockup</div>';
const DRAFT_SUMMARY = 'Browse every entity Skip can see, with its fields.';

const NEW: SkipAPIArtifactRequest = { action: 'new_artifact', name: 'Entity Catalog Explorer', description: 'Schema explorer' };
const VERSION: SkipAPIArtifactRequest = { action: 'new_artifact_version', artifactId: 'art-A', name: 'AI Operations Dashboard', description: 'v3' };

function agent(): Handlers {
    return new SkipProxyAgent() as unknown as Handlers;
}

function analysisComplete(extra: Partial<SkipAPIAnalysisCompleteResponse>): SkipAPIAnalysisCompleteResponse {
    return {
        success: true,
        responsePhase: SkipResponsePhase.analysis_complete,
        messages: [{ role: 'system', content: 'Built it', conversationDetailID: 'cd-1' }],
        componentOptions: [{ option: { name: 'EntityCatalogExplorer', title: 'Entity Catalog Explorer' }, AIRank: 1, AIRankExplanation: '' }],
        ...extra,
    } as unknown as SkipAPIAnalysisCompleteResponse;
}

function clarifying(extra: Partial<SkipAPIClarifyingQuestionResponse>): SkipAPIClarifyingQuestionResponse {
    return {
        success: true,
        responsePhase: SkipResponsePhase.clarifying_question,
        messages: [],
        clarifyingQuestion: 'Review the PRD',
        payload: { name: 'EntityCatalogExplorer', functionalRequirements: DRAFT_PRD },
        ...extra,
    } as unknown as SkipAPIClarifyingQuestionResponse;
}

describe('mapArtifactRequestToDirective', () => {
    it('maps new_artifact to create-new with name/description', () => {
        expect(mapArtifactRequestToDirective(NEW)).toEqual({ behavior: 'create-new', name: 'Entity Catalog Explorer', description: 'Schema explorer' });
    });

    it('maps new_artifact_version to version-source with the target id', () => {
        expect(mapArtifactRequestToDirective(VERSION)).toEqual({ behavior: 'version-source', targetArtifactId: 'art-A', name: 'AI Operations Dashboard', description: 'v3' });
    });

    it('returns undefined for no request and nothing to name the artifact with', () => {
        expect(mapArtifactRequestToDirective(undefined)).toBeUndefined();
        expect(mapArtifactRequestToDirective(undefined, {})).toBeUndefined();
    });

    it('invents no name or description when neither Skip nor the component has one, so MJ names the artifact from its content', () => {
        const directive = mapArtifactRequestToDirective({ action: 'new_artifact' });
        expect(directive?.name).toBeUndefined();
        expect(directive?.description).toBeUndefined();
    });

    it('takes a name and description Skip left out from the component: its title, else its name', () => {
        const component = { name: 'TopMembers', title: 'Top Members', description: 'Members ranked by revenue' };
        expect(mapArtifactRequestToDirective({ action: 'new_artifact' }, component)).toEqual({ behavior: 'create-new', name: 'Top Members', description: 'Members ranked by revenue' });
        expect(mapArtifactRequestToDirective({ action: 'new_artifact' }, { name: 'TopMembers' })?.name).toBe('TopMembers');
        expect(mapArtifactRequestToDirective(VERSION, component)).toEqual({ behavior: 'version-source', targetArtifactId: 'art-A', name: 'AI Operations Dashboard', description: 'v3' });
    });

    it('names the artifact without targeting one when Skip sent no request: MJ still chooses what to version', () => {
        const directive = mapArtifactRequestToDirective(undefined, { name: 'TopMembers', title: 'Top Members', description: 'Members ranked by revenue' });
        expect(directive).toEqual({ behavior: 'version-source', name: 'Top Members', description: 'Members ranked by revenue' });
        expect(directive?.targetArtifactId).toBeUndefined();
    });
});

describe('requirementsSummary', () => {
    it('takes the opening paragraph after the title, joined into one line', () => {
        expect(requirementsSummary(DRAFT_PRD)).toBe(DRAFT_SUMMARY);
    });

    it('skips headings, the mockup and tables, and is undefined when there is no plain paragraph', () => {
        expect(requirementsSummary('## FUNC\n\n| a | b |\n\nFirst real text.\n\nMore.')).toBe('First real text.');
        expect(requirementsSummary('# Title\n\n<div>mockup</div>')).toBeUndefined();
        expect(requirementsSummary(undefined)).toBeUndefined();
    });

    it('cuts a long paragraph at a word boundary', () => {
        const summary = requirementsSummary(`# T\n\n${'word '.repeat(200)}`)!;
        expect(summary.length).toBeLessThanOrEqual(501);
        expect(summary.endsWith('word…')).toBe(true);
    });
});

describe('SkipProxyAgent artifact directive forwarding', () => {
    it('handleAnalysisComplete forwards the directive', () => {
        const step = agent().handleAnalysisComplete(analysisComplete({ artifactRequest: NEW }));
        expect(step.step).toBe('Success');
        expect(step.artifactDirective).toEqual({ behavior: 'create-new', name: 'Entity Catalog Explorer', description: 'Schema explorer' });
    });

    it('handleAnalysisComplete names the artifact from the chosen component when Skip sent no request, targeting nothing', () => {
        const step = agent().handleAnalysisComplete(analysisComplete({}));
        expect(step.artifactDirective).toEqual({ behavior: 'version-source', name: 'Entity Catalog Explorer' });
    });

    it('handleClarifyingQuestion forwards the directive alongside the draft payload', () => {
        const step = agent().handleClarifyingQuestion(clarifying({ artifactRequest: NEW }));
        expect(step.step).toBe('Chat');
        expect(step.newPayload).toMatchObject({ name: 'EntityCatalogExplorer' });
        expect(step.artifactDirective).toEqual({ behavior: 'create-new', name: 'Entity Catalog Explorer', description: 'Schema explorer' });
    });

    it('handleClarifyingQuestion forwards a version-source directive with the target', () => {
        const step = agent().handleClarifyingQuestion(clarifying({ artifactRequest: VERSION }));
        expect(step.artifactDirective).toMatchObject({ behavior: 'version-source', targetArtifactId: 'art-A' });
    });

    it('handleClarifyingQuestion names the artifact from the draft when Skip sent no request', () => {
        const step = agent().handleClarifyingQuestion(clarifying({}));
        expect(step.artifactDirective).toEqual({ behavior: 'version-source', name: 'EntityCatalogExplorer', description: DRAFT_SUMMARY });
    });

    it('handleClarifyingQuestion leaves artifactDirective absent when neither Skip nor the draft names anything', () => {
        const step = agent().handleClarifyingQuestion(clarifying({ payload: { functionalRequirements: '# Title\n\n## Mockup\n\n<div>x</div>' } } as Partial<SkipAPIClarifyingQuestionResponse>));
        expect('artifactDirective' in step).toBe(false);
    });
});
