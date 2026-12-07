use crate::keyframe::Keyframe;
use crate::project::{
    AssetRecord, AudioSettings, Clip, ClipTransform, ColorAdjustment, EffectItem, Marker,
    ProjectState, TextStyle, Track, Transition,
};
use crate::validation::{
    default_track_height, is_media_compatible_with_track, normalize_media_type,
    normalize_track_type, safe_clamped, safe_duration, safe_non_empty_name, safe_opacity,
    safe_optional_duration, safe_speed, safe_time, safe_track_height, MAX_TIME, MIN_DURATION,
};

pub fn duration(state: &ProjectState) -> f64 {
    state
        .clips
        .iter()
        .map(|c| c.start + c.duration)
        .fold(0.0_f64, f64::max)
        .min(MAX_TIME)
}

pub fn register_asset(state: &mut ProjectState, mut asset: AssetRecord) -> Result<(), String> {
    if asset.id.trim().is_empty() {
        return Err("Asset ID không được để trống".to_string());
    }
    asset.name = safe_non_empty_name(&asset.name, "media");
    asset.asset_type = normalize_media_type(&asset.asset_type);
    asset.metadata.duration = safe_optional_duration(asset.metadata.duration);
    if let Some(existing) = state.assets.iter_mut().find(|a| a.id == asset.id) {
        *existing = asset;
    } else {
        state.assets.push(asset);
    }
    Ok(())
}

pub fn asset_reference_count(state: &ProjectState, asset_id: &str) -> usize {
    state
        .clips
        .iter()
        .filter(|c| c.asset_id == asset_id)
        .count()
}

pub fn unregister_asset(state: &mut ProjectState, asset_id: &str) -> bool {
    if asset_reference_count(state, asset_id) > 0 {
        return false;
    }
    let before = state.assets.len();
    state.assets.retain(|a| a.id != asset_id);
    state.assets.len() != before
}

pub fn unregister_asset_and_clips(state: &mut ProjectState, asset_id: &str) -> bool {
    let removed_clip_ids: Vec<u32> = state
        .clips
        .iter()
        .filter(|c| c.asset_id == asset_id)
        .map(|c| c.id)
        .collect();
    state.clips.retain(|c| c.asset_id != asset_id);
    state.transitions.retain(|t| {
        !removed_clip_ids.contains(&t.from_clip_id) && !removed_clip_ids.contains(&t.to_clip_id)
    });
    let before = state.assets.len();
    state.assets.retain(|a| a.id != asset_id);
    state.playhead = state.playhead.min(duration(state));
    state.assets.len() != before || !removed_clip_ids.is_empty()
}

pub fn add_track(state: &mut ProjectState, track_type: &str, name: &str) -> String {
    let ttype = normalize_track_type(track_type);
    let num = state.next_track_num;
    state.next_track_num = state.next_track_num.saturating_add(1);
    let id = format!("track-{ttype}-{num}");
    let default_name = match ttype.as_str() {
        "video" => format!("Video {num}"),
        "audio" => format!("Âm thanh {num}"),
        "image" => format!("Hình ảnh {num}"),
        "text" => format!("Văn bản {num}"),
        "subtitle" => format!("Phụ đề {num}"),
        "overlay" => format!("Lớp phủ {num}"),
        "effect" => format!("Hiệu ứng {num}"),
        _ => format!("Track {num}"),
    };
    let next_order = state
        .tracks
        .iter()
        .map(|t| t.order)
        .max()
        .map(|m| m.saturating_add(1))
        .unwrap_or(0);

    state.tracks.push(Track {
        id: id.clone(),
        track_type: ttype.clone(),
        name: safe_non_empty_name(name, &default_name),
        order: next_order,
        visible: true,
        muted: false,
        hidden: false,
        locked: false,
        solo: false,
        height: default_track_height(&ttype),
    });
    state.normalize_track_orders();
    id
}

pub fn remove_track(state: &mut ProjectState, track_id: &str) -> bool {
    if state.tracks.len() <= 1 {
        return false;
    }
    let Some(track) = state.tracks.iter().find(|t| t.id == track_id) else {
        return false;
    };
    if track.locked {
        return false;
    }

    let removed_clip_ids: Vec<u32> = state
        .clips
        .iter()
        .filter(|c| c.track_id == track_id)
        .map(|c| c.id)
        .collect();

    state.tracks.retain(|t| t.id != track_id);
    state.clips.retain(|c| c.track_id != track_id);
    state.transitions.retain(|t| {
        !removed_clip_ids.contains(&t.from_clip_id) && !removed_clip_ids.contains(&t.to_clip_id)
    });
    state.normalize_track_orders();
    state.playhead = state.playhead.min(duration(state));
    true
}

