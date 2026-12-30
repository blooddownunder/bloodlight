# Contributing to BloodLight

For an editor issue, include the browser, operating system, steps to reproduce and expected result. For a RAW issue, include the camera, recording mode, compression and the decoder and revision shown in **Photo information**. A checksum or a small synthetic example is useful. Keep originals, location metadata, browser storage and personal information out of reports and commits.

## Change the editor

1. Follow [Build and run](README.md#build-and-run). Use a separate browser profile or port for testing. Clearing site data removes that profile's edits for the origin.
2. Put interface and worker changes in `src/`. Keep processing local. Preserve existing IndexedDB identifiers, development revisions, histories and snapshots.
3. Add a focused Playwright test. After building, run `npx playwright install chromium --only-shell` once, then `npm run test:smoke`. The default checks run without camera downloads. The optional [nine-file check](README.md#quick-verification) uses local originals.
4. For distribution changes, run `npm run build:blood` and `python3 scripts/package-blood.py`. Check that **About BloodLight** still opens all three notices offline. Keep the compatibility decoder and dependencies in `compat/`.

## Change the engine

Develop decoder and grading changes in [Blood RAW](https://github.com/blooddownunder/bloodraw/blob/v0.1.0/CONTRIBUTING.md). Publish the library commit first, then update the `engine` submodule pointer here. Review the API, compiler version and checksum, runtime and format notices, and documentation together. Check a clean recursive clone before publishing.

Contribute only material you can provide under the [MIT licence](LICENSE). Identify the source and licence of new dependencies and assets. The existing [artwork and practice images](ASSETS.txt) have separate terms.
