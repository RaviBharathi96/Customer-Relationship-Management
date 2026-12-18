FROM postgres:17-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends age ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --chmod=755 ops/backup.sh /usr/local/bin/kinlo-backup
USER postgres
HEALTHCHECK --interval=1h --timeout=5s --start-period=10m CMD test -n "$(find /backups/last-success.txt -mmin -1560 -print 2>/dev/null)"
ENTRYPOINT ["bash","-c"]
CMD ["while true; do /usr/local/bin/kinlo-backup || exit 1; sleep 86400; done"]
