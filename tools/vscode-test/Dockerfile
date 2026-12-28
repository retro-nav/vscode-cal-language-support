FROM public.ecr.aws/docker/library/node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xvfb xauth libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 \
    libdrm2 libgtk-3-0 libgbm1 libasound2 libxkbfile1 libsecret-1-0 libxshmfence1 dbus \
  && rm -rf /var/lib/apt/lists/*
ARG VSCODE_VERSION
RUN case "$(dpkg --print-architecture)" in arm64) a=arm64;; *) a=x64;; esac \
  && mkdir /vscode && curl -fsSL "https://update.code.visualstudio.com/${VSCODE_VERSION}/linux-${a}/stable" | tar -xz -C /vscode --strip-components=1
USER node
CMD ["sh", "/work/tools/vscode-test/run.sh"]
