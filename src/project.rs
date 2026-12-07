use serde::{Deserialize, Serialize};
use std::collections::HashSet;

use crate::history::HistorySummary;
use crate::keyframe::Keyframe;
use crate::validation::{
    default_track_height, normalize_media_type, normalize_track_type, safe_clamped, safe_dimension,
    safe_duration, safe_fps, safe_non_empty_name, safe_opacity, safe_optional_duration, safe_speed,
    safe_time, safe_track_height, safe_volume, CURRENT_SCHEMA_VERSION, MAX_TIME,
};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSettings {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub background: String,
}

impl Default for ProjectSettings {
    fn default() -> Self {
        Self {
            width: 1920,
            height: 1080,
            fps: 30,
            background: "#000000".to_string(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct AssetMetadata {
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
    #[serde(default)]
    pub has_audio: Option<bool>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AssetRecord {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub asset_type: String,
    #[serde(default)]
    pub mime_type: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub metadata: AssetMetadata,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    #[serde(rename = "type")]
    pub track_type: String,
    pub name: String,
    pub order: u32,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub hidden: bool,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub solo: bool,
    #[serde(default = "default_height_fallback")]
    pub height: u32,
}

fn default_height_fallback() -> u32 {
    76
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Marker {
    pub id: String,
    pub time: f64,
    pub label: String,
    #[serde(default = "default_marker_color")]
    pub color: String,
}

fn default_marker_color() -> String {
    "#57c8dc".to_string()
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClipTransform {
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default = "default_one")]
    pub scale_x: f64,
    #[serde(default = "default_one")]
    pub scale_y: f64,
    #[serde(default)]
    pub rotation: f64,
    #[serde(default = "default_half")]
    pub anchor_x: f64,
    #[serde(default = "default_half")]
    pub anchor_y: f64,
}

impl Default for ClipTransform {
    fn default() -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            scale_x: 1.0,
            scale_y: 1.0,
            rotation: 0.0,
            anchor_x: 0.5,
            anchor_y: 0.5,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextStyle {
    #[serde(default = "default_text_content")]
    pub content: String,
    #[serde(default = "default_font_family")]
    pub font_family: String,
    #[serde(default = "default_font_size")]
    pub font_size: f64,
    #[serde(default = "default_font_weight")]
    pub font_weight: u32,
    #[serde(default)]
    pub italic: bool,
    #[serde(default = "default_white")]
    pub color: String,
    #[serde(default = "default_center")]
    pub align: String,
    #[serde(default = "default_line_height")]
    pub line_height: f64,
    #[serde(default)]
    pub letter_spacing: f64,
    #[serde(default = "default_none_str")]
    pub text_transform: String,
    #[serde(default = "default_black")]
    pub stroke_color: String,
    #[serde(default)]
    pub stroke_width: f64,
    #[serde(default = "default_black")]
    pub shadow_color: String,
    #[serde(default)]
    pub shadow_blur: f64,
    #[serde(default = "default_black")]
    pub bg_color: String,
    #[serde(default)]
    pub bg_opacity: f64,
    #[serde(default = "default_padding")]
    pub padding: f64,
    #[serde(default = "default_radius")]
    pub border_radius: f64,
    #[serde(default)]
    pub glow_blur: f64,
}

impl Default for TextStyle {
    fn default() -> Self {
        Self {
            content: "Văn bản mới".to_string(),
            font_family: "DM Sans, sans-serif".to_string(),
            font_size: 48.0,
            font_weight: 700,
            italic: false,
            color: "#ffffff".to_string(),
            align: "center".to_string(),
            line_height: 1.25,
            letter_spacing: 0.0,
            text_transform: "none".to_string(),
            stroke_color: "#000000".to_string(),
            stroke_width: 0.0,
            shadow_color: "#000000".to_string(),
            shadow_blur: 0.0,
            bg_color: "#000000".to_string(),
            bg_opacity: 0.0,
            padding: 12.0,
            border_radius: 8.0,
            glow_blur: 0.0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ColorAdjustment {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub exposure: f64,
    #[serde(default)]
    pub brightness: f64,
    #[serde(default)]
    pub contrast: f64,
    #[serde(default)]
    pub saturation: f64,
    #[serde(default)]
    pub vibrance: f64,
    #[serde(default)]
    pub temperature: f64,
    #[serde(default)]
    pub tint: f64,
    #[serde(default)]
    pub highlights: f64,
    #[serde(default)]
    pub shadows: f64,
    #[serde(default)]
    pub whites: f64,
    #[serde(default)]
    pub blacks: f64,
    #[serde(default)]
    pub hue: f64,
    #[serde(default = "default_filter_preset")]
    pub filter_preset: String,
    #[serde(default = "default_one")]
    pub filter_intensity: f64,
}

impl Default for ColorAdjustment {
    fn default() -> Self {
        Self {
            enabled: true,
            exposure: 0.0,
            brightness: 0.0,
            contrast: 0.0,
            saturation: 0.0,
            vibrance: 0.0,
            temperature: 0.0,
            tint: 0.0,
            highlights: 0.0,
            shadows: 0.0,
            whites: 0.0,
            blacks: 0.0,
            hue: 0.0,
            filter_preset: "original".to_string(),
            filter_intensity: 1.0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EffectItem {
    pub id: String,
    #[serde(rename = "type")]
    pub effect_type: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_half")]
    pub intensity: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioSettings {
    #[serde(default = "default_one")]
    pub gain: f64,
    #[serde(default)]
    pub pan: f64,
    #[serde(default)]
    pub fade_in: f64,
    #[serde(default)]
    pub fade_out: f64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub eq_low: f64,
    #[serde(default)]
    pub eq_mid: f64,
    #[serde(default)]
    pub eq_high: f64,
    #[serde(default)]
    pub compressor: bool,
}

impl Default for AudioSettings {
    fn default() -> Self {
        Self {
            gain: 1.0,
            pan: 0.0,
            fade_in: 0.0,
            fade_out: 0.0,
            muted: false,
            eq_low: 0.0,
            eq_mid: 0.0,
            eq_high: 0.0,
            compressor: false,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Transition {
    pub id: String,
    pub from_clip_id: u32,
    pub to_clip_id: u32,
    #[serde(rename = "type")]
    pub transition_type: String,
    pub duration: f64,
    #[serde(default = "default_direction")]
    pub direction: String,
    #[serde(default = "default_one")]
    pub intensity: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Clip {
    pub id: u32,
    pub asset_id: String,
    #[serde(default = "default_track_id_placeholder")]
    pub track_id: String,
    pub name: String,
    pub kind: String,
    #[serde(default = "default_media_type")]
    pub media_type: String,
    pub start: f64,
    pub duration: f64,
    #[serde(default)]
    pub source_start: f64,
    #[serde(default)]
    pub source_end: Option<f64>,
    #[serde(default)]
    pub source_duration: Option<f64>,
    #[serde(default = "default_one")]
    pub speed: f64,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default)]
    pub locked: bool,
    #[serde(default = "default_one")]
    pub volume: f64,
    #[serde(default = "default_one")]
    pub opacity: f64,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default)]
    pub transform: ClipTransform,
    #[serde(default)]
    pub text_style: Option<TextStyle>,
    #[serde(default)]
    pub color_adjustment: ColorAdjustment,
    #[serde(default)]
    pub effects: Vec<EffectItem>,
    #[serde(default)]
    pub audio_settings: AudioSettings,
    #[serde(default)]
    pub keyframes: Vec<Keyframe>,
}

fn default_track_id_placeholder() -> String {
    "track-video-1".to_string()
}
fn default_media_type() -> String {
    "video".to_string()
}
fn default_true() -> bool {
    true
}
fn default_one() -> f64 {
    1.0
}
fn default_half() -> f64 {
    0.5
}
fn default_color() -> String {
    "video".to_string()
}
fn default_text_content() -> String {
    "Văn bản mới".to_string()
}
fn default_font_family() -> String {
    "DM Sans, sans-serif".to_string()
}
fn default_font_size() -> f64 {
    48.0
}
fn default_font_weight() -> u32 {
    700
}
fn default_white() -> String {
    "#ffffff".to_string()
}
fn default_black() -> String {
    "#000000".to_string()
}
fn default_center() -> String {
    "center".to_string()
}
fn default_line_height() -> f64 {
    1.25
}
fn default_none_str() -> String {
    "none".to_string()
}
fn default_padding() -> f64 {
    12.0
}
fn default_radius() -> f64 {
    8.0
}
fn default_filter_preset() -> String {
    "original".to_string()
}
fn default_direction() -> String {
    "left".to_string()
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TrackWithClips {
    pub id: String,
    #[serde(rename = "type")]
    pub track_type: String,
    pub name: String,
    pub order: u32,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub hidden: bool,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub solo: bool,
    #[serde(default = "default_height_fallback")]
    pub height: u32,
    #[serde(default)]
    pub clips: Vec<Clip>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocument {
    pub id: String,
    pub name: String,
    pub schema_version: u32,
    pub created_at: String,
    pub updated_at: String,
    pub settings: ProjectSettings,
    pub assets: Vec<AssetRecord>,
    pub tracks: Vec<TrackWithClips>,
    #[serde(default)]
    pub markers: Vec<Marker>,
    #[serde(default)]
    pub transitions: Vec<Transition>,
    pub history: HistorySummary,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyAssetV1 {
    id: String,
    name: String,
    #[serde(rename = "type", default)]
    mime_type: String,
    #[serde(default)]
    size: u64,
}

#[derive(Clone, Debug, Deserialize)]
struct LegacyClipV1 {
    id: u32,
    asset_id: String,
    name: String,
    kind: String,
    start: f64,
    duration: f64,
    #[serde(default)]
    source_start: f64,
    #[serde(default)]
    color: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyProjectV1 {
    #[serde(default)]
    format_version: u32,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    clips: Vec<LegacyClipV1>,
    #[serde(default)]
    assets: Vec<LegacyAssetV1>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLoadReport {
    pub ok: bool,
    pub migrated_from_v1: bool,
    pub missing_asset_ids: Vec<String>,
    pub clip_count: usize,
    pub asset_count: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ProjectState {
    pub id: String,
    pub name: String,
    pub schema_version: u32,
    pub created_at: String,
    pub updated_at: String,
    pub settings: ProjectSettings,
    pub assets: Vec<AssetRecord>,
    pub tracks: Vec<Track>,
    pub clips: Vec<Clip>,
    pub markers: Vec<Marker>,
    pub transitions: Vec<Transition>,
    pub next_id: u32,
    pub next_track_num: u32,
    pub playhead: f64,
}

impl Default for ProjectState {
    fn default() -> Self {
        Self::new("project-default", "Dự án chưa đặt tên", "")
    }
}

impl ProjectState {
    pub fn new(id: &str, name: &str, timestamp: &str) -> Self {
        let ts = if timestamp.trim().is_empty() {
            "1970-01-01T00:00:00.000Z".to_string()
        } else {
            timestamp.trim().to_string()
        };
        Self {
            id: safe_non_empty_name(id, "project-default"),
            name: safe_non_empty_name(name, "Dự án chưa đặt tên"),
            schema_version: CURRENT_SCHEMA_VERSION,
            created_at: ts.clone(),
            updated_at: ts,
            settings: ProjectSettings::default(),
            assets: Vec::new(),
            tracks: default_tracks(),
            clips: Vec::new(),
            markers: Vec::new(),
            transitions: Vec::new(),
            next_id: 1,
            next_track_num: 4,
            playhead: 0.0,
        }
    }

    pub fn default_track_id_for_kind(&self, kind: &str) -> Option<String> {
        let normalized = normalize_track_type(kind);
        let mut matching: Vec<&Track> = self
            .tracks
            .iter()
            .filter(|t| t.track_type == normalized)
            .collect();
        matching.sort_by_key(|t| t.order);
        if let Some(first) = matching.first() {
            return Some(first.id.clone());
        }
        if normalized == "image" || normalized == "overlay" {
            let mut video_tracks: Vec<&Track> = self
                .tracks
                .iter()
                .filter(|t| t.track_type == "video")
                .collect();
            video_tracks.sort_by_key(|t| t.order);
            if let Some(v) = video_tracks.first() {
                return Some(v.id.clone());
            }
        }
        None
    }

    pub fn sanitize_settings(&mut self) {
        self.settings.width = safe_dimension(self.settings.width, 1920, 64, 7680);
        self.settings.height = safe_dimension(self.settings.height, 1080, 64, 4320);
        self.settings.fps = safe_fps(self.settings.fps);
        self.settings.background = safe_non_empty_name(&self.settings.background, "#000000");
    }

    pub fn normalize_track_orders(&mut self) {
        self.tracks.sort_by_key(|t| t.order);
        for (idx, track) in self.tracks.iter_mut().enumerate() {
            track.order = idx as u32;
        }
    }

    pub fn to_document(&self, history: HistorySummary) -> ProjectDocument {
        let mut sorted_tracks = self.tracks.clone();
        sorted_tracks.sort_by_key(|t| t.order);

        let tracks = sorted_tracks
            .iter()
            .map(|t| {
                let mut clips: Vec<Clip> = self
                    .clips
                    .iter()
                    .filter(|c| c.track_id == t.id)
                    .cloned()
                    .collect();
                clips.sort_by(|a, b| {
                    a.start
                        .partial_cmp(&b.start)
                        .unwrap_or(std::cmp::Ordering::Equal)
                        .then_with(|| a.id.cmp(&b.id))
                });
                TrackWithClips {
                    id: t.id.clone(),
                    track_type: t.track_type.clone(),
                    name: t.name.clone(),
                    order: t.order,
                    visible: t.visible && !t.hidden,
                    muted: t.muted,
                    hidden: !t.visible || t.hidden,
                    locked: t.locked,
                    solo: t.solo,
                    height: t.height,
                    clips,
                }
            })
            .collect();

        ProjectDocument {
            id: self.id.clone(),
            name: self.name.clone(),
            schema_version: CURRENT_SCHEMA_VERSION,
            created_at: self.created_at.clone(),
            updated_at: self.updated_at.clone(),
            settings: self.settings.clone(),
            assets: self.assets.clone(),
            tracks,
            markers: self.markers.clone(),
            transitions: self.transitions.clone(),
            history,
        }
    }

    pub fn from_json_str(json_str: &str) -> Result<(Self, ProjectLoadReport), String> {
        let raw: serde_json::Value =
            serde_json::from_str(json_str).map_err(|e| format!("JSON không hợp lệ: {e}"))?;

        if raw.get("schemaVersion").is_some() {
            let doc: ProjectDocument = serde_json::from_value(raw)
                .map_err(|e| format!("Cấu trúc project v2/v3 không hợp lệ: {e}"))?;
            Self::from_modern_document(doc)
        } else if let Some(ver) = raw.get("formatVersion").and_then(|v| v.as_u64()) {
            if ver != 1 {
                return Err(format!("Phiên bản formatVersion {ver} chưa được hỗ trợ"));
            }
            let legacy: LegacyProjectV1 = serde_json::from_value(raw)
                .map_err(|e| format!("Cấu trúc project v1 không hợp lệ: {e}"))?;
            if legacy.format_version != 1 {
                return Err("formatVersion không hợp lệ".to_string());
            }
            Self::from_legacy_v1(legacy)
        } else {
            Err("Thiếu schemaVersion hoặc formatVersion trong tệp dự án".to_string())
        }
    }

    fn from_modern_document(doc: ProjectDocument) -> Result<(Self, ProjectLoadReport), String> {
        if doc.schema_version > CURRENT_SCHEMA_VERSION {
            return Err(format!(
                "Phiên bản schemaVersion {} mới hơn phiên bản hiện tại ({CURRENT_SCHEMA_VERSION})",
                doc.schema_version
            ));
        }

        let mut state = ProjectState::new(&doc.id, &doc.name, &doc.created_at);
        state.updated_at = safe_non_empty_name(&doc.updated_at, &state.created_at);
        state.settings = doc.settings;
        state.sanitize_settings();

        let mut seen_asset_ids = HashSet::new();
        for mut asset in doc.assets {
            if asset.id.trim().is_empty() || !seen_asset_ids.insert(asset.id.clone()) {
                continue;
            }
            asset.name = safe_non_empty_name(&asset.name, "media");
            asset.asset_type = normalize_media_type(&asset.asset_type);
            asset.metadata.duration = safe_optional_duration(asset.metadata.duration);
            state.assets.push(asset);
        }

        if !doc.tracks.is_empty() {
            let mut seen_track_ids = HashSet::new();
            let mut parsed_tracks = Vec::new();
            for t in &doc.tracks {
                let id = safe_non_empty_name(&t.id, "track-video-1");
                if !seen_track_ids.insert(id.clone()) {
                    continue;
                }
                let track_type = normalize_track_type(&t.track_type);
                let visible = t.visible && !t.hidden;
                parsed_tracks.push(Track {
                    id,
                    track_type: track_type.clone(),
                    name: safe_non_empty_name(&t.name, "Track"),
                    order: t.order,
                    visible,
                    muted: t.muted,
                    hidden: !visible,
                    locked: t.locked,
                    solo: t.solo,
                    height: safe_track_height(t.height, &track_type),
                });
            }
            if !parsed_tracks.is_empty() {
                state.tracks = parsed_tracks;
                state.normalize_track_orders();
            }
        }
        state.next_track_num = (state.tracks.len() as u32).saturating_add(1).max(4);

        let valid_track_ids: HashSet<String> = state.tracks.iter().map(|t| t.id.clone()).collect();
        let mut seen_clip_ids = HashSet::new();
        let mut max_id = 0_u32;

        for track in &doc.tracks {
            for raw_clip in &track.clips {
                let mut clip = raw_clip.clone();
                clip.kind = normalize_track_type(&clip.kind);
                clip.media_type = normalize_media_type(&clip.media_type);
                if !valid_track_ids.contains(&clip.track_id) {
                    clip.track_id = if valid_track_ids.contains(&track.id) {
                        track.id.clone()
                    } else {
                        state
                            .default_track_id_for_kind(&clip.kind)
                            .unwrap_or_else(|| state.tracks[0].id.clone())
                    };
                }
                clip.name = safe_non_empty_name(&clip.name, "Clip");
                clip.start = safe_time(clip.start);
                clip.source_start = safe_time(clip.source_start);
                clip.source_duration = safe_optional_duration(clip.source_duration);
                clip.duration = safe_duration(clip.duration).min(MAX_TIME - clip.start);
                clip.speed = safe_speed(clip.speed);
                clip.source_end = Some(clip.source_start + clip.duration * clip.speed);
                clip.volume = safe_volume(clip.volume);
                clip.opacity = safe_opacity(clip.opacity);
                clip.audio_settings.gain = safe_clamped(clip.audio_settings.gain, 0.0, 2.0, 1.0);
                clip.audio_settings.pan = safe_clamped(clip.audio_settings.pan, -1.0, 1.0, 0.0);
                clip.audio_settings.fade_in =
                    safe_clamped(clip.audio_settings.fade_in, 0.0, clip.duration, 0.0);
                clip.audio_settings.fade_out =
                    safe_clamped(clip.audio_settings.fade_out, 0.0, clip.duration, 0.0);
                if clip.id == 0 || !seen_clip_ids.insert(clip.id) {
                    max_id = max_id.saturating_add(1);
                    clip.id = max_id;
                    seen_clip_ids.insert(clip.id);
                } else {
                    max_id = max_id.max(clip.id);
                }
                state.clips.push(clip);
            }
        }

        for m in doc.markers {
            if m.id.trim().is_empty() {
                continue;
            }
            state.markers.push(Marker {
                id: m.id,
                time: safe_time(m.time),
                label: safe_non_empty_name(&m.label, "Marker"),
                color: safe_non_empty_name(&m.color, "#57c8dc"),
            });
        }

        for tr in doc.transitions {
            if tr.id.trim().is_empty()
                || !seen_clip_ids.contains(&tr.from_clip_id)
                || !seen_clip_ids.contains(&tr.to_clip_id)
            {
                continue;
            }
            state.transitions.push(Transition {
                id: tr.id,
                from_clip_id: tr.from_clip_id,
                to_clip_id: tr.to_clip_id,
                transition_type: safe_non_empty_name(&tr.transition_type, "fade"),
                duration: safe_clamped(tr.duration, 0.1, 5.0, 0.5),
                direction: safe_non_empty_name(&tr.direction, "left"),
                intensity: safe_clamped(tr.intensity, 0.0, 1.0, 1.0),
            });
        }

        state.next_id = max_id.saturating_add(1).max(1);
        let missing_asset_ids = state.missing_asset_ids();
        let report = ProjectLoadReport {
            ok: true,
            migrated_from_v1: false,
            missing_asset_ids,
            clip_count: state.clips.len(),
            asset_count: state.assets.len(),
        };
        Ok((state, report))
    }

    fn from_legacy_v1(legacy: LegacyProjectV1) -> Result<(Self, ProjectLoadReport), String> {
        let project_name = legacy
            .name
            .as_deref()
            .unwrap_or("Dự án nhập từ bản v1");
        let mut state = ProjectState::new("legacy-v1", project_name, "1970-01-01T00:00:00.000Z");

        let mut seen_assets = HashSet::new();
        for a in legacy.assets {
            if a.id.trim().is_empty() || !seen_assets.insert(a.id.clone()) {
                continue;
            }
            let asset_type = if a.mime_type.starts_with("audio/") {
                "audio"
            } else if a.mime_type.starts_with("image/") {
                "image"
            } else {
                "video"
            }
            .to_string();
            state.assets.push(AssetRecord {
                id: a.id,
                name: safe_non_empty_name(&a.name, "media"),
                asset_type,
                mime_type: a.mime_type,
                size: a.size,
                metadata: AssetMetadata::default(),
            });
        }

        let mut max_id = 0_u32;
        let mut seen_clip_ids = HashSet::new();
        for c in legacy.clips {
            let kind = normalize_track_type(&c.kind);
            let media_type = state
                .assets
                .iter()
                .find(|a| a.id == c.asset_id)
                .map(|a| a.asset_type.clone())
                .unwrap_or_else(|| kind.clone());
            let start = safe_time(c.start);
            let duration = safe_duration(c.duration).min(MAX_TIME - start);
            let source_start = safe_time(c.source_start);
            let id = if c.id == 0 || !seen_clip_ids.insert(c.id) {
                max_id = max_id.saturating_add(1);
                seen_clip_ids.insert(max_id);
                max_id
            } else {
                max_id = max_id.max(c.id);
                c.id
            };
            let track_id = state
                .default_track_id_for_kind(&kind)
                .unwrap_or_else(|| "track-video-1".to_string());
            state.clips.push(Clip {
                id,
                asset_id: c.asset_id,
                track_id,
                name: safe_non_empty_name(&c.name, "Clip"),
                kind: kind.clone(),
                media_type,
                start,
                duration,
                source_start,
                source_end: Some(source_start + duration),
                source_duration: None,
                speed: 1.0,
                visible: true,
                locked: false,
                volume: 1.0,
                opacity: 1.0,
                color: if c.color.trim().is_empty() {
                    kind
                } else {
                    c.color
                },
                transform: ClipTransform::default(),
                text_style: None,
                color_adjustment: ColorAdjustment::default(),
                effects: Vec::new(),
                audio_settings: AudioSettings::default(),
                keyframes: Vec::new(),
            });
        }
        state.next_id = max_id.saturating_add(1).max(1);
        let missing_asset_ids = state.missing_asset_ids();
        let report = ProjectLoadReport {
            ok: true,
            migrated_from_v1: true,
            missing_asset_ids,
            clip_count: state.clips.len(),
            asset_count: state.assets.len(),
        };
        Ok((state, report))
    }

    pub fn missing_asset_ids(&self) -> Vec<String> {
        let known: HashSet<&str> = self.assets.iter().map(|a| a.id.as_str()).collect();
        let mut missing = Vec::new();
        let mut seen = HashSet::new();
        for clip in &self.clips {
            if !clip.asset_id.is_empty()
                && !clip.asset_id.starts_with("virtual-")
                && !known.contains(clip.asset_id.as_str())
                && seen.insert(clip.asset_id.clone())
            {
                missing.push(clip.asset_id.clone());
            }
        }
        missing
    }
}

pub fn default_tracks() -> Vec<Track> {
    vec![
        Track {
            id: "track-video-1".to_string(),
            track_type: "video".to_string(),
            name: "Video 1".to_string(),
            order: 0,
            visible: true,
            muted: false,
            hidden: false,
            locked: false,
            solo: false,
            height: default_track_height("video"),
        },
        Track {
            id: "track-audio-1".to_string(),
            track_type: "audio".to_string(),
            name: "Âm thanh 1".to_string(),
            order: 1,
            visible: true,
            muted: false,
            hidden: false,
            locked: false,
            solo: false,
            height: default_track_height("audio"),
        },
        Track {
            id: "track-text-1".to_string(),
            track_type: "text".to_string(),
            name: "Văn bản 1".to_string(),
            order: 2,
            visible: true,
            muted: false,
            hidden: false,
            locked: false,
            solo: false,
            height: default_track_height("text"),
        },
    ]
}
