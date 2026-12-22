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
