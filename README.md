# Zú Editer – AI Video Editing Studio (Giai đoạn 4)

**Zú Editer** là trình chỉnh sửa video thông minh chạy trực tiếp trên trình duyệt (PC & Android Chrome), phát triển bằng **Rust/WebAssembly**, **HTML5/CSS3/ES Modules**, **Canvas/WebGL2**, **Web Audio API** và **IndexedDB**, với giao diện **Ocean Blue** (Dark mặc định & Light Theme).

## Tính năng nổi bật
- **Lõi Timeline & Dự án (Rust/WASM + JS Fallback)**: Dynamic Multi-Track, Trim 2 đầu, Split, Magnetic Snap, Ripple Editing, Keyframe Animation, Undo/Redo, IndexedDB Auto-Save & `.bkproj`.
- **Chỉnh sửa nâng cao**: Text Editor Pro (Unicode Tiếng Việt), Color Grading 12 thông số + 10 bộ lọc (WebGL2 + 2D fallback), Effect Stack 12 hiệu ứng, 10 Transition chuyển cảnh, Audio Studio (Gain, Fade, Pan, 3-band EQ).
- **AI Studio (10 công cụ)**:
  - **Chạy Local (Offline, không cần API Key)**: AI Scene Detection (Canvas frame difference), AI Smart Cut (Waveform silence detection), AI Object Tracking (Canvas SAD patch correlation), AI Color Assistant (Pixel luminance/contrast/white-balance analysis), AI Background Removal (Chroma Key), AI Auto-Edit & Assistant (Local intent rules), Browser SpeechSynthesis & Web Speech Dictation.
  - **Kết nối API ngoài (tùy chọn người dùng tự cấu hình Key)**: Whisper STT API (Auto Captions), LibreTranslate / LLM Translation, OpenAI TTS API (tạo audio asset), OpenAI-compatible LLM (Assistant & Auto-Edit), External Vision Segmentation API.

## Bảo mật API Key
- Zú Editer không hardcode hoặc lưu API Key vào mã nguồn hay tệp dự án `.bkproj`.
- Khi nhập API Key trong **AI Settings**, key được lưu cục bộ trong `localStorage` của trình duyệt hiện tại và có nút xóa bất cứ lúc nào.

## Kiểm thử & Chạy cục bộ

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
wasm-pack build --release --target web --out-dir pkg
cargo test
node --check app.js
npm test
python3 -m http.server 8080
```
