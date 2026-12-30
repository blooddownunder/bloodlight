"""Package the built Blood-only editor or its native and WebAssembly library."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from subprocess import check_output
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
SITE = BUILD / "blood-only"
WASM = ROOT / "public" / "grading.wasm"
SAMPLES = "Banksia Boats Braies Highlands Kingfisher Lakeside Nightfall Pines Portrait RedEarth Summit Tide".split()


def check_notices(directory, *, library=False):
    # Use the build's generators so stale permissions cannot ship.
    # Only webLicenceFiles() needs the installed npm dependencies.
    expression = "engineLicenceFiles()" if library else "webLicenceFiles()"
    script = ("import { engineLicenceFiles, webLicenceFiles } from './scripts/notices.js'; "
              f"process.stdout.write(JSON.stringify({expression}))")
    expected = json.loads(check_output(["node", "--input-type=module", "-e", script], cwd=ROOT))
    files = {}
    for name, text in expected.items():
        path = directory / name
        if not path.is_file() or path.is_symlink() or path.read_bytes() != text.encode() or "LibRaw" in text:
            raise ValueError(f"Rebuild {directory} with the current {name}")
        files[name] = path
    return files


def site_files():
    # Never include a compatibility worker, private fixtures or project files.
    static = {
        "grading.wasm", "site.webmanifest", "mark.svg", "bloodlight-192.png", "bloodlight-512.png",
        "fonts/anton.woff2", "fonts/anton-OFL.txt", "fonts/OpenMono-OFL.txt",
        "fonts/openmono-brand-700.woff2", "fonts/openmono-kinky-400.woff2",
        *(f"{folder}/{name}.jpg" for folder in ("samples", "thumbs") for name in SAMPLES),
    }
    files = static | {"index.html"} | set(check_notices(SITE))
    assets = re.compile(r"assets/(?:(?:index|renderer)-[\w-]+\.js|index-[\w-]+\.css|inter-latin-wght-normal-[\w-]+\.woff2)")
    for path in SITE.rglob("*"):
        name = path.relative_to(SITE).as_posix()
        if path.is_symlink():
            raise ValueError(f"Unexpected link: {name}")
        if path.is_file() and name not in files and name != "sw.js":
            if not assets.fullmatch(name):
                raise ValueError(f"Unexpected web asset: {name}")
            files.add(name)
    for name in static:
        if (SITE / name).read_bytes() != (ROOT / "public" / name).read_bytes():
            raise ValueError(f"Stale web asset: {name}")

    # Match Vite's version calculation so an old service worker cannot ship
    # with a new engine, or with a missing stylesheet, font or photograph.
    paths = sorted("/" + name for name in files)
    template = (ROOT / "scripts/sw.js").read_bytes()
    version = sha256(template)
    for path in paths:
        version.update(path.encode())
        version.update((SITE / path[1:]).read_bytes())
    worker = template.replace(b"CACHE_FILES", json.dumps(paths, separators=(",", ":")).encode())
    worker = worker.replace(b"CACHE_VERSION", version.hexdigest()[:16].encode())
    if worker != (SITE / "sw.js").read_bytes():
        raise ValueError("Stale site or offline cache. Run npm run build:blood first.")
    return {name: SITE / name for name in sorted(files | {"sw.js"})}


def library_files():
    # Keep the standalone distribution independent of the web installation.
    files = check_notices(BUILD, library=True)
    files.update({name: BUILD / name for name in ("grading.h", "libgrading.so")})
    files["grading.wasm"] = WASM
    if any(path.is_symlink() for path in files.values()):
        raise ValueError("Unexpected link in RAW library inputs")
    with files["libgrading.so"].open("rb") as lib:
        header = lib.read(20)
    if header[:6] != b"\x7fELF\x02\x01" or header[16:20] != b"\x03\x00\x3e\x00":
        raise ValueError("This archive requires the x86-64 Linux shared library")
    return files


def package(output, files):
    with TemporaryDirectory(dir=output.parent) as work:
        path = Path(work) / output.name
        with ZipFile(path, "w") as archive:
            for name, source in files.items():
                entry = ZipInfo(name)  # Fixed timestamp for repeatable downloads.
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, source.read_bytes(), compress_type=ZIP_DEFLATED)
        with ZipFile(path) as archive:
            if archive.namelist() != list(files) or any(archive.read(name) != src.read_bytes() for name, src in files.items()):
                raise ValueError("The ZIP differs from the built files")
        path.replace(output)
    print(f"{output.name}: {len(files)} files, {output.stat().st_size:,} bytes, SHA-256 {sha256(output.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", action="store_true", help="package the Linux x86-64 library, header, WASM and notices")
    if parser.parse_args().library:
        package(BUILD / "BloodLight-RAW-linux-x86_64.zip", library_files())
    else:
        package(BUILD / "BloodLight-blood-only.zip", site_files())
