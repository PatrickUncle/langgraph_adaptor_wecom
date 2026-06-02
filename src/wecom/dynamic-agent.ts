export function generateAgentId(chatType: "dm" | "group", peerId: string, accountId?: string): string {
  const sanitizedId = String(peerId)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
  const ns = accountId && accountId !== "default" ? `${accountId}-` : "";
  if (chatType === "group") {
    return `wecom-${ns}group-${sanitizedId}`;
  }
  return `wecom-${ns}dm-${sanitizedId}`;
}

interface DynamicAgentConfigResult {
  enabled: boolean;
  dmCreateAgent: boolean;
  groupEnabled: boolean;
  groupRequireMention: boolean;
  groupMentionPatterns: string[];
  adminBypass: boolean;
}

export function getDynamicAgentConfig(config: Record<string, any>): DynamicAgentConfigResult {
  const wecom = config?.channels?.wecom ?? config ?? {};
  return {
    enabled: wecom.dynamicAgents?.enabled !== false,
    dmCreateAgent: wecom.dm?.createAgentOnFirstMessage !== false,
    groupEnabled: wecom.groupChat?.enabled !== false,
    groupRequireMention: wecom.groupChat?.requireMention !== false,
    groupMentionPatterns: wecom.groupChat?.mentionPatterns || ["@"],
    adminBypass: wecom.dynamicAgents?.adminBypass === true,
  };
}

interface ShouldTriggerArgs {
  message: { text?: string; mentionedList?: string[] };
  botMention?: string;
  config: Record<string, any>;
}

export function shouldTriggerGroupResponse({ message, botMention, config }: ShouldTriggerArgs): boolean {
  const cfg = getDynamicAgentConfig(config);
  if (!cfg.groupEnabled) return false;
  if (!cfg.groupRequireMention) return true;
  const text = String(message?.text ?? "");

  if (Array.isArray(message?.mentionedList) && botMention && message.mentionedList.includes(botMention)) {
    return true;
  }
  for (const pattern of cfg.groupMentionPatterns || []) {
    if (pattern && text.includes(pattern)) return true;
  }
  return false;
}

export function shouldUseDynamicAgent(config: Record<string, any>): boolean {
  return getDynamicAgentConfig(config).enabled;
}

export function extractGroupMessageContent(text: string): string {
  if (typeof text !== "string") return "";
  return text.replace(/^\s*(?:@\S+\s*){1,}/, "").trim();
}
