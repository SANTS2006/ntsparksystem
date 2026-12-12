import { Files } from "files-sdk";
import { neon } from "files-sdk/neon";

export interface ObjectStore {
  configured(): boolean;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  signedGet(key: string, o: { contentType: string; inline: boolean; filename: string; ttlSeconds?: number }): Promise<string>;
  remove(key: string): Promise<void>;
  get(key: string): Promise<Buffer>;
}

/**
 * Neon Object Storage (files-sdk). Credentials come from the environment that `neon deploy` pulls:
 * AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, AWS_REGION. Bucket name: OBJECT_BUCKET (default "uploads").
 * Objects stay private; reads use short-lived signed URLs.
 */
class NeonStore implements ObjectStore {
  private f?: Files;
  configured() { return !!(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY && process.env.AWS_ENDPOINT_URL_S3); }
  private files() { return (this.f ??= new Files({ adapter: neon({ bucket: process.env.OBJECT_BUCKET ?? "uploads" }) })); }
  async put(key: string, body: Buffer, contentType: string) { await this.files().upload(key, body, { contentType, cacheControl: "private, max-age=0" }); }
  async signedGet(key: string, o: { contentType: string; inline: boolean; filename: string; ttlSeconds?: number }) {
    return this.files().url(key, { expiresIn: o.ttlSeconds ?? 60, responseContentType: o.contentType, responseContentDisposition: `${o.inline ? "inline" : "attachment"}; filename="${o.filename.replace(/[^\w.\-]/g, "_")}"` });
  }
  async get(key: string) { return Buffer.from(await (await this.files().download(key)).arrayBuffer()); }
  async remove(key: string) { await this.files().delete(key); }
}
export let store: ObjectStore = new NeonStore();
export const setStore = (s: ObjectStore) => { store = s; }; // tests / alternative providers
