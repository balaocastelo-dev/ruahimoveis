FROM node:22-bookworm-slim
WORKDIR /opt/whatsapp-bridge
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
ENV PORT=8787
EXPOSE 8787
VOLUME ["/opt/whatsapp-bridge/sessao"]
CMD ["node", "server.js"]
