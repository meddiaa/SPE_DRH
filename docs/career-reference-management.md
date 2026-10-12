# Career reference management

Career workbook lookup tables are stored as immutable, versioned MySQL snapshots. Migration `009_career_reference_data.sql` creates the schema after migration `008_career_records.sql`; migration `010` grants the reference manager to authorized administrators; this does not declare any workbook values approved. `npm.cmd run db:migrate` calls `ensureInitialCareerReferenceSnapshot(pool)` after successful migrations. That helper seeds version 1 from the bundled workbook only when there is no active snapshot and labels it `source: supplied-workbook`, `status: PROVISIONAL`.

## Snapshot contract

The server and workbook calculation code use this shape:

```js
{
  id, version, source, status, effectiveFrom,
  data: {
    gradeIndexTable,
    seniorityHeaders,
    seniorityIndexTable,
    seniorPositionAllowanceTable,
    rankCategoryTable,
    seniorFunctionCategoryTable
  }
}
```

Each list is stored in typed SQL columns. Grade category rows link rank mappings through a foreign key; senior-function category rows link seniority index rows. Source row order is retained because the workbook uses approximate lookup over some unsorted ranges. During the first seed, existing `initial` and `current` records and revisions with no reference are pinned to version 1 in the same audited transaction; encrypted payloads are unchanged. Other legacy rows keep a nullable `reference_version_id` until their workflow assigns a version.

`getActiveCareerReferences(db)` reads the snapshot active in the caller's transaction. `getCareerReferenceSnapshot(db, id)` reads any immutable historical snapshot. Saves should choose the active snapshot inside the same employee transaction and preserve an existing record's pinned ID during corrections. Do not accept a reference ID from the browser as authority.

## HTTP access

`createCareerReferencesFeature(auth, pool)` handles:

- `GET /api/admin/career-references`: active snapshot plus version metadata.
- `GET /api/admin/career-references/:id`: one historical snapshot.
- `POST /api/admin/career-references`: publish a complete new snapshot.

Reads require an authenticated administrator with `career_references.manage`. Publishing requires the same permission, same-origin validation, and the session CSRF token before the body is read. The POST body has exactly `data`, `source`, `reason`, `expectedVersion`, and `effectiveFrom`. The expected active version is checked under a transaction lock; conflicts return HTTP 409. Snapshots are append-only and publication can set only `PROVISIONAL`. A successful publish writes the snapshot and audit event in the same transaction and moves the active pointer atomically.

Allowed source labels are `supplied-workbook`, `hr-correction` (shown as administrative correction in the manager), and `official-document`. An official-document source label records provenance chosen by the operator; it does not constitute approval. The schema and API currently expose no approval action or approved status.

## Admin interface and calculations

The admin panel exposes career reference management to authenticated administrators with `career_references.manage`. The manager lets an administrator choose a reference table and an existing row, edit typed values, enter a source, effective date and reason, review the change, then explicitly confirm publication. It offers no deletion and no version-history screen. Concurrent publication requires reloading the active reference before submitting again. Presentation mode shows the page in read-only mode with a disabled management control.

New administrative records use the active database snapshot. Corrections retain the record's original snapshot; authenticated previews and the authoritative Node calculation both use that reference. Reads retain saved derived values rather than recalculating history using newer tables. Snapshot integrity is checked when loaded. The bundled JavaScript arrays remain the seed and the isolated presentation baseline.

These references are published immediately; effective dates record provenance and cannot be in the future. This feature does not select a legally applicable historical scale by the date of the administrative decision. Ministry approval, effective-date applicability rules, and mapping to the existing statutory `grades` and `positions` catalogs remain outstanding.

## Development activation note

During the first local activation on 2026-10-08, linking existing administrative records triggered MySQL's automatic `updated_at` refresh. Stored accounts, employee data, encrypted payloads and encrypted revision history were verified as preserved; the reference-linking operation is audited. The seed now explicitly preserves `updated_at`, and a disposable MySQL regression verifies this for future upgrades. Original creation/correction timestamps remain in the revision history; no historical timestamp was guessed or overwritten to conceal the linking operation.

Validation requires all six lists, enforces exact row keys, bounded sizes, safe numeric values, unique labels, and complete table shapes. Rank and function mappings must point to categories in their corresponding tables. Known workbook category spelling variants (`هـ/1`, `هـ/2`, `ج/2`) are normalized to the matching seniority categories (`ه/1`, `ه/2`, `ج2`) during validation so the stored foreign keys resolve. No formulas or executable expressions are accepted.
