# nano-charts

A monorepo for **tiny SVG charts** — sparklines, micro bars, donuts, bullets, scatter,
and heatmaps — the kind you repeat hundreds of times across table cells and metric
cards.

- **17.1 kB** gzipped for all 12 charts — zero runtime dependencies, pure JS + SVG.
- Framework-agnostic core (`data → Scene`) + a `toSVG` serializer; SSR-safe and deterministic.
- Plots: pass `plots: true` to any chart and read its geometry back as data — see [Plots](docs/API.md#plots--geometry-in-data-form).
- Hover and click events, accessible by default, themeable via `currentColor` and CSS variables.
- React wrapper in [`@samirdamle/nano-charts-react`](https://www.npmjs.com/package/@samirdamle/nano-charts-react).
- MIT licensed.

**[Live demo](https://samirdamle.github.io/nano-charts/)** ·
[API reference](docs/API.md) ·
[npm](https://www.npmjs.com/package/@samirdamle/nano-charts)

## Usage

```ts
import { line, toSVG } from '@samirdamle/nano-charts';

const scene = line([4, 9, 2, 7, 5]);
const svg = toSVG(scene); // '<svg …>…</svg>' — drop into any HTML

// Import just one chart for the smallest bundle:
import { bar } from '@samirdamle/nano-charts/bar';
```

Every chart is `(data, options?) => Scene`. `scene.points` exposes each data point's
computed `{ id, label, value, x, y }` so UI wrappers can attach hover/click handlers.
Rendered dots and heatmap cells also carry `data-index` attributes (dots add
`data-series`) in the `toSVG` output, so hit-testing a specific point no longer
requires reverse-mapping coordinates — the DOM node names its own point index.

## Charts

| Chart       | What it's for                                                     |
| ----------- | ----------------------------------------------------------------- |
| `line`      | Trend sparkline — straight segments or smooth spline (`mode`)      |
| `lines`     | Multi-series line overlay (core only)                             |
| `area`      | Filled trend                                                      |
| `bar`       | Magnitude bars — simple, stacked, grouped, waterfall, or candlestick |
| `donut`     | Proportion — full or partial dial, segment gaps                   |
| `gauge`     | Dial gauge with arc/needle modes, zones, center label             |
| `scatter`   | 2D relationship — per-point colors for multi-series clouds        |
| `winLoss`   | Win/loss direction bars                                           |
| `bullet`    | Value vs. target with ranges                                      |
| `radar`     | Multi-axis spider chart                                           |
| `heatmap`   | Intensity grid — ragged rows, calendar month                      |
| `pictogram` | Countable unit blocks (shapes or emoji)                           |

Every chart has a matching React component (`LineNanoChart`, `AreaNanoChart`, …) — except
`lines`, which is core-only.
Full options for each are in the [API reference](docs/API.md#charts).

## Demo

Explore every chart live at the **[demo site](https://samirdamle.github.io/nano-charts/)** —
automatically redeployed on every push to `develop` or `main` that touches the demo, the core
package, or the deploy workflow.

To run it locally:

```sh
pnpm install  # once
pnpm dev:demo # builds core, then serves demo/ with live reload
```

## Packages

| Package                                                     | Description                                                                                                |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [`@samirdamle/nano-charts`](packages/core/README.md) ([npm](https://www.npmjs.com/package/@samirdamle/nano-charts)) | Framework-agnostic core: `data → Scene` chart functions + a `toSVG` serializer. Zero runtime dependencies. |
| [`@samirdamle/nano-charts-react`](packages/react/README.md) ([npm](https://www.npmjs.com/package/@samirdamle/nano-charts-react)) | React components wrapping the core, with hover/click interactivity. |

Both are independently versioned and published (via [Changesets](https://github.com/changesets/changesets)).

## Docs

- [API reference](docs/API.md) — every chart's data shapes and options, the
  `Scene` model, `toSVG`, the React components, accessibility, and
  bundle-size positioning.

## Bundle size

Built for pages that render _hundreds_ of tiny charts, where per-chart byte
cost dominates. Zero runtime dependencies in core; React is a peer dependency
of the React package. Import one chart per subpath and ship only what you use.
Budgets are enforced in CI (`pnpm size`); all figures minified + gzip,
measured 2026-12-31:

| Entry                                        | Budget  | Measured    |
| -------------------------------------------- | ------- | ----------- |
| Core — `line` standalone                     | 5.5 kB  | **5.14 kB** |
| Core — `toSVG` standalone                    | 1.25 kB | **1.05 kB** |
| Core — full barrel (all 12 charts + `toSVG`) | 18 kB | **17.14 kB** |
| React — `LineNanoChart` standalone            | 6.5 kB  | **6.22 kB** |
| React — full barrel                          | 18 kB | **17.48 kB** |

See [docs/API.md](docs/API.md#bundle-size) for per-chart sizes.

## Development

```sh
pnpm install
pnpm build      # builds every package
pnpm test       # tests every package
pnpm lint       # lints every package
pnpm typecheck  # typechecks every package
pnpm size       # checks bundle size budgets (.size-limit.json per package)
pnpm dev:demo   # builds core and serves demo/ locally with live reload
```

## Releasing

Versioning goes through [Changesets](https://github.com/changesets/changesets).
You record what changed, and Changesets turns that into version bumps and
changelog entries:

```sh
pnpm changeset          # record an intent-to-release for the packages you changed
pnpm version-packages   # apply changesets: bump versions, update changelogs
pnpm release            # run the full gate, then publish both packages
```

In practice this is automated. Merging a changeset to `develop` makes the
[Release workflow](.github/workflows/release.yml) open a "Version Packages" PR,
and merging that PR publishes to npm from CI, signed with
[npm provenance](https://docs.npmjs.com/generating-provenance-statements).

`pnpm release` is the manual path, for publishing from your own machine. It
runs the same gate first: lint, typecheck, test, build, size, publint. Then
[scripts/release.mjs](scripts/release.mjs) packs each package with pnpm, which
rewrites workspace dependencies into real version numbers, and publishes the
tarball with the npm CLI. That split matters. During the 0.9.0 release,
`pnpm publish` answered 404 Not Found for the existing core package, while the
npm CLI published the same package fine minutes later. So pnpm does the
packing and npm does the publishing. Local publishes also pass
`--no-provenance`, because provenance is a signed record of where a package
was built and only CI can produce one. A package whose version is already on
npm gets skipped, so re-running after a partial failure is safe. Try
`node scripts/release.mjs --dry-run` to see the exact commands first.

## License

MIT © Samir Damle