pub fn duplicate_track(state: &mut ProjectState, track_id: &str) -> String {
    let Some(orig) = state.tracks.iter().find(|t| t.id == track_id).cloned() else {
        return String::new();
    };
    let num = state.next_track_num;
    state.next_track_num = state.next_track_num.saturating_add(1);
    let new_track_id = format!("track-{}-{num}", orig.track_type);

    for t in &mut state.tracks {
        if t.order > orig.order {
            t.order = t.order.saturating_add(1);
        }
    }

    state.tracks.push(Track {
        id: new_track_id.clone(),
        track_type: orig.track_type.clone(),
        name: format!("{} (bản sao)", orig.name),
        order: orig.order.saturating_add(1),
        visible: orig.visible,
        muted: orig.muted,
        hidden: orig.hidden,
        locked: false,
        solo: false,
        height: orig.height,
    });
    state.normalize_track_orders();

    let source_clips: Vec<Clip> = state
        .clips
        .iter()
        .filter(|c| c.track_id == track_id)
        .cloned()
        .collect();
    for mut clip in source_clips {
        if state.next_id == u32::MAX {
            break;
        }
        clip.id = state.next_id;
        state.next_id += 1;
        clip.track_id = new_track_id.clone();
        state.clips.push(clip);
    }

    new_track_id
}

pub fn rename_track(state: &mut ProjectState, track_id: &str, name: &str) -> bool {
    let Some(track) = state.tracks.iter_mut().find(|t| t.id == track_id) else {
        return false;
    };
    if track.locked {
        return false;
    }
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return false;
    }
    let next_name: String = trimmed.chars().take(180).collect();
    if track.name == next_name {
        return false;
    }
    track.name = next_name;
    true
}

pub fn reorder_track(state: &mut ProjectState, track_id: &str, new_order: u32) -> bool {
    state.normalize_track_orders();
    let Some(old_pos) = state.tracks.iter().position(|t| t.id == track_id) else {
        return false;
    };
    let target_pos = (new_order as usize).min(state.tracks.len().saturating_sub(1));
    if old_pos == target_pos {
        return false;
    }
    let track = state.tracks.remove(old_pos);
    state.tracks.insert(target_pos, track);
    for (idx, t) in state.tracks.iter_mut().enumerate() {
        t.order = idx as u32;
    }
    true
}

pub fn set_track_visibility(state: &mut ProjectState, track_id: &str, visible: bool) -> bool {
    let Some(t) = state.tracks.iter_mut().find(|t| t.id == track_id) else {
        return false;
    };
    if t.visible == visible && t.hidden != visible {
        return false;
    }
    t.visible = visible;
    t.hidden = !visible;
    true
}

pub fn set_track_lock(state: &mut ProjectState, track_id: &str, locked: bool) -> bool {
    let Some(t) = state.tracks.iter_mut().find(|t| t.id == track_id) else {
        return false;
    };
    if t.locked == locked {
        return false;
    }
    t.locked = locked;
    true
}

pub fn set_track_mute(state: &mut ProjectState, track_id: &str, muted: bool) -> bool {
    let Some(t) = state.tracks.iter_mut().find(|t| t.id == track_id) else {
        return false;
    };
    if t.muted == muted {
        return false;
    }
    t.muted = muted;
    true
}

pub fn set_track_solo(state: &mut ProjectState, track_id: &str, solo: bool) -> bool {
    let Some(t) = state.tracks.iter_mut().find(|t| t.id == track_id) else {
        return false;
    };
    if t.solo == solo {
        return false;
    }
    t.solo = solo;
    true
}

pub fn set_track_height(state: &mut ProjectState, track_id: &str, height: u32) -> bool {
    let Some(t) = state.tracks.iter_mut().find(|t| t.id == track_id) else {
        return false;
    };
    let next = safe_track_height(height, &t.track_type);
    if t.height == next {
        return false;
    }
    t.height = next;
    true
}

