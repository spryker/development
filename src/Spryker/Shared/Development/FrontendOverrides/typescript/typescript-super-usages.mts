import typescript from 'typescript';
import { CONSTRUCTOR_NAME, buildMemberKey, type ClassMember } from './typescript-class-members.mts';
import { findLineOfPosition } from './typescript-source.mts';

const SHORT_CIRCUIT_OPERATORS: readonly typescript.SyntaxKind[] = [
    typescript.SyntaxKind.AmpersandAmpersandToken,
    typescript.SyntaxKind.BarBarToken,
    typescript.SyntaxKind.QuestionQuestionToken,
];

interface SuperUsage {
    targetKey: string;
    targetName: string;
    isCall: boolean;
    isConditional: boolean;
    line: number;
}

const isConditionOf = (parent: typescript.Node, child: typescript.Node): boolean =>
    ((typescript.isIfStatement(parent) || typescript.isWhileStatement(parent) || typescript.isDoStatement(parent)) &&
        parent.expression === child) ||
    (typescript.isSwitchStatement(parent) && parent.expression === child) ||
    (typescript.isConditionalExpression(parent) && parent.condition === child) ||
    (typescript.isForStatement(parent) && parent.initializer === child) ||
    ((typescript.isForOfStatement(parent) || typescript.isForInStatement(parent)) && parent.expression === child);

const isConditionalContainer = (node: typescript.Node): boolean =>
    typescript.isIfStatement(node) ||
    typescript.isForStatement(node) ||
    typescript.isForInStatement(node) ||
    typescript.isForOfStatement(node) ||
    typescript.isWhileStatement(node) ||
    typescript.isDoStatement(node) ||
    typescript.isSwitchStatement(node) ||
    typescript.isTryStatement(node) ||
    typescript.isConditionalExpression(node);

const isShortCircuitOperand = (parent: typescript.Node, child: typescript.Node): boolean =>
    typescript.isBinaryExpression(parent) &&
    parent.right === child &&
    SHORT_CIRCUIT_OPERATORS.includes(parent.operatorToken.kind);

const containsEarlyExit = (node: typescript.Node): boolean => {
    if (typescript.isReturnStatement(node) || typescript.isThrowStatement(node)) {
        return true;
    }

    return (
        !typescript.isFunctionLike(node) &&
        typescript.forEachChild(node, (child) => containsEarlyExit(child) || undefined) === true
    );
};

const isPrecededByEarlyExit = (parent: typescript.Node, child: typescript.Node): boolean => {
    if (!typescript.isBlock(parent) && !typescript.isCaseClause(parent) && !typescript.isDefaultClause(parent)) {
        return false;
    }

    const position = parent.statements.findIndex((statement) => statement === child);

    return position > 0 && parent.statements.slice(0, position).some(containsEarlyExit);
};

const isConditionalUsage = (usage: typescript.Node, memberNode: typescript.Node): boolean => {
    let child = usage;
    let parent = usage.parent;

    while (parent !== memberNode.parent) {
        if (
            (isConditionalContainer(parent) && !isConditionOf(parent, child)) ||
            isShortCircuitOperand(parent, child) ||
            isPrecededByEarlyExit(parent, child) ||
            (parent !== memberNode && typescript.isFunctionLike(parent))
        ) {
            return true;
        }

        child = parent;
        parent = parent.parent;
    }

    return typescript.isCallExpression(usage) && usage.questionDotToken !== undefined;
};

const isSuperPropertyAccess = (node: typescript.Node): node is typescript.PropertyAccessExpression =>
    typescript.isPropertyAccessExpression(node) && node.expression.kind === typescript.SyntaxKind.SuperKeyword;

export const findSuperUsages = (member: ClassMember, sourceFile: typescript.SourceFile): SuperUsage[] => {
    const usages: SuperUsage[] = [];

    for (const memberNode of member.nodes) {
        const addUsage = (node: typescript.Node, targetName: string, isCall: boolean): void => {
            usages.push({
                targetName,
                targetKey: buildMemberKey(targetName, member.isStatic && targetName !== CONSTRUCTOR_NAME),
                isCall,
                isConditional: isConditionalUsage(node, memberNode),
                line: findLineOfPosition(sourceFile, node.getStart(sourceFile)),
            });
        };
        const visit = (node: typescript.Node): void => {
            if (node !== memberNode && typescript.isClassLike(node)) {
                return;
            }

            if (typescript.isCallExpression(node) && node.expression.kind === typescript.SyntaxKind.SuperKeyword) {
                addUsage(node, CONSTRUCTOR_NAME, true);
            } else if (typescript.isCallExpression(node) && isSuperPropertyAccess(node.expression)) {
                addUsage(node, node.expression.name.text, true);
            } else if (
                isSuperPropertyAccess(node) &&
                !(typescript.isCallExpression(node.parent) && node.parent.expression === node)
            ) {
                addUsage(node, node.name.text, false);
            }

            typescript.forEachChild(node, visit);
        };

        visit(memberNode);
    }

    return usages;
};

interface InheritedMemberUsage {
    targetKey: string;
    targetName: string;
    line: number;
}

const isThisPropertyAccess = (node: typescript.Node): node is typescript.PropertyAccessExpression =>
    typescript.isPropertyAccessExpression(node) && node.expression.kind === typescript.SyntaxKind.ThisKeyword;

export const findInheritedMemberUsages = (
    member: ClassMember,
    sourceFile: typescript.SourceFile,
): InheritedMemberUsage[] => {
    const usages: InheritedMemberUsage[] = [];

    for (const memberNode of member.nodes) {
        const visit = (node: typescript.Node): void => {
            if (node !== memberNode && typescript.isClassLike(node)) {
                return;
            }

            if (isThisPropertyAccess(node)) {
                usages.push({
                    targetName: node.name.text,
                    targetKey: buildMemberKey(node.name.text, member.isStatic),
                    line: findLineOfPosition(sourceFile, node.getStart(sourceFile)),
                });
            }

            typescript.forEachChild(node, visit);
        };

        visit(memberNode);
    }

    return usages;
};
