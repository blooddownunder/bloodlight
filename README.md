# BloodLight

BloodLight is an offline photo editor from [Blood Down Under](https://blooddownunder.dev/). Develop a RAW file, stack colour adjustments and masks, then export a JPEG, PNG or WebP. Photos and edits stay in your browser. You can start with one of twelve built-in practice images.

[Blood RAW](https://github.com/blooddownunder/bloodraw/tree/48cf5ca1daa5c32703cf19016c9c788c0d44efbd) handles RAW decoding and grading in WebAssembly. The standard editor runs without LibRaw. The editor code is [MIT licensed](LICENSE), with [separate terms for artwork, samples and fonts](ASSETS.txt).

[Build and run](#build-and-run) · [Camera support](#camera-support) · [Keeping edits safe](#keeping-edits-safe) · [Contributing](CONTRIBUTING.md)

## Open and edit a photo

Choose **Import** or drop files into the window. Open **Library** (`G`) to find, flag and rate photos. **Photo information** (`I`) shows the camera, dimensions, decoder and development version. For supported bursts and clips, select a frame there and choose **Create frame copy** to edit it separately.

In Develop, apply a preset or adjust the sliders. Add up to twelve serial nodes including the base, and use the dashed-circle tab to restrict a node to a linear or radial mask. Double-click a slider to reset it. Press `Y` to compare the grade to the original.

**Export** saves a JPEG, PNG or WebP without the original camera metadata. On iPhone or iPad, choose **Save to Photos**, then touch and hold the image or use **Share → Save Image**. If only **Save to Files** is available, open the result in Files and share it to Photos.

### Keeping edits safe

- IndexedDB stores originals, thumbnails, history, snapshots, ratings and flags. Preferences and presets use local storage. Each browser profile and origin, including the port, has a separate library. Clearing site data deletes local work. Keep backups of your originals.
- **Temporary library** means storage was blocked or took more than four seconds to open. Import, editing and export still work. Export before reloading or closing the tab. Temporary changes stay in memory; reloading retries the saved library.
- New RAW imports use **Blood 2**. Saved Blood edits without a revision reopen with version 1. BloodLight rejects unknown revisions. **Create Blood copy** tries the current rendering on a separate entry, preserving the previous edit, history and snapshots. Check framing, colour and masks on the copy.
- Older LibRaw edits, including RAW entries that predate decoder tracking, keep their original decoder. Use **Create Blood copy** if Blood supports that file. To see the original LibRaw rendering, serve the [compatibility build](#optional-libraw-compatibility) on the same origin with the same browser profile.

## Camera support

Support depends on the recording mode, compression and file layout. The examples below are drawn from checked camera files. A model name alone cannot guarantee every mode.

| Format | Examples and features |
| --- | --- |
| Canon CR2, CR3, CRW | EOS 5D Mark IV, R5, R6 and R8 families; full RAW, C-RAW, selected reduced RAW and burst modes |
| Nikon NEF, NRW | D850, Z 6, Z 8, Z 9, COOLPIX; uncompressed, lossy, lossless and High Efficiency / HE★ |
| Sony ARW, SR2, ARQ | α7 IV, α7R V, α6700, FX30; compressed, lossless, uncompressed and selected pixel-shift layouts |
| Fujifilm RAF | X-T, X100 and GFX families; Bayer, X-Trans, Super CCD and compressed RAF |
| Olympus / OM System ORF, ORI; Panasonic RW2 | OM-1, OM-3, Lumix GH5 II, S5 II and S9; selected high-resolution modes |
| DNG | Apple ProRAW, Google Pixel, Samsung Galaxy, DJI, Ricoh, Leica, Pentax and Sigma; Bayer, X-Trans, monochrome and LinearRaw |
| Other still formats | Pentax PEF, Leica RWL, Samsung SRW, GoPro GPR, Hasselblad 3FR/FFF, Phase One IIQ, Leaf MOS, Sigma X3F/X3I and selected Capture One EIP originals |

Blood RAW's [recorded comparisons](https://github.com/blooddownunder/bloodraw/blob/48cf5ca1daa5c32703cf19016c9c788c0d44efbd/docs/CAMERAS.md#verification) cover **2,212 CC0 captures across 959 make/model pairs** and 56,096,783,725 sensor samples. On one lossy iPhone 15 Pro JPEG XL file, 280,536 samples differed by one code. The [additional gallery records](tests/gallery-corpus.jsonl) give credits and checksums for optional local tests. Camera originals and reference decoders are excluded.

DNG supports measured classic TIFF and BigTIFF layouts through DNG 1.7.1, strips and tiles, integer and floating-point data, lossless and lossy JPEG, JPEG XL, and DEFLATE for floating-point and 32-bit integer primary images. Supported profiles include custom illuminants, colour matrices, gain maps, lens corrections and transparency. The decoder rejects unsupported combinations. Matching sensor values does not guarantee the same tone, crop or colour as the camera JPEG.

### Sequences and limits

The editor extracts individual photographs from supported recordings. Examples include Canon Cinema RAW Light, Nikon N-RAW, ProRes RAW, Blackmagic RAW, ARRIRAW, selected early RED ONE and CineForm files, Phantom CINE, Magic Lantern MLV/RAWM and MotionCam. There is no playback, audio processing, stabilization or multi-frame fusion. BRAW exposes the recorded partially processed luminance and chroma samples. Some experimental recorder layouts have only simulated test inputs.

Select all parts of a split Magic Lantern recording together. Photron MRAW needs its matching CIH or CIHX header. MotionCam ZIP support is specific to that writer. For ambiguous SER byte order or FITS row order and plane interpretation, the information dialog offers supported alternatives on separate copies. The chosen view stays with the edit.

Ordinary browser RAW files are limited to **512 MiB**. Ordinary sensors are limited to 110 million pixels and 16,384 pixels per side. Selected single-plane layouts permit 180 million pixels. Dedicated readers handle larger measured formats by reading indexes, selected records or image bands. File reads use chunks of up to 8 MiB. Several movie readers support 64-bit offsets; standalone CineForm and early RED ONE still require files smaller than 4 GiB. Devices can run out of memory below these limits.

## Build and run

Use Node.js 22.12+ with npm, [Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29), Clang with wasm32 support and `wasm-ld` (LLD). Linux x86-64 with Node 24 and LLVM 21 is the tested setup. Install the tools on `PATH` or set `BLOOD` and `BLOOD_WASM_LD` to absolute paths. See the [Linux build workflow](.github/workflows/build.yml) for the compiler download and checksum.

```sh
git clone --recurse-submodules https://github.com/blooddownunder/bloodlight.git
cd bloodlight
npm ci
npm run build
npm run preview
```

The `engine/` submodule pins [Blood RAW at `48cf5ca`](https://github.com/blooddownunder/bloodraw/tree/48cf5ca1daa5c32703cf19016c9c788c0d44efbd). After pulling updates or cloning without submodules, run `git submodule update --init -- engine` before building.

**Source archives:** the complete source ZIP on the [Releases page](https://github.com/blooddownunder/bloodlight/releases) includes that release's `engine/`. Follow the build instructions in that ZIP. GitHub's automatic “Source code” archives omit submodule contents. For this revision, unpack [Blood RAW `48cf5ca`](https://github.com/blooddownunder/bloodraw/archive/48cf5ca1daa5c32703cf19016c9c788c0d44efbd.zip) into `engine/` so that `engine/package.blood` exists. Start at `npm ci` from the editor directory.

Open the printed network URL on port 4173. The preview listens on `0.0.0.0`; use `npm run preview -- --host 127.0.0.1` for local access only. Serve the site at the origin root with `application/wasm` for `.wasm` files. HTTPS or localhost enables the offline service worker and, where available, WebGPU. Plain HTTP on the LAN uses WebAssembly. After an update, close old tabs and reopen the site to activate a waiting offline cache.

| Command | Result |
| --- | --- |
| `npm run dev` | Compile the engine and start Vite. Run `npm run engine` again after editing Blood sources. |
| `npm run native` | Generate `build/grading.h`, the shared library (`build/libgrading.so` on Linux) and its runtime notices. |
| `npm run engine` | Generate `public/grading.wasm`. |
| `npm run build` | Build the standard Blood app in `dist/`. |
| `npm run build:blood` | Build the same app in `build/blood-only/`, leaving `dist/` untouched. |
| `python3 scripts/package-blood.py` | Check the built Blood-only files, offline cache and notices against the installed dependencies, then write `build/BloodLight-blood-only.zip`. Extract and serve at the origin root. |
| `python3 scripts/package-blood.py --library` | After `npm run native` and `npm run engine` on Linux x86-64, package the shared library, C header, WASM, MIT licence, runtime and format notices in `build/BloodLight-RAW-linux-x86_64.zip`. |

### Optional LibRaw compatibility

The root installation and both standard outputs omit LibRaw. Only the compatibility build adds its decoder, worker and notices. It tries Blood on new imports before falling back on eligible files. It requires its own installation:

```sh
npm ci --prefix compat --ignore-scripts
npm run build:compat
npm run preview:compat
```

`build/compat/` includes `libraw-wasm-nothread` with LibRaw and Little CMS. Stop any existing preview before switching builds on the same port. To switch back, serve `dist/` again. Check **About → Third-party notices** to confirm which build is active.

## Using the RAW library

The generated C header `build/grading.h` gives exact types and argument order. Each slice takes a pointer and an **element count**. Use separate, non-overlapping input and output buffers. Check size arithmetic and every return value: recognizing a header alone does not validate the pixel data.

| Task | API |
| --- | --- |
| Develop a still | `raw_info` fills `[width, height]`. Allocate `width × height × 4` bytes and call `raw_decode` for straight RGBA8 in display orientation. |
| Select a frame or saved revision | `raw_development_info` fills `[width, height, frameCount]`. Pass the same revision and index to `raw_develop_frame`. `raw_frame_info` uses revision 2. API indices start at zero, the UI starts at one, and still APIs select frame zero. |
| Read unrotated samples | `raw_sensor_info` or `raw_frame_sensor_info` returns `[width, height, channels]`. Allocate their product in elements. These dimensions can include masked margins and differ from the displayed crop. |
| Preserve precision | `raw_sample_type` / `raw_frame_sample_type` returns TIFF type 3, 4, 11 or 12. Use `raw_unpack` (u16), `raw_unpack_u32`, `raw_unpack_float` or `raw_unpack_double`, respectively, or their `raw_unpack_frame*` variants. The u16 projection can lose precision. `raw_fits_unpack_bits` exposes stored FITS bits. |
| Read camera settings | `raw_metadata` / `raw_frame_metadata` fills a 128-byte model buffer and four floats: ISO, seconds, f-number and focal length in mm. ARRIRAW uses exposure index and T-stop. |

For WebAssembly, instantiate `grading.wasm` with no imports and call `__wasm_call_ctors()` once per instance. Use `blood_alloc(bytes, 16)` to reserve buffers and recreate typed array views after memory growth. The browser reuses the compiled module with a fresh instance per development.

For range-based decoding, [src/decode.js](src/decode.js) demonstrates how to supply the prefix, index, file size and selected data to the format-specific exports in [package.blood](https://github.com/blooddownunder/bloodraw/blob/48cf5ca1daa5c32703cf19016c9c788c0d44efbd/package.blood). Blood checks the supplied ranges against the container. See the [Blood RAW API guide](https://github.com/blooddownunder/bloodraw/blob/48cf5ca1daa5c32703cf19016c9c788c0d44efbd/docs/API.md) for the full interface.

## Quick verification

After building, install Chromium once with `npx playwright install chromium --only-shell`, then run **`npm run test:smoke`**. This checks offline RAW development, saved edits and copies, crop and PNG export, and the installed notices and cache. Set `BLOOD_ONLY=1` for `build/blood-only/` or `BLOODLIGHT_COMPAT=1` for `build/compat/`.

For a short real-camera check, set either or both directories before running the same command. Each directory needs only the files listed here. The tests never download them.

- `RAW_FIXTURES` ([raw.pixls.us](https://raw.pixls.us/)): `980.cr2`, `8964.cr3`, `5147.nef`, `865.raf`, `241.orf`, `7751.dng`.
- `RAW_EXTRA_FIXTURES` (RawDB): `sony-ilce-7m4-666b34a5.arw`, `panasonic-dc-s9-7d4641e5.rw2`, `apple-iphone-15-pro-c9c27aaa.dng`.

To look up a mode without opening any photos, run `node engine/verification/cameras.mjs --list 'EOS R5'`. `npm run blood -- check`, `npm run blood -- test` and `npm run blood -- lint` cover the engine. `npm test` runs the broader build and browser suite. Unset the fixture variables for that suite unless you have the additional files it exercises.

## Rendering and assets

The worker develops RAW to 8-bit sRGB before grading. Settled previews (up to 1,920 pixels on the long edge), masks and exports use Blood. During unmasked slider drags, WebGPU can interpolate a 33³ lookup table generated by Blood. Large segmented images can use the Blood JPEG encoder or streamed PNG. WebP is limited to 16,383 pixels per side. Browser canvas and memory limits still apply.

BloodLight uses its own [floodlight mark](public/mark.svg) and the [Anton](public/fonts/anton-OFL.txt), [OpenMono](public/fonts/OpenMono-OFL.txt) and Inter fonts. The twelve 3840 × 2560 practice JPEGs were generated locally with [Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) and enlarged with [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN). Their 420 × 280 thumbnails are in `public/thumbs/`. No image generation runs in the editor. Retired sample edits remain hidden in IndexedDB; imported photos and edits stay in place.

## Distribution and licences

The original **BloodLight editor code, tests and documentation** are available under the [MIT licence](LICENSE), Copyright (c) 2026 Upcastr. The [asset terms](ASSETS.txt) cover the floodlight artwork, names and practice images and identify the separate font and icon licences. You can replace these assets in a fork. The `private` flag in `package.json` prevents accidental publication to npm.

Blood RAW has its own [MIT licence](https://github.com/blooddownunder/bloodraw/blob/48cf5ca1daa5c32703cf19016c9c788c0d44efbd/LICENSE), [runtime notices](https://github.com/blooddownunder/bloodraw/blob/48cf5ca1daa5c32703cf19016c9c788c0d44efbd/THIRD-PARTY-NOTICES.txt) and [format notices](https://github.com/blooddownunder/bloodraw/blob/48cf5ca1daa5c32703cf19016c9c788c0d44efbd/FORMAT-NOTICES.md). Keeping the two licences separate lets you use the library on its own.

Keep `LICENSE.txt`, `ASSETS.txt` and `THIRD-PARTY-NOTICES.txt` with the distributed web app. All three open offline from **About BloodLight**. The last file includes the Blood RAW notices, browser helpers, metadata reader, icons and fonts. The [optional compatibility build](#optional-libraw-compatibility) also has [separate obligations](compat/notices.txt) for LibRaw and its dependencies. Review those before redistributing that build.

### Digital Negative (DNG)

Adobe specifies this notice for distributions under the [DNG Specification Patent License](https://helpx.adobe.com/camera-raw/desktop/dng-and-file-formats/digital-negative.html):

> This product includes DNG technology under license by Adobe.

The grant covers specified essential claims for compliant DNG implementations. Review the other codecs separately, including [TicoRAW](https://www.intopix.com/tico-raw) and [ProRes RAW](https://support.apple.com/en-us/118584). An MIT copyright licence alone cannot establish patent clearance or vendor certification.
