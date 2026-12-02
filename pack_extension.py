#!/usr/bin/env python3
"""Validate TableGrab Pro Manifest V3 bundle and package dist ZIP."""

from __future__ import annotations

import json
import re
import sys
import zipfile
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def validate_extension(ext_dir: Path) -> tuple[str, list[Path]]:
    manifest_path = ext_dir / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Missing manifest.json at {manifest_path}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("manifest_version") != 3:
        raise ValueError("manifest_version must be 3")

    for required_key in ("name", "version", "description", "permissions", "action", "icons"):
        if required_key not in manifest:
            raise ValueError(f"manifest.json missing required key: {required_key}")

    version = str(manifest["version"])

    # Verify popup.html obeys MV3 CSP (no inline script bodies or inline event attributes)
    popup_html_path = ext_dir / manifest["action"]["default_popup"]
    if not popup_html_path.is_file():
        raise FileNotFoundError(f"Missing popup HTML: {popup_html_path}")
    popup_html = popup_html_path.read_text(encoding="utf-8")

    inline_script = re.search(r"<script(?![^>]*\bsrc=)[^>]*>.*?</script>", popup_html, re.IGNORECASE | re.DOTALL)
    if inline_script:
        raise ValueError("MV3 CSP violation: inline <script> found in popup.html")

    inline_handler = re.search(r"\son[a-z]+\s*=", popup_html, re.IGNORECASE)
    if inline_handler:
        raise ValueError(f"MV3 CSP violation: inline event handler found in popup.html ({inline_handler.group(0)})")

    required_files = [
        manifest_path,
        popup_html_path,
        ext_dir / "popup.css",
        ext_dir / "popup.js",
        ext_dir / "exporter.js",
    ]

    for icon_rel in set(list(manifest.get("icons", {}).values()) + list(manifest.get("action", {}).get("default_icon", {}).values())):
        required_files.append(ext_dir / icon_rel)

    deduped: list[Path] = []
    seen = set()
    for p in required_files:
        resolved = p.resolve()
        if not resolved.is_file():
            raise FileNotFoundError(f"Missing required extension file: {p}")
        if resolved not in seen:
            seen.add(resolved)
            deduped.append(resolved)

    return version, deduped


def main() -> int:
    root = Path(__file__).resolve().parent
    ext_dir = root / "extension"
    dist_dir = root / "dist"
    dist_dir.mkdir(parents=True, exist_ok=True)

    version, files_to_pack = validate_extension(ext_dir)
    zip_path = dist_dir / f"tablegrab-pro-v{version}.zip"

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(files_to_pack):
            arcname = file_path.relative_to(ext_dir.resolve()).as_posix()
            zf.write(file_path, arcname=arcname)

    print(f"Manifest V3 validation PASSED (version {version}).")
    print(f"Created package: {zip_path}")
    with zipfile.ZipFile(zip_path, "r") as zf:
        print("Packaged files:")
        for info in zf.infolist():
            print(f"  - {info.filename} ({info.file_size} bytes)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
