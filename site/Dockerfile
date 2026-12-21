# Site vitrine de Browsy : build Vite (contexte = racine du dépôt), servi par nginx.
FROM node:22.21-alpine AS build
WORKDIR /app/site
COPY site/package.json site/package-lock.json ./
RUN npm ci --no-audit --no-fund
# Le site lit la version (package.json), le CHANGELOG et le lecteur de changelog de l'app.
COPY package.json CHANGELOG.md /app/
COPY src/shared/changelog.ts /app/src/shared/changelog.ts
COPY site/ ./
RUN npm run build

FROM nginx:1.29-alpine
COPY site/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/site/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
