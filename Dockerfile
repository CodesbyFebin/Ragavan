FROM node:20-alpine AS build
WORKDIR /app
COPY package.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm install --workspaces --include-workspace-root
COPY client client
RUN npm run build -w client

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8787
COPY package.json ./
COPY server/package.json server/
RUN npm install -w server --omit=dev
COPY server server
COPY --from=build /app/client/dist client/dist
VOLUME ["/app/server/data"]
EXPOSE 8787
CMD ["node", "server/src/index.js"]
