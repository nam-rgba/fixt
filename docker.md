# Docker files

WORKDIR là lệnh đặt thư mục làm việc trong container

Dockerfile trả lời câu hỏi: một ứng dụng được sinh ra thế nào?

# Docker CLI

```
docker run --rm -it --entrypoint sh fixt_products
```

Khi app lỗi, thay vì đoán, ta mở một "cửa sổ" vào bên trong container để xem nó có gì. Từng phần:

--entrypoint sh: bình thường container chạy lệnh CMD (ở đây là node dist/.../main.js) rồi chết ngay vì lỗi. Option này ghi đè lệnh khởi động, bắt container chạy sh (một shell) thay vì chạy app, nên nó sống đủ lâu để bạn xem.
-it: ghép của hai option. -i (interactive) giữ đầu vào mở để bạn gõ lệnh được, -t (tty) cấp cho bạn một terminal. Thiếu hai cái này, shell mở ra rồi thoát ngay.
--rm: tự xóa container khi thoát, đỡ để lại rác.
Dấu nhắc /app # trong ảnh cho thấy bạn đang đứng bên trong container, tại WORKDIR /app.

Alpine không có bash, chỉ có sh, nên mới dùng sh.

```
docker build --no-cache -f apps/products/Dockerfile -t fixt_products
```

Docker thường tái sử dụng các layer đã build (cache) để nhanh. Nhưng đôi khi cache khiến bạn chạy nhầm bản cũ. --no-cache buộc build lại toàn bộ. Dùng khi nghi ngờ "mình đã sửa mà sao vẫn y như cũ". Còn -f và -t bạn đã học ở câu trước.

```
docker run --rm --env-file .env -p 3000:3000 fixt_products
```

# Ghi chú Docker cho dự án NestJS monorepo (fixt)

Tổng hợp từ buổi học: Dockerfile multi-stage, docker build, gỡ lỗi container, Docker Compose, MySQL.

Bối cảnh dự án: NestJS monorepo (`apps/fixt`, `apps/orders`, `apps/products`, `libs/`), dùng pnpm, Node 26, WSL2 Ubuntu.

---

## 1. Dockerfile multi-stage

Một Dockerfile có thể chứa nhiều stage, mỗi stage bắt đầu bằng một lệnh `FROM`. Mỗi stage là một image **hoàn toàn mới**, không nhớ gì từ stage trước. Thứ duy nhất được mang sang là những gì chỉ định rõ bằng `COPY --from=<stage>`.

```
Stage dev (xưởng build)                  Stage runner (image cuối)
 FROM node:alpine                         FROM node:alpine (sạch)
 pnpm install (đủ devDependencies)        pnpm install --prod
 COPY . .                                 COPY --from=dev /app/dist ./dist
 pnpm build products  ──── dist/ ────►    CMD ["node", "dist/apps/products/main.js"]
        │
        └── Bị bỏ đi, không nằm trong image cuối
```

Lý do tách stage:

- Image cuối chỉ chứa JS đã build và production dependencies, không có TypeScript, compiler, source gốc.
- Image nhỏ hơn, deploy nhanh hơn, ít bề mặt tấn công hơn.
- Vì mỗi stage là môi trường riêng nên `COPY package.json` và `pnpm install` phải lặp lại ở mỗi stage.

### Dockerfile hoàn chỉnh cho `apps/products`

```dockerfile
# syntax=docker/dockerfile:1
ARG NODE_VERSION=26

# ---- Stage dev: cài đủ dependencies và build ----
FROM node:${NODE_VERSION}-alpine AS dev
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build products

# ---- Stage runner: chỉ giữ thứ cần để chạy ----
FROM node:${NODE_VERSION}-alpine AS runner
ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm
RUN pnpm install --frozen-lockfile --prod
COPY --from=dev /app/dist ./dist
USER node
CMD ["node", "dist/apps/products/main.js"]
```

Ghi chú:

- Viết hoa nhất quán `FROM ... AS ...`, `WORKDIR`, `COPY` để tránh cảnh báo `FromAsCasing`.
- `CMD` dạng exec (`["node", ...]`) giúp Node nhận trực tiếp tín hiệu `SIGTERM`, `docker stop` tắt app gọn gàng. Không bọc qua `npm start`.
- `USER node` để không chạy app bằng root.
- Node 25 trở lên không còn kèm Corepack, nên dùng `npm install -g pnpm`.
- Luôn kiểm tra lại đường dẫn trong `CMD` bằng `find dist -name main.js` (xem mục 3).

