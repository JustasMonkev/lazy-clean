FROM node:22-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY src ./src
COPY rules ./rules

FROM base AS test
COPY tools/brisk ./tools/brisk
COPY scripts ./scripts
COPY test ./test
ENV BRISK_TIMEOUT=20000
RUN node tools/brisk/cli.js --bail

FROM base
USER node
WORKDIR /docs
ENTRYPOINT ["node", "/app/src/cli.js"]
