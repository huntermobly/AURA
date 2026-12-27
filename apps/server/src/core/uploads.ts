import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import express, { type Request, type RequestHandler } from "express";
import { UPLOAD_RULES, uploadProblem, type UploadFolder } from "@hackos/shared/local";
import { config } from "./config.js";
import { badRequest, HttpError } from "./http.js";

// Uploaded files (photos, decks, demo videos, proofs, maps) are kept on this
// computer, in apps/server/data/uploads/<event>/<folder>/<random name>.

const UPLOADS_DIR = join(config.dataDir, "uploads");

const startsWith = (...bytes: number[]) => (head: Buffer) => head.subarray(0, bytes.length).equals(Buffer.from(bytes));
const jpeg = startsWith(0xff, 0xd8, 0xff);

/** The first bytes each file type must have, so a renamed file is refused. */
const LOOKS_LIKE: Record<string, (head: Buffer) => boolean> = {
  jpg: jpeg,
  jpeg,
  png: startsWith(0x89, 0x50, 0x4e, 0x47),
  webp: (h) => h.toString("latin1", 0, 4) === "RIFF" && h.toString("latin1", 8, 12) === "WEBP",
  pdf: startsWith(0x25, 0x50, 0x44, 0x46), // %PDF
  ppt: startsWith(0xd0, 0xcf, 0x11, 0xe0), // Office 97-2003
  pptx: startsWith(0x50, 0x4b, 0x03, 0x04), // a zip archive
  mp4: (h) => h.toString("latin1", 4, 8) === "ftyp",
  webm: startsWith(0x1a, 0x45, 0xdf, 0xa3),
};
const HEAD_BYTES = 12;

/** Saves the request body as a file. The original name arrives as `?name=`. Returns the file's address. */
export async function saveUpload(req: Request, eventId: string, folder: UploadFolder): Promise<{ url: string }> {
  if (!/^[\w-]+$/.test(eventId)) throw badRequest("Unknown event");
  const name = typeof req.query.name === "string" ? req.query.name : "";
  const { maxBytes } = UPLOAD_RULES[folder];
  const refuse = (message: string, status = 400) => {
    req.resume(); // read the rest, so the browser gets this answer instead of a dropped connection
    return new HttpError(status, status === 413 ? "FILE_TOO_LARGE" : "BAD_FILE", message);
  };
  const problem = uploadProblem(folder, name, 0);
  if (problem) throw refuse(problem);
  const tooLarge = uploadProblem(folder, name, Number(req.headers["content-length"] ?? 0));
  if (tooLarge) throw refuse(tooLarge, 413);

  const ext = name.split(".").pop()!.toLowerCase();
  const dir = join(UPLOADS_DIR, eventId, folder);
  const file = `${randomUUID()}.${ext}`;
  await mkdir(dir, { recursive: true });
  let head = Buffer.alloc(0);
  try {
    await pipeline(
      req,
      async function* (chunks: AsyncIterable<Buffer>) {
        let bytes = 0;
        for await (const chunk of chunks) {
          bytes += chunk.length;
          if (bytes > maxBytes) throw new HttpError(413, "FILE_TOO_LARGE", uploadProblem(folder, name, bytes)!);
          if (head.length < HEAD_BYTES) head = Buffer.concat([head, chunk.subarray(0, HEAD_BYTES)]);
          yield chunk;
        }
      },
      createWriteStream(join(dir, file), { flags: "wx" }),
    );
    if (!LOOKS_LIKE[ext]!(head)) throw new HttpError(400, "BAD_FILE", `This doesn't look like a ${ext} file`);
  } catch (err) {
    await rm(join(dir, file), { force: true });
    throw err;
  }
  return { url: `${config.publicUrl}/uploads/${eventId}/${folder}/${file}` };
}

/** Stores a ready-made file. Only the seed script uses this, for its demo pictures and decks. */
export async function storeFile(eventId: string, folder: UploadFolder, name: string, data: string | Buffer): Promise<string> {
  const dir = join(UPLOADS_DIR, eventId, folder);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), data);
  return `${config.publicUrl}/uploads/${eventId}/${folder}/${name}`;
}

/** Deletes every uploaded file. Goes with wiping the local database. */
export const clearUploads = () => rm(UPLOADS_DIR, { recursive: true, force: true });

/**
 * Serves the files. The names can't be guessed, and the two apps may show them
 * inside a page (PDF viewer, video player, scanner photos).
 */
export const serveUploads: RequestHandler[] = [
  (_req, res, next) => {
    res.removeHeader("X-Frame-Options");
    res.setHeader("Content-Security-Policy", `frame-ancestors 'self' ${config.corsOrigins.join(" ")}`);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    next();
  },
  express.static(UPLOADS_DIR, { index: false, immutable: true, maxAge: "7d" }),
];
