FROM node:22-slim
WORKDIR /app
COPY server.js ai.js seed.js schedule.js package.json ./
COPY public ./public
ENV PORT=3000 DB_FILE=/data/app.db
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
