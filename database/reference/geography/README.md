# Algerian birth-location reference (2026)

Checked on **7 October 2026**. The civil-status form uses **69 wilayas, 549 district groupings and 1,541 communes**. In Alger, district groupings are the official *circonscriptions administratives*, presented under the existing daïra field.

## Sources and coverage

- [Law 26-06, 4 April 2026, Journal officiel 25](https://www.joradp.dz/FTP/jo-francais/2026/F2026025.pdf): the 69-wilaya / 1,541-commune territorial division. The new wilayas remain in a transitional administrative arrangement until 31 December 2026; this form uses the new legally defined territorial membership.
- [Executive decree 26-253, 15 July 2026, Journal officiel 52](https://www.joradp.dz/FTP/jo-francais/2026/F2026052.pdf): all 404 commune-to-daïra assignments in its annex, covering 21 affected wilayas, override the baseline.
- [Presidential decree 26-112, 8 March 2026, Journal officiel 19](https://www.joradp.dz/FTP/jo-francais/2026/F2026019.pdf): all 57 Alger communes are mapped to its 13 administrative districts. In particular, Aïn Taya and El Marsa belong to Rouiba; Hammamet to Chéraga; Mohammadia to El Harrach.
- [wadiemendja/algeria-communes-wilayas](https://github.com/wadiemendja/algeria-communes-wilayas): the MIT-licensed Arabic/Latin spelling and unchanged-location baseline, retained verbatim in `communes-source.json`. Its supplied 2026 assignments are overridden where the official annexes disagree. The license is retained in `LICENSE`.

This is a maintained application reference, **not a government-issued machine-readable dataset**. Unaffected district assignments and Arabic spelling originate from the community baseline. The complete official overrides and reviewed transliteration matches are recorded in `2026-corrections.json`, including PDF page numbers. Do not substitute another community dataset without reviewing its assignments against the official annexes.

## Rebuild and verify

From the project root:

```powershell
node scripts/build-geography.mjs
node --test tests/ui/algeria-geography.test.mjs tests/ui/civil-status-dependencies.test.mjs
```

The offline builder writes `src/shared/algeria-geography-data.js` without importing that output. It checks every official commune match, prevents duplicate assignments, and verifies total counts. `wilayas-source.json` retains the portal's stable Arabic wilaya values and translated display names. Reviewed transliteration aliases use baseline commune IDs to resolve spelling differences. Never infer an ambiguous match automatically. FR/EN labels use Latin place names; Arabic labels use Arabic names. Stored values remain Arabic names, matching the existing civil-status schema.

## Application and privacy

- The browser and server share the same hierarchy. Neither queries an external location API. Only this public geographical reference is served to the browser; source files, scripts, personnel records and database credentials remain outside the static allowlist.
- Wilaya changes clear daïra and commune; daïra changes clear commune. Save rejects locations outside the selected hierarchy, including forged requests.
- Existing records and encrypted audit revisions are not rewritten by this update. When an old record contains free text or an obsolete assignment, RH must select the current valid locations before saving a correction through the normal audited workflow.
- No schema migration or personnel import is needed for this reference update.
