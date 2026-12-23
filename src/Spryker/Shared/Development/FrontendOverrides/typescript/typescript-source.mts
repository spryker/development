import typescript from 'typescript';

export const NEXT_ACTION_BY_HAND = 'Compare the core diff of this file by hand.';

interface SourceFileWithParseDiagnostics extends typescript.SourceFile {
    parseDiagnostics?: readonly typescript.DiagnosticWithLocation[];
}

interface ParsedTypeScript {
    sourceFile: typescript.SourceFile;
    firstError: string | null;
}

interface ImportBinding {
    specifier: string;
    importedName: string;
}

export const DEFAULT_EXPORT_NAME = 'default';

const printer = typescript.createPrinter({ removeComments: true });

export const parseTypeScript = (path: string, source: string): ParsedTypeScript => {
    const sourceFile = typescript.createSourceFile(
        path,
        source,
        typescript.ScriptTarget.Latest,
        true,
        typescript.ScriptKind.TS,
    );
    const [firstDiagnostic] = (sourceFile as SourceFileWithParseDiagnostics).parseDiagnostics ?? [];

    return {
        sourceFile,
        firstError:
            firstDiagnostic === undefined
                ? null
                : `line ${sourceFile.getLineAndCharacterOfPosition(firstDiagnostic.start).line + 1}: ` +
                  typescript.flattenDiagnosticMessageText(firstDiagnostic.messageText, '\n'),
    };
};

const isTrailingComma = (node: typescript.Node, index: number, siblings: readonly typescript.Node[]): boolean =>
    node.kind === typescript.SyntaxKind.CommaToken && index === siblings.length - 1;

const describeSyntaxTree = (sourceFile: typescript.SourceFile): string => {
    const parts: string[] = [];

    const visit = (node: typescript.Node): void => {
        if (typescript.isJSDoc(node) || node.kind === typescript.SyntaxKind.EndOfFileToken) {
            return;
        }

        if (typescript.isStringLiteral(node)) {
            parts.push(JSON.stringify(node.text));

            return;
        }

        const children = node.getChildren(sourceFile);

        if (children.length === 0) {
            parts.push(JSON.stringify([node.kind, node.getText(sourceFile)]));

            return;
        }

        parts.push(`${node.kind}(`);
        children.filter((child, index) => !isTrailingComma(child, index, children)).forEach(visit);
        parts.push(')');
    };

    visit(sourceFile);

    return parts.join(' ');
};

export const haveSameTypeScriptSyntax = (oldSource: string, newSource: string): boolean => {
    const oldFile = parseTypeScript('old.ts', oldSource);
    const newFile = parseTypeScript('new.ts', newSource);

    if (oldFile.firstError !== null || newFile.firstError !== null) {
        return false;
    }

    return describeSyntaxTree(oldFile.sourceFile) === describeSyntaxTree(newFile.sourceFile);
};

export const printNode = (node: typescript.Node, sourceFile: typescript.SourceFile): string =>
    printer.printNode(typescript.EmitHint.Unspecified, node, sourceFile);

export const findLineOfPosition = (sourceFile: typescript.SourceFile, position: number): number =>
    sourceFile.getLineAndCharacterOfPosition(position).line + 1;

export const hasModifier = (node: typescript.Node, kind: typescript.SyntaxKind): boolean =>
    typescript.canHaveModifiers(node) &&
    (typescript.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);

export const collectImportBindings = (sourceFile: typescript.SourceFile): Map<string, ImportBinding> => {
    const bindings = new Map<string, ImportBinding>();

    for (const statement of sourceFile.statements) {
        if (!typescript.isImportDeclaration(statement) || !typescript.isStringLiteral(statement.moduleSpecifier)) {
            continue;
        }

        const specifier = statement.moduleSpecifier.text;
        const clause = statement.importClause;

        if (clause?.name !== undefined) {
            bindings.set(clause.name.text, { specifier, importedName: DEFAULT_EXPORT_NAME });
        }

        if (clause?.namedBindings !== undefined && typescript.isNamedImports(clause.namedBindings)) {
            for (const element of clause.namedBindings.elements) {
                bindings.set(element.name.text, {
                    specifier,
                    importedName: (element.propertyName ?? element.name).text,
                });
            }
        }
    }

    return bindings;
};

const findClassDeclarations = (sourceFile: typescript.SourceFile): typescript.ClassDeclaration[] =>
    sourceFile.statements.filter(typescript.isClassDeclaration);

const findDefaultExportedClass = (sourceFile: typescript.SourceFile): typescript.ClassDeclaration | null => {
    const classes = findClassDeclarations(sourceFile);
    const declaredDefault = classes.find(
        (classNode) =>
            hasModifier(classNode, typescript.SyntaxKind.ExportKeyword) &&
            hasModifier(classNode, typescript.SyntaxKind.DefaultKeyword),
    );

    if (declaredDefault !== undefined) {
        return declaredDefault;
    }

    for (const statement of sourceFile.statements) {
        if (
            typescript.isExportAssignment(statement) &&
            !statement.isExportEquals &&
            typescript.isIdentifier(statement.expression)
        ) {
            const exportedName = statement.expression.text;

            return classes.find((classNode) => classNode.name?.text === exportedName) ?? null;
        }
    }

    return null;
};

export const findExportedClass = (
    sourceFile: typescript.SourceFile,
    exportedName: string,
): typescript.ClassDeclaration | null =>
    exportedName === DEFAULT_EXPORT_NAME
        ? findDefaultExportedClass(sourceFile)
        : (findClassDeclarations(sourceFile).find(
              (classNode) =>
                  classNode.name?.text === exportedName && hasModifier(classNode, typescript.SyntaxKind.ExportKeyword),
          ) ?? null);

export const findPrimaryClass = (sourceFile: typescript.SourceFile): typescript.ClassDeclaration | null =>
    findDefaultExportedClass(sourceFile) ?? findClassDeclarations(sourceFile)[0] ?? null;

export const findBaseClassExpression = (classNode: typescript.ClassDeclaration): typescript.Expression | null =>
    classNode.heritageClauses?.find((clause) => clause.token === typescript.SyntaxKind.ExtendsKeyword)?.types[0]
        ?.expression ?? null;
