export const OVERRIDE_STATUS = {
    needsPort: 'needs-port',
    alreadyPorted: 'already-ported',
    reviewed: 'reviewed',
    notApplicable: 'not-applicable',
    syntaxOnly: 'syntax-only',
    arrives: 'arrives',
    baseHookAdded: 'core-base-hook-added',
    coreFileRemoved: 'core-file-removed',
    overrideRemoved: 'override-removed',
    coreUnchanged: 'core-unchanged',
    overrideAdded: 'override-added',
} as const;

export const LISTED_STATUSES = [
    OVERRIDE_STATUS.needsPort,
    OVERRIDE_STATUS.alreadyPorted,
    OVERRIDE_STATUS.reviewed,
    OVERRIDE_STATUS.notApplicable,
    OVERRIDE_STATUS.syntaxOnly,
    OVERRIDE_STATUS.arrives,
    OVERRIDE_STATUS.baseHookAdded,
    OVERRIDE_STATUS.coreFileRemoved,
    OVERRIDE_STATUS.overrideRemoved,
] as const;

export const COUNTED_ONLY_STATUSES = [OVERRIDE_STATUS.coreUnchanged, OVERRIDE_STATUS.overrideAdded] as const;

export type ListedStatus = (typeof LISTED_STATUSES)[number];
export type CountedOnlyStatus = (typeof COUNTED_ONLY_STATUSES)[number];
export type OverrideStatus = ListedStatus | CountedOnlyStatus;

export const OVERRIDE_FORMS = {
    fullCopy: 'full-copy',
    extends: 'extends',
    scss: 'scss',
    ts: 'ts',
    tsRegistration: 'ts-registration',
    tsStandaloneCopy: 'ts-standalone-copy',
    tsSubclass: 'ts-subclass',
} as const;

const TYPESCRIPT_FORMS = [
    OVERRIDE_FORMS.ts,
    OVERRIDE_FORMS.tsRegistration,
    OVERRIDE_FORMS.tsStandaloneCopy,
    OVERRIDE_FORMS.tsSubclass,
] as const;

export type OverrideForm = (typeof OVERRIDE_FORMS)[keyof typeof OVERRIDE_FORMS];
type TypeScriptForm = (typeof TYPESCRIPT_FORMS)[number];

export const isTypeScriptForm = (form: OverrideForm): form is TypeScriptForm =>
    (TYPESCRIPT_FORMS as readonly OverrideForm[]).includes(form);
