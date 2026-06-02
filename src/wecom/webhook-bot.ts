import crypto from "node:crypto";
import { logger } from "../utils/logger.ts";
import { AGENT_API_REQUEST_TIMEOUT_MS, getWebhookBotUploadUrl } from "./constants.ts";
import { wecomFetch } from "./http.ts";

interface WebhookSendTextParams {
  url: string;
  content: string;
  mentionedList?: string[];
  mentionedMobileList?: string[];
}

export async function webhookSendText({ url, content, mentionedList, mentionedMobileList }: WebhookSendTextParams): Promise<void> {
  const body = {
    msgtype: "text",
    text: {
      content,
      ...(mentionedList && { mentioned_list: mentionedList }),
      ...(mentionedMobileList && { mentioned_mobile_list: mentionedMobileList }),
    },
  };
  await postWebhook(url, body);
}

interface WebhookSendMarkdownParams {
  url: string;
  content: string;
}

export async function webhookSendMarkdown({ url, content }: WebhookSendMarkdownParams): Promise<void> {
  const body = {
    msgtype: "markdown",
    markdown: { content },
  };
  await postWebhook(url, body);
}

interface WebhookSendImageParams {
  url: string;
  base64: string;
  md5: string;
}

export async function webhookSendImage({ url, base64, md5 }: WebhookSendImageParams): Promise<void> {
  const body = {
    msgtype: "image",
    image: { base64, md5 },
  };
  await postWebhook(url, body);
}

interface WebhookUploadFileParams {
  url: string;
  buffer: Buffer;
  filename: string;
}

export async function webhookUploadFile({ url, buffer, filename }: WebhookUploadFileParams): Promise<string> {
  const key = extractKey(url);
  const uploadUrl = `${getWebhookBotUploadUrl()}?key=${encodeURIComponent(key)}&type=file`;

  const boundary = `----WebKitFormBoundary${crypto.randomBytes(16).toString("hex")}`;
  const header = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="media"; filename="${filename}"; filelength=${buffer.length}\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`,
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  const multipartBody = Buffer.concat([header, buffer, footer]);

  const res = await wecomFetch(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
      "Content-Length": String(multipartBody.length),
    },
    body: multipartBody,
  });
  const json = await res.json();

  if (!json?.media_id) {
    throw new Error(`webhook upload file failed: ${json?.errcode} ${json?.errmsg}`);
  }
  return json.media_id;
}

interface WebhookSendFileParams {
  url: string;
  mediaId: string;
}

export async function webhookSendFile({ url, mediaId }: WebhookSendFileParams): Promise<void> {
  const body = {
    msgtype: "file",
    file: { media_id: mediaId },
  };
  await postWebhook(url, body);
}

function extractKey(url: string): string {
  try {
    const parsed = new URL(url);
    const key = parsed.searchParams.get("key");
    if (!key) throw new Error("missing key in webhook URL");
    return key;
  } catch (err: any) {
    throw new Error(`invalid webhook URL: ${err.message}`);
  }
}

async function postWebhook(url: string, body: Record<string, unknown>): Promise<any> {
  logger.debug("Webhook bot POST", { url: url.substring(0, 60), msgtype: body.msgtype });

  const res = await wecomFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();

  if (json?.errcode !== 0) {
    throw new Error(`webhook bot send failed: ${json?.errcode} ${json?.errmsg}`);
  }
  return json;
}

export { AGENT_API_REQUEST_TIMEOUT_MS };
