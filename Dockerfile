ARG NODE_IMAGE=public.ecr.aws/docker/library/node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html ./
COPY src ./src
COPY public ./public
COPY server ./server
COPY test ./test
COPY licenses ./licenses
RUN npm test && npm run build && npm prune --omit=dev --no-audit --no-fund && mkdir /forme-data

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production PORT=4177 FORME_DB_PATH=/data/workspaces.sqlite
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/src ./src
COPY --from=build /app/server ./server
COPY --from=build /app/licenses ./licenses
COPY --from=build --chown=1000:1000 /forme-data /data
USER 1000:1000
VOLUME ["/data"]
EXPOSE 4177
CMD ["node", "server/index.js"]
