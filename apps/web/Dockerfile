# syntax=docker/dockerfile:1
# Build context is the repo ROOT.

FROM node:22-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/web --include-workspace-root

# --- dev: used by docker-compose.yml.
FROM deps AS dev
COPY apps/web apps/web
WORKDIR /repo/apps/web
ENV NODE_ENV=development
CMD ["npm", "run", "dev"]

# --- build: turn the React code into finished files. On the live site the API is on the same
# address, under /api, so the same image works for every domain.
FROM deps AS build
COPY apps/web apps/web
ENV VITE_API_URL=/api
RUN npm run build --workspace apps/web
# A compressed copy next to each file, so Nginx does not have to do it again for every visitor.
RUN find apps/web/dist -type f \( -name '*.html' -o -name '*.js' -o -name '*.css' \) -exec gzip -9k {} +

# --- prod: the finished files and the Nginx rules. No Node, no source code, no developer tools.
# This does not serve anything itself. It hands its files to the Nginx that is already running, and
# ends (nginx/publish.sh). So a new version of the web app never closes the front door.
FROM nginx:1.30-alpine AS prod
COPY apps/web/nginx /release/nginx
COPY --from=build /repo/apps/web/dist /release/html
CMD ["sh", "/release/nginx/publish.sh"]
