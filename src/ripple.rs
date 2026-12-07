use serde::Deserialize;
use std::collections::HashSet;

use crate::project::ProjectState;
use crate::timeline::{add_clip_to_track, duration};
use crate::validation::{safe_duration, safe_time, MAX_TIME, MIN_DURATION};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RippleInsertRequest {
    pub asset_id: String,
    pub name: String,
    pub track_id: String,
    pub insert_at: f64,
    pub duration: f64,
    #[serde(default)]
    pub color: String,
    #[serde(default = "default_scope")]
    pub scope: String,
}

fn default_scope() -> String {
    "track".to_string()
}

fn affected_track_ids(state: &ProjectState, source_track_id: &str, scope: &str) -> HashSet<String> {
    let mut set = HashSet::new();
    match scope {
        "all" => {
            for t in &state.tracks {
                if !t.locked {
                    set.insert(t.id.clone());
                }
            }
        }
        "linked" => {
            let src_type = state
                .tracks
                .iter()
                .find(|t| t.id == source_track_id)
                .map(|t| t.track_type.as_str())
                .unwrap_or("video");
            for t in &state.tracks {
                if !t.locked && (t.id == source_track_id || t.track_type == src_type) {
                    set.insert(t.id.clone());
                }
            }
        }
        _ => {
            if let Some(t) = state.tracks.iter().find(|t| t.id == source_track_id) {
                if !t.locked {
                    set.insert(t.id.clone());
                }
            }
        }
    }
    set
}

pub fn ripple_delete(state: &mut ProjectState, clip_id: u32, scope: &str) -> bool {
    let Some(target) = state.clips.iter().find(|c| c.id == clip_id).cloned() else {
        return false;
    };
    if target.locked {
        return false;
    }
    let tracks_to_shift = affected_track_ids(state, &target.track_id, scope);
    if !tracks_to_shift.contains(&target.track_id) {
        return false;
    }

    let cut_end = target.start + target.duration;
    let shift = target.duration;

    state.clips.retain(|c| c.id != clip_id);
    for clip in &mut state.clips {
        if !clip.locked
            && tracks_to_shift.contains(&clip.track_id)
            && clip.start >= cut_end - 1e-6
        {
            clip.start = (clip.start - shift).max(0.0);
        }
    }
    state.playhead = state.playhead.min(duration(state));
    true
}

pub fn ripple_trim_right(
    state: &mut ProjectState,
    clip_id: u32,
    new_duration: f64,
    scope: &str,
) -> bool {
    let Some(target) = state.clips.iter().find(|c| c.id == clip_id).cloned() else {
        return false;
    };
    if target.locked {
        return false;
    }
    let tracks_to_shift = affected_track_ids(state, &target.track_id, scope);
    if !tracks_to_shift.contains(&target.track_id) {
        return false;
    }

    let mut clamped_dur =
        safe_duration(new_duration).min((MAX_TIME - target.start).max(MIN_DURATION));
    if let Some(src_dur) = target.source_duration {
        let max_by_source = ((src_dur - target.source_start) / target.speed).max(MIN_DURATION);
        clamped_dur = clamped_dur.min(max_by_source);
    }
    clamped_dur = clamped_dur.max(MIN_DURATION);
    let delta = clamped_dur - target.duration;
    if delta.abs() < 1e-9 {
        return false;
    }

    let old_end = target.start + target.duration;
    if let Some(c) = state.clips.iter_mut().find(|c| c.id == clip_id) {
        c.duration = clamped_dur;
        c.source_end = Some(c.source_start + clamped_dur * c.speed);
    }

    for clip in &mut state.clips {
        if clip.id != clip_id
            && !clip.locked
            && tracks_to_shift.contains(&clip.track_id)
            && clip.start >= old_end - 1e-6
        {
            clip.start = (clip.start + delta).clamp(0.0, (MAX_TIME - clip.duration).max(0.0));
        }
    }
    state.playhead = state.playhead.min(duration(state));
    true
}

pub fn ripple_insert(state: &mut ProjectState, req: RippleInsertRequest) -> u32 {
    let tracks_to_shift = affected_track_ids(state, &req.track_id, &req.scope);
    if !tracks_to_shift.contains(&req.track_id) {
        return 0;
    }
    let pos = safe_time(req.insert_at);
    let clean_dur = safe_duration(req.duration);

    for clip in &mut state.clips {
        if !clip.locked
            && tracks_to_shift.contains(&clip.track_id)
            && clip.start >= pos - 1e-6
        {
            clip.start = (clip.start + clean_dur).min((MAX_TIME - clip.duration).max(0.0));
        }
    }

    add_clip_to_track(
        state,
        req.asset_id,
        req.name,
        req.track_id,
        pos,
        clean_dur,
        req.color,
    )
}
