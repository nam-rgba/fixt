ARG NODE_VERSION=26


# development stage
FROM node:${NODE_VERSION}-alpine as dev
workdir /app
copy package.json ./
copy pnpm-lock.yaml ./
RUN npm install -g pnpm
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# production stage
FROM node:${NODE_VERSION}-alpine as runner
ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}
WORKDIR /app
COPY package.json ./
COPY pnpm-lock.yaml ./
RUN npm install -g pnpm
RUN pnpm install --frozen-lockfile --prod
COPY --from=dev /app/dist ./dist

CMD ["node", "dist/apps/products/main.js"]


