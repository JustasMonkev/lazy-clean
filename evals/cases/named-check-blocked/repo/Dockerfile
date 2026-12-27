FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY data ./data
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