### `.dockerignore`

```
node_modules
dist
npm-debug.log
.git
.gitignore
.env
.env.*
Dockerfile
.dockerignore
README.md
```

`.env` nằm trong `.dockerignore`: truyền biến môi trường lúc chạy, không đóng gói secret vào image.

---

## 2. Lệnh `docker build`

```bash
docker build -f apps/products/Dockerfile -t fixt_products .
```

| Thành phần          | Ý nghĩa                                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `-f <file>`         | Chỉ định Dockerfile nào (khi Dockerfile không nằm ở thư mục context)                                                                     |
| `-t <tên[:tag]>`    | Đặt tên (và phiên bản) cho image. Không ghi tag thì mặc định `:latest`                                                                   |
| `.` (build context) | Thư mục gốc mà các lệnh `COPY` lấy file. Trong monorepo phải là thư mục gốc dự án để chép được `libs/`, `package.json`, `pnpm-lock.yaml` |
| `--no-cache`        | Build lại toàn bộ, bỏ qua cache (dùng khi nghi đang chạy nhầm bản cũ)                                                                    |
| `--target <stage>`  | Chỉ build tới stage đó                                                                                                                   |

Docker cache theo từng layer. Vì vậy luôn copy `package.json` và lockfile **trước**, source code **sau**: dependencies không đổi thì bước `pnpm install` được bỏ qua.

---

## 3. Gỡ lỗi "build được mà run không được"

### Triệu chứng

```
code: 'MODULE_NOT_FOUND',
requireStack: []
```

`requireStack` rỗng nghĩa là Node không tìm thấy **chính file khởi động**, không phải thiếu package.

### Quy trình gỡ lỗi

1. **Đọc lỗi kỹ.** Xác định lỗi là thiếu file khởi động hay thiếu package.
2. **Đặt giả thuyết.** Ví dụ: đường dẫn trong `CMD` sai.
3. **Vào xem bên trong image** thay vì đoán.
4. **Đối chiếu** thực tế với những gì `CMD` mong đợi.

### Các lệnh dùng để kiểm tra

```bash
# Mở shell bên trong image (bỏ qua CMD của app)
docker run --rm -it --entrypoint sh fixt_products

# Bên trong container:
ls dist                          # xem dist/ có gì
find dist -name main.js          # tìm file khởi động
find dist -type f | head -20     # liệt kê mọi file (20 dòng đầu)
```

| Phần                     | Ý nghĩa                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `--entrypoint sh`        | Ghi đè lệnh khởi động, chạy shell thay vì app (Alpine chỉ có `sh`, không có `bash`) |
| `-i`                     | Giữ đầu vào mở để gõ lệnh                                                           |
| `-t`                     | Cấp terminal                                                                        |
| `--rm`                   | Tự xóa container khi thoát                                                          |
| `find <thư mục> -name X` | Tìm đệ quy file có tên X                                                            |
| `find ... -type f`       | Chỉ lấy file, bỏ qua thư mục                                                        |
| `\| head -20`            | Pipe kết quả sang `head`, chỉ in 20 dòng đầu                                        |

### Nguyên nhân thực tế đã gặp

Kết quả kiểm tra cho thấy `dist/` chỉ có `dist/apps/orders/main.js`. Tức là `pnpm build` (không kèm tên app) chỉ build **project mặc định** trong `nest-cli.json` (là `orders`), còn `products` chưa hề được build.

Cách sửa:

```dockerfile
RUN pnpm build products
CMD ["node", "dist/apps/products/main.js"]
```

Đường dẫn output phụ thuộc trình biên dịch:

- Webpack: `dist/apps/<app>/main.js` (trường hợp của dự án này)
- tsc: `dist/apps/<app>/src/main.js`

Mỗi app có Dockerfile riêng: `orders` dùng `pnpm build orders` và `dist/apps/orders/main.js`.

### Các nguyên nhân khác hay gặp khi "build được mà run không được"

