# BK edit — Rust + WebAssembly Video Editor (Giai đoạn 3)

BK edit là trình chỉnh sửa video chạy trực tiếp trên trình duyệt (PC & Android Chrome), sử dụng **Rust/WebAssembly** cho lõi dự án & tính toán timeline và **HTML5/CSS3/ES Modules + Canvas/WebGL2 + Web Audio API + IndexedDB** cho giao diện và xử lý media.

## Tính năng Giai đoạn 3
- **Core Stability (Giai đoạn 0)**: sửa lỗi borrow E0502 (`rename_clip`), sửa lỗi self-snap ở `snap.rs`, bảo vệ `remove_track` khi track khóa, bảo vệ `unregister_asset`, đồng bộ Blob khi Undo/Redo (`sessionBlobs`), `flushAutoSave()` trước khi chuyển/đóng dự án, giữ FPS & background khi đổi tỷ lệ khung hình, `cancelTransaction()` khi `pointercancel`/`Escape`, không gán giả duration 5s khi lỗi metadata, sửa `setPointerCapture` trước selection và fallback export khi tab ẩn.
- **Text Editor Pro**: tạo/sửa văn bản Unicode tiếng Việt nhiều dòng, tùy chỉnh font, cỡ chữ, màu sắc, căn lề, viền, đổ bóng, phát sáng, nền hộp, kéo trực tiếp trên Preview và lưu vào Project Model.
- **Keyframe Animation Engine**: keyframe cho `positionX`, `positionY`, `scaleX`, `scaleY`, `rotation`, `opacity`, `volume`, `blur` với easing (`linear`, `easeIn`, `easeOut`, `easeInOut`, `cubicBezier`), marker kim cương trên timeline và tích hợp Undo/Redo.
- **Color Grading & Filter Presets**: 12 thông số chỉnh màu, 10 preset độc lập, cường độ filter, so sánh Before/After, shader WebGL2/WebGL với fallback 2D Canvas.
- **Effects & Transition Engine**: Effect Stack (Blur, Shake, Zoom In/Out, Rotation, Glow, Vignette, Grain, Glitch, Flash, RGB Split) và 10 chuyển cảnh (`fade`, `dissolve`, `crossfade`, `slide*`, `zoom`, `wipe`, `flash`).
- **Audio Studio**: Web Audio API multi-track (`GainNode`, `StereoPannerNode`, 3-band EQ `BiquadFilterNode`, `DynamicsCompressorNode`), Fade In/Out, Volume Keyframes, Mute/Solo đồng bộ playhead.
- **Theme System (Dark mặc định & Light)**: chuyển đổi tức thì giữa Dark và Light toàn ứng dụng qua `ThemeManager` (`localStorage: bk-edit-theme`), độc lập hoàn toàn với màu nền video dự án.
- **Unified Render Pipeline**: Preview và Export dùng chung chuỗi xử lý Transform → Color → Effects → Transition → Text Composite.

## Giới hạn cần biết
- Export WebM hiện xuất **1 clip video đang chọn** (video-only, chưa mux âm thanh và chưa render ghép toàn bộ timeline nhiều track vào một tệp xuất).

## Cài đặt, Build & Kiểm thử

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
cargo generate-lockfile
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
wasm-pack build --release --target web --out-dir pkg
node --check app.js
npm test
python3 -m http.server 8080
```
