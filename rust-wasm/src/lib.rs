// resume-scan scanner engine — pure Rust wasm-bindgen mirror of the
// AssemblyScript scoring functions in wasm/assembly/index.ts.
// Build: npm run build:wasm:rust (requires wasm-pack / rustc toolchain).

use wasm_bindgen::prelude::*;

fn clamp_score(v: i32) -> i32 {
    v.clamp(0, 100)
}

#[wasm_bindgen]
pub fn score_resume_ats(
    word_count: i32,
    skill_count: i32,
    metric_count: i32,
    action_verb_count: i32,
    section_count: i32,
    summary_len: i32,
) -> i32 {
    let mut score: i32 = 20;

    if (250..=900).contains(&word_count) {
        score += 20;
    } else if (120..250).contains(&word_count) {
        score += 12;
    } else if (901..=1400).contains(&word_count) {
        score += 10;
    } else if word_count > 0 {
        score += 4;
    }

    score += (skill_count * 2).min(20);
    score += (metric_count * 3).min(15);
    score += action_verb_count.min(10);
    score += (section_count * 2).min(10);

    if summary_len >= 120 {
        score += 5;
    } else if summary_len > 0 {
        score += 2;
    }

    clamp_score(score)
}

#[wasm_bindgen]
pub fn score_resume_impact(metric_count: i32, action_verb_count: i32, exp_bullets: i32) -> i32 {
    let mut score: i32 = 15;
    score += (metric_count * 8).min(45);
    score += (action_verb_count * 2).min(25);
    score += (exp_bullets * 2).min(15);
    clamp_score(score)
}

#[wasm_bindgen]
pub fn score_resume_structure(section_count: i32, word_count: i32, has_contact_mask: i32) -> i32 {
    let mut score: i32 = 10;
    score += (section_count * 10).min(50);
    if word_count >= 200 {
        score += 15;
    } else if word_count >= 80 {
        score += 8;
    }
    if has_contact_mask & 1 != 0 {
        score += 10;
    }
    if has_contact_mask & 2 != 0 {
        score += 5;
    }
    if has_contact_mask & 4 != 0 {
        score += 10;
    }
    clamp_score(score)
}

#[wasm_bindgen]
pub fn score_job_match(
    matched_skills: i32,
    total_required: i32,
    title_overlap_pct: i32,
    remote_fit: i32,
    salary_fit_pct: i32,
    exp_fit_pct: i32,
) -> i32 {
    let skill_pct = if total_required > 0 {
        (matched_skills * 100) / total_required
    } else {
        60
    };
    let weighted = skill_pct * 45
        + title_overlap_pct * 20
        + remote_fit * 10
        + salary_fit_pct * 10
        + exp_fit_pct * 15;
    clamp_score(weighted / 100)
}

fn uniq_count(slice: &[u32]) -> usize {
    let mut seen: Vec<u32> = Vec::with_capacity(slice.len());
    for &v in slice {
        if !seen.contains(&v) {
            seen.push(v);
        }
    }
    seen.len()
}

/// Exact Jaccard overlap percentage between two u32 hash sets.
#[wasm_bindgen]
pub fn jaccard_hash_similarity(hashes_a: &[u32], hashes_b: &[u32]) -> i32 {
    if hashes_a.is_empty() || hashes_b.is_empty() {
        return 0;
    }
    let mut intersection = 0usize;
    let mut seen_a: Vec<u32> = Vec::with_capacity(hashes_a.len());
    for &ha in hashes_a {
        if seen_a.contains(&ha) {
            continue;
        }
        seen_a.push(ha);
        if hashes_b.contains(&ha) {
            intersection += 1;
        }
    }
    let union = uniq_count(hashes_a) + uniq_count(hashes_b) - intersection;
    if union == 0 {
        return 0;
    }
    ((intersection * 100) / union) as i32
}

#[wasm_bindgen]
pub fn get_scratch_offset() -> i32 {
    1024
}