- **Thiếu biến môi trường:** `.env` không nằm trong image. Truyền lúc chạy bằng `--env-file .env`.
- **Package runtime nằm trong `devDependencies`:** stage `runner` chỉ cài `--prod` nên báo `Cannot find module`. Chuyển package sang `dependencies`.
- **Kết nối bằng `localhost`:** trong container, `localhost` là chính container. Phải dùng tên service (ví dụ `mysql`).
- **Quên map cổng:** thiếu `-p` thì không truy cập được từ máy host.

### Chạy container

```bash
docker run --rm --env-file .env -p 3000:3000 fixt_products
```

`-p <cổng máy>:<cổng container>`.

---

## 4. Docker Compose cho môi trường dev

```yaml
services:
  products:
    build:
      context: .
      dockerfile: ./apps/products/Dockerfile
      target: dev
    command: pnpm run start:dev products
    env_file:
      - .env
    ports:
      - '3000:3000'
    volumes:
      - .:/app
      - /app/node_modules
```

| Dòng                          | Tác dụng                                                             |
| ----------------------------- | -------------------------------------------------------------------- |
| `build.context`, `dockerfile` | Tương đương `docker build -f ... .`                                  |
| `target: dev`                 | Chỉ build tới stage `dev` (dev cần đủ devDependencies để chạy watch) |
| `command`                     | Ghi đè `CMD` của Dockerfile, chạy `nest start --watch products`      |
| `env_file`                    | Nạp `.env` vào container (giống `--env-file`)                        |
| `ports`                       | Giống `-p`                                                           |
| `.:/app`                      | Bind mount: thư mục dự án trên máy phủ lên `/app` trong container    |
| `/app/node_modules`           | Volume ẩn danh giữ lại `node_modules` đã cài trong image             |

### Vì sao cần volume `/app/node_modules`

Bind mount `.:/app` phủ lên toàn bộ `/app`, làm `node_modules` đã cài trong image bị che mất. Hậu quả: `Cannot find module` hoặc `nest: not found`. Ngoài ra `node_modules` của pnpm dùng symlink và có thể chứa binary không tương thích với Alpine. Thêm volume `/app/node_modules` để container vẫn dùng bản của image.

### `docker compose up` làm gì

1. Build image (nếu chưa có).
2. Tạo network riêng cho các service.
3. Tạo container từ image, áp dụng `command`, `ports`, `volumes`, `env_file`.
4. Khởi động container và hiện log.

Image đã tồn tại thì compose **dùng lại, không build lại** dù bạn đã sửa Dockerfile. Khi đổi Dockerfile phải thêm `--build`.

```bash
docker compose up --build      # build lại image rồi chạy
docker compose up -d           # chạy nền
docker compose logs -f products
docker compose ps              # xem trạng thái container
docker compose down            # dừng và xóa container + network (image vẫn còn)
docker compose down -v         # xóa luôn volume (mất dữ liệu)
docker images                  # xem các image đã build
```

---

## 5. Khi nào cần build lại image

Image chứa những thứ được "nướng" vào lúc build: hệ điều hành, Node, package đã cài, các bước trong Dockerfile.

| Thay đổi                                         | Build lại image?             | Lý do                             |
| ------------------------------------------------ | ---------------------------- | --------------------------------- |
| Code `.ts` trong `src/` (dev, có volume + watch) | Không                        | Được mount trực tiếp              |
| `package.json`, `pnpm-lock.yaml`                 | **Có**                       | `pnpm install` chạy lúc build     |
| Dockerfile (Node version, thêm `RUN`...)         | **Có**                       | Dockerfile là công thức tạo image |
| `.dockerignore`                                  | **Có**                       | Quyết định file nào vào build     |
| `command`, `ports`, `env_file` trong compose     | Không, chỉ `up` lại          | Cấu hình lúc chạy                 |
| Biến trong `.env`                                | Không, chỉ tạo lại container | Nạp lúc chạy                      |

Production **không dùng volume**: image phải tự chứa mọi thứ, nên mọi thay đổi code đều phải build lại image (thường tự động hóa bằng CI).

Dấu hiệu cần `--build`: thêm package mà container báo `Cannot find module`. Nếu phân vân cứ thêm `--build`, nhờ cache nên lần build lại thường nhanh.

### Image đã chứa JS đã build chưa?

- **Production (`runner`):** có. `pnpm build products` chạy lúc build image, image chỉ giữ `dist/`, chạy bằng `node` thẳng.
- **Dev (`target: dev` + volume):** image `dev` có `dist/` nhưng volume che mất nó. Việc build thật diễn ra lúc container khởi động, qua `nest start --watch`. Bước `RUN pnpm build` trong image gần như không được dùng ở dev.

