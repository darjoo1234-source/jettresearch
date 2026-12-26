FROM node:22-alpine
WORKDIR /app
COPY package.json handler.js server.mjs ./
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
