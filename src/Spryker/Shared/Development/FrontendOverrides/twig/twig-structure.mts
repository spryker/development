export const TWIG_STRUCTURE_SCHEMA_VERSION = 1;

export interface TwigTemplateSource {
    id: string;
    source: string;
}

export interface TwigBlockStructure {
    name: string;
    firstLine: number;
    lastLine: number;
    parentBlock: string | null;
    scope: string;
    embedded: boolean;
    declaredConditionally: boolean;
    callsParent: boolean;
    callsParentConditionally: boolean;
    callsBlockFunction: Array<string | null>;
    readsVariables: string[];
}

export interface TwigAssignmentStructure {
    variable: string;
    firstLine: number;
    lastLine: number;
    parentBlock: string | null;
    readsItself: boolean;
}

export interface TwigTemplateStructure {
    id: string;
    extendsTemplate: string | null;
    extendsNamespace: string | null;
    blocks: TwigBlockStructure[];
    assignments: TwigAssignmentStructure[];
    error: string | null;
}

export type TwigStructureReader = (templates: TwigTemplateSource[]) => Promise<TwigTemplateStructure[]>;