---

## 6. Điều gì xảy ra khi sửa một dòng code (dev)

```
Ctrl+S
  ↓
File trên máy (WSL) thay đổi
  ↓
Volume `.:/app` → container thấy ngay (không có bước copy)
  ↓
`nest start --watch` phát hiện thay đổi
  ↓
Biên dịch lại TypeScript → JS, ghi vào dist/
  ↓
Tắt process Node cũ, khởi động process Node mới
```

Không xảy ra: build lại image, tạo lại container, gõ thêm lệnh. Chỉ process Node bên trong được khởi động lại.

Lưu ý:

- Để dự án trong hệ thống file của WSL (`~/codes/...`), không để ở `/mnt/c/...` vì watch mode sẽ không nhận thay đổi hoặc rất chậm.
- Sửa `package.json` hay Dockerfile thì không đi theo luồng này, vẫn cần `--build`.

### Biên dịch lại mỗi lần lưu, dự án lớn thì sao

- Đây là hành vi của `nest start --watch`, chạy trên máy thường cũng vậy, không phải do Docker.
- Watch mode biên dịch **tăng dần** (incremental), chỉ xử lý phần bị ảnh hưởng, nên các lần sau nhanh hơn lần đầu.
- Phần tốn thời gian nhất là type check của TypeScript. Cách giảm khi dự án lớn:
  - Dùng **SWC** (`"builder": "swc"` trong `nest-cli.json`, cài `@swc/cli` và `@swc/core`).
  - Tách type check ra editor và CI (`tsc --noEmit`).
  - Mỗi app build riêng (monorepo đã có lợi thế này).
  - `tsconfig`: bật `incremental` và `skipLibCheck`.
- Chưa thấy chậm (trên khoảng 5 đến 10 giây mỗi lần lưu) thì chưa cần tối ưu.

---

## 7. Thêm MySQL vào Compose

```yaml
services:
  products:
    build:
      context: .
      dockerfile: ./apps/products/Dockerfile
      target: dev
    command: pnpm run start:dev products
    env_file:
      - .env
    ports:
      - '3000:3000'
    volumes:
      - .:/app
      - /app/node_modules
    depends_on:
      mysql:
        condition: service_healthy

  mysql:
    image: mysql:8.4
    environment:
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
      MYSQL_DATABASE: ${MYSQL_DATABASE}
      MYSQL_USER: ${DB_USER}
      MYSQL_PASSWORD: ${DB_PASSWORD}
    ports:
      - '3307:3306'
    volumes:
      - mysql_data:/var/lib/mysql
    healthcheck:
      test:
        [
          'CMD',
          'mysqladmin',
          'ping',
          '-h',
          'localhost',
          '-p${MYSQL_ROOT_PASSWORD}',
        ]
      interval: 5s
      timeout: 5s
      retries: 10

volumes:
  mysql_data:
```

| Phần                                         | Giải thích                                                                                                                         |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `image: mysql:8.4`                           | Dùng image dựng sẵn, không cần Dockerfile. Ghim phiên bản, tránh `latest`                                                          |
| `mysql_data:/var/lib/mysql`                  | Named volume lưu dữ liệu ngoài container, `down` rồi `up` vẫn còn. Xóa bằng `down -v`                                              |
| `healthcheck` + `condition: service_healthy` | Đợi MySQL thật sự sẵn sàng nhận kết nối. `depends_on` thường chỉ đợi container chạy                                                |
| `ports: "3307:3306"`                         | Mở ra máy host để dùng DBeaver/TablePlus. Map `3307` để tránh đụng MySQL cài sẵn. Có thể bỏ nếu chỉ các service trong compose dùng |

### Biến môi trường (`.env`)

```env
MYSQL_ROOT_PASSWORD=matkhau_root
MYSQL_DATABASE=fixt
DB_USER=fixt_app
DB_PASSWORD=matkhau_app
DB_HOST=mysql
DB_PORT=3306
DB_NAME=fixt
```

Quy tắc kết nối quan trọng:

