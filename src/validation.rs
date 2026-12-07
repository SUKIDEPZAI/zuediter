pub const CURRENT_SCHEMA_VERSION: u32 = 3;
pub const MIN_DURATION: f64 = 0.1;
pub const MAX_TIME: f64 = 86_400.0;
pub const MAX_NAME_LEN: usize = 180;
pub const MIN_TRACK_HEIGHT: u32 = 44;
pub const MAX_TRACK_HEIGHT: u32 = 240;

pub fn safe_time(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, MAX_TIME)
    } else {
        0.0
    }
}

pub fn safe_duration(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(MIN_DURATION, MAX_TIME)
    } else {
        5.0
    }
}

pub fn safe_optional_duration(value: Option<f64>) -> Option<f64> {
    value.and_then(|v| {
        if v.is_finite() && v >= MIN_DURATION {
            Some(v.min(MAX_TIME))
        } else {
            None
        }
    })
}

pub fn safe_volume(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 2.0)
    } else {
        1.0
    }
}

pub fn safe_opacity(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        1.0
    }
}

pub fn safe_speed(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.25, 4.0)
    } else {
        1.0
    }
}

pub fn safe_clamped(value: f64, min: f64, max: f64, fallback: f64) -> f64 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}

pub fn safe_track_height(value: u32, track_type: &str) -> u32 {
    if value == 0 {
        default_track_height(track_type)
    } else {
        value.clamp(MIN_TRACK_HEIGHT, MAX_TRACK_HEIGHT)
    }
}

pub fn default_track_height(track_type: &str) -> u32 {
    match track_type {
        "video" | "image" | "overlay" => 76,
        "audio" => 58,
        _ => 46,
    }
}

pub fn safe_non_empty_name(name: &str, fallback: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(MAX_NAME_LEN).collect()
    }
}

pub fn safe_dimension(value: u32, fallback: u32, min: u32, max: u32) -> u32 {
    if value == 0 {
        fallback
    } else {
        value.clamp(min, max)
    }
}

pub fn safe_fps(value: u32) -> u32 {
    if value == 0 {
        30
    } else {
        value.clamp(1, 120)
    }
}

pub fn normalize_media_type(kind: &str) -> String {
    match kind.trim().to_ascii_lowercase().as_str() {
        "video" => "video".to_string(),
        "audio" => "audio".to_string(),
        "image" => "image".to_string(),
        "text" => "text".to_string(),
        "subtitle" => "subtitle".to_string(),
        "overlay" => "overlay".to_string(),
        "effect" => "effect".to_string(),
        _ => "video".to_string(),
    }
}

pub fn normalize_track_type(kind: &str) -> String {
    match kind.trim().to_ascii_lowercase().as_str() {
        "video" => "video".to_string(),
        "audio" => "audio".to_string(),
        "image" => "image".to_string(),
        "text" => "text".to_string(),
        "subtitle" => "subtitle".to_string(),
        "overlay" => "overlay".to_string(),
        "effect" => "effect".to_string(),
        _ => "video".to_string(),
    }
}

pub fn is_media_compatible_with_track(media_type: &str, track_type: &str) -> bool {
    match track_type {
        "video" => matches!(media_type, "video" | "image" | "overlay"),
        "image" => matches!(media_type, "image" | "video" | "overlay"),
        "overlay" => matches!(media_type, "overlay" | "video" | "image"),
        "audio" => media_type == "audio",
        "text" => matches!(media_type, "text" | "subtitle"),
        "subtitle" => matches!(media_type, "subtitle" | "text"),
        "effect" => media_type == "effect",
        _ => false,
    }
}
