## Rules of the Yves storefront

Applies to entries with `application: "yves"`: project files under `Theme/<theme>/` of a Yves or Shared
module (`*.twig`, `*.scss`, `*.ts`).

### Order

TypeScript first (behaviour), then Twig (markup, features), then SCSS (styles).

### Kinds

- `full-copy`: the project copied a whole Twig file.
- `extends`: the project extends the core template and replaces blocks.
- `scss`: a stylesheet of a component.
- `ts-standalone-copy`, `ts-subclass`, `ts`, `ts-registration`: a TypeScript class copied whole, a subclass
  of the core class, another TypeScript file, an `index.ts` that registers the component.

### Fields of a Yves entry

- `replacingBlocks` (`extends`): the project block that hides the hunk. The port goes into that block.
- `hunks[].replacedVariables[]` (`extends`): core changed the value of a variable, and the project sets the
  same variable again in its own block (`blockName`, `line`). The port goes into the project's value of that
  variable. `blocks` and `replacingBlocks` can be empty for such an entry.
- `declarationChanges[]` (`scss`): selector path, property, old and new value of each changed declaration.
  When the entry has any, `openChanges` names declaration changes, not hunks. With
  `projectSetsProperty: true` the project sets this property there itself: keep the project's value unless
  the new core markup needs the change or it fixes a bug, and say which.
- `declarationChanges[].outweighedBy` (`scss`): the project includes the core mixin, so the new core rule is in
  the CSS, but the project rule `selector` (`line`) sets `property` on the same element and wins. Do not copy
  the core rule after it without a check: the copy must win over that project rule, so give it the same or a
  higher specificity, or limit the project rule. When the project hides this state on purpose, leave it out.
- `members` (`ts-subclass`): the core members that changed.

### How to port

- **Twig.** Find where the project renders the equivalent of the changed core lines: the same include,
  data key or element by meaning, even under another class name. Make the same functional change
  there: a new include, a new key in `define data` or `attributes`, a new attribute, a changed
  condition. When core reads a new `data.<key>`, check whether the project file receives it; when it
  does not, that is a follow-up.
- **SCSS.** Apply the open changes inside the project's own selector. A new core variable that the
  new markup uses goes where the project file keeps its variables.
- **TypeScript.** In a subclass, follow renamed members and keep `super` calls. In a standalone copy,
  port the new logic and keep the project's own changes.

### Checks

On the changed files, in the container of the docker SDK when the project runs it: `npm run yves:lint`,
`npm run yves:stylelint`, `npx prettier --check <files>`, then `npm run yves`.
