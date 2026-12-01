FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json server.mjs style.css ./
ENV NODE_ENV=production HOST=0.0.0.0
CMD ["node", "server.mjs"]
