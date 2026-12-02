# Fonts

Self-hosted so the app loads nothing from a CDN and works offline (`sw.js` precaches these files).

| File | Family | Weights | Licence |
|---|---|---|---|
| `instrument-sans-latin-{400,500,600,700}-normal.woff2` | Instrument Sans (UI text) | 400, 500, 600, 700 | SIL OFL 1.1, `LICENSE-instrument-sans.txt` |
| `geist-mono-latin-{400,500}-normal.woff2` | Geist Mono (numbers, table names, caps) | 400, 500 | SIL OFL 1.1, `LICENSE-geist-mono.txt` |

Latin subsets as published by Fontsource 5.3.0 (`@fontsource/instrument-sans`, `@fontsource/geist-mono`),
built from the Google Fonts releases of Instrument Sans (https://github.com/Instrument/instrument-sans)
and Geist Mono (https://github.com/vercel/geist-font). About 88 KB in total. The `@font-face` rules
are at the top of `styles.css`.
