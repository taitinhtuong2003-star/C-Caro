# CARO X O

Game Caro PWA tối giản, tối ưu điện thoại:
- X đỏ, O xanh; đánh vào giữa từng ô vuông.
- Offline 2 người trên cùng điện thoại.
- Chơi với máy (AI cơ bản).
- Online tạo phòng / nhập mã 4 ký tự (cần cấu hình Supabase).
- Không giới hạn thời gian suy nghĩ.
- Đánh lại: một người bấm là reset cho cả phòng.
- Zoom và kéo **chỉ bàn cờ**, không zoom giao diện.
- Logo/icon X đỏ + O xanh.

## 1. Chạy thử offline
Mở `index.html` bằng trình duyệt để thử chế độ offline. Để cài PWA, cần host bằng HTTPS (GitHub Pages).

## 2. Đưa lên GitHub Pages
1. Tạo repository mới, ví dụ `caro-xo`.
2. Upload toàn bộ file trong thư mục này lên nhánh `main` (để `index.html` ở thư mục gốc).
3. Vào **Settings → Pages**.
4. Ở **Build and deployment**, chọn **Deploy from a branch**.
5. Chọn branch `main`, folder `/ (root)`, bấm Save.
6. Chờ GitHub cấp link dạng `https://TEN-GITHUB.github.io/caro-xo/`.

## 3. Bật chơi online bằng Supabase
1. Tạo project miễn phí tại https://supabase.com/.
2. Mở **SQL Editor**, dán toàn bộ nội dung `supabase.sql`, rồi Run.
3. Vào **Project Settings → API** (hoặc API Keys).
4. Sao chép **Project URL** và **anon/public key** (không dùng `service_role` key).
5. Mở game, chọn **Chơi online**. Khi được hỏi, dán URL và anon/public key. Thông tin được lưu trong trình duyệt của thiết bị đó.
6. Người tạo bấm **Tạo phòng**, gửi mã 4 ký tự cho người kia. Người kia nhập mã và bấm **Vào phòng**.

### Lưu ý online
Đây là bản MVP dùng quyền anon mở cho bảng `caro_rooms` để người có mã phòng có thể chơi ngay, không cần tài khoản. Mã 4 ký tự dễ đoán và chính sách demo cho phép đọc/cập nhật bảng; không dùng để lưu thông tin riêng tư. Nếu muốn phát hành công khai đông người, cần bổ sung xác thực, giới hạn lượt truy cập và kiểm tra lượt đi phía máy chủ.

## 4. Cài trên điện thoại
- **Android:** mở link GitHub Pages bằng Chrome → menu ⋮ → Add to Home screen / Install app.
- **iPhone:** mở link bằng Safari → nút Share → Add to Home Screen.
- Khi đã cài, game mở như app độc lập. PWA cần HTTPS.

## 5. Ghi chú
- Chế độ offline 2 người và AI chạy không cần Supabase.
- AI hiện là AI cơ bản, phù hợp chơi giải trí.
- Bản này chưa có tài khoản, chat, ghép trận ngẫu nhiên hoặc lưu lịch sử.
