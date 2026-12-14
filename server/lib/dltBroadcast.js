/**
 * Approved DLT Broadcast Template (1777179636743148310) Formatter:
 * "Rajasthan Police Marathon 2027 Update: Dear {#alp#}, {#alp#} {#alp#}. For assistance call 112/1090. - RAJ POLICE"
 */

export function toAlpVar(str, fallback = "Runner", maxLen = 30) {
  const cleaned = String(str || "")
    .replace(/&/g, "and")
    .replace(/[^A-Za-z0-9 .-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .trim();
  return cleaned || fallback;
}

export function splitDltBody(text) {
  const cleanBody = String(text || "")
    .replace(/&/g, "and")
    .replace(/[^A-Za-z0-9 .,-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanBody) {
    return { part1: "Important event update", part2: "please check portal" };
  }
  if (cleanBody.length <= 30) {
    return { part1: cleanBody, part2: "check portal for details" };
  }
  const capped = cleanBody.slice(0, 60).trim();
  const minSplit = Math.max(1, capped.length - 31);
  const maxSplit = Math.min(30, capped.length - 1);
  let splitIdx = -1;
  for (let i = maxSplit; i >= minSplit; i--) {
    if (capped[i] === " ") {
      splitIdx = i;
      break;
    }
  }
  if (splitIdx !== -1) {
    return {
      part1: capped.slice(0, splitIdx).trim() || "Important event update",
      part2: capped.slice(splitIdx + 1).trim() || "check portal"
    };
  }
  const part1 = capped.slice(0, 30).trim() || "Important event update";
  const part2 = capped.slice(30).trim().slice(0, 30).trim() || "check portal";
  return { part1, part2 };
}

export function buildDltBroadcastSms(fullName, bodyText) {
  const alpName = toAlpVar(fullName, "Runner", 30);
  const { part1, part2 } = splitDltBody(bodyText);
  return `Rajasthan Police Marathon 2027 Update: Dear ${alpName}, ${part1} ${part2}. For assistance call 112/1090. - RAJ POLICE`;
}
