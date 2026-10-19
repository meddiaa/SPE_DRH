# Local portal typography

The website uses locally hosted **Noto Sans Arabic** (regular/bold) for Arabic
and **Arial** for French/English. Decorative Diwani and Monotype Corsiva are
not declared or loaded by the website. Change `--font-arabic` and `--font-latin`
near the beginning of `styles.css` to update these choices.

These website settings do not change generated PDF body fonts. The copied Word
letterhead retains its own original font choices and formatting. Word loads the
supplied fonts locally to reproduce that original letterhead.

## Arabic fallback and printable dossiers

Noto Sans Arabic Regular and Bold are served locally by the portal. No browser
request to an external font provider is needed.

Source: the official Noto fonts repository:

- https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf/NotoSansArabic
- https://github.com/notofonts/noto-fonts/blob/main/LICENSE

The unmodified font files are redistributed under the SIL Open Font License
1.1, included in `OFL.txt`. Noto remains an Arabic fallback and the separate
printable career dossier's Arabic font. Its Latin print font remains Arial.

## Supplied ministry document fonts

`DIWANLTR.TTF` (Diwani Letter), `DIWANI BENT.TTF` (Diwani Bent), and
`MTCORSVA.TTF` (Monotype Corsiva) were supplied with the updated ministry
letterhead. These fonts are retained for document fidelity, not website typography. The legacy Diwani
Letter file uses a symbol/private-use encoding and cannot directly render
ordinary Unicode Arabic in browsers. It and Monotype Corsiva remain private. The
Word helper verifies pinned checksums and temporarily registers these fonts
for faithful rendering of the original letterhead; it does not restyle the body.
These supplied files are not covered by the Noto SIL license above. The Diwani
Letter file restricts font embedding; it is not embedded into a DOCX by this code.
