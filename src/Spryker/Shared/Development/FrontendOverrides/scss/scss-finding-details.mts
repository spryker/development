import type { CoreChangePresence } from '../analysis/core-change-presence.mts';
import type { ScssPlacement } from './scss-placement.mts';
import type { ScssChange } from './scss-statements.mts';
import type { ScssSyntaxKind } from './scss-syntax-kinds.mts';

export interface ScssOutweighingRule {
    selector: string;
    property: string;
    value: string;
    line: number | null;
}

export interface ScssDeclarationChange extends ScssChange {
    projectSetsProperty: boolean;
    projectValue: string | null;
    projectLine?: number | null;
    outweighedBy?: ScssOutweighingRule;
    presence: CoreChangePresence;
}

export interface ScssFindingDetails {
    placement: ScssPlacement;
    declarationChanges: ScssDeclarationChange[];
    syntaxKinds: ScssSyntaxKind[];
    baseHooks: string[];
}