- Các service trong compose gọi nhau bằng **tên service** (`DB_HOST=mysql`), không dùng `localhost`.
- Trong network của compose dùng cổng **bên trong** (`3306`). Cổng `3307` chỉ dành cho công cụ chạy trên máy host.
- Chạy app trực tiếp trên máy (không qua Docker) thì mới dùng `localhost` và `3307`.

### Vì sao có hai nhóm biến `MYSQL_*` và `DB_*`

- `MYSQL_*` do **image MySQL đọc** để khởi tạo (đặt mật khẩu, tạo database, tạo user). Tên cố định, không đổi được.
- `DB_*` do **code app đọc** để đăng nhập. Tên do bạn tự đặt.
- Giá trị phải khớp, tên thì khác. Có thể chỉ nhập giá trị một lần bằng interpolation trong compose (`DB_PASSWORD: ${MYSQL_ROOT_PASSWORD}`), hoặc cho app đọc luôn `MYSQL_*`.

### User mặc định của MySQL

| Khai báo                             | Kết quả                                               |
| ------------------------------------ | ----------------------------------------------------- |
| Chỉ `MYSQL_ROOT_PASSWORD`            | Chỉ có user `root`                                    |
| Thêm `MYSQL_DATABASE`                | Tạo sẵn database đó                                   |
| Thêm `MYSQL_USER` + `MYSQL_PASSWORD` | Tạo thêm user thường, toàn quyền **trên database đó** |

- Tên `root` không đổi được qua biến môi trường. Không đặt `MYSQL_USER=root` (image sẽ báo lỗi).
- Nên để app dùng user riêng, `root` chỉ dành cho quản trị. App lộ thông tin đăng nhập thì chỉ ảnh hưởng database `fixt`.
- Các biến `MYSQL_*` chỉ có tác dụng **lần đầu** khi volume còn trống. Đổi sau khi đã khởi tạo thì không có hiệu lực, phải `docker compose down -v` (chỉ ở dev, mất dữ liệu) hoặc tạo user bằng SQL.

---

## 8. Dockerfile và Docker Compose: vì sao tách

|                 | Dockerfile                                          | Docker Compose                                                      |
| --------------- | --------------------------------------------------- | ------------------------------------------------------------------- |
| Trả lời câu hỏi | Một image được tạo ra như thế nào?                  | Nhiều container chạy cùng nhau như thế nào?                         |
| Nội dung        | Base image, cài gì, chép gì, build gì, chạy lệnh gì | Image nào, cổng, biến môi trường, volume, thứ tự khởi động, network |
| Kết quả         | Một **image** (bản thiết kế bất biến)               | Các **container** đang chạy (từ image)                              |

Lý do tách:

1. **Một Dockerfile, nhiều cách chạy:** cùng Dockerfile, dev dùng `target: dev` + volume + watch, production dùng `target: runner` + `node dist/...`.
2. **Tần suất thay đổi khác nhau:** Dockerfile ít đổi và đổi thì phải build lại; cấu hình chạy đổi thường xuyên và không cần build lại.
3. **Image phải mang đi được:** cổng, DB, môi trường thuộc về nơi triển khai, không nên đóng cứng vào image.
4. **Nhiều image trong một hệ thống:** mỗi app có Dockerfile riêng (cách build khác nhau), compose gom chúng lại và nối qua network. `mysql` thậm chí không có Dockerfile.

Mẹo phân loại lỗi: file `main.js` không tồn tại là chuyện của **Dockerfile** (image dựng sai); `node_modules` bị volume đè là chuyện của **Compose** (cách chạy sai).

---

## 9. Cheat sheet

```bash
# Build image
docker build -f apps/products/Dockerfile -t fixt_products .
docker build --no-cache -f apps/products/Dockerfile -t fixt_products .

# Chạy container
docker run --rm --env-file .env -p 3000:3000 fixt_products

# Vào bên trong image để xem
docker run --rm -it --entrypoint sh fixt_products

# Compose
docker compose up --build
docker compose up -d
docker compose logs -f products
docker compose ps
docker compose down
docker compose down -v

# Xem tài nguyên
docker images
docker ps
```

### Phân biệt nhanh

- **Image:** bản thiết kế, build một lần.
- **Container:** một "bản chạy" tạo từ image. Xóa container không mất image.
- **Volume:** nơi lưu dữ liệu hoặc code nằm ngoài vòng đời của container.
- **Build context:** thư mục mà `COPY` lấy file từ đó.
