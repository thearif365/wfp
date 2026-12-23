import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Same depth from src/config and dist/config: four levels up is the repository root.
const root = path.resolve(__dirname, '../../../..');
// A server install names its settings file (WFP_ENV_FILE); a developer's copy reads .env / .env.test at the root.
dotenv.config({ path: process.env.WFP_ENV_FILE || path.join(root, process.env.NODE_ENV === 'test' ? '.env.test' : '.env') });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4320),
  /** Restricted application role (cannot bypass row-level security). */
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_TTL: z.string().default('12h'),
  CORS_ORIGINS: z.string().default('http://localhost:5283'),
  LOG_LEVEL: z.string().default('info'),
  /** Table-owner role: used only by full-database backups (pg_dump). Optional. */
  DATABASE_URL_ADMIN: z.string().url().optional(),
  /** Where backup files are kept. Default: the backups folder at the repository root. */
  BACKUP_DIR: z.string().optional(),
  /** A second folder for a copy of every daily backup (another disk, USB, network or cloud-synced folder). Optional. */
  BACKUP_COPY_DIR: z.string().optional(),
  /** Where employee photos and documents are kept. Default: the files folder at the repository root. */
  FILES_DIR: z.string().optional(),
  /** Full path of pg_dump.exe when it is not found by itself. */
  PG_DUMP_PATH: z.string().optional(),
  /** Folder of the built web app (apps/web/dist). When set, the API also serves the web app (desktop and production installs). */
  WEB_DIR: z.string().optional(),
  /** Network address to listen on. Default: every address, so other computers on the network can connect. */
  HOST: z.string().optional(),
  /** Which proxies may name the real client address (X-Forwarded-For). Default: only one on this computer (Caddy, Cloudflare Tunnel). */
  TRUST_PROXY: z.string().default('loopback'),
  /** The API description at /api/docs. Default: shown while developing, hidden on installed copies (production). */
  API_DOCS: z.enum(['true', 'false']).optional(),
});

export const env = schema.parse(process.env);
export const repoRoot = root;
export const corsOrigins = env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
