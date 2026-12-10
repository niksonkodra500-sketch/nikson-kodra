FROM node:20-alpine
WORKDIR /app
COPY . .
ENV PORT=8787
ENV INTERVAL=10
EXPOSE 8787
CMD ["node","live-agent.mjs","--port","8787","--interval","10"]