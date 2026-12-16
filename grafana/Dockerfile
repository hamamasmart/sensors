# Grafana image for the hamama-grafana Lightsail container service.
# The plugins are staged into ./plugins by .github/scripts/build-grafana-image.sh
# (pinned versions, checksums verified), so the container doesn't download
# anything at startup. See docs/grafana.md.
FROM grafana/grafana:13.4.0

COPY --chown=472:0 plugins/ /var/lib/grafana/plugins/
