pub mod history;
pub mod project;
pub mod timeline;
pub mod validation;

use wasm_bindgen::prelude::*;

use crate::history::{HistoryStack, DEFAULT_MAX_HISTORY};
use crate::project::{AssetRecord, ProjectState};
use crate::validation::{safe_dimension, safe_fps, safe_non_empty_name, safe_time};

#[wasm_bindgen]
pub struct EditorCore {
    state: ProjectState,
    history: HistoryStack<ProjectState>,
    in_transaction: bool,
}

impl Default for EditorCore {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl EditorCore {
    #[wasm_bindgen(constructor)]
    pub fn new() -> EditorCore {
        EditorCore {
            state: ProjectState::default(),
            history: HistoryStack::new(DEFAULT_MAX_HISTORY),
            in_transaction: false,
        }
    }

    pub fn reset_project(&mut self, id: String, name: String, timestamp: String) {
        self.state = ProjectState::new(&id, &name, &timestamp);
        self.history.clear();
        self.in_transaction = false;
    }

    pub fn set_project_name(&mut self, name: String) -> bool {
        let next = safe_non_empty_name(&name, "Dự án chưa đặt tên");
        if self.state.name == next {
            return false;
        }
        let before = self.state.clone();
        self.state.name = next;
        if !self.in_transaction {
            self.history.record(before);
        }
        true
    }

    pub fn set_project_settings(
        &mut self,
        width: u32,
        height: u32,
        fps: u32,
        background: String,
    ) -> bool {
        let before = self.state.clone();
        self.state.settings.width = safe_dimension(width, 1920, 64, 7680);
        self.state.settings.height = safe_dimension(height, 1080, 64, 4320);
        self.state.settings.fps = safe_fps(fps);
        self.state.settings.background = safe_non_empty_name(&background, "#000000");
        if self.state.settings == before.settings {
            return false;
        }
        if !self.in_transaction {
            self.history.record(before);
        }
        true
    }

    pub fn touch_updated_at(&mut self, timestamp: String) {
        let trimmed = timestamp.trim();
        if !trimmed.is_empty() {
            self.state.updated_at = trimmed.to_string();
        }
    }

    pub fn register_asset_json(&mut self, asset_json: String) -> Result<(), JsValue> {
        let asset: AssetRecord = serde_json::from_str(&asset_json)
            .map_err(|e| JsValue::from_str(&format!("Asset JSON không hợp lệ: {e}")))?;
        let before = self.state.clone();
        timeline::register_asset(&mut self.state, asset).map_err(|e| JsValue::from_str(&e))?;
        if self.state != before && !self.in_transaction {
            self.history.record(before);
        }
        Ok(())
    }

