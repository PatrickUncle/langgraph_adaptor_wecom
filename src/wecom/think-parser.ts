const QUICK_TAG_RE = /<\s*\/?\s*(?:think(?:ing)?|thought)\b/i;
const THINK_TAG_RE = /<\s*(\/?)\s*(?:think(?:ing)?|thought)\b[^<>]*>/gi;

function findCodeRegions(text: string): Array<[number, number]> {
  const regions: Array<[number, number]> = [];
  const blockRe = /```[\s\S]*?```/g;
  for (const m of text.matchAll(blockRe)) {
    regions.push([m.index, m.index + m[0].length]);
  }
  const inlineRe = /`[^`\n]+`/g;
  for (const m of text.matchAll(inlineRe)) {
    if (!isInsideRegion(m.index, regions)) {
      regions.push([m.index, m.index + m[0].length]);
    }
  }
  regions.sort((a, b) => a[0] - b[0]);
  return regions;
}

function isInsideRegion(pos: number, regions: Array<[number, number]>): boolean {
  for (const [start, end] of regions) {
    if (pos >= start && pos < end) return true;
  }
  return false;
}

export function normalizeThinkingTags(text: string): string {
  if (typeof text !== "string" || !text) return text || "";
  const regions = findCodeRegions(text);
  let result = "";
  let cursor = 0;

  for (const [start, end] of regions) {
    if (cursor < start) {
      result += normalizeSegment(text.slice(cursor, start));
    }
    result += text.slice(start, end);
    cursor = end;
  }
  if (cursor < text.length) {
    result += normalizeSegment(text.slice(cursor));
  }
  return result;
}

function normalizeSegment(segment: string): string {
  return segment.replace(THINK_TAG_RE, (match: string, slash: string) => {
    if (slash === "/") return "</think>";
    return "<think>";
  });
}

export function splitThinkingContent(text: string): { reasoning: string; visible: string } {
  const normalized = normalizeThinkingTags(text);
  const match = normalized.match(/<think>([\s\S]*?)<\/think>/i);
  if (!match) {
    return { reasoning: "", visible: normalized.trim() };
  }
  const reasoning = match[1].trim();
  const visible = normalized.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return { reasoning, visible };
}

export function hasThinkingTag(text: string): boolean {
  if (typeof text !== "string") return false;
  return QUICK_TAG_RE.test(text);
}
