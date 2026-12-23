import typescript from 'typescript';
import type { OverrideApplication } from '../applications/override-application.mts';
import { OVERRIDE_FORMS } from '../analysis/override-status.mts';
import type { OverrideEntry } from '../scan/override-types.mts';
import {
    NEXT_ACTION_BY_HAND,
    collectImportBindings,
    findBaseClassExpression,
    findPrimaryClass,
    parseTypeScript,
} from './typescript-source.mts';

export const REGISTRATION_FILE_NAME = 'index.ts';

export type TypeScriptOverrideDescription =
    | { form: typeof OVERRIDE_FORMS.tsRegistration | typeof OVERRIDE_FORMS.tsStandaloneCopy }
    | { form: typeof OVERRIDE_FORMS.tsSubclass; importedName: string }
    | { form: typeof OVERRIDE_FORMS.ts; problem: string };

const createProblem = (projectPath: string, reason: string, nextAction: string): TypeScriptOverrideDescription => ({
    form: OVERRIDE_FORMS.ts,
    problem: `${reason} The override of ${projectPath} is treated as needs-port. ${nextAction}`,
});

const describeBase = (
    application: OverrideApplication,
    entry: OverrideEntry,
    specifierText: string,
    importedName: string,
): TypeScriptOverrideDescription => {
    const importedFile = application.resolveImportedFile(specifierText, entry);

    if (importedFile === 'core-file') {
        return { form: OVERRIDE_FORMS.tsSubclass, importedName };
    }

    if (importedFile === 'project-file') {
        return createProblem(
            entry.projectPath,
            `The base class is imported as "${specifierText}", and that alias lists the project directories before the core one, so it resolves to the project file itself and not to the core file.`,
            NEXT_ACTION_BY_HAND,
        );
    }

    return { form: OVERRIDE_FORMS.tsStandaloneCopy };
};

export const describeTypeScriptOverride = (
    application: OverrideApplication,
    entry: OverrideEntry,
    source: string,
): TypeScriptOverrideDescription => {
    if (entry.projectPath.endsWith(`/${REGISTRATION_FILE_NAME}`)) {
        return { form: OVERRIDE_FORMS.tsRegistration };
    }

    const { sourceFile, firstError } = parseTypeScript(entry.projectPath, source);

    if (firstError !== null) {
        return createProblem(
            entry.projectPath,
            `The TypeScript file ${entry.projectPath} cannot be parsed (${firstError}), so its class cannot be analysed.`,
            'Fix the syntax of the file and run the report again, or compare the core diff by hand.',
        );
    }

    const classNode = findPrimaryClass(sourceFile);
    const baseExpression = classNode === null ? null : findBaseClassExpression(classNode);

    if (baseExpression === null) {
        return { form: OVERRIDE_FORMS.tsStandaloneCopy };
    }

    const binding = typescript.isIdentifier(baseExpression)
        ? collectImportBindings(sourceFile).get(baseExpression.text)
        : undefined;

    return binding === undefined
        ? createProblem(
              entry.projectPath,
              `The base class "${baseExpression.getText(sourceFile)}" of ${classNode!.name?.text ?? 'the class'} is not a name imported from a module, so the file it comes from cannot be found.`,
              'Import the base class by name from its module, or compare the core diff by hand.',
          )
        : describeBase(application, entry, binding.specifier, binding.importedName);
};
