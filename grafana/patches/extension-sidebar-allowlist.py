#!/usr/bin/env python3
"""Allow hamama-assistant-app to use Grafana's extension sidebar.

Grafana 13.4 only docks extension-sidebar components (the side panel the
official Grafana Assistant uses) for a hard-coded list of Grafana's own plugins
(PERMITTED_EXTENSION_SIDEBAR_PLUGINS in
public/app/core/components/AppChrome/ExtensionSidebar/ExtensionSidebarProvider.tsx).
This adds our plugin ID to that list in Grafana's built frontend bundle and
updates the chunk's subresource-integrity hash in assets-manifest.json, which
Grafana uses to render the <script integrity=...> tags.

Usage: extension-sidebar-allowlist.py <public/build dir>
Fails unless the list is found exactly once, so a Grafana upgrade that changes
it breaks the image build instead of silently dropping the side chat.
"""

import base64
import hashlib
import json
import pathlib
import sys

PLUGIN_ID = "hamama-assistant-app"
LIST_END = '"grafana-pathfinder-app","grafana-grotfood-app"]'
PATCHED_END = f'"grafana-pathfinder-app","grafana-grotfood-app","{PLUGIN_ID}"]'


def main(build_dir: pathlib.Path) -> None:
    matches = [p for p in build_dir.glob("*.js") if LIST_END in p.read_text(encoding="utf-8", errors="ignore")]
    if len(matches) != 1:
        sys.exit(f"expected the extension sidebar allow-list in exactly one chunk, found {len(matches)}")
    chunk = matches[0]
    source = chunk.read_text(encoding="utf-8")
    if source.count(LIST_END) != 1:
        sys.exit(f"expected one allow-list in {chunk.name}, found {source.count(LIST_END)}")
    patched = source.replace(LIST_END, PATCHED_END)
    chunk.write_text(patched, encoding="utf-8")

    digest = base64.b64encode(hashlib.sha384(patched.encode("utf-8")).digest()).decode()
    manifest_path = build_dir / "assets-manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    updated = 0

    def walk(node):
        nonlocal updated
        if isinstance(node, dict):
            if str(node.get("src", "")).endswith("/" + chunk.name) and "integrity" in node:
                node["integrity"] = f"sha384-{digest}"
                updated += 1
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(manifest)
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"patched {chunk.name}: added {PLUGIN_ID}; updated {updated} integrity entr{'y' if updated == 1 else 'ies'}")


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
