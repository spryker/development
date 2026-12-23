const OPENING_BRACKETS = '([';
const CLOSING_BRACKETS = ')]';
const QUOTES = '\'"';
const SELECTOR_SEPARATOR = ',';
const PARENT_SELECTOR = '&';
const MODIFIER_SEPARATOR = '--';
const PARENT_INTERPOLATION_PATTERN = /#\{\s*&\s*\}/g;
const NAME_INTERPOLATION_PATTERN = /#\{\s*\$name\s*\}/g;
const INTERPOLATION_PATTERN = /#\{/;
const COMBINATOR_PATTERN = /[\s>+~]/;
const SIMPLE_SELECTOR_PATTERN = /::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?|\[[^\]]*\]|[.#]?[\w-]+|\*/g;
const PLACE_PSEUDO_CLASS_PATTERN = /^:(?:(?:first|last|only)-(?:child|of-type)|nth-[\w-]+\(.*\)|not\(.*\)|has\(.*\))$/;
const LEGACY_PSEUDO_ELEMENTS = [':before', ':after', ':first-line', ':first-letter'];
const FUNCTION_ARGUMENT_PATTERN = /^:(?:not|has|is)\((.*)\)$/;
const WEIGHTLESS_PSEUDO_CLASS_PATTERN = /^:where\(/;
const NOT_PATTERN = /^:not\((.*)\)$/;

export const SELECTOR_RELATIONS = {
    unrelated: 'unrelated',
    sameState: 'same-state',
    ignoresState: 'ignores-state',
} as const;

type SelectorRelation = (typeof SELECTOR_RELATIONS)[keyof typeof SELECTOR_RELATIONS];

type Specificity = [number, number, number];

interface SelectorCompound {
    classes: string[];
    conditions: string[];
    elements: string[];
}

export interface ResolvedSelector {
    ancestors: SelectorCompound[];
    target: SelectorCompound;
    specificity: Specificity;
}

const splitOutsideBrackets = (text: string, isSeparator: (character: string) => boolean): string[] => {
    const parts = [''];
    let depth = 0;
    let quote: string | null = null;

    for (const character of text) {
        if (quote !== null) {
            quote = character === quote ? null : quote;
        } else if (QUOTES.includes(character)) {
            quote = character;
        } else if (OPENING_BRACKETS.includes(character)) {
            depth++;
        } else if (CLOSING_BRACKETS.includes(character)) {
            depth--;
        } else if (depth === 0 && isSeparator(character)) {
            parts.push('');

            continue;
        }

        parts[parts.length - 1] += character;
    }

    return parts.map((part) => part.trim()).filter((part) => part !== '');
};

const splitSelectorList = (text: string): string[] =>
    splitOutsideBrackets(text, (character) => character === SELECTOR_SEPARATOR);

const nestSelector = (parent: string, nested: string): string => {
    const selector = nested.replace(PARENT_INTERPOLATION_PATTERN, parent);

    return selector.includes(PARENT_SELECTOR) ? selector.replaceAll(PARENT_SELECTOR, parent) : `${parent} ${selector}`;
};

export const expandSelectors = (
    selectorPath: readonly string[],
    componentSelector: string,
    parentSelectors: readonly string[],
): string[] =>
    selectorPath.reduce<string[]>(
        (parents, segment) => {
            const nestedSelectors = splitSelectorList(segment.replace(NAME_INTERPOLATION_PATTERN, componentSelector));

            return parents.length === 0
                ? nestedSelectors
                : parents.flatMap((parent) => nestedSelectors.map((nested) => nestSelector(parent, nested)));
        },
        [...parentSelectors],
    );

const isPseudoElement = (part: string): boolean => part.startsWith('::') || LEGACY_PSEUDO_ELEMENTS.includes(part);

const readCompound = (text: string): SelectorCompound => {
    const parts = text.match(SIMPLE_SELECTOR_PATTERN) ?? [];
    const isCondition = (part: string): boolean =>
        (part.startsWith(':') && !isPseudoElement(part)) || part.startsWith('[') || part.startsWith('#');

    return {
        classes: parts.filter((part) => part.startsWith('.')),
        conditions: parts.filter(isCondition),
        elements: parts.filter((part) => part !== '*' && !part.startsWith('.') && !isCondition(part)),
    };
};

const compareSpecificity = (left: Specificity, right: Specificity): number =>
    left[0] - right[0] || left[1] - right[1] || left[2] - right[2];

const addSpecificity = (left: Specificity, right: Specificity): Specificity => [
    left[0] + right[0],
    left[1] + right[1],
    left[2] + right[2],
];

const weighCondition = (condition: string): Specificity => {
    if (condition.startsWith('#')) {
        return [1, 0, 0];
    }

    if (WEIGHTLESS_PSEUDO_CLASS_PATTERN.test(condition)) {
        return [0, 0, 0];
    }

    const argument = FUNCTION_ARGUMENT_PATTERN.exec(condition)?.[1];

    return argument === undefined
        ? [0, 1, 0]
        : (splitSelectorList(argument)
              .map((selector) => weighSelector(selector))
              .sort(compareSpecificity)
              .at(-1) ?? [0, 0, 0]);
};

const splitCompounds = (selector: string): SelectorCompound[] =>
    splitOutsideBrackets(selector, (character) => COMBINATOR_PATTERN.test(character)).map(readCompound);

const weighSelector = (selector: string): Specificity =>
    splitCompounds(selector).reduce<Specificity>(
        (total, { classes, conditions, elements }) =>
            conditions
                .map(weighCondition)
                .reduce(addSpecificity, addSpecificity(total, [0, classes.length, elements.length])),
        [0, 0, 0],
    );

export const resolveSelector = (text: string): ResolvedSelector | null => {
    const compounds = splitCompounds(text);
    const target = compounds.at(-1);

    return target === undefined || INTERPOLATION_PATTERN.test(text)
        ? null
        : { ancestors: compounds.slice(0, -1), target, specificity: weighSelector(text) };
};

export const isAtLeastAsSpecific = (left: ResolvedSelector, right: ResolvedSelector): boolean =>
    compareSpecificity(left.specificity, right.specificity) >= 0;

const isImpliedClass = (name: string, classes: readonly string[]): boolean =>
    classes.some((candidate) => candidate === name || candidate.startsWith(`${name}${MODIFIER_SEPARATOR}`));

const doesExclude = (condition: string, classes: readonly string[]): boolean =>
    splitSelectorList(NOT_PATTERN.exec(condition)?.[1] ?? '').some((selector) => classes.includes(selector));

const canMatchCompound = (broad: SelectorCompound, narrow: SelectorCompound): boolean =>
    broad.classes.every((name) => isImpliedClass(name, narrow.classes)) &&
    broad.elements.every((name) => narrow.elements.includes(name)) &&
    broad.conditions.every(
        (condition) =>
            narrow.conditions.includes(condition) ||
            (PLACE_PSEUDO_CLASS_PATTERN.test(condition) && !doesExclude(condition, narrow.classes)),
    );

const isComponentRoot = (compound: SelectorCompound, componentSelector: string): boolean =>
    compound.conditions.length === 0 &&
    compound.elements.length === 0 &&
    compound.classes.length === 1 &&
    compound.classes[0] === componentSelector;

const hasOwnState = (narrow: SelectorCompound, broad: SelectorCompound | undefined): boolean =>
    narrow.conditions.some((condition) => broad === undefined || !broad.conditions.includes(condition)) ||
    narrow.classes.some(
        (name) => name.includes(MODIFIER_SEPARATOR) && (broad === undefined || !broad.classes.includes(name)),
    );

const matchAncestors = (
    broad: ResolvedSelector,
    narrow: ResolvedSelector,
    componentSelector: string,
): Map<SelectorCompound, SelectorCompound> | null => {
    const matches = new Map<SelectorCompound, SelectorCompound>();

    for (const ancestor of broad.ancestors) {
        const matched = narrow.ancestors.find((candidate) => canMatchCompound(ancestor, candidate));

        if (matched !== undefined) {
            matches.set(matched, ancestor);
        } else if (!isComponentRoot(ancestor, componentSelector)) {
            return null;
        }
    }

    return matches;
};

export const compareSelectors = (
    broad: ResolvedSelector,
    narrow: ResolvedSelector,
    componentSelector: string,
): SelectorRelation => {
    const isSamePseudoElement = narrow.target.elements
        .filter(isPseudoElement)
        .every((name) => broad.target.elements.includes(name));
    const matches = matchAncestors(broad, narrow, componentSelector);

    if (!isSamePseudoElement || matches === null || !canMatchCompound(broad.target, narrow.target)) {
        return SELECTOR_RELATIONS.unrelated;
    }

    return hasOwnState(narrow.target, broad.target) ||
        narrow.ancestors.some((ancestor) => hasOwnState(ancestor, matches.get(ancestor)))
        ? SELECTOR_RELATIONS.ignoresState
        : SELECTOR_RELATIONS.sameState;
};
