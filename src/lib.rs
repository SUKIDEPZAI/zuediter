pub mod history;
pub mod keyframe;
pub mod project;
pub mod ripple;
pub mod snap;
pub mod timeline;
pub mod validation;

use wasm_bindgen::prelude::*;

use crate::history::{HistoryStack, DEFAULT_MAX_HISTORY};
use crate::project::{AssetRecord, ProjectState, Transition};
use crate::ripple::RippleInsertRequest;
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

    pub fn project_name(&self) -> String {
        self.state.name.clone()
    }

    pub fn project_settings_json(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.state.settings)
            .map_err(|e| JsValue::from_str(&e.to_string()))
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

    pub fn unregister_asset(&mut self, asset_id: String, force: bool) -> bool {
        let before = self.state.clone();
        let ok = if force {
            timeline::unregister_asset_and_clips(&mut self.state, &asset_id)
        } else {
            timeline::unregister_asset(&mut self.state, &asset_id)
        };
        if ok {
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

    pub fn patch_clip_json(&mut self, id: u32, patch_json: String) -> Result<bool, JsValue> {
        let patch: serde_json::Value = serde_json::from_str(&patch_json)
            .map_err(|e| JsValue::from_str(&format!("Patch JSON không hợp lệ: {e}")))?;
        let before = self.state.clone();
        let ok = timeline::patch_clip_properties(&mut self.state, id, patch)
            .map_err(|e| JsValue::from_str(&e))?;
        if ok && self.state != before && !self.in_transaction {
            self.history.record(before);
        }
        Ok(ok)
    }

    // Transitions
    pub fn add_transition_json(&mut self, transition_json: String) -> Result<String, JsValue> {
        let tr: Transition = serde_json::from_str(&transition_json)
            .map_err(|e| JsValue::from_str(&format!("Transition JSON không hợp lệ: {e}")))?;
        let before = self.state.clone();
        let id = timeline::add_transition(&mut self.state, tr)
            .map_err(|e| JsValue::from_str(&e))?;
        if !self.in_transaction {
            self.history.record(before);
        }
        Ok(id)
    }

    pub fn remove_transition(&mut self, id: String) -> bool {
        let before = self.state.clone();
        if timeline::remove_transition(&mut self.state, &id) {
            if !self.in_transaction {
                self.history.record(before);
            }
            true
        } else {
            false
        }
    }

    pub fn transitions_json(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.state.transitions)
            .map_err(|e| JsValue::from_str(&e.to_string()))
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

    pub fn ripple_insert_json(&mut self, req_json: String) -> Result<u32, JsValue> {
        let req: RippleInsertRequest = serde_json::from_str(&req_json)
            .map_err(|e| JsValue::from_str(&format!("RippleInsert JSON không hợp lệ: {e}")))?;
        let before = self.state.clone();
        let id = ripple::ripple_insert(&mut self.state, req);
        if id != 0 && !self.in_transaction {
            self.history.record(before);
        }
        Ok(id)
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
    use crate::keyframe::{evaluate_property, Keyframe};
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
                status: Some("ready".to_string()),
            },
        }
    }

    #[test]
    fn rename_clip_respects_clip_and_track_lock() {
        let mut core = EditorCore::new();
        let id = core.add_clip("a1".into(), "Old".into(), "video".into(), 5.0, "video".into());
        assert!(core.rename_clip(id, "New Name".into()));
        assert_eq!(core.state.clips[0].name, "New Name");

        assert!(core.set_clip_lock(id, true));
        assert!(!core.rename_clip(id, "Blocked".into()));
        assert_eq!(core.state.clips[0].name, "New Name");

        assert!(core.set_clip_lock(id, false));
        assert!(core.set_track_lock("track-video-1".into(), true));
        assert!(!core.rename_clip(id, "Track Locked".into()));
        assert_eq!(core.state.clips[0].name, "New Name");
    }

    #[test]
    fn locked_track_cannot_be_deleted() {
        let mut core = EditorCore::new();
        let t2 = core.add_track("video".into(), "Video 2".into());
        core.add_clip_to_track("a1".into(), "C".into(), t2.clone(), 0.0, 4.0, "video".into());
        assert!(core.set_track_lock(t2.clone(), true));
        assert!(!core.remove_track(t2.clone()));
        assert!(core.state.tracks.iter().any(|t| t.id == t2));
        assert_eq!(core.state.clips.len(), 1);
    }

    #[test]
    fn unregister_asset_protects_referenced_clips_unless_forced() {
        let mut core = EditorCore::new();
        timeline::register_asset(&mut core.state, sample_video_asset("v1", 10.0)).unwrap();
        core.add_clip("v1".into(), "Clip 1".into(), "video".into(), 5.0, "video".into());

        assert!(!core.unregister_asset("v1".into(), false));
        assert_eq!(core.state.assets.len(), 1);

        assert!(core.unregister_asset("v1".into(), true));
        assert!(core.state.assets.is_empty());
        assert!(core.state.clips.is_empty());

        // Undo restores both asset and clip atomically
        assert!(core.undo());
        assert_eq!(core.state.assets.len(), 1);
        assert_eq!(core.state.clips.len(), 1);
    }

    #[test]
    fn snap_does_not_self_snap_last_clip_on_timeline() {
        let mut core = EditorCore::new();
        let c1 = core.add_clip("a1".into(), "C1".into(), "video".into(), 4.0, "video".into());
        let c2 = core.add_clip("a2".into(), "C2".into(), "video".into(), 3.0, "video".into());
        core.set_playhead(0.0);

        // Moving c2 (currently 4..7) slightly to 4.55 -> timeline_end from other clips is 4.0 (not 7.0!)
        let points = snap::collect_snap_points(&core.state, c2, false);
        assert!(points.iter().all(|p| (p.time - 7.0).abs() > 1e-6));

        let no_self_snap = snap::compute_snap(6.95, 3.0, &points, 0.2, "move");
        assert!(!no_self_snap.snapped);

        // Snap to c1 end (4.0)
        let snap_to_c1 = snap::compute_snap(4.08, 3.0, &points, 0.2, "move");
        assert!(snap_to_c1.snapped);
        assert!((snap_to_c1.snapped_time - 4.0).abs() < 1e-6);

        // Snap to playhead (set to 10.0)
        core.set_playhead(10.0);
        let points2 = snap::collect_snap_points(&core.state, c1, false);
        let snap_ph = snap::compute_snap(9.9, 4.0, &points2, 0.2, "move");
        assert!(snap_ph.snapped);
        assert!((snap_ph.snapped_time - 10.0).abs() < 1e-6);
    }

    #[test]
    fn transaction_cancel_rolls_back_state_and_prevents_stale_commit() {
        let mut core = EditorCore::new();
        let id = core.add_clip("a1".into(), "C1".into(), "video".into(), 5.0, "video".into());
        core.begin_transaction();
        core.move_clip(id, 12.0);
        assert!((core.state.clips[0].start - 12.0).abs() < 1e-6);

        assert!(core.cancel_transaction());
        assert!((core.state.clips[0].start - 0.0).abs() < 1e-6);
        assert!(!core.commit_transaction());
    }

    #[test]
    fn split_clip_does_not_repeat_part_2_suffix() {
        let mut core = EditorCore::new();
        let id1 = core.add_clip("a1".into(), "Intro".into(), "video".into(), 10.0, "video".into());
        let id2 = core.split_clip(id1, 4.0);
        let id3 = core.split_clip(id2, 7.0);
        let c3 = core.state.clips.iter().find(|c| c.id == id3).unwrap();
        assert_eq!(c3.name, "Intro (phần 2)");
    }

    #[test]
    fn keyframe_interpolation_and_serialization_roundtrip() {
        let kfs = vec![
            Keyframe {
                id: "k1".into(),
                time: 0.0,
                property: "opacity".into(),
                value: 0.0,
                easing: "linear".into(),
            },
            Keyframe {
                id: "k2".into(),
                time: 2.0,
                property: "opacity".into(),
                value: 1.0,
                easing: "easeInOut".into(),
            },
        ];
        assert!((evaluate_property(&kfs, "opacity", 0.0, 1.0) - 0.0).abs() < 1e-6);
        assert!((evaluate_property(&kfs, "opacity", 1.0, 1.0) - 0.5).abs() < 1e-6);
        assert!((evaluate_property(&kfs, "opacity", 2.0, 1.0) - 1.0).abs() < 1e-6);

        let mut core = EditorCore::new();
        let c1 = core.add_clip("a1".into(), "V1".into(), "video".into(), 5.0, "video".into());
        let patch = serde_json::json!({ "keyframes": kfs }).to_string();
        assert!(timeline::patch_clip_properties(&mut core.state, c1, serde_json::from_str(&patch).unwrap()).unwrap());

        let json = core.export_project_json_internal().unwrap();
        let mut restored = EditorCore::new();
        let report = restored.load_project_json_internal(&json).unwrap();
        assert!(report.ok);
        assert_eq!(restored.state.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(restored.state.clips[0].keyframes.len(), 2);
        assert!(restored.duration() >= MIN_DURATION);
    }

    #[test]
    fn ripple_insert_uses_request_struct_and_shifts_clips() {
        let mut core = EditorCore::new();
        let c1 = core.add_clip("a1".into(), "C1".into(), "video".into(), 4.0, "video".into());
        let c2 = core.add_clip("a2".into(), "C2".into(), "video".into(), 3.0, "video".into());
        let inserted = ripple::ripple_insert(
            &mut core.state,
            RippleInsertRequest {
                asset_id: "a3".into(),
                name: "Insert".into(),
                track_id: "track-video-1".into(),
                insert_at: 4.0,
                duration: 2.0,
                color: "video".into(),
                scope: "track".into(),
            },
        );
        assert_ne!(inserted, 0);
        assert_eq!(core.state.clips.iter().find(|c| c.id == c1).unwrap().start, 0.0);
        assert_eq!(core.state.clips.iter().find(|c| c.id == c2).unwrap().start, 6.0);
    }
}
