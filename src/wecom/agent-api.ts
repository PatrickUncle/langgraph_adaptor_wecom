import crypto from "node:crypto";
import { logger } from "../utils/logger.ts";
import {
  AGENT_API_ENDPOINTS,
  AGENT_API_REQUEST_TIMEOUT_MS,
  TOKEN_REFRESH_BUFFER_MS,
} from "./constants.ts";
import { wecomFetch } from "./http.ts";

interface Agent {
  corpId: string;
  corpSecret: string;
  agentId: string | number;
}

interface TokenCache {
  token: string;
  expiresAt: number;
  refreshPromise: Promise<string> | null;
}

const tokenCaches: Map<string, TokenCache> = new Map();

export async function getAccessToken(agent: Agent): Promise<string> {
  const cacheKey = `${agent.corpId}:${agent.agentId}`;
  let cache = tokenCaches.get(cacheKey);

  if (!cache) {
    cache = { token: "", expiresAt: 0, refreshPromise: null };
    tokenCaches.set(cacheKey, cache);
  }

  const now = Date.now();
  if (cache.token && cache.expiresAt > now + TOKEN_REFRESH_BUFFER_MS) {
    return cache.token;
  }

  if (cache.refreshPromise) {
    return cache.refreshPromise;
  }

  cache.refreshPromise = (async () => {
    try {
      const url = `${AGENT_API_ENDPOINTS.GET_TOKEN}?corpid=${encodeURIComponent(agent.corpId)}&corpsecret=${encodeURIComponent(agent.corpSecret)}`;
      const res = await wecomFetch(url);
      const json = await res.json();

      if (!json?.access_token) {
        throw new Error(`gettoken failed: ${json?.errcode} ${json?.errmsg}`);
      }

      cache!.token = json.access_token;
      cache!.expiresAt = Date.now() + (json.expires_in ?? 7200) * 1000;
      return cache!.token;
    } finally {
      cache!.refreshPromise = null;
    }
  })();

  return cache.refreshPromise;
}

interface AgentSendTextParams {
  agent: Agent;
  toUser?: string;
  toParty?: string;
  toTag?: string;
  chatId?: string;
  text: string;
  format?: "text" | "markdown";
}

export async function agentSendText(params: AgentSendTextParams): Promise<void> {
  const { agent, toUser, toParty, toTag, chatId, text, format = "text" } = params;
  const msgtype = format === "markdown" ? "markdown" : "text";
  const token = await getAccessToken(agent);

  const useChat = Boolean(chatId);
  const url = useChat
    ? `${AGENT_API_ENDPOINTS.SEND_APPCHAT}?access_token=${encodeURIComponent(token)}`
    : `${AGENT_API_ENDPOINTS.SEND_MESSAGE}?access_token=${encodeURIComponent(token)}`;

  const body: Record<string, unknown> = useChat
    ? { chatid: chatId, msgtype, [msgtype]: { content: text } }
    : {
        touser: toUser,
        toparty: toParty,
        totag: toTag,
        msgtype,
        agentid: agent.agentId,
        [msgtype]: { content: text },
      };

  const res = await wecomFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();

  if (json?.errcode !== 0) {
    throw new Error(`agent send ${msgtype} failed: ${json?.errcode} ${json?.errmsg}`);
  }

  if (json?.invaliduser || json?.invalidparty || json?.invalidtag) {
    const details = [
      json.invaliduser ? `invaliduser=${json.invaliduser}` : "",
      json.invalidparty ? `invalidparty=${json.invalidparty}` : "",
      json.invalidtag ? `invalidtag=${json.invalidtag}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    throw new Error(`agent send ${msgtype} partial failure: ${details}`);
  }
}

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  bmp: "image/bmp",
  amr: "voice/amr",
  mp4: "video/mp4",
};

interface AgentUploadMediaParams {
  agent: Agent;
  type: "image" | "voice" | "video" | "file";
  buffer: Buffer;
  filename: string;
}

export async function agentUploadMedia(params: AgentUploadMediaParams): Promise<string> {
  const { agent, type, buffer, filename } = params;
  const token = await getAccessToken(agent);
  const url = `${AGENT_API_ENDPOINTS.UPLOAD_MEDIA}?access_token=${encodeURIComponent(token)}&type=${encodeURIComponent(type)}`;

  const boundary = `----WebKitFormBoundary${crypto.randomBytes(16).toString("hex")}`;
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  const fileContentType = CONTENT_TYPE_BY_EXT[ext] || "application/octet-stream";

  const header = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="media"; filename="${filename}"; filelength=${buffer.length}\r\n` +
      `Content-Type: ${fileContentType}\r\n\r\n`,
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([header, buffer, footer]);

  const res = await wecomFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
      "Content-Length": String(body.length),
    },
    body,
  });
  const json = await res.json();

  if (!json?.media_id) {
    throw new Error(`agent upload media failed: ${json?.errcode} ${json?.errmsg}`);
  }
  return json.media_id;
}

interface AgentSendMediaParams {
  agent: Agent;
  toUser?: string;
  toParty?: string;
  toTag?: string;
  chatId?: string;
  mediaId: string;
  mediaType: "image" | "voice" | "video" | "file";
}

export async function agentSendMedia(params: AgentSendMediaParams): Promise<void> {
  const { agent, toUser, toParty, toTag, chatId, mediaId, mediaType } = params;
  const token = await getAccessToken(agent);

  const useChat = Boolean(chatId);
  const url = useChat
    ? `${AGENT_API_ENDPOINTS.SEND_APPCHAT}?access_token=${encodeURIComponent(token)}`
    : `${AGENT_API_ENDPOINTS.SEND_MESSAGE}?access_token=${encodeURIComponent(token)}`;

  const mediaPayload = { media_id: mediaId };
  const body: Record<string, unknown> = useChat
    ? { chatid: chatId, msgtype: mediaType, [mediaType]: mediaPayload }
    : {
        touser: toUser,
        toparty: toParty,
        totag: toTag,
        msgtype: mediaType,
        agentid: agent.agentId,
        [mediaType]: mediaPayload,
      };

  const res = await wecomFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();

  if (json?.errcode !== 0) {
    throw new Error(`agent send ${mediaType} failed: ${json?.errcode} ${json?.errmsg}`);
  }
}

interface AgentDownloadMediaParams {
  agent: Agent;
  mediaId: string;
}

interface DownloadMediaResult {
  buffer: Buffer;
  contentType: string;
}

export async function agentDownloadMedia(params: AgentDownloadMediaParams): Promise<DownloadMediaResult> {
  const { agent, mediaId } = params;
  const token = await getAccessToken(agent);
  const url = `${AGENT_API_ENDPOINTS.DOWNLOAD_MEDIA}?access_token=${encodeURIComponent(token)}&media_id=${encodeURIComponent(mediaId)}`;

  const res = await wecomFetch(url);

  if (!res.ok) {
    throw new Error(`agent download media failed: ${res.status}`);
  }

  const contentType = res.headers.get("content-type") || "application/octet-stream";

  if (contentType.includes("application/json")) {
    const json = await res.json();
    throw new Error(`agent download media failed: ${json?.errcode} ${json?.errmsg}`);
  }

  const arrayBuf = await res.arrayBuffer();
  return { buffer: Buffer.from(arrayBuf), contentType };
}

export function _resetTokenCacheForTest(): void {
  tokenCaches.clear();
}

export { AGENT_API_REQUEST_TIMEOUT_MS };
