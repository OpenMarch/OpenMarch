# 0025: A field remembers its template by id

- Status: proposed
- Date: 2026-12-13

## Context

The Field panel tells which template a field is based on by comparing the field's name with each
template's English name (`baseTemplateOf`). The name is also what the user edits (Setup > Field
name), so renaming a field turned it into a "Custom" field: the change count, Reset to template and
the template select lost their value. The select used the English names as its values, so they
could not be translated.

The field is stored as JSON in the `field_properties` row of the show file
(`FieldProperties`, `packages/core`), and exported as a `.fieldots` file. Both are public
formats. Files saved before this record have no template id.

Fork issue #906 asks for the id. The field type (#950) and yard numbers (#952) add keys to the same
JSON for the same reason (stop guessing from names); this record covers only the template id.

## Decision

- `FieldProperties` has an optional `templateId` (a string in the package, because the templates
  live in the app; the app types it as `FieldTemplateId`). It names the template the field was
  created from or last reset to, and is separate from `name`. Renaming never changes it.
- It is written when a template is applied (a new show, a template switch, Reset to template). A
  switch that keeps the user's own lines keeps the old id, as it keeps the old name.
- A field without it (every file saved before) is matched by name, as before. The first rename
  of such a field matches by name once and stores the id, so the match survives the rename. An id
  that no template has (a retired one) is ignored and the name is tried.
- Ids stay permanent once shipped, as `FIELD_TEMPLATE_IDS` already says. Template names are display
  text, translated through `fieldProperties.fieldTemplate.names.<id>`; the select's values are ids.
- No migration. The key is optional in the JSON and in the `.fieldots` schema; older app versions
  ignore it when they open a newer file.

## Consequences

- A field with the id and another name is based on its template; the same field in a file without it
  is "Custom" until it is renamed through the app or a template is applied again.
- A file never opened and renamed in the app keeps no id, so it stays matched by name.
- Two fields with the same name but different ids are told apart by the id.
- `templateId` accepts any string. An id no template has (a retired one, or one from a newer app)
  is ignored and the name is tried.
- An older app that saves a field edit drops the id without a word, because its edits list the
  stored keys. A field that was renamed then reopens as a Custom field in the newer app, until a
  template is applied again.

## Verification

- Unit tests: a renamed field still finds its template; an old file without the id is matched by name
  and gets the id on rename; the id survives the JSON round trip and `.fieldots` import.
- Field panel test: a renamed field keeps Reset to template; an old file with a custom name is Custom.