pub fn add_clip(
    state: &mut ProjectState,
    asset_id: String,
    name: String,
    kind: String,
    duration_val: f64,
    color: String,
) -> u32 {
    let track_kind = normalize_track_type(&kind);
    let track_id = match state.default_track_id_for_kind(&track_kind) {
        Some(id) => id,
        None => add_track(state, &track_kind, ""),
    };
    let start = state
        .clips
        .iter()
        .filter(|c| c.track_id == track_id)
        .map(|c| c.start + c.duration)
        .fold(0.0_f64, f64::max)
        .min(MAX_TIME);

    add_clip_to_track(state, asset_id, name, track_id, start, duration_val, color)
}

pub fn add_clip_to_track(
    state: &mut ProjectState,
    asset_id: String,
    name: String,
    track_id: String,
    start_val: f64,
    duration_val: f64,
    color: String,
) -> u32 {
    if state.next_id == u32::MAX {
        return 0;
    }
    let Some(track) = state.tracks.iter().find(|t| t.id == track_id).cloned() else {
        return 0;
    };
    if track.locked {
        return 0;
    }

    let asset = state.assets.iter().find(|a| a.id == asset_id);
    let media_type = asset
        .map(|a| a.asset_type.clone())
        .unwrap_or_else(|| normalize_media_type(&track.track_type));

    if !is_media_compatible_with_track(&media_type, &track.track_type) {
        return 0;
    }

    let source_duration = if matches!(media_type.as_str(), "image" | "text" | "subtitle" | "effect")
    {
        None
    } else {
        asset.and_then(|a| a.metadata.duration)
    };

    let mut clean_duration = safe_duration(duration_val);
    if let Some(src_dur) = source_duration {
        clean_duration = clean_duration.min(src_dur.max(MIN_DURATION));
    }

    let start = safe_time(start_val);
    if start >= MAX_TIME - MIN_DURATION {
        return 0;
    }
    clean_duration = clean_duration.min(MAX_TIME - start).max(MIN_DURATION);

    let id = state.next_id;
    state.next_id += 1;
    let clean_name = safe_non_empty_name(&name, "Clip");
    let text_style = if matches!(media_type.as_str(), "text" | "subtitle") {
        let mut ts = TextStyle::default();
        ts.content = clean_name.clone();
        Some(ts)
    } else {
        None
    };

    state.clips.push(Clip {
        id,
        asset_id,
        track_id,
        name: clean_name,
        kind: track.track_type.clone(),
        media_type,
        start,
        duration: clean_duration,
        source_start: 0.0,
        source_end: Some(clean_duration),
        source_duration,
        speed: 1.0,
        visible: true,
        locked: false,
        volume: 1.0,
        opacity: 1.0,
        color: if color.trim().is_empty() {
            track.track_type
        } else {
            color
        },
        transform: ClipTransform::default(),
        text_style,
        color_adjustment: ColorAdjustment::default(),
        effects: Vec::new(),
        audio_settings: AudioSettings::default(),
        keyframes: Vec::new(),
    });
    id
}

fn is_track_locked(state: &ProjectState, track_id: &str) -> bool {
    state
        .tracks
        .iter()
        .find(|t| t.id == track_id)
        .map(|t| t.locked)
        .unwrap_or(false)
}

pub fn remove_clip(state: &mut ProjectState, id: u32) -> bool {
    let Some(c) = state.clips.iter().find(|c| c.id == id) else {
        return false;
    };
    if c.locked || is_track_locked(state, &c.track_id) {
        return false;
    }
    state.clips.retain(|clip| clip.id != id);
    state
        .transitions
        .retain(|t| t.from_clip_id != id && t.to_clip_id != id);
    state.playhead = state.playhead.min(duration(state));
    true
}

pub fn move_clip(state: &mut ProjectState, id: u32, start: f64) -> bool {
    let Some(track_id) = state
        .clips
        .iter()
        .find(|c| c.id == id)
        .map(|c| c.track_id.clone())
    else {
        return false;
    };
    if is_track_locked(state, &track_id) {
        return false;
    }
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.locked {
        return false;
    }
    let next_start = safe_time(start).min((MAX_TIME - c.duration).max(0.0));
    if (c.start - next_start).abs() < 1e-9 {
        return false;
    }
    c.start = next_start;
    true
}

pub fn move_clip_to_track(
    state: &mut ProjectState,
    id: u32,
    track_id: &str,
    start: f64,
) -> bool {
    let Some(target_track) = state.tracks.iter().find(|t| t.id == track_id).cloned() else {
        return false;
    };
    if target_track.locked {
        return false;
    }
    let Some(orig_track_id) = state
        .clips
        .iter()
        .find(|c| c.id == id)
        .map(|c| c.track_id.clone())
    else {
        return false;
    };
    if is_track_locked(state, &orig_track_id) {
        return false;
    }

    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.locked {
        return false;
    }
    if !is_media_compatible_with_track(&c.media_type, &target_track.track_type) {
        return false;
    }
    let next_start = safe_time(start).min((MAX_TIME - c.duration).max(0.0));
    c.track_id = target_track.id;
    c.kind = target_track.track_type;
    c.start = next_start;
    true
}

