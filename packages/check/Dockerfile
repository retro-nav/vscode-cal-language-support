# cal-check as a build server gets it. Built from dist/cal-check by the service `check-image`.
FROM public.ecr.aws/docker/library/node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
LABEL org.opencontainers.image.source="https://github.com/retro-nav/vscode-cal-language-support" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later" \
      org.opencontainers.image.description="Checks C/AL objects of Dynamics NAV"
COPY *.js LICENSE THIRD-PARTY-NOTICES.txt /opt/cal-check/
RUN chmod +x /opt/cal-check/cal-check.js && ln -s /opt/cal-check/cal-check.js /usr/local/bin/cal-check
WORKDIR /project
# Azure DevOps and GitLab start a shell in it, which an entry point would prevent.
ENTRYPOINT []
CMD ["cal-check"]
