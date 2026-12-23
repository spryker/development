import { isOptionalParameter, type ClassMember } from './typescript-class-members.mts';

export interface CoreMemberChanges {
    changedKeys: ReadonlySet<string>;
    parameterChangedKeys: ReadonlySet<string>;
    removedKeys: ReadonlySet<string>;
    renamedKeys: ReadonlyMap<string, string>;
    renamedFromKeys: ReadonlyMap<string, string>;
}

const findRenameTarget = (
    removedMember: ClassMember,
    addedMembers: readonly ClassMember[],
    claimedKeys: ReadonlySet<string>,
): ClassMember | undefined =>
    removedMember.hasEmptyBody
        ? undefined
        : addedMembers.find(
              (addedMember) => !claimedKeys.has(addedMember.key) && addedMember.shape === removedMember.shape,
          );

const isParameterChangeBreaking = (oldParameters: readonly string[], newParameters: readonly string[]): boolean =>
    oldParameters.some((parameter, index) => newParameters[index] !== parameter) ||
    newParameters.slice(oldParameters.length).some((parameter) => !isOptionalParameter(parameter));

export const compareCoreMembers = (
    oldMembers: ReadonlyMap<string, ClassMember>,
    newMembers: ReadonlyMap<string, ClassMember>,
): CoreMemberChanges => {
    const removedMembers = [...oldMembers.values()].filter((member) => !newMembers.has(member.key));
    const addedMembers = [...newMembers.values()].filter((member) => !oldMembers.has(member.key));
    const renamedKeys = new Map<string, string>();

    for (const removedMember of removedMembers) {
        const target = findRenameTarget(removedMember, addedMembers, new Set(renamedKeys.values()));

        if (target !== undefined) {
            renamedKeys.set(removedMember.key, target.key);
        }
    }

    const renamedTargetKeys = new Set(renamedKeys.values());
    const modifiedKeys = [...newMembers.values()]
        .filter((member) => oldMembers.has(member.key) && oldMembers.get(member.key)!.shape !== member.shape)
        .map((member) => member.key);

    return {
        parameterChangedKeys: new Set(
            [...newMembers.values()]
                .filter(
                    (member) =>
                        oldMembers.has(member.key) &&
                        isParameterChangeBreaking(oldMembers.get(member.key)!.parameters, member.parameters),
                )
                .map((member) => member.key),
        ),
        changedKeys: new Set([
            ...modifiedKeys,
            ...addedMembers.map((member) => member.key).filter((key) => !renamedTargetKeys.has(key)),
        ]),
        removedKeys: new Set(removedMembers.map((member) => member.key).filter((key) => !renamedKeys.has(key))),
        renamedKeys,
        renamedFromKeys: new Map([...renamedKeys].map(([oldKey, newKey]) => [newKey, oldKey])),
    };
};
