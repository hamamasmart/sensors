# Grafana image for the hamama-grafana Lightsail container service, built by
# .github/scripts/build-grafana-image.sh (which sets GRAFANA_IMAGE and stages
# ./plugins). See docs/grafana.md.
ARG GRAFANA_IMAGE=grafana/grafana:13.4.0
FROM ${GRAFANA_IMAGE}

# Plugins: pinned versions, checksums verified, nothing downloaded at startup.
COPY --chown=472:0 plugins/ /var/lib/grafana/plugins/
