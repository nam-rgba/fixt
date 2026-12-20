ARG NODE_VERSION=26

FROM node:${NODE_VERSION}-alpine as deps
workdir /app
copy package.json ./
copy pnpm-lock.yaml ./
RUN npm install -g pnpm
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build


