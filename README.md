# BK edit — Rust + WebAssembly Video Editor (Giai đoạn 2)

BK edit là trình chỉnh sửa video chạy trên trình duyệt (PC & Android Chrome), kết hợp lõi dữ liệu **Rust/WebAssembly** với giao diện **HTML5/CSS3/ES Modules**, **Canvas API**, **Web Audio API** và **IndexedDB**.

## Tính năng đã hoàn thiện (Giai đoạn 1 & Giai đoạn 2)
- **Dynamic Multi-Track Engine (Rust)**: tạo, xóa, nhân bản, đổi tên, sắp xếp thứ tự, chỉnh chiều cao và kéo thả clip giữa các loại track (`video`, `audio`, `image`, `text`, `subtitle`, `overlay`, `effect`), không hardcode số lượng track.
- **Trim, Split & Pointer Capture**: cắt đầu/cuối clip trực tiếp trên timeline hoặc Inspector, hỗ trợ chuột, bút và màn hình cảm ứng.
- **Magnetic Snap Engine**: tự động căn đầu/cuối clip vào mép clip khác, playhead, marker và đầu/cuối timeline theo ngưỡng thời gian phụ thuộc zoom, có nút bật/tắt.
- **Ripple Editing**: hỗ trợ Ripple Delete, Ripple Trim và Ripple Insert với phạm vi (`track`, `linked`, `all`), tích hợp đầy đủ Undo/Redo.
- **Waveform & Video Thumbnail Engine**: phân tích peak âm thanh thực tế qua Web Audio API và trích xuất khung hình video thực tế qua Canvas/`requestVideoFrameCallback`, lưu cache LRU + IndexedDB.
- **Timeline Virtualization & Navigation**: chỉ render clip trong vùng nhìn thấy, thước thời gian Canvas thích ứng zoom, zoom theo con trỏ/playhead, `Ctrl+Cuộn`, `Shift+Cuộn`, `Fit Zoom`, Auto-scroll và pinch-to-zoom.
- **Track Controls**: Lock, Hide/Show, Mute, Solo, Context Menu chuột phải.
- **Giao diện Dark Professional**: bố cục 3 vùng trên PC (Sidebar / Preview / Inspector + Timeline) và chế độ drawer + bottom-sheet trên Android.
- **Lưu trữ & Xuất bản**: IndexedDB (auto-save, khôi phục khi reload), gói `.bkproj`, đọc dự án `formatVersion: 1`, xuất WebM clip đang chọn giữ đúng tỷ lệ khung hình.

## Giới hạn cần biết
- Xem trước Giai đoạn 2 chọn 1 clip hình ảnh/video theo thứ tự ưu tiên `track.order` (chưa có bộ composite nhiều layer đồng thời).
- Xuất video hiện xuất **1 clip video đang chọn** sang WebM (video-only, chưa ghép nhiều track và chưa mix âm thanh).

## Kiểm thử & Chạy cục bộ

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
wasm-pack build --release --target web --out-dir pkg
cargo test
npm test
python3 -m http.server 8080
```