    pub fn unregister_asset(&mut self, asset_id: String) -> bool {
        let before = self.state.clone();
        if timeline::unregister_asset(&mut self.state, &asset_id) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn add_clip(
        &mut self,
        asset_id: String,
        name: String,
        kind: String,
        duration: f64,
        color: String,
    ) -> u32 {
        let before = self.state.clone();
        let id = timeline::add_clip(&mut self.state, asset_id, name, kind, duration, color);
        if id != 0 && !self.in_transaction {
            self.history.record(before);
        }
        id
    }

    pub fn remove_clip(&mut self, id: u32) -> bool {
        let before = self.state.clone();
        if timeline::remove_clip(&mut self.state, id) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn move_clip(&mut self, id: u32, start: f64) -> bool {
        let before = self.state.clone();
        if timeline::move_clip(&mut self.state, id, start) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn move_clip_to_track(&mut self, id: u32, track_id: String, start: f64) -> bool {
        let before = self.state.clone();
        if timeline::move_clip_to_track(&mut self.state, id, &track_id, start) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn trim_clip(&mut self, id: u32, duration: f64) -> bool {
        self.trim_right(id, duration)
    }

    pub fn trim_right(&mut self, id: u32, duration: f64) -> bool {
        let before = self.state.clone();
        if timeline::trim_right(&mut self.state, id, duration) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn trim_left(&mut self, id: u32, new_start: f64) -> bool {
        let before = self.state.clone();
        if timeline::trim_left(&mut self.state, id, new_start) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn rename_clip(&mut self, id: u32, name: String) -> bool {
        let before = self.state.clone();
        if timeline::rename_clip(&mut self.state, id, &name) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn set_clip_visibility(&mut self, id: u32, visible: bool) -> bool {
        let before = self.state.clone();
        if timeline::set_clip_visibility(&mut self.state, id, visible) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn set_clip_lock(&mut self, id: u32, locked: bool) -> bool {
        let before = self.state.clone();
        if timeline::set_clip_lock(&mut self.state, id, locked) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn split_clip(&mut self, id: u32, at: f64) -> u32 {
        let before = self.state.clone();
        let new_id = timeline::split_clip(&mut self.state, id, at);
        if new_id != 0 && !self.in_transaction {
            self.history.record(before);
        }
        new_id
    }

    pub fn begin_transaction(&mut self) {
        self.in_transaction = true;
        self.history.begin_transaction(self.state.clone());
    }

    pub fn commit_transaction(&mut self) -> bool {
        self.in_transaction = false;
        self.history.commit_transaction(&self.state)
    }

    pub fn cancel_transaction(&mut self) -> bool {
        self.in_transaction = false;
        if let Some(prev) = self.history.cancel_transaction() {
            self.state = prev;
            true
        } else {
            false
        }
    }

    pub fn undo(&mut self) -> bool {
        self.in_transaction = false;
        if let Some(prev) = self.history.undo(self.state.clone()) {
            let current_playhead = self.state.playhead;
            self.state = prev;
            self.state.playhead = current_playhead.min(self.duration());
            true
        } else {
            false
        }
    }

    pub fn redo(&mut self) -> bool {
        self.in_transaction = false;
        if let Some(next) = self.history.redo(self.state.clone()) {
            let current_playhead = self.state.playhead;
            self.state = next;
            self.state.playhead = current_playhead.min(self.duration());
            true
        } else {
            false
        }
    }

    pub fn can_undo(&self) -> bool {
        self.history.can_undo()
    }

    pub fn can_redo(&self) -> bool {
        self.history.can_redo()
    }

    pub fn set_playhead(&mut self, value: f64) {
        self.state.playhead = safe_time(value).min(self.duration());
    }

    pub fn playhead(&self) -> f64 {
        self.state.playhead
    }

    pub fn duration(&self) -> f64 {
        timeline::duration(&self.state)
    }

    pub fn clips_json(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.state.clips)
            .map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn assets_json(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.state.assets)
            .map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn tracks_json(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.state.tracks)
            .map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn history_state_json(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.history.summary())
            .map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn export_project_json(&self) -> Result<String, JsValue> {
        self.export_project_json_internal()
            .map_err(|e| JsValue::from_str(&e))
    }

    pub fn load_project_json(&mut self, json_str: String) -> Result<JsValue, JsValue> {
        let report = self
            .load_project_json_internal(&json_str)
            .map_err(|e| JsValue::from_str(&e))?;
        serde_wasm_bindgen::to_value(&report).map_err(|e| JsValue::from_str(&e.to_string()))
    }
}

impl EditorCore {
    pub fn export_project_json_internal(&self) -> Result<String, String> {
        let doc = self.state.to_document(self.history.summary());
        serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())
    }

    pub fn load_project_json_internal(
        &mut self,
        json_str: &str,
    ) -> Result<project::ProjectLoadReport, String> {
        let (state, report) = ProjectState::from_json_str(json_str)?;
        self.state = state;
        self.history.clear();
        self.in_transaction = false;
        Ok(report)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::AssetMetadata;
    use crate::validation::{CURRENT_SCHEMA_VERSION, MIN_DURATION};

    fn sample_video_asset(id: &str, duration: f64) -> AssetRecord {
        AssetRecord {
            id: id.to_string(),
            name: "sample.mp4".to_string(),
            asset_type: "video".to_string(),
            mime_type: "video/mp4".to_string(),
            size: 1024,
            metadata: AssetMetadata {
                duration: Some(duration),
                width: Some(1280),
                height: Some(720),
                has_audio: Some(true),
            },
        }
    }

    #[test]
    fn project_serialization_and_loading_roundtrip() {
        let mut core = EditorCore::new();
        core.reset_project(
            "proj-123".into(),
            "Video Du Lịch".into(),
            "2026-12-05T10:00:00Z".into(),
        );
        core.set_project_settings(1080, 1920, 60, "#111111".into());
        timeline::register_asset(&mut core.state, sample_video_asset("asset-1", 12.0)).unwrap();
        let c1 = core.add_clip(
            "asset-1".into(),
            "Intro".into(),
            "video".into(),
            8.0,
            "video".into(),
        );
        assert_ne!(c1, 0);

        let json = core.export_project_json_internal().unwrap();
        assert!(json.contains("\"schemaVersion\": 2"));

        let mut restored = EditorCore::new();
        let report = restored.load_project_json_internal(&json).unwrap();
        assert!(report.ok);
        assert!(!report.migrated_from_v1);
        assert!(report.missing_asset_ids.is_empty());
        assert_eq!(restored.state.id, "proj-123");
        assert_eq!(restored.state.name, "Video Du Lịch");
        assert_eq!(restored.state.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(restored.state.settings.width, 1080);
        assert_eq!(restored.state.settings.height, 1920);
        assert_eq!(restored.state.settings.fps, 60);
        assert_eq!(restored.state.clips.len(), 1);
        assert_eq!(restored.duration(), 8.0);
    }

    #[test]
    fn legacy_v1_project_migrates_cleanly_and_reports_missing_assets() {
        let legacy_json = r#"{
          "app": "BK edit",
          "formatVersion": 1,
          "duration": 9.5,
          "clips": [
            { "id": 2, "asset_id": "a1", "name": "Clip 1", "kind": "video", "start": 0.0, "duration": 5.0, "source_start": 0.0, "color": "video" },
            { "id": 5, "asset_id": "missing-asset", "name": "Clip 2", "kind": "audio", "start": 1.0, "duration": 4.5, "source_start": 0.5, "color": "audio" }
          ],
          "assets": [
            { "id": "a1", "name": "intro.mp4", "type": "video/mp4", "size": 5000 }
          ]
        }"#;
        let mut core = EditorCore::new();
        let report = core.load_project_json_internal(legacy_json).unwrap();
        assert!(report.migrated_from_v1);
        assert_eq!(report.clip_count, 2);
        assert_eq!(report.missing_asset_ids, vec!["missing-asset".to_string()]);
        assert_eq!(core.state.next_id, 6);
        assert_eq!(core.state.clips[0].track_id, "track-video-1");
        assert_eq!(core.state.clips[1].track_id, "track-audio-1");
    }

    #[test]
    fn add_move_trim_and_duration_are_sanitized() {
        let mut core = EditorCore::new();
        let id = core.add_clip(
            "a".into(),
            "clip".into(),
            "video".into(),
            f64::NAN,
            "blue".into(),
        );
        assert_eq!(core.duration(), 5.0);
        core.move_clip(id, f64::NAN);
        core.trim_clip(id, f64::INFINITY);
        assert!(core.duration().is_finite());
        assert!(core.duration() >= MIN_DURATION);
    }

    #[test]
    fn clip_creation_deletion_and_id_management() {
        let mut core = EditorCore::new();
        let id1 = core.add_clip("a1".into(), "C1".into(), "video".into(), 3.0, "video".into());
        let id2 = core.add_clip("a2".into(), "C2".into(), "video".into(), 4.0, "video".into());
        assert_eq!(id1, 1);
        assert_eq!(id2, 2);
        assert_eq!(core.duration(), 7.0);
        assert!(core.remove_clip(id1));
        assert!(!core.remove_clip(id1));
        let id3 = core.add_clip("a3".into(), "C3".into(), "video".into(), 2.0, "video".into());
        assert_eq!(id3, 3);
    }

    #[test]
    fn split_preserves_asset_and_source_offset() {
        let mut core = EditorCore::new();
        let id = core.add_clip(
            "asset-1".into(),
            "clip".into(),
            "video".into(),
            10.0,
            "blue".into(),
        );
        let right_id = core.split_clip(id, 4.0);
        assert_ne!(right_id, 0);
        let left = core.state.clips.iter().find(|c| c.id == id).unwrap();
        let right = core.state.clips.iter().find(|c| c.id == right_id).unwrap();
        assert_eq!(left.duration, 4.0);
        assert_eq!(right.asset_id, "asset-1");
        assert_eq!(right.source_start, 4.0);
        assert_eq!(right.duration, 6.0);
        assert_eq!(core.duration(), 10.0);
    }

    #[test]
    fn split_outside_clip_is_rejected() {
        let mut core = EditorCore::new();
        let id = core.add_clip(
            "a".into(),
            "clip".into(),
            "video".into(),
            2.0,
            "blue".into(),
        );
        assert_eq!(core.split_clip(id, 0.05), 0);
        assert_eq!(core.split_clip(id, 1.99), 0);
        assert_eq!(core.split_clip(id, 5.0), 0);
    }

    #[test]
    fn trim_left_and_trim_right_respect_bounds_and_source_offset() {
        let mut core = EditorCore::new();
        timeline::register_asset(&mut core.state, sample_video_asset("v1", 10.0)).unwrap();
        let id = core.add_clip("v1".into(), "V1".into(), "video".into(), 10.0, "video".into());
        core.move_clip(id, 2.0);

        // Trim left forward by 3s -> start=5.0, source_start=3.0, duration=7.0
        assert!(core.trim_left(id, 5.0));
        let clip = core.state.clips.iter().find(|c| c.id == id).unwrap();
        assert!((clip.start - 5.0).abs() < 1e-6);
        assert!((clip.source_start - 3.0).abs() < 1e-6);
        assert!((clip.duration - 7.0).abs() < 1e-6);

        // Repeated trim left forward by 1s -> start=6.0, source_start=4.0, duration=6.0
        assert!(core.trim_left(id, 6.0));
        let clip = core.state.clips.iter().find(|c| c.id == id).unwrap();
        assert!((clip.start - 6.0).abs() < 1e-6);
        assert!((clip.source_start - 4.0).abs() < 1e-6);
        assert!((clip.duration - 6.0).abs() < 1e-6);

        // Trim left past available source_start (6 - 4 = 2.0) clamps to 2.0
        assert!(core.trim_left(id, 0.0));
        let clip = core.state.clips.iter().find(|c| c.id == id).unwrap();
        assert!((clip.start - 2.0).abs() < 1e-6);
        assert!((clip.source_start - 0.0).abs() < 1e-6);
        assert!((clip.duration - 10.0).abs() < 1e-6);

        // Trim right cannot exceed source_duration
        assert!(core.trim_right(id, 25.0));
        let clip = core.state.clips.iter().find(|c| c.id == id).unwrap();
        assert!((clip.duration - 10.0).abs() < 1e-6);

        // Trim right below MIN_DURATION clamps to MIN_DURATION
        assert!(core.trim_right(id, 0.01));
        let clip = core.state.clips.iter().find(|c| c.id == id).unwrap();
        assert!((clip.duration - MIN_DURATION).abs() < 1e-6);
    }

    #[test]
    fn undo_redo_and_transaction_batching_work_correctly() {
        let mut core = EditorCore::new();
        assert!(!core.can_undo());
        assert!(!core.can_redo());

        let id = core.add_clip("a".into(), "Clip".into(), "video".into(), 5.0, "video".into());
        assert!(core.can_undo());
        assert!(!core.can_redo());

        // Playhead move must NOT create history
        core.set_playhead(2.5);
        assert_eq!(core.history.summary().undo_count, 1);

        // Drag transaction: multiple moves become 1 history entry
        core.begin_transaction();
        core.move_clip(id, 1.0);
        core.move_clip(id, 2.0);
        core.move_clip(id, 3.0);
        assert!(core.commit_transaction());
        assert_eq!(core.history.summary().undo_count, 2);
        assert!((core.state.clips[0].start - 3.0).abs() < 1e-6);

        // Undo returns to start = 0.0
        assert!(core.undo());
        assert!((core.state.clips[0].start - 0.0).abs() < 1e-6);
        assert!(core.can_redo());

        // Redo restores start = 3.0
        assert!(core.redo());
        assert!((core.state.clips[0].start - 3.0).abs() < 1e-6);

        // Undo then new edit clears redo branch
        assert!(core.undo());
        assert!(core.can_redo());
        core.rename_clip(id, "Renamed".into());
        assert!(!core.can_redo());
    }

    #[test]
    fn invalid_time_and_locked_clip_are_handled() {
        let mut core = EditorCore::new();
        let id = core.add_clip("a".into(), "Clip".into(), "video".into(), 5.0, "video".into());
        core.set_playhead(-10.0);
        assert_eq!(core.playhead(), 0.0);
        core.set_playhead(f64::NAN);
        assert_eq!(core.playhead(), 0.0);

        assert!(core.set_clip_lock(id, true));
        assert!(!core.move_clip(id, 10.0));
        assert!(!core.trim_left(id, 1.0));
        assert!(!core.trim_right(id, 2.0));
        assert_eq!(core.split_clip(id, 2.5), 0);
    }
}
