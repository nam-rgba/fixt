ARG NODE_VERSION=26


# development stage
FROM node:${NODE_VERSION}-alpine as dev

# xác định thư mục làm việc trong container, nếu thư mục chưa tồn tại thì Docker sẽ tự tạo ra
WORKDIR /app
# copy các file package.json và pnpm-lock.yaml vào thư mục làm việc
COPY package.json ./
COPY pnpm-lock.yaml ./
# cài đặt pnpm và các dependencies của dự án
RUN npm install -g pnpm
RUN pnpm install --frozen-lockfile
# copy toàn bộ mã nguồn của dự án vào thư mục làm việc trong container
COPY . .
# build ứng dụng NestJS
RUN pnpm build products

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

# 
# CMD ["node", "dist/apps/products/src/main.js"]
CMD ["node", "dist/apps/products/main.js"]