pub fn trim_right(state: &mut ProjectState, id: u32, new_duration: f64) -> bool {
    let Some(track_id) = state
        .clips
        .iter()
        .find(|c| c.id == id)
        .map(|c| c.track_id.clone())
    else {
        return false;
    };
    if is_track_locked(state, &track_id) {
        return false;
    }
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.locked {
        return false;
    }
    let mut target = safe_duration(new_duration).min((MAX_TIME - c.start).max(MIN_DURATION));
    if let Some(src_dur) = c.source_duration {
        let max_by_source = ((src_dur - c.source_start) / c.speed).max(MIN_DURATION);
        target = target.min(max_by_source);
    }
    target = target.max(MIN_DURATION);
    if (c.duration - target).abs() < 1e-9 {
        return false;
    }
    c.duration = target;
    c.source_end = Some(c.source_start + target * c.speed);
    state.playhead = state.playhead.min(duration(state));
    true
}

pub fn trim_left(state: &mut ProjectState, id: u32, new_start: f64) -> bool {
    let Some(track_id) = state
        .clips
        .iter()
        .find(|c| c.id == id)
        .map(|c| c.track_id.clone())
    else {
        return false;
    };
    if is_track_locked(state, &track_id) {
        return false;
    }
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.locked {
        return false;
    }
    let requested_start = safe_time(new_start);
    let end_time = c.start + c.duration;
    let max_start = (end_time - MIN_DURATION).max(0.0);
    let min_start = (c.start - c.source_start / c.speed).max(0.0);
    let clamped_start = requested_start.clamp(min_start, max_start);
    let delta = clamped_start - c.start;
    if delta.abs() < 1e-9 {
        return false;
    }
    c.start = clamped_start;
    c.source_start = (c.source_start + delta * c.speed).max(0.0);
    c.duration = (end_time - clamped_start).max(MIN_DURATION);
    c.source_end = Some(c.source_start + c.duration * c.speed);
    true
}

pub fn rename_clip(state: &mut ProjectState, id: u32, name: &str) -> bool {
    let (track_id, clip_locked) = {
        let Some(c) = state.clips.iter().find(|c| c.id == id) else {
            return false;
        };
        (c.track_id.clone(), c.locked)
    };
    if clip_locked || is_track_locked(state, &track_id) {
        return false;
    }
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return false;
    }
    let next_name: String = trimmed.chars().take(180).collect();
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.name == next_name {
        return false;
    }
    c.name = next_name;
    true
}

pub fn set_clip_visibility(state: &mut ProjectState, id: u32, visible: bool) -> bool {
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.visible == visible {
        return false;
    }
    c.visible = visible;
    true
}

pub fn set_clip_lock(state: &mut ProjectState, id: u32, locked: bool) -> bool {
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.locked == locked {
        return false;
    }
    c.locked = locked;
    true
}

fn strip_split_suffix(name: &str) -> &str {
    if let Some(pos) = name.rfind(" (phần ") {
        if name.ends_with(')') {
            return &name[..pos];
        }
    }
    name
}

pub fn split_clip(state: &mut ProjectState, id: u32, at: f64) -> u32 {
    if state.next_id == u32::MAX {
        return 0;
    }
    let Some(index) = state.clips.iter().position(|c| c.id == id) else {
        return 0;
    };
    if state.clips[index].locked || is_track_locked(state, &state.clips[index].track_id) {
        return 0;
    }
    let at = safe_time(at);
    let original = state.clips[index].clone();
    let local = at - original.start;
    if local < MIN_DURATION || local > original.duration - MIN_DURATION {
        return 0;
    }
    state.clips[index].duration = local;
    state.clips[index].source_end = Some(original.source_start + local * original.speed);

    let new_id = state.next_id;
    state.next_id += 1;

    let mut right = original.clone();
    right.id = new_id;
    right.start = at;
    right.duration -= local;
    right.source_start += local * original.speed;
    right.source_end = Some(right.source_start + right.duration * right.speed);
    let base_name = strip_split_suffix(&right.name);
    right.name = safe_non_empty_name(&format!("{base_name} (phần 2)"), "Clip (phần 2)");
    state.clips.push(right);
    new_id
}

