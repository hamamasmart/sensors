# Grafana image for the hamama-grafana Lightsail container service, built by
# .github/scripts/build-grafana-image.sh (which sets GRAFANA_IMAGE and stages
# ./plugins and ./public-build). See docs/grafana.md.
ARG GRAFANA_IMAGE
FROM ${GRAFANA_IMAGE}

# Plugins: pinned versions, checksums verified, nothing downloaded at startup.
COPY --chown=472:0 plugins/ /var/lib/grafana/plugins/
# Grafana frontend files patched to let hamama-assistant-app dock in the
# extension sidebar (grafana/patches/extension-sidebar-allowlist.py).
COPY public-build/ /usr/share/grafana/public/build/
