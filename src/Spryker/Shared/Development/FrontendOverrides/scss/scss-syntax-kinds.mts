export const SCSS_SYNTAX_KINDS = {
    builtinModuleUse: 'builtin-module-use',
    moduleUse: 'module-use',
    mapGetFunction: 'map-get-function',
    valueNotation: 'value-notation',
    comments: 'comments',
    whitespace: 'whitespace',
} as const;

export type ScssSyntaxKind = (typeof SCSS_SYNTAX_KINDS)[keyof typeof SCSS_SYNTAX_KINDS];

export const SCSS_SYNTAX_KIND_ORDER: readonly ScssSyntaxKind[] = Object.values(SCSS_SYNTAX_KINDS);

const SCSS_SYNTAX_KIND_DESCRIPTIONS: Record<ScssSyntaxKind, string> = {
    [SCSS_SYNTAX_KINDS.builtinModuleUse]: 'a built-in Sass module (sass:meta, sass:map) is loaded',
    [SCSS_SYNTAX_KINDS.moduleUse]: 'the file loads its own settings and helpers with @use',
    [SCSS_SYNTAX_KINDS.mapGetFunction]: 'map-get( is written map.get(',
    [SCSS_SYNTAX_KINDS.valueNotation]:
        'the same values are written in another notation (color names, trailing commas, quotes, leading zeros)',
    [SCSS_SYNTAX_KINDS.comments]: 'comments changed',
    [SCSS_SYNTAX_KINDS.whitespace]: 'whitespace and punctuation changed',
};

export const describeSyntaxOnlyReason = (kinds: readonly ScssSyntaxKind[]): string =>
    `The core change is syntax only: ${kinds.map((kind) => SCSS_SYNTAX_KIND_DESCRIPTIONS[kind]).join('; ')}, which changes no compiled CSS.`;
