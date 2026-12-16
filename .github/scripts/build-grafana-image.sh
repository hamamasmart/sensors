#!/usr/bin/env bash
# Build the Grafana image (tag grafana:latest) with its plugins baked in:
#   - grafana-llm-app 1.3.0: the official release with its backend rebuilt from
#     upstream v1.3.0 + grafana/patches/grafana-llm-app-user-permissions.patch,
#     which limits MCP tools to the signed-in user's own Grafana permissions
#     (upstream PR: https://github.com/grafana/grafana-llm-app/pull/1103).
#     Rebuilding the backend breaks the plugin signature, so it runs unsigned.
#   - hamama-assistant-app: our AI assistant (grafana/plugins/hamama-assistant-app),
#     built from source here; unsigned.
#   - yesoreyeram-infinity-datasource 4.1.9.
# It also patches Grafana's frontend so hamama-assistant-app may dock in the
# extension sidebar (grafana/patches/extension-sidebar-allowlist.py).
# Every download is pinned by SHA-256. Needs go (version from the LLM app's
# go.mod), node/npm (version from the assistant's .nvmrc), git, curl, unzip
# and docker. Run from the repo root.
set -euo pipefail

GRAFANA_IMAGE=grafana/grafana:13.4.0
LLM_VERSION=1.3.0
LLM_ZIP_SHA256=10d3c2823e2729f21650d3a3956387ec994ccc74454ee27127653f71063c0921
INFINITY_VERSION=4.1.9
INFINITY_ZIP_SHA256=b7d9e7219e26f655c9b03dc19c3d58bd2c4243c5b603956dab34c1c299c3cbe4

repo_root=$(pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
plugins="$work/context/plugins"
mkdir -p "$plugins"

fetch() { # url sha256 dest
  curl -fsSL --retry 3 -o "$3" "$1"
  echo "$2  $3" | sha256sum -c --quiet -
}

# --- Grafana LLM app, patched backend -------------------------------------
fetch "https://grafana.com/api/plugins/grafana-llm-app/versions/${LLM_VERSION}/download?os=linux&arch=amd64" \
  "$LLM_ZIP_SHA256" "$work/llm.zip"
unzip -q "$work/llm.zip" -d "$plugins"

git clone -q --depth 1 --branch "v${LLM_VERSION}" https://github.com/grafana/grafana-llm-app.git "$work/llm-src"
git -C "$work/llm-src" apply "$repo_root/grafana/patches/grafana-llm-app-user-permissions.patch"
version="${LLM_VERSION}+userperms"
build_info="{\"time\":$(date +%s)000,\"pluginID\":\"grafana-llm-app\",\"version\":\"${version}\"}"
(cd "$work/llm-src/packages/grafana-llm-app" && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath \
  -o "$plugins/grafana-llm-app/gpx_llm_linux_amd64" \
  -ldflags "-w -s -extldflags \"-static\" -X main.version=${version} -X 'github.com/grafana/grafana-plugin-sdk-go/build.buildInfoJSON=${build_info}'" \
  ./pkg)
# The signature manifest no longer matches the rebuilt backend.
rm -f "$plugins/grafana-llm-app/MANIFEST.txt"
# Only the linux/amd64 backend is needed (Lightsail is x86_64).
find "$plugins/grafana-llm-app" -maxdepth 1 -name 'gpx_llm_*' ! -name 'gpx_llm_linux_amd64' -delete

# --- Hamama Assistant (our plugin) -------------------------------------------
(cd "$repo_root/grafana/plugins/hamama-assistant-app" && npm ci --no-audit --no-fund && npm run build)
cp -r "$repo_root/grafana/plugins/hamama-assistant-app/dist" "$plugins/hamama-assistant-app"
find "$plugins/hamama-assistant-app" -name '*.map' -delete

# --- Infinity ---------------------------------------------------------------
fetch "https://grafana.com/api/plugins/yesoreyeram-infinity-datasource/versions/${INFINITY_VERSION}/download?os=linux&arch=amd64" \
  "$INFINITY_ZIP_SHA256" "$work/infinity.zip"
unzip -q "$work/infinity.zip" -d "$plugins"

# --- Grafana frontend: extension sidebar allow-list ----------------------------
docker pull -q "$GRAFANA_IMAGE" >/dev/null
build_dir=/usr/share/grafana/public/build
chunk=$(docker run --rm --entrypoint sh "$GRAFANA_IMAGE" -c \
  "grep -l 'grafana-grotfood-app\"]' $build_dir/*.js" | xargs -n1 basename)
mkdir -p "$work/context/public-build"
cid=$(docker create "$GRAFANA_IMAGE")
docker cp "$cid:$build_dir/$chunk" "$work/context/public-build/$chunk"
docker cp "$cid:$build_dir/assets-manifest.json" "$work/context/public-build/assets-manifest.json"
docker rm "$cid" >/dev/null
python3 "$repo_root/grafana/patches/extension-sidebar-allowlist.py" "$work/context/public-build"
chmod -R go+rX "$work/context/public-build"

chmod -R u+rwX,go+rX "$plugins"
ls "$plugins"
cp "$repo_root/grafana/Dockerfile" "$work/context/Dockerfile"
docker build --build-arg "GRAFANA_IMAGE=$GRAFANA_IMAGE" -t grafana:latest "$work/context"
