/**
 * Audit trail for privileged console actions. Every mutating admin/settings
 * endpoint calls `audit()`; writes are best-effort (logged, never thrown) so a
 * failing audit insert can never block the action itself.
 */
import { db } from './db';
import { auditLog } from './db/schema';
import { logger } from './logger';
import { resolveClientIp } from './middleware/client-ip';

export const AUDIT_ACTIONS = {
  USER_ROLE_SET: 'user.role.set',
  USER_BAN: 'user.ban',
  USER_UNBAN: 'user.unban',
  USER_DELETE: 'user.delete',
  USER_IMPERSONATE: 'user.impersonate',
  SESSION_REVOKE: 'session.revoke',
  SETTINGS_AUTH_UPDATE: 'settings.auth.update',
  SETTINGS_RATE_LIMIT_UPDATE: 'settings.rate_limit.update',
  SETTINGS_RATE_LIMIT_RESET: 'settings.rate_limit.reset',
  LOGS_PURGE: 'logs.purge',
  LOGS_DELETE: 'logs.delete',
  LOGS_RETENTION: 'logs.retention',
  SETTINGS_RETENTION_UPDATE: 'settings.retention.update',
  SETTINGS_MAINTENANCE_UPDATE: 'settings.maintenance.update',
  SETTINGS_FEATURES_UPDATE: 'settings.features.update',
  SETTINGS_BRANDING_UPDATE: 'settings.branding.update',
  SETTINGS_DEMO_UPDATE: 'settings.demo.update',
  OPS_RESET: 'ops.reset',
  POST_UPDATE: 'post.update',
  POST_DELETE: 'post.delete',
  APIKEY_CREATE: 'apikey.create',
  APIKEY_UPDATE: 'apikey.update',
  APIKEY_ROTATE: 'apikey.rotate',
  APIKEY_REVOKE: 'apikey.revoke',
  APIKEY_DELETE: 'apikey.delete',
  IZIN_TAMBAH: 'izin.tambah',
  IZIN_HAPUS: 'izin.hapus',
  PENANDA_SIMPAN: 'penanda.simpan',
  PENANDA_ROLLBACK: 'penanda.rollback',
  LIVE_MULAI: 'live.mulai',
  LIVE_HENTI: 'live.henti',
  CCTV_SNAPSHOT: 'cctv.snapshot',
  CCTV_ACUAN: 'cctv.acuan',
  CCTV_LATAR: 'cctv.latar',
  CCTV_TAMBAH: 'cctv.tambah',
  CCTV_UBAH: 'cctv.ubah',
  CCTV_HAPUS: 'cctv.hapus',
  SIMPANG_BUAT: 'simpang.buat',
  SIMPANG_UBAH: 'simpang.ubah',
  SIMPANG_HAPUS: 'simpang.hapus',
  LATIH_REKAM: 'latih.rekam',
  LATIH_REKAM_BATAL: 'latih.rekam_batal',
  LATIH_FRAME: 'latih.frame',
  LATIH_HAPUS_KLIP: 'latih.hapus_klip',
  LATIH_HAPUS_OTOMATIS: 'latih.hapus_otomatis',
  LATIH_HAPUS_FRAME: 'latih.hapus_frame',
  LATIH_HAPUS_FRAME_PILIH: 'latih.hapus_frame_pilih',
  LATIH_FRAME_ACUAN: 'latih.frame_acuan',
  LATIH_PAKET_LABEL: 'latih.paket_label',
  LATIH_IMPOR_LABEL: 'latih.impor_label',
  LATIH_HAPUS_LABEL: 'latih.hapus_label',
  LATIH_DATASET: 'latih.dataset',
  LATIH_UNDUH_DATASET: 'latih.unduh_dataset',
  LATIH_MODEL_UNGGAH: 'latih.model_unggah',
  LATIH_MODEL_AKTIFKAN: 'latih.model_aktifkan',
  LATIH_MODEL_KEMBALIKAN: 'latih.model_kembalikan',
  LATIH_MODEL_HAPUS: 'latih.model_hapus',
  LATIH_MODEL_BANDING: 'latih.model_banding',
  LATIH_HITUNG_BANDING: 'latih.hitung_banding',
  SIMULASI_JALANKAN: 'simulasi.jalankan',
  SIMULASI_HAPUS: 'simulasi.hapus',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];
export type AuditTargetType =
  | 'user'
  | 'session'
  | 'settings'
  | 'logs'
  | 'post'
  | 'apikey'
  | 'izin'
  | 'kamera'
  | 'klip'
  | 'model'
  | 'simulasi'
  | 'simpang';

export type AuditInput = {
  actor: { id: string; email?: string | null } | null;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId?: string | null;
  summary: string;
  meta?: Record<string, unknown>;
  /** Request headers for IP / user agent (optional for hook-originated entries). */
  headers?: Headers | null;
};

const MAX_UA = 512;

function isFkViolation(err: unknown): boolean {
  // SQLite: kode SQLITE_CONSTRAINT_FOREIGNKEY / pesan 'FOREIGN KEY constraint failed' (kadang di .cause).
  const e = err as {
    code?: string;
    message?: string;
    cause?: { code?: string; message?: string };
  } | null;
  const parts = [e?.code, e?.message, e?.cause?.code, e?.cause?.message].filter(Boolean).join(' ');
  return /FOREIGNKEY|FOREIGN KEY/i.test(parts);
}

export async function audit(input: AuditInput): Promise<void> {
  const row = {
    actorId: input.actor?.id ?? null,
    actorEmail: input.actor?.email ?? null,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    summary: input.summary,
    meta: input.meta ?? null,
    ip: input.headers ? resolveClientIp(input.headers) : null,
    userAgent: input.headers?.get('user-agent')?.slice(0, MAX_UA) ?? null,
  };
  try {
    await db.insert(auditLog).values(row);
  } catch (err) {
    // Actor row already gone (deleted between action and write) or an
    // unknown id: keep the entry with the email snapshot instead of dropping it.
    if (isFkViolation(err) && row.actorId) {
      try {
        await db.insert(auditLog).values({ ...row, actorId: null });
        return;
      } catch (retryErr) {
        logger.warn({ err: retryErr, action: input.action }, 'failed to write audit_log');
        return;
      }
    }
    logger.warn({ err, action: input.action }, 'failed to write audit_log');
  }
}
