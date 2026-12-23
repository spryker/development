import typescript from 'typescript';
import { findLineOfPosition, hasModifier, printNode } from './typescript-source.mts';

export const CONSTRUCTOR_NAME = 'constructor';
const STATIC_BLOCK_NAME = 'static {}';
const INDEX_SIGNATURE_NAME = '[index]';
const STATIC_KEY_PREFIX = 'static ';
export const buildMemberKey = (name: string, isStatic: boolean): string =>
    `${isStatic ? STATIC_KEY_PREFIX : ''}${name}`;

const SHAPE_SEPARATOR = '\u0000';

interface LineRange {
    firstLine: number;
    lastLine: number;
}

export interface ClassMember {
    key: string;
    name: string;
    isStatic: boolean;
    nodes: typescript.ClassElement[];
    shape: string;
    parameters: string[];
    hasEmptyBody: boolean;
    lineRanges: LineRange[];
}

const isMemberNode = (element: typescript.ClassElement): boolean => !typescript.isSemicolonClassElement(element);

const readMemberName = (element: typescript.ClassElement, sourceFile: typescript.SourceFile): string => {
    if (typescript.isConstructorDeclaration(element)) {
        return CONSTRUCTOR_NAME;
    }

    const { name } = element;

    if (name === undefined) {
        return typescript.isClassStaticBlockDeclaration(element) ? STATIC_BLOCK_NAME : INDEX_SIGNATURE_NAME;
    }

    return typescript.isIdentifier(name) ||
        typescript.isPrivateIdentifier(name) ||
        typescript.isStringLiteral(name) ||
        typescript.isNumericLiteral(name)
        ? name.text
        : name.getText(sourceFile);
};

const describeShape = (element: typescript.ClassElement, sourceFile: typescript.SourceFile): string => {
    const printedChildren: string[] = [String(element.kind)];

    typescript.forEachChild(element, (child) => {
        if (child !== element.name) {
            printedChildren.push(printNode(child, sourceFile));
        }
    });

    return printedChildren.join(SHAPE_SEPARATOR);
};

const OPTIONAL_PARAMETER_MARK = '?';
const REST_PARAMETER_MARK = '...';

const describeParameter = (parameter: typescript.ParameterDeclaration, sourceFile: typescript.SourceFile): string =>
    [
        parameter.dotDotDotToken === undefined ? '' : REST_PARAMETER_MARK,
        parameter.type === undefined ? '' : printNode(parameter.type, sourceFile),
        parameter.questionToken === undefined && parameter.initializer === undefined ? '' : OPTIONAL_PARAMETER_MARK,
    ].join('');

export const isOptionalParameter = (description: string): boolean =>
    description.endsWith(OPTIONAL_PARAMETER_MARK) || description.startsWith(REST_PARAMETER_MARK);

const isEmptyMethod = (element: typescript.ClassElement): boolean =>
    typescript.isMethodDeclaration(element) && element.body !== undefined && element.body.statements.length === 0;

export const collectClassMembers = (
    classNode: typescript.ClassDeclaration,
    sourceFile: typescript.SourceFile,
): Map<string, ClassMember> => {
    const members = new Map<string, ClassMember>();

    for (const element of classNode.members.filter(isMemberNode)) {
        const isStatic = hasModifier(element, typescript.SyntaxKind.StaticKeyword);
        const name = readMemberName(element, sourceFile);
        const key = buildMemberKey(name, isStatic);
        const member = members.get(key) ?? {
            key,
            name,
            isStatic,
            nodes: [],
            shape: '',
            parameters: [],
            hasEmptyBody: true,
            lineRanges: [],
        };

        member.nodes.push(element);
        member.hasEmptyBody = member.hasEmptyBody && isEmptyMethod(element);
        member.lineRanges.push({
            firstLine: findLineOfPosition(sourceFile, element.getStart(sourceFile)),
            lastLine: findLineOfPosition(sourceFile, element.getEnd()),
        });
        members.set(key, member);
    }

    for (const member of members.values()) {
        member.shape = member.nodes
            .map((node) => describeShape(node, sourceFile))
            .sort()
            .join(SHAPE_SEPARATOR + SHAPE_SEPARATOR);
        member.parameters = member.nodes.flatMap((node) =>
            typescript.isFunctionLike(node)
                ? node.parameters.map((parameter) => describeParameter(parameter, sourceFile))
                : [],
        );
    }

    return members;
};

export const findMemberKeysCoveringLines = (members: ReadonlyMap<string, ClassMember>, lines: number[]): string[] =>
    [...members.values()]
        .filter((member) =>
            member.lineRanges.some((range) => lines.some((line) => line >= range.firstLine && line <= range.lastLine)),
        )
        .map((member) => member.key);
