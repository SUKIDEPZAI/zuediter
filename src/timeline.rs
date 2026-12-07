use crate::project::{AssetRecord, Clip, ProjectState};
use crate::validation::{
    normalize_media_type, normalize_track_type, safe_duration, safe_non_empty_name,
    safe_optional_duration, safe_time, MAX_TIME, MIN_DURATION,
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

pub fn unregister_asset(state: &mut ProjectState, asset_id: &str) -> bool {
    let before = state.assets.len();
    state.assets.retain(|a| a.id != asset_id);
    state.assets.len() != before
}

pub fn add_clip(
    state: &mut ProjectState,
    asset_id: String,
    name: String,
    kind: String,
    duration_val: f64,
    color: String,
) -> u32 {
    if state.next_id == u32::MAX {
        return 0;
    }
    let track_kind = normalize_track_type(&kind);
    let track_id = state.default_track_id_for_kind(&track_kind);
    let asset = state.assets.iter().find(|a| a.id == asset_id);
    let media_type = asset
        .map(|a| a.asset_type.clone())
        .unwrap_or_else(|| normalize_media_type(&kind));
    let source_duration = if media_type == "image" || media_type == "text" {
        None
    } else {
        asset.and_then(|a| a.metadata.duration)
    };

    let mut clean_duration = safe_duration(duration_val);
    if let Some(src_dur) = source_duration {
        clean_duration = clean_duration.min(src_dur.max(MIN_DURATION));
    }

    let start = state
        .clips
        .iter()
        .filter(|c| c.track_id == track_id)
        .map(|c| c.start + c.duration)
        .fold(0.0_f64, f64::max)
        .min(MAX_TIME);

    if start >= MAX_TIME - MIN_DURATION {
        return 0;
    }
    clean_duration = clean_duration.min(MAX_TIME - start).max(MIN_DURATION);

    let id = state.next_id;
    state.next_id += 1;

    state.clips.push(Clip {
        id,
        asset_id,
        track_id,
        name: safe_non_empty_name(&name, "Clip"),
        kind: track_kind.clone(),
        media_type,
        start,
        duration: clean_duration,
        source_start: 0.0,
        source_duration,
        visible: true,
        locked: false,
        volume: 1.0,
        opacity: 1.0,
        color: if color.trim().is_empty() {
            track_kind
        } else {
            color
        },
    });
    id
}

pub fn remove_clip(state: &mut ProjectState, id: u32) -> bool {
    let before = state.clips.len();
    state.clips.retain(|c| c.id != id);
    if state.clips.len() != before {
        state.playhead = state.playhead.min(duration(state));
        true
    } else {
        false
    }
}

pub fn move_clip(state: &mut ProjectState, id: u32, start: f64) -> bool {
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
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.locked {
        return false;
    }
    let required_track_type = normalize_track_type(&c.media_type);
    if target_track.track_type != required_track_type {
        return false;
    }
    let next_start = safe_time(start).min((MAX_TIME - c.duration).max(0.0));
    c.track_id = target_track.id;
    c.kind = target_track.track_type;
    c.start = next_start;
    true
}

pub fn trim_right(state: &mut ProjectState, id: u32, new_duration: f64) -> bool {
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.locked {
        return false;
    }
    let mut target = safe_duration(new_duration).min((MAX_TIME - c.start).max(MIN_DURATION));
    if let Some(src_dur) = c.source_duration {
        let max_by_source = (src_dur - c.source_start).max(MIN_DURATION);
        target = target.min(max_by_source);
    }
    target = target.max(MIN_DURATION);
    if (c.duration - target).abs() < 1e-9 {
        return false;
    }
    c.duration = target;
    state.playhead = state.playhead.min(duration(state));
    true
}

pub fn trim_left(state: &mut ProjectState, id: u32, new_start: f64) -> bool {
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    if c.locked {
        return false;
    }
    let requested_start = safe_time(new_start);
    let end_time = c.start + c.duration;
    let max_start = (end_time - MIN_DURATION).max(0.0);
    let min_start = (c.start - c.source_start).max(0.0);
    let clamped_start = requested_start.clamp(min_start, max_start);
    let delta = clamped_start - c.start;
    if delta.abs() < 1e-9 {
        return false;
    }
    c.start = clamped_start;
    c.source_start = (c.source_start + delta).max(0.0);
    c.duration = (end_time - clamped_start).max(MIN_DURATION);
    true
}

pub fn rename_clip(state: &mut ProjectState, id: u32, name: &str) -> bool {
    let Some(c) = state.clips.iter_mut().find(|c| c.id == id) else {
        return false;
    };
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return false;
    }
    let next_name: String = trimmed.chars().take(180).collect();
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

pub fn split_clip(state: &mut ProjectState, id: u32, at: f64) -> u32 {
    if state.next_id == u32::MAX {
        return 0;
    }
    let Some(index) = state.clips.iter().position(|c| c.id == id) else {
        return 0;
    };
    if state.clips[index].locked {
        return 0;
    }
    let at = safe_time(at);
    let original = state.clips[index].clone();
    let local = at - original.start;
    if local < MIN_DURATION || local > original.duration - MIN_DURATION {
        return 0;
    }
    state.clips[index].duration = local;
    let new_id = state.next_id;
    state.next_id += 1;

    let mut right = original;
    right.id = new_id;
    right.start = at;
    right.duration -= local;
    right.source_start += local;
    right.name = format!("{} (phần 2)", right.name);
    state.clips.push(right);
    new_id
}
