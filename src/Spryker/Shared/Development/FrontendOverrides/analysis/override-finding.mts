import type { CoreChangePresence } from './core-change-presence.mts';
import type { DiffHunk } from './core-differ.mts';
import type { AppliedReviewDecision } from './review-decisions.mts';
import type { ListedStatus, OverrideForm } from './override-status.mts';
import type { ScssFindingDetails } from '../scss/scss-finding-details.mts';

export interface ReplacedVariable {
    name: string;
    blockName: string;
    line: number;
}

export interface ClassifiedHunk {
    hunk: DiffHunk;
    coreBlockNames: string[];
    replacingBlockNames: string[];
    replacedVariables?: ReplacedVariable[];
    reachesProject: boolean;
    presence?: CoreChangePresence;
}

interface CoreSource {
    before: string;
    after: string;
}

export interface OverrideFinding {
    projectPath: string;
    corePath: string;
    packageName: string;
    previousPackageName: string | null;
    versionFrom: string | null;
    versionTo: string | null;
    kind: OverrideForm;
    status: ListedStatus;
    blocks: string[];
    members: string[];
    scss: ScssFindingDetails | null;
    hunks: ClassifiedHunk[];
    mergesCleanly: boolean | null;
    projectFileChanged: boolean;
    message: string | null;
    warnings: string[];
    coreSource?: CoreSource;
    reviewDecisions?: AppliedReviewDecision[];
    outdatedDecisions?: AppliedReviewDecision[];
    projectFileHash?: string;
    blockLines?: Record<string, number>;
}
