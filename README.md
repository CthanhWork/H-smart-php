# H-Smart — triển khai production trên Google Cloud VM

Dự án chỉ giữ một cấu hình `compose.yaml`: MySQL, backend PHP/Apache,
scheduler, frontend Nginx, AI và Caddy. Chỉ Caddy công khai cổng 80/443;
database, backend và AI nằm trong mạng Docker. Không còn Mailpit, phpMyAdmin
hay Docker development/low-memory. Frontend được build thành file tĩnh.

## 1. Chuẩn bị VM

VM hiện tại dùng Debian 13 x86_64 với ổ đĩa đủ chứa image, model AI và dữ liệu.
Dung lượng RAM cần được đo theo tải thực tế của model AI và ứng dụng.
Tăng ổ khởi động từ 10 GiB lên ít nhất 50 GiB trước khi build image. Dùng IP public cố định, trỏ bản ghi DNS của tên miền về IP đó. Cho phép TCP
80 và 443 qua firewall Google Cloud; giới hạn SSH theo cách quản trị của bạn.

- [Tạo Linux VM trên Compute Engine](https://docs.cloud.google.com/compute/docs/create-linux-vm-instance)
- [Firewall HTTP/HTTPS](https://docs.cloud.google.com/compute/docs/tutorials/basic-webserver-apache)
- [Cài Docker Engine và Compose plugin trên Debian](https://docs.docker.com/engine/install/debian/)

SSH vào VM, đưa mã nguồn lên bằng Git hoặc SCP, rồi vào thư mục dự án.
Kiểm tra có file `ai-service/models/household_yolo26n_best.pt` trước khi build.
Các lệnh bên dưới dùng tài khoản có quyền chạy Docker; thêm `sudo` nếu cần.

## 2. Cấu hình production

```bash
cp .env.example .env
chmod 600 .env
openssl rand -hex 32
```

Chạy lệnh sinh mật khẩu ba lần riêng biệt, điền vào `DB_PASSWORD`,
`DB_ROOT_PASSWORD`, `INITIAL_ADMIN_PASSWORD` (tối thiểu 24 ký tự).
Điền `APP_PUBLIC_DOMAIN` bằng tên miền thật, không có `https://` hoặc dấu `/`;
điền email quản trị, SMTP và thông tin VNPay theo môi trường đang dùng.
Với VNPay sandbox, đặt `VNPAY_PAY_URL` thành URL sandbox và
`VNPAY_SANDBOX_RETURN_FALLBACK=true`; callback phải dùng tên miền HTTPS công khai.
`AI_API_KEY` bật chức năng chat/tạo mô tả; nhận diện YOLO dùng model cục bộ.
APP_URL, FRONTEND_URL, CORS và callback VNPay mặc định theo tên miền HTTPS.
Cấu hình các callback tương ứng trên tài khoản merchant VNPay.

Không chép `.env` cũ từ máy test lên VM: nó có thể chứa SMTP Mailpit,
URL localhost và thông tin VNPay sandbox. Không commit file `.env`.

## 3. Khởi động

```bash
bash docker-start.sh
docker compose ps
docker compose logs --tail=100 backend caddy ai
```

Truy cập `https://TEN_MIEN_CUA_BAN`. Caddy tự cấp chứng chỉ khi DNS và cổng
80/443 đã sẵn sàng. Backend tự chạy migration và tạo tài khoản quản trị từ
cấu hình ban đầu, không nạp SQL snapshot hoặc dữ liệu mẫu từ máy test.
Kiểm tra trang chủ, `/up`, đăng nhập quản trị, gửi email và callback thanh toán
sau khi triển khai. Chức năng SMTP/AI/VNPay cần thông tin dịch vụ thật để kiểm tra.

APP_KEY và JWT_SECRET được sinh tự động và lưu trong volume `backend_config`.
Dữ liệu MySQL ở `mysql_data`, ảnh tải lên ở `backend_storage`, chứng chỉ ở
`caddy_data`/`caddy_config`. Giữ nguyên tên thư mục dự án hoặc dùng cùng
`COMPOSE_PROJECT_NAME` qua mọi lần triển khai để tiếp tục dùng đúng các volume.

## 4. Cập nhật và dừng

Sao lưu database, ảnh tải lên và `backend_config` trước khi cập nhật;
giữ bản sao bên ngoài VM và kiểm tra khôi phục. Sau khi đưa mã nguồn mới lên:

```bash
bash docker-start.sh
# Dừng mà vẫn giữ dữ liệu:
bash docker-stop.sh
# Khởi động lại VM: Docker tự khởi động các container theo restart policy.
```

Migration chạy ở mỗi lần khởi động backend. Không dùng `docker compose down -v`
trên production vì lệnh đó xóa các volume. Mật khẩu quản trị trong `.env` chỉ
khởi tạo tài khoản chưa có; thay giá trị đó không đặt lại mật khẩu tài khoản cũ.
Nếu cần chuyển dữ liệu từ máy hiện tại, thực hiện backup/restore MySQL và copy
volume ảnh riêng; cấu hình này không tự chuyển dữ liệu.
