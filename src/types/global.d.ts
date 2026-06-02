declare module "@wecom/aibot-node-sdk" {
  interface WSClientOptions {
    botId: string;
    secret: string;
    wsUrl?: string;
    heartbeatInterval?: number;
    reconnectInterval?: number;
    maxReconnectAttempts?: number;
  }

  interface WSClient {
    isConnected: boolean;
    on(event: string, handler: (...args: any[]) => void): this;
    once(event: string, handler: (...args: any[]) => void): this;
    off(event: string, handler: (...args: any[]) => void): this;
    connect(): void;
    disconnect(): Promise<void>;
    sendMessage(chatId: string, body: any): Promise<any>;
    replyStream(frame: any, streamId: string, text: string, finish: boolean): Promise<any>;
    downloadFile(msgid: string, fileid: string): Promise<{ buffer: Buffer; filename: string }>;
  }

  export function generateReqId(prefix?: string): string;
  export class WSClient {
    constructor(options: WSClientOptions);
    isConnected: boolean;
    on(event: string, handler: (...args: any[]) => void): this;
    once(event: string, handler: (...args: any[]) => void): this;
    off(event: string, handler: (...args: any[]) => void): this;
    connect(): void;
    disconnect(): Promise<void>;
    sendMessage(chatId: string, body: any): Promise<any>;
    replyStream(frame: any, streamId: string, text: string, finish: boolean): Promise<any>;
    downloadFile(msgid: string, fileid: string): Promise<{ buffer: Buffer; filename: string }>;
  }
}

declare module "undici" {
  export class ProxyAgent {
    constructor(url: string);
  }
  export const fetch: typeof globalThis.fetch;
}
