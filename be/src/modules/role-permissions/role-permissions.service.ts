import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import {
  CONFIGURABLE_ROLES,
  type ConfigurableRole,
  DEFAULT_ROLE_FEATURES,
  type Feature,
  FEATURE_VALUES,
  isConfigurableRole,
} from '../../common/enums/feature.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { recordActivity } from '../activity-log/activity-log.util';
import { ActivityLog, type ActivityLogDocument } from '../activity-log/schemas/activity-log.schema';
import { RolePermission, type RolePermissionDocument } from './schemas/role-permission.schema';

export type RoleFeatureMatrix = Record<ConfigurableRole, Feature[]>;

/** Các trang thêm sau khi đã có thể tồn tại bản ghi phân quyền mà chưa lưu `known_features` (AOFP-763, AOFP-772). */
const ADDED_AFTER_LEGACY_RECORDS: readonly Feature[] = ['packaging_costs', 'packing_procedure'];
const LEGACY_KNOWN_FEATURES: readonly string[] = FEATURE_VALUES.filter((f) => !ADDED_AFTER_LEGACY_RECORDS.includes(f));

/**
 * Quyền trang của một vai trò đã có bản ghi riêng: các trang Admin đã chọn, CỘNG các trang mặc định của vai trò mà
 * lúc lưu bản ghi chưa tồn tại. Nhờ vậy thêm trang mới vào hệ thống không làm vai trò đã tuỳ chỉnh mất trang đó,
 * và Admin không phải bật tay sau mỗi lần phát hành. Admin lưu lại là mọi trang hiện có thành "đã biết".
 */
export function effectiveFeatures(role: ConfigurableRole, saved: readonly Feature[], known: readonly string[] | undefined): Feature[] {
  const knownSet = new Set(known ?? LEGACY_KNOWN_FEATURES);
  const added = DEFAULT_ROLE_FEATURES[role].filter((f) => !knownSet.has(f));
  return FEATURE_VALUES.filter((f) => saved.includes(f) || added.includes(f));
}

// shortcut: cache riêng từng pod, pod khác thấy thay đổi chậm tối đa 30s; cần tức thì thì chuyển sang Redis pub/sub.
const CACHE_TTL_MS = 30_000;

@Injectable()
export class RolePermissionsService {
  private cache: { matrix: RoleFeatureMatrix; expiresAt: number } | null = null;

  constructor(
    @InjectModel(RolePermission.name) private readonly model: Model<RolePermissionDocument>,
    @InjectModel(ActivityLog.name) private readonly activityModel: Model<ActivityLogDocument>,
  ) {}

  async getMatrix(): Promise<RoleFeatureMatrix> {
    if (this.cache && this.cache.expiresAt > Date.now()) return this.cache.matrix;
    const rows = await this.model.find().select({ role: 1, features: 1, known_features: 1 }).lean();
    const matrix = Object.fromEntries(
      CONFIGURABLE_ROLES.map((r) => [r, [...DEFAULT_ROLE_FEATURES[r]]]),
    ) as RoleFeatureMatrix;
    for (const row of rows) {
      if (isConfigurableRole(row.role)) matrix[row.role] = effectiveFeatures(row.role, row.features, row.known_features);
    }
    this.cache = { matrix, expiresAt: Date.now() + CACHE_TTL_MS };
    return matrix;
  }

  async getFeatures(role: UserRole): Promise<Feature[]> {
    if (!isConfigurableRole(role)) return [...FEATURE_VALUES];
    return (await this.getMatrix())[role];
  }

  async setFeatures(role: UserRole, features: Feature[], actorId: string): Promise<RoleFeatureMatrix> {
    if (!isConfigurableRole(role)) {
      throw new AppException('AUTH_FORBIDDEN', 'Quyền của Admin luôn đầy đủ, không chỉnh được', HttpStatus.FORBIDDEN);
    }
    const unique = FEATURE_VALUES.filter((f) => features.includes(f));
    await this.model.updateOne(
      { role },
      // Lưu kèm danh sách trang đang có: từ đây trang nào tắt là do Admin chủ động tắt.
      { $set: { features: unique, known_features: [...FEATURE_VALUES], updated_by: new Types.ObjectId(actorId) } },
      { upsert: true },
    );
    this.cache = null;
    await recordActivity(this.activityModel, {
      category: 'auth',
      action: 'role_permissions.updated',
      summary: `Cập nhật quyền trang cho vai trò ${UserRole[role]}: ${unique.join(', ') || '(không trang nào)'}`,
      actorId,
      entityType: 'role_permission',
      entityCode: UserRole[role],
    });
    return this.getMatrix();
  }
}
