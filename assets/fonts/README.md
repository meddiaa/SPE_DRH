# Local Arabic typography

Noto Sans Arabic Regular and Bold are served locally by the portal. No browser
request to an external font provider is needed.

Source: the official Noto fonts repository:

- https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf/NotoSansArabic
- https://github.com/notofonts/noto-fonts/blob/main/LICENSE

The unmodified font files are redistributed under the SIL Open Font License
1.1, included in `OFL.txt`. Only the two font files are exposed through the
server’s explicit public-file allowlist.

French and English use the device’s Arial font, with Helvetica, Liberation Sans,
and sans-serif fallbacks. Arial is not bundled.