pub fn patch_clip_properties(
    state: &mut ProjectState,
    id: u32,
    patch: serde_json::Value,
) -> Result<bool, String> {
    let (track_id, clip_locked) = {
        let Some(c) = state.clips.iter().find(|c| c.id == id) else {
            return Ok(false);
        };
        (c.track_id.clone(), c.locked)
    };
    if clip_locked || is_track_locked(state, &track_id) {
        return Ok(false);
    }

    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return Ok(false);
    };

    if let Some(speed) = patch.get("speed").and_then(|v| v.as_f64()) {
        c.speed = safe_speed(speed);
        c.source_end = Some(c.source_start + c.duration * c.speed);
    }
    if let Some(opacity) = patch.get("opacity").and_then(|v| v.as_f64()) {
        c.opacity = safe_opacity(opacity);
    }
    if let Some(vol) = patch.get("volume").and_then(|v| v.as_f64()) {
        c.volume = safe_clamped(vol, 0.0, 2.0, 1.0);
    }
    if let Some(tr_val) = patch.get("transform") {
        let tr: ClipTransform = serde_json::from_value(tr_val.clone())
            .map_err(|e| format!("Transform không hợp lệ: {e}"))?;
        c.transform = tr;
    }
    if let Some(ts_val) = patch.get("textStyle") {
        let ts: TextStyle = serde_json::from_value(ts_val.clone())
            .map_err(|e| format!("TextStyle không hợp lệ: {e}"))?;
        c.text_style = Some(ts);
    }
    if let Some(ca_val) = patch.get("colorAdjustment") {
        let ca: ColorAdjustment = serde_json::from_value(ca_val.clone())
            .map_err(|e| format!("ColorAdjustment không hợp lệ: {e}"))?;
        c.color_adjustment = ca;
    }
    if let Some(eff_val) = patch.get("effects") {
        let effects: Vec<EffectItem> = serde_json::from_value(eff_val.clone())
            .map_err(|e| format!("Effects không hợp lệ: {e}"))?;
        c.effects = effects;
    }
    if let Some(aud_val) = patch.get("audioSettings") {
        let aud: AudioSettings = serde_json::from_value(aud_val.clone())
            .map_err(|e| format!("AudioSettings không hợp lệ: {e}"))?;
        c.audio_settings = aud;
    }
    if let Some(kf_val) = patch.get("keyframes") {
        let kfs: Vec<Keyframe> = serde_json::from_value(kf_val.clone())
            .map_err(|e| format!("Keyframes không hợp lệ: {e}"))?;
        c.keyframes = kfs;
    }

    Ok(true)
}

pub fn add_transition(state: &mut ProjectState, mut tr: Transition) -> Result<String, String> {
    if !state.clips.iter().any(|c| c.id == tr.from_clip_id)
        || !state.clips.iter().any(|c| c.id == tr.to_clip_id)
    {
        return Err("Clip liên kết transition không tồn tại".to_string());
    }
    if tr.id.trim().is_empty() {
        tr.id = format!("tr-{}", state.next_id);
        state.next_id = state.next_id.saturating_add(1);
    }
    tr.duration = safe_clamped(tr.duration, 0.1, 5.0, 0.5);
    tr.intensity = safe_clamped(tr.intensity, 0.0, 1.0, 1.0);
    state
        .transitions
        .retain(|existing| !(existing.from_clip_id == tr.from_clip_id && existing.to_clip_id == tr.to_clip_id));
    let id = tr.id.clone();
    state.transitions.push(tr);
    Ok(id)
}

pub fn remove_transition(state: &mut ProjectState, id: &str) -> bool {
    let before = state.transitions.len();
    state.transitions.retain(|t| t.id != id);
    state.transitions.len() != before
}

pub fn add_marker(state: &mut ProjectState, time: f64, label: &str, color: &str) -> String {
    let t = safe_time(time);
    let id = format!("marker-{}", state.next_id);
    state.next_id = state.next_id.saturating_add(1);
    state.markers.push(Marker {
        id: id.clone(),
        time: t,
        label: safe_non_empty_name(label, "Marker"),
        color: safe_non_empty_name(color, "#57c8dc"),
    });
    id
}

pub fn remove_marker(state: &mut ProjectState, id: &str) -> bool {
    let before = state.markers.len();
    state.markers.retain(|m| m.id != id);
    state.markers.len() != before
}
