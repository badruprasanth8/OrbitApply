// resume-scan scanner engine — pure numeric WASM exports.

function clampScore(v: i32): i32 {
  if (v < 0) return 0;
  if (v > 100) return 100;
  return v;
}

export function scoreResumeAts(
  wordCount: i32,
  skillCount: i32,
  metricCount: i32,
  actionVerbCount: i32,
  sectionCount: i32,
  summaryLen: i32
): i32 {
  let score: i32 = 20;

  // Word count: ideal 250-900 words.
  if (wordCount >= 250 && wordCount <= 900) {
    score += 20;
  } else if (wordCount >= 120 && wordCount < 250) {
    score += 12;
  } else if (wordCount > 900 && wordCount <= 1400) {
    score += 10;
  } else if (wordCount > 0) {
    score += 4;
  }

  // Skills: up to 20 points, 2 per skill.
  let skillPts = skillCount * 2;
  if (skillPts > 20) skillPts = 20;
  score += skillPts;

  // Metrics: up to 15 points, 3 per metric.
  let metricPts = metricCount * 3;
  if (metricPts > 15) metricPts = 15;
  score += metricPts;

  // Action verbs: up to 10 points, 1 per verb.
  let verbPts = actionVerbCount;
  if (verbPts > 10) verbPts = 10;
  score += verbPts;

  // Sections: up to 10 points, 2 per section.
  let sectionPts = sectionCount * 2;
  if (sectionPts > 10) sectionPts = 10;
  score += sectionPts;

  // Summary presence.
  if (summaryLen >= 120) {
    score += 5;
  } else if (summaryLen > 0) {
    score += 2;
  }

  return clampScore(score);
}

export function scoreResumeImpact(
  metricCount: i32,
  actionVerbCount: i32,
  expBullets: i32
): i32 {
  let score: i32 = 15;

  let metricPts = metricCount * 8;
  if (metricPts > 45) metricPts = 45;
  score += metricPts;

  let verbPts = actionVerbCount * 2;
  if (verbPts > 25) verbPts = 25;
  score += verbPts;

  let bulletPts = expBullets * 2;
  if (bulletPts > 15) bulletPts = 15;
  score += bulletPts;

  return clampScore(score);
}

export function scoreResumeStructure(
  sectionCount: i32,
  wordCount: i32,
  hasContactMask: i32
): i32 {
  let score: i32 = 10;

  let sectionPts = sectionCount * 10;
  if (sectionPts > 50) sectionPts = 50;
  score += sectionPts;

  if (wordCount >= 200) score += 15;
  else if (wordCount >= 80) score += 8;

  // Contact mask bits: 1 = email, 2 = phone, 4 = linkedin/portfolio.
  let contactPts: i32 = 0;
  if ((hasContactMask & 1) !== 0) contactPts += 10;
  if ((hasContactMask & 2) !== 0) contactPts += 5;
  if ((hasContactMask & 4) !== 0) contactPts += 10;
  score += contactPts;

  return clampScore(score);
}

export function scoreJobMatch(
  matchedSkills: i32,
  totalRequired: i32,
  titleOverlapPct: i32,
  remoteFit: i32,
  salaryFitPct: i32,
  expFitPct: i32
): i32 {
  // Skill overlap: 45% weight.
  let skillPct: i32 = 0;
  if (totalRequired > 0) {
    skillPct = (matchedSkills * 100) / totalRequired;
  } else {
    skillPct = 60;
  }

  // Weights: skills 45, title 20, remote 10, salary 10, experience 15 -> scaled /100.
  let weighted: i32 =
    skillPct * 45 +
    titleOverlapPct * 20 +
    remoteFit * 10 +
    salaryFitPct * 10 +
    expFitPct * 15;

  return clampScore(weighted / 100);
}

export function jaccardHashSimilarity(
  ptrA: i32,
  lenA: i32,
  ptrB: i32,
  lenB: i32
): i32 {
  if (lenA === 0 && lenB === 0) return 0;
  if (lenA === 0 || lenB === 0) return 0;

  // Count intersection of hash values in A with hashes in B (unique semantics).
  let intersection: i32 = 0;
  for (let i: i32 = 0; i < lenA; i++) {
    const ha = load<u32>(ptrA + (i << 2));
    // skip duplicates within A
    let dupA = false;
    for (let k: i32 = 0; k < i; k++) {
      if (load<u32>(ptrA + (k << 2)) === ha) {
        dupA = true;
        break;
      }
    }
    if (dupA) continue;

    for (let j: i32 = 0; j < lenB; j++) {
      if (load<u32>(ptrB + (j << 2)) === ha) {
        intersection++;
        break;
      }
    }
  }

  // Count unique elements in A.
  let uniqA: i32 = 0;
  for (let i: i32 = 0; i < lenA; i++) {
    const ha = load<u32>(ptrA + (i << 2));
    let dup = false;
    for (let k: i32 = 0; k < i; k++) {
      if (load<u32>(ptrA + (k << 2)) === ha) {
        dup = true;
        break;
      }
    }
    if (!dup) uniqA++;
  }

  // Count unique elements in B not in A.
  let extraB: i32 = 0;
  for (let j: i32 = 0; j < lenB; j++) {
    const hb = load<u32>(ptrB + (j << 2));
    let dup = false;
    for (let k: i32 = 0; k < j; k++) {
      if (load<u32>(ptrB + (k << 2)) === hb) {
        dup = true;
        break;
      }
    }
    if (dup) continue;
    // is it in A?
    let inA = false;
    for (let i: i32 = 0; i < lenA; i++) {
      if (load<u32>(ptrA + (i << 2)) === hb) {
        inA = true;
        break;
      }
    }
    if (!inA) extraB++;
  }

  const unionSize = uniqA + extraB;
  if (unionSize === 0) return 0;
  return (intersection * 100) / unionSize;
}

export function getScratchOffset(): i32 {
  return 1024;
}

export const memoryUsageNote: i32 = 0;
