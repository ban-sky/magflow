import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_PATH: z.string().default('./data/magflow.db'),
  APP_VERSION: z.string().default('0.1.0-dev'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  WEB_DIST: z.string().optional(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET 至少需要 32 个字符').optional(),
  QBIT_URL: z.string().url().optional(),
  QBIT_USERNAME: z.string().optional(),
  QBIT_PASSWORD: z.string().optional(),
  QBIT_SAVE_PATH: z.string().optional(),
});

export type Config = z.infer<typeof envSchema> & { isProd: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return { ...parsed.data, isProd: parsed.data.NODE_ENV === 'production' };
}
