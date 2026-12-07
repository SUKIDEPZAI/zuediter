# BK edit — Rust + WebAssembly Video Editor (Giai đoạn 1)

BK edit là trình chỉnh sửa video chạy trực tiếp trên trình duyệt (máy tính và Android Chrome), lấy cảm hứng từ trải nghiệm CapCut. Lõi dữ liệu dự án, timeline, kiểm tra hợp lệ và lịch sử Undo/Redo được viết bằng Rust và biên dịch sang WebAssembly; giao diện, lưu trữ IndexedDB, preview và xuất WebM sử dụng HTML5, CSS3 và JavaScript ES Modules thuần.

## Yêu cầu hệ thống
- Rust stable và Cargo
- Target WebAssembly: `rustup target add wasm32-unknown-unknown`
- `wasm-pack`: `cargo install wasm-pack --locked`
- Node.js 18+ (để chạy kiểm tra cú pháp và unit tests JS)
- Python 3 hoặc static HTTP server tương đương
- Chrome / Chromium hoặc Android Chrome hiện đại

## Cài đặt và chạy cục bộ

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
wasm-pack build --release --target web --out-dir pkg
python3 -m http.server 8080
```

Mở `http://localhost:8080`. Không mở `index.html` trực tiếp qua `file://` vì trình duyệt chặn tải WebAssembly ES Module.

## Tính năng Giai đoạn 1
- **Project Model (Rust `schemaVersion: 2`)**: quản lý dự án, cấu hình khung hình, tài nguyên, track, clip và tương thích đọc ngược dự án `formatVersion: 1`.
- **Lưu & Mở lại dự án (IndexedDB)**: lưu metadata timeline và media Blob thực tế trong trình duyệt, tự động lưu (debounce), khôi phục dự án gần nhất khi tải lại trang.
- **Đóng gói `.bkproj`**: xuất/nhập tệp `.bkproj` (định dạng ZIP STORE) chứa `manifest.json` và toàn bộ media gốc; hỗ trợ liên kết lại tệp khi nhập JSON thiếu media.
- **Undo / Redo thống nhất**: lưu lịch sử thao tác trong Rust `EditorCore`, gộp thao tác kéo/trim thành 1 bước lịch sử, hỗ trợ `Ctrl+Z` / `Ctrl+Y`.
- **Split & Trim**: tách clip tại playhead, `trim_left()` và `trim_right()` trên timeline hoặc Inspector, kiểm tra chặt biên `source_start` và `source_duration`.
- **Preview Engine**: đồng bộ theo playhead, xóa khung hình cũ khi vào khoảng trống, hiển thị trạng thái thiếu media, tránh seek chồng chéo.
- **Export WebM**: xuất clip video đang chọn sang WebM, giữ đúng tỷ lệ khung hình (kể cả video dọc), hỗ trợ hủy xuất và giải phóng tài nguyên.
- **Media Manager**: kiểm tra MIME/kích thước, đọc metadata, quản lý Object URL theo asset ID, cảnh báo khi xóa tài nguyên đang dùng.

## Giới hạn cần biết (Giai đoạn 1)
- Chưa có bộ render/composite nhiều layer đồng thời: khi nhiều clip video/ảnh chồng thời gian, preview chọn 1 clip theo thứ tự ưu tiên track (`track.order` nhỏ nhất).
- Xuất video hiện xuất **1 clip video đang chọn** sang WebM (chỉ hình ảnh video, **chưa** ghép toàn bộ timeline, **chưa** mix âm thanh và **chưa** xuất MP4).
- Các tab Âm thanh, Văn bản, Hiệu ứng, Bộ lọc ở thanh bên là khung giao diện cho giai đoạn tiếp theo.
- IndexedDB lưu dữ liệu cục bộ trên trình duyệt hiện tại, không phải đồng bộ đám mây giữa nhiều thiết bị.

## Kiểm thử

```bash
# Rust
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test

# JavaScript
node --check app.js
npm test
```

## Triển khai lên GitHub Pages
1. Đẩy mã nguồn lên GitHub repository (nhánh `main` hoặc tạo Pull Request từ `phase-1/core-engine-rebuild`).
2. Vào **Settings → Pages → Build and deployment → Source**, chọn **GitHub Actions**.
3. Workflow `.github/workflows/ci.yml` sẽ tự động kiểm tra Rust, Clippy, WASM và JavaScript tests khi push hoặc tạo PR.
4. Workflow `.github/workflows/deploy.yml` sẽ tự động build WASM, đóng gói thư mục `site/` với đường dẫn tương đối (`./`) và triển khai lên `https://<USERNAME>.github.io/<REPOSITORY>/`.

## Cấu trúc dự án
- `src/`: Rust core (`lib.rs`, `project.rs`, `timeline.rs`, `history.rs`, `validation.rs`).
- `js/core/`: `state-manager.js`, `project-manager.js`.
- `js/media/`: `asset-manager.js`, `media-loader.js`.
- `js/timeline/`: `timeline-manager.js`.
- `js/preview/`: `preview-engine.js`.
- `js/export/`: `export-manager.js`.
- `js/storage/`: `indexeddb.js`, `zip.js`.
- `tests/javascript/`: unit tests chạy bằng `node --test`.
- `.github/workflows/`: `ci.yml` và `deploy.yml`.
