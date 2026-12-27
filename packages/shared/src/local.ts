// AURA runs entirely on one computer. These are the only addresses the server,
// the two apps and the scripts talk to. Nothing here is a secret, and there is
// no .env file: to change a port, change it here (and in the app's
// vite.config.ts).

export const LOCAL = {
  apiPort: 3000,
  apiUrl: "http://localhost:3000",
  adminUrl: "http://localhost:5173",
  participantUrl: "http://localhost:5174",
  /** The event the student app opens. `npm run seed` creates it. */
  eventCode: "HACK26",
} as const;

/** The made-up accounts that `npm run seed` creates. Both sign-in pages show them, with the password it made for them. */
export const DEMO_LOGINS = {
  student: "participant@aura.test",
  staff: [
    { role: "Super admin", email: "superadmin@aura.test" },
    { role: "Organizer", email: "organizer1@aura.test" },
    { role: "Volunteer", email: "volunteer1@aura.test" },
    { role: "Mentor", email: "mentor1@aura.test" },
    { role: "Judge", email: "judge1@aura.test" },
  ],
} as const;

export const PASSWORD_MIN = 8;

const MB = 1024 * 1024;

/** What each kind of upload accepts. Files are stored by the local server (apps/server/data/uploads). */
export const UPLOAD_RULES = {
  "reward-proofs": { maxBytes: 10 * MB, formats: ["jpg", "jpeg", "png", "pdf"] },
  "complaint-evidence": { maxBytes: 10 * MB, formats: ["jpg", "jpeg", "png", "pdf"] },
  photos: { maxBytes: 2 * MB, formats: ["jpg", "jpeg", "png", "webp"] },
  submissions: { maxBytes: 10 * MB, formats: ["pdf", "ppt", "pptx"] },
  videos: { maxBytes: 200 * MB, formats: ["mp4", "webm"] },
  venue: { maxBytes: 5 * MB, formats: ["jpg", "jpeg", "png", "webp", "pdf"] },
} as const;
export type UploadFolder = keyof typeof UPLOAD_RULES;

/** Why a file can't be uploaded, or null when it can. Checked in the browser first, then by the server. */
export function uploadProblem(folder: UploadFolder, name: string, bytes: number): string | null {
  const { maxBytes, formats } = UPLOAD_RULES[folder];
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!(formats as readonly string[]).includes(ext)) return `Use one of these file types: ${formats.join(", ")}`;
  if (bytes > maxBytes) return `The file is larger than ${maxBytes / MB} MB`;
  return null;
}

/** True for a file stored by our own local server. */
export const isLocalUploadUrl = (url: string) =>
  url.startsWith(`${LOCAL.apiUrl}/uploads/`) && /^\/uploads\/[\w-]+\/[\w-]+\/[\w-]+\.[a-z0-9]+$/.test(url.slice(LOCAL.apiUrl.length));
