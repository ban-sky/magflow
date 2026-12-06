import { z } from 'zod';

export const APP_NAME = 'MagFlow';
export const API_PREFIX = '/api/v1';

export const healthSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  uptimeSec: z.number().nonnegative(),
  db: z.literal('ok'),
});

export type Health = z.infer<typeof healthSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

export function apiError(code: string, message: string): ApiError {
  return { error: { code, message } };
}

export const roleSchema = z.enum(['admin', 'member']);
export type Role = z.infer<typeof roleSchema>;

export const usernameSchema = z
  .string()
  .trim()
  .min(3, '用户名至少 3 个字符')
  .max(32, '用户名最多 32 个字符')
  .regex(/^[A-Za-z0-9_.-]+$/, '用户名只能包含字母、数字、下划线、点和短横线');

export const passwordSchema = z.string().min(8, '密码至少 8 个字符').max(200, '密码过长');

export const registerSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(64).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(200),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({
  refreshToken: z.string().min(20).max(500),
});

export type RefreshInput = z.infer<typeof refreshSchema>;

export const userPublicSchema = z.object({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  role: roleSchema,
  disabled: z.boolean(),
  createdAt: z.string(),
});

export type UserPublic = z.infer<typeof userPublicSchema>;

export const authUserSchema = userPublicSchema.pick({
  id: true,
  username: true,
  displayName: true,
  role: true,
});

export type AuthUser = z.infer<typeof authUserSchema>;

export const tokenPairSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int().positive(),
  user: userPublicSchema,
});

export type TokenPair = z.infer<typeof tokenPairSchema>;

export const createUserSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(64).optional(),
  role: roleSchema.default('member'),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    displayName: z.string().trim().min(1).max(64).optional(),
    role: roleSchema.optional(),
    disabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '至少提供一个要修改的字段' });

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const resetPasswordSchema = z.object({ password: passwordSchema });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const siteKindSchema = z.enum(['torznab', 'rss', 'html']);
export type SiteKind = z.infer<typeof siteKindSchema>;

export const siteSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: siteKindSchema,
  url: z.string(),
  apiKey: z.string().nullable(),
  options: z.record(z.string(), z.unknown()),
  enabled: z.boolean(),
  minIntervalSec: z.number().int().positive(),
  lastFetchAt: z.string().nullable(),
  createdAt: z.string(),
});

export type SitePublic = z.infer<typeof siteSchema>;

export const createSiteSchema = z.object({
  name: z.string().trim().min(1, '站点名称不能为空').max(64),
  kind: siteKindSchema,
  url: z.url('站点地址必须是合法 URL'),
  apiKey: z.string().trim().min(1).max(200).optional(),
  options: z.record(z.string(), z.unknown()).default({}),
  enabled: z.boolean().default(true),
  minIntervalSec: z.number().int().min(1).max(3600).default(10),
});

export type CreateSiteInput = z.infer<typeof createSiteSchema>;

export const updateSiteSchema = createSiteSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: '至少提供一个要修改的字段' });

export type UpdateSiteInput = z.infer<typeof updateSiteSchema>;

export const searchHitSchema = z.object({
  siteId: z.string(),
  siteName: z.string(),
  title: z.string(),
  magnet: z.string(),
  infoHash: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  seeders: z.number().nullable(),
  publishedAt: z.string().nullable(),
});

export type SearchHit = z.infer<typeof searchHitSchema>;

export const searchFailureSchema = z.object({
  siteId: z.string(),
  siteName: z.string(),
  message: z.string(),
});

export type SearchFailure = z.infer<typeof searchFailureSchema>;

export const searchResponseSchema = z.object({
  query: z.string(),
  results: z.array(searchHitSchema),
  failures: z.array(searchFailureSchema),
});

export type SearchResponse = z.infer<typeof searchResponseSchema>;

export const postActionSchema = z.enum(['keep', 'delete_torrent', 'delete_torrent_and_files']);

export type PostAction = z.infer<typeof postActionSchema>;

export const taskStatusSchema = z.enum(['active', 'paused', 'completed']);

export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const downloadStatusSchema = z.enum([
  'queued',
  'downloading',
  'uploaded',
  'failed',
  'skipped',
]);

export type DownloadStatus = z.infer<typeof downloadStatusSchema>;

