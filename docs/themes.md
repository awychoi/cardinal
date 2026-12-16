# Theme (Edition) authoring

Cardinal's visual themes are JSON documents, not code. A theme selects component variants and sets
design tokens; adding one needs no React or CSS changes. The picker in Settings → Appearance is
generated from the bundled files, and Settings presents them as **Editions**. Each preview is painted
from the theme document itself: type, palette, chart form, and card art.

## Add a theme

1. Copy a bundled theme, for example `src/themes/ledger.theme.json`, to
   `src/themes/<id>.theme.json`.
2. Set `"id"` to match the file name, and edit `name`, `description`, both `light` and `dark`
   palettes, and `options`.
3. Validate it:

   ```bash
   pnpm theme:check       # schema, contrast, and bundled-theme tests
   pnpm theme:schema      # only after changing src/theme/schema.ts
   ```

4. Run the app and choose the new theme under Settings → Appearance.

## Rules the checks enforce

- Both `light` and `dark` palettes are required; every color and option is validated.
- Text pairs meet the contrast requirements declared by the schema (body text, muted text,
  accent text, success, warning, danger, and `onAccent` on `accent`, in both modes).
- `id` matches the file name (`sandstorm.theme.json` → `"id": "sandstorm"`).
- Unknown keys and unsafe values fail loudly.

The canonical contract is `src/theme/schema.ts`, the generated reference is
`src/themes/theme.schema.json`, and the picker reads every valid `src/themes/*.theme.json` file.
Navigation layout and light/dark mode are stored separately in encrypted settings; they are not
theme options.
