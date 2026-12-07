use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Keyframe {
    pub id: String,
    pub time: f64,
    pub property: String,
    pub value: f64,
    #[serde(default = "default_easing")]
    pub easing: String,
}

fn default_easing() -> String {
    "linear".to_string()
}

pub fn apply_easing(t: f64, easing: &str) -> f64 {
    let u = t.clamp(0.0, 1.0);
    match easing {
        "easeIn" => u * u,
        "easeOut" => 1.0 - (1.0 - u) * (1.0 - u),
        "easeInOut" => {
            if u < 0.5 {
                2.0 * u * u
            } else {
                1.0 - (-2.0 * u + 2.0).powi(2) / 2.0
            }
        }
        "cubicBezier" => u * u * (3.0 - 2.0 * u),
        _ => u,
    }
}

pub fn evaluate_property(
    keyframes: &[Keyframe],
    property: &str,
    local_time: f64,
    default_value: f64,
) -> f64 {
    let mut matching: Vec<&Keyframe> = keyframes
        .iter()
        .filter(|kf| kf.property == property && kf.time.is_finite() && kf.value.is_finite())
        .collect();

    if matching.is_empty() {
        return default_value;
    }

    matching.sort_by(|a, b| {
        a.time
            .partial_cmp(&b.time)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    if local_time <= matching[0].time {
        return matching[0].value;
    }
    let last = matching[matching.len() - 1];
    if local_time >= last.time {
        return last.value;
    }

    for pair in matching.windows(2) {
        let k0 = pair[0];
        let k1 = pair[1];
        if local_time >= k0.time && local_time <= k1.time {
            let span = k1.time - k0.time;
            if span <= 1e-9 {
                return k1.value;
            }
            let raw_t = (local_time - k0.time) / span;
            let eased_t = apply_easing(raw_t, &k1.easing);
            return k0.value + (k1.value - k0.value) * eased_t;
        }
    }

    default_value
}
