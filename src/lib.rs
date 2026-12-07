pub mod history;
pub mod project;
pub mod ripple;
pub mod snap;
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

    // Dynamic Track Management
    pub fn add_track(&mut self, track_type: String, name: String) -> String {
        let before = self.state.clone();
        let id = timeline::add_track(&mut self.state, &track_type, &name);
        if !id.is_empty() && !self.in_transaction {
            self.history.record(before);
        }
        id
    }

    pub fn remove_track(&mut self, track_id: String) -> bool {
        let before = self.state.clone();
        if timeline::remove_track(&mut self.state, &track_id) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn duplicate_track(&mut self, track_id: String) -> String {
        let before = self.state.clone();
        let id = timeline::duplicate_track(&mut self.state, &track_id);
        if !id.is_empty() && !self.in_transaction {
            self.history.record(before);
        }
        id
    }

    pub fn rename_track(&mut self, track_id: String, name: String) -> bool {
        let before = self.state.clone();
        if timeline::rename_track(&mut self.state, &track_id, &name) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn reorder_track(&mut self, track_id: String, new_order: u32) -> bool {
        let before = self.state.clone();
        if timeline::reorder_track(&mut self.state, &track_id, new_order) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn set_track_visibility(&mut self, track_id: String, visible: bool) -> bool {
        let before = self.state.clone();
        if timeline::set_track_visibility(&mut self.state, &track_id, visible) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn set_track_lock(&mut self, track_id: String, locked: bool) -> bool {
        let before = self.state.clone();
        if timeline::set_track_lock(&mut self.state, &track_id, locked) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn set_track_mute(&mut self, track_id: String, muted: bool) -> bool {
        let before = self.state.clone();
        if timeline::set_track_mute(&mut self.state, &track_id, muted) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn set_track_solo(&mut self, track_id: String, solo: bool) -> bool {
        let before = self.state.clone();
        if timeline::set_track_solo(&mut self.state, &track_id, solo) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn set_track_height(&mut self, track_id: String, height: u32) -> bool {
        timeline::set_track_height(&mut self.state, &track_id, height)
    }

    // Clip operations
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

    pub fn add_clip_to_track(
        &mut self,
        asset_id: String,
        name: String,
        track_id: String,
        start: f64,
        duration: f64,
        color: String,
    ) -> u32 {
        let before = self.state.clone();
        let id = timeline::add_clip_to_track(
            &mut self.state,
            asset_id,
            name,
            track_id,
            start,
            duration,
            color,
        );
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

    // Ripple Editing
    pub fn ripple_delete(&mut self, clip_id: u32, scope: String) -> bool {
        let before = self.state.clone();
        if ripple::ripple_delete(&mut self.state, clip_id, &scope) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn ripple_trim_right(&mut self, clip_id: u32, new_duration: f64, scope: String) -> bool {
        let before = self.state.clone();
        if ripple::ripple_trim_right(&mut self.state, clip_id, new_duration, &scope) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn ripple_insert(
        &mut self,
        asset_id: String,
        name: String,
        track_id: String,
        insert_at: f64,
        duration: f64,
        color: String,
        scope: String,
    ) -> u32 {
        let before = self.state.clone();
        let id = ripple::ripple_insert(
            &mut self.state,
            asset_id,
            name,
            track_id,
            insert_at,
            duration,
            color,
            &scope,
        );
        if id != 0 && !self.in_transaction {
            self.history.record(before);
        }
        id
    }

    // Snap
    pub fn compute_snap_json(
        &self,
        exclude_clip_id: u32,
        target_time: f64,
        clip_duration: f64,
        threshold_sec: f64,
        mode: String,
    ) -> Result<JsValue, JsValue> {
        let points = snap::collect_snap_points(&self.state, exclude_clip_id, false);
        let res = snap::compute_snap(target_time, clip_duration, &points, threshold_sec, &mode);
        serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    // Markers
    pub fn add_marker(&mut self, time: f64, label: String, color: String) -> String {
        let before = self.state.clone();
        let id = timeline::add_marker(&mut self.state, time, &label, &color);
        if !self.in_transaction {
            self.history.record(before);
        }
        id
    }

    pub fn remove_marker(&mut self, id: String) -> bool {
        let before = self.state.clone();
        if timeline::remove_marker(&mut self.state, &id) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn markers_json(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.state.markers)
            .map_err(|e| JsValue::from_str(&e.to_string()))
    }

    // Transactions & History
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
        let mut sorted = self.state.tracks.clone();
        sorted.sort_by_key(|t| t.order);
        serde_wasm_bindgen::to_value(&sorted).map_err(|e| JsValue::from_str(&e.to_string()))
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
    fn dynamic_tracks_create_rename_reorder_duplicate_and_delete() {
        let mut core = EditorCore::new();
        let initial_len = core.state.tracks.len();
        let v2_id = core.add_track("video".into(), "Video 2".into());
        assert_eq!(core.state.tracks.len(), initial_len + 1);
        assert!(core.rename_track(v2_id.clone(), "B-Roll".into()));
        assert_eq!(
            core.state.tracks.iter().find(|t| t.id == v2_id).unwrap().name,
            "B-Roll"
        );

        let c_id = core.add_clip_to_track("a1".into(), "Clip B".into(), v2_id.clone(), 1.0, 4.0, "video".into());
        assert_ne!(c_id, 0);

        // Reorder preserves IDs and clip associations
        assert!(core.reorder_track(v2_id.clone(), 0));
        let reordered = core.state.tracks.iter().find(|t| t.id == v2_id).unwrap();
        assert_eq!(reordered.order, 0);
        assert_eq!(
            core.state.clips.iter().find(|c| c.id == c_id).unwrap().track_id,
            v2_id
        );

        // Duplicate track duplicates clips with new IDs
        let dup_id = core.duplicate_track(v2_id.clone());
        assert!(!dup_id.is_empty());
        assert_eq!(
            core.state.clips.iter().filter(|c| c.track_id == dup_id).count(),
            1
        );

        // Undo removes duplicated track
        assert!(core.undo());
        assert!(core.state.tracks.iter().all(|t| t.id != dup_id));

        assert!(core.remove_track(v2_id.clone()));
        assert!(core.state.clips.iter().all(|c| c.track_id != v2_id));
    }

    #[test]
    fn move_clip_across_compatible_and_incompatible_tracks() {
        let mut core = EditorCore::new();
        let v2 = core.add_track("video".into(), "Video 2".into());
        let a1 = "track-audio-1".to_string();
        let c_id = core.add_clip("asset-v".into(), "V1".into(), "video".into(), 5.0, "video".into());

        assert!(core.move_clip_to_track(c_id, v2.clone(), 2.0));
        assert_eq!(core.state.clips[0].track_id, v2);
        assert_eq!(core.state.clips[0].start, 2.0);

        // Video clip cannot be moved to audio track
        assert!(!core.move_clip_to_track(c_id, a1, 2.0));
    }

    #[test]
    fn ripple_delete_trim_and_insert_with_undo_redo() {
        let mut core = EditorCore::new();
        let c1 = core.add_clip("a1".into(), "C1".into(), "video".into(), 4.0, "video".into());
        let c2 = core.add_clip("a2".into(), "C2".into(), "video".into(), 3.0, "video".into());
        let c3 = core.add_clip("a3".into(), "C3".into(), "video".into(), 2.0, "video".into());
        assert_eq!(core.duration(), 9.0);

        // Ripple delete c1 (0..4) -> c2 shifts 4->0, c3 shifts 7->3
        assert!(core.ripple_delete(c1, "track".into()));
        assert_eq!(core.state.clips.iter().find(|c| c.id == c2).unwrap().start, 0.0);
        assert_eq!(core.state.clips.iter().find(|c| c.id == c3).unwrap().start, 3.0);
        assert_eq!(core.duration(), 5.0);

        // Undo restores all clips
        assert!(core.undo());
        assert_eq!(core.state.clips.len(), 3);
        assert_eq!(core.state.clips.iter().find(|c| c.id == c2).unwrap().start, 4.0);
        assert_eq!(core.duration(), 9.0);

        // Ripple trim c1 from 4.0 -> 6.0 (+2s) -> c2 shifts 4->6, c3 shifts 7->9
        assert!(core.ripple_trim_right(c1, 6.0, "track".into()));
        assert_eq!(core.state.clips.iter().find(|c| c.id == c2).unwrap().start, 6.0);
        assert_eq!(core.state.clips.iter().find(|c| c.id == c3).unwrap().start, 9.0);

        // Ripple insert 2s clip at t=6.0 -> c2 shifts 6->8, c3 shifts 9->11
        let c4 = core.ripple_insert(
            "a4".into(),
            "Insert".into(),
            "track-video-1".into(),
            6.0,
            2.0,
            "video".into(),
            "track".into(),
        );
        assert_ne!(c4, 0);
        assert_eq!(core.state.clips.iter().find(|c| c.id == c2).unwrap().start, 8.0);
        assert_eq!(core.state.clips.iter().find(|c| c.id == c3).unwrap().start, 11.0);
    }

    #[test]
    fn snap_calculation_snaps_to_clip_edges_and_playhead() {
        let mut core = EditorCore::new();
        core.add_clip("a1".into(), "C1".into(), "video".into(), 5.0, "video".into());
        let c2 = core.add_clip("a2".into(), "C2".into(), "video".into(), 3.0, "video".into());
        core.set_playhead(8.0);

        let points = snap::collect_snap_points(&core.state, c2, false);
        let res = snap::compute_snap(4.92, 3.0, &points, 0.2, "move");
        assert!(res.snapped);
        assert!((res.snapped_time - 5.0).abs() < 1e-6);
        assert_eq!(res.guide_time, Some(5.0));
    }

    #[test]
    fn track_lock_prevents_clip_edits() {
        let mut core = EditorCore::new();
        let c1 = core.add_clip("a1".into(), "C1".into(), "video".into(), 5.0, "video".into());
        assert!(core.set_track_lock("track-video-1".into(), true));
        assert!(!core.move_clip(c1, 2.0));
        assert!(!core.trim_right(c1, 2.0));
        assert!(!core.remove_clip(c1));
        assert_eq!(core.split_clip(c1, 2.5), 0);
    }

    #[test]
    fn project_serialization_and_legacy_v1_migration() {
        let mut core = EditorCore::new();
        core.reset_project(
            "proj-123".into(),
            "Video Du Lịch".into(),
            "2026-12-05T10:00:00Z".into(),
        );
        timeline::register_asset(&mut core.state, sample_video_asset("asset-1", 12.0)).unwrap();
        core.add_clip("asset-1".into(), "Intro".into(), "video".into(), 8.0, "video".into());
        let json = core.export_project_json_internal().unwrap();
        let mut restored = EditorCore::new();
        let report = restored.load_project_json_internal(&json).unwrap();
        assert!(report.ok);
        assert_eq!(restored.state.schema_version, CURRENT_SCHEMA_VERSION);
        assert!(restored.duration() >= MIN_DURATION);
    }
}
