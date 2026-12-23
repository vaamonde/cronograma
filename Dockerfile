# Sistema de Cronogramas - imagem da aplicação (o banco MySQL roda em outro contêiner: veja docker-compose.yml)
ARG NODE_VERSION=26
FROM node:${NODE_VERSION}-slim

ENV NODE_ENV=production PORTA=20000 HOST=0.0.0.0 UPLOAD_DIR=/data/uploads
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY db ./db
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh

# Arquivos enviados (fotos, plantas, PDFs) ficam no volume /data/uploads
RUN chmod +x /usr/local/bin/entrypoint.sh && mkdir -p /data/uploads && chown -R node:node /data /app
USER node
VOLUME ["/data/uploads"]
EXPOSE 20000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORTA||20000)+'/api/publico/unidades').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["entrypoint.sh"]
CMD ["node", "src/server.js"]