export const taskSchema = z.object({
  id: z.string(),
  name: z.string(),
  query: z.string(),
  siteIds: z.array(z.string()),
  intervalSec: z.number().int(),
  refreshLimit: z.number().int(),
  refreshCount: z.number().int(),
  lastRefreshAt: z.string().nullable(),
  nextRefreshAt: z.string().nullable(),
  status: taskStatusSchema,
  autoDownload: z.boolean(),
  downloadLimit: z.number().int(),
  minSeeders: z.number().int().nullable(),
  includeKeywords: z.array(z.string()),
  excludeKeywords: z.array(z.string()),
  maxSizeGb: z.number().nullable(),
  storageId: z.string().nullable(),
  postAction: postActionSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type Task = z.infer<typeof taskSchema>;

export const createTaskSchema = z.object({
  name: z.string().trim().min(1).max(80),
  query: z.string().trim().min(1).max(100),
  siteIds: z.array(z.string()).max(20).default([]),
  intervalSec: z.number().int().min(30).max(86_400).default(3600),
  refreshLimit: z.number().int().min(0).max(10_000).default(0),
  autoDownload: z.boolean().default(true),
  downloadLimit: z.number().int().min(1).max(50).default(5),
  minSeeders: z.number().int().min(0).max(1_000_000).nullable().default(null),
  includeKeywords: z.array(z.string().trim().min(1)).max(50).default([]),
  excludeKeywords: z.array(z.string().trim().min(1)).max(50).default([]),
  maxSizeGb: z.number().min(0).max(100_000).nullable().default(null),
  storageId: z.string().nullable().default(null),
  postAction: postActionSchema.default('keep'),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    query: z.string().trim().min(1).max(100).optional(),
    siteIds: z.array(z.string()).max(20).optional(),
    intervalSec: z.number().int().min(30).max(86_400).optional(),
    refreshLimit: z.number().int().min(0).max(10_000).optional(),
    autoDownload: z.boolean().optional(),
    downloadLimit: z.number().int().min(1).max(50).optional(),
    minSeeders: z.number().int().min(0).max(1_000_000).nullable().optional(),
    includeKeywords: z.array(z.string().trim().min(1)).max(50).optional(),
    excludeKeywords: z.array(z.string().trim().min(1)).max(50).optional(),
    maxSizeGb: z.number().min(0).max(100_000).nullable().optional(),
    storageId: z.string().nullable().optional(),
    postAction: postActionSchema.optional(),
    status: taskStatusSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '至少提供一个字段' });

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const downloadSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  title: z.string(),
  magnet: z.string(),
  siteId: z.string().nullable(),
  status: downloadStatusSchema,
  progress: z.number(),
  remotePath: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
});

export type Download = z.infer<typeof downloadSchema>;

export const storageKindSchema = z.enum(['local', 'webdav']);

export type StorageKind = z.infer<typeof storageKindSchema>;

export const storageSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: storageKindSchema,
  enabled: z.boolean(),
  detail: z.string(),
  createdAt: z.string(),
});

export type Storage = z.infer<typeof storageSchema>;

const storageConfigValue = z.union([z.string(), z.number(), z.boolean()]);

export const createStorageSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: storageKindSchema,
  enabled: z.boolean().default(true),
  config: z.record(z.string(), storageConfigValue).default({}),
});

export type CreateStorageInput = z.infer<typeof createStorageSchema>;

export const updateStorageSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    enabled: z.boolean().optional(),
    config: z.record(z.string(), storageConfigValue).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '至少提供一个字段' });

export type UpdateStorageInput = z.infer<typeof updateStorageSchema>;

export const notificationKindSchema = z.enum(['ntfy', 'bark', 'telegram', 'webhook']);

export type NotificationKind = z.infer<typeof notificationKindSchema>;

export const notificationEventTypeSchema = z.enum([
  'task.refreshed',
  'task.completed',
  'download.uploaded',
  'download.failed',
]);

export type NotificationEventType = z.infer<typeof notificationEventTypeSchema>;

export const appEventSchema = z.object({
  type: notificationEventTypeSchema,
  title: z.string(),
  body: z.string(),
  data: z.record(z.string(), z.unknown()).optional(),
  at: z.string(),
});

export type AppEvent = z.infer<typeof appEventSchema>;

export const notificationChannelSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: notificationKindSchema,
  enabled: z.boolean(),
  events: z.array(z.string()),
  detail: z.string(),
  createdAt: z.string(),
});

export type NotificationChannel = z.infer<typeof notificationChannelSchema>;

const channelConfigValue = z.union([z.string(), z.number(), z.boolean()]);

export const createNotificationChannelSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: notificationKindSchema,
  enabled: z.boolean().default(true),
  events: z.array(notificationEventTypeSchema).default([]),
  config: z.record(z.string(), channelConfigValue).default({}),
});

export type CreateNotificationChannelInput = z.infer<typeof createNotificationChannelSchema>;

export const updateNotificationChannelSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    enabled: z.boolean().optional(),
    events: z.array(notificationEventTypeSchema).optional(),
    config: z.record(z.string(), channelConfigValue).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '至少提供一个字段' });

export type UpdateNotificationChannelInput = z.infer<typeof updateNotificationChannelSchema>;
