use serde::{Deserialize, Serialize};

use crate::project::ProjectState;
use crate::validation::MAX_TIME;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SnapPoint {
    pub time: f64,
    pub kind: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SnapResult {
    pub snapped: bool,
    pub snapped_time: f64,
    pub guide_time: Option<f64>,
    pub edge: String,
}

pub fn collect_snap_points(
    state: &ProjectState,
    exclude_clip_id: u32,
    include_frames: bool,
) -> Vec<SnapPoint> {
    let mut points = Vec::new();
    points.push(SnapPoint {
        time: 0.0,
        kind: "timeline_start".to_string(),
    });
    points.push(SnapPoint {
        time: state.playhead,
        kind: "playhead".to_string(),
    });

    // Compute timeline end strictly from clips other than exclude_clip_id to avoid self-snap
    let other_end = state
        .clips
        .iter()
        .filter(|c| c.id != exclude_clip_id)
        .map(|c| c.start + c.duration)
        .fold(0.0_f64, f64::max)
        .min(MAX_TIME);

    if other_end > 0.0 {
        points.push(SnapPoint {
            time: other_end,
            kind: "timeline_end".to_string(),
        });
    }

    for marker in &state.markers {
        points.push(SnapPoint {
            time: marker.time,
            kind: "marker".to_string(),
        });
    }

    for clip in &state.clips {
        if clip.id == exclude_clip_id {
            continue;
        }
        points.push(SnapPoint {
            time: clip.start,
            kind: "clip_start".to_string(),
        });
        points.push(SnapPoint {
            time: clip.start + clip.duration,
            kind: "clip_end".to_string(),
        });
    }

    if include_frames && state.settings.fps > 0 {
        let step = 1.0 / f64::from(state.settings.fps);
        let frame = (state.playhead / step).round() * step;
        points.push(SnapPoint {
            time: frame.max(0.0),
            kind: "frame".to_string(),
        });
    }

    points
}

pub fn compute_snap(
    target_time: f64,
    clip_duration: f64,
    points: &[SnapPoint],
    threshold_sec: f64,
    mode: &str,
) -> SnapResult {
    if !target_time.is_finite() || !threshold_sec.is_finite() || threshold_sec <= 0.0 {
        return SnapResult {
            snapped: false,
            snapped_time: target_time.max(0.0),
            guide_time: None,
            edge: "none".to_string(),
        };
    }

    let mut best_dist = threshold_sec;
    let mut best_time = target_time.max(0.0);
    let mut best_guide: Option<f64> = None;
    let mut best_edge = "none".to_string();

    for pt in points {
        if mode == "move" || mode == "trim-left" || mode == "edge" {
            let d_start = (target_time - pt.time).abs();
            if d_start < best_dist {
                best_dist = d_start;
                best_time = pt.time.max(0.0);
                best_guide = Some(pt.time);
                best_edge = "start".to_string();
            }
        }
        if mode == "move" {
            let end_time = target_time + clip_duration;
            let d_end = (end_time - pt.time).abs();
            if d_end < best_dist {
                let candidate_start = pt.time - clip_duration;
                if candidate_start >= -1e-6 {
                    best_dist = d_end;
                    best_time = candidate_start.max(0.0);
                    best_guide = Some(pt.time);
                    best_edge = "end".to_string();
                }
            }
        }
        if mode == "trim-right" {
            let d_end = (target_time - pt.time).abs();
            if d_end < best_dist {
                best_dist = d_end;
                best_time = pt.time.max(0.0);
                best_guide = Some(pt.time);
                best_edge = "end".to_string();
            }
        }
    }

    SnapResult {
        snapped: best_guide.is_some(),
        snapped_time: best_time,
        guide_time: best_guide,
        edge: best_edge,
    }
}
