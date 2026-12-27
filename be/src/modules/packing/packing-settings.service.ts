import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { UserRole } from '../../common/enums/user-role.enum';
import { capToleranceSettings, type WeightTolerance } from './utils/weight-tolerance.util';
import { DEFAULT_FRAGILE_CUSHION_MM } from '../packaging/engine';
import {
  DEFAULT_GUIDE_STYLE_PROMPT,
  GUIDE_PROMPT_CORE_HEAD,
  GUIDE_PROMPT_CORE_TAIL,
} from '../packaging/packing-guide-ai.service';
import { PackingSettings, PackingSettingsDocument } from './schemas/packing-settings.schema';
import { PACKING_ERROR_CODES } from './packing.errors';
import { readCloudinaryConfig } from '../proof-photos/proof-photo.util';
import type { UpdatePackingSettingsDto } from './dto/packing-session.dto';
import type { ActiveSolvePreference } from './solver/types';

export interface ActivePackingSettings {
  /** null = đang dùng mặc định trong code (chưa ai lưu). */
  version: number | null;
  abnormalWeightThreshold: number;
  /** (01/12/2026) Mức sàn / trần cho độ lệch được phép (g). null = không đặt. */
  weightToleranceMinG: number | null;
  weightToleranceMaxG: number | null;
  fragileCushionMm: number;
  defaultPrefer: ActiveSolvePreference;
  maxParcelsPerOrder: number | null;
  /** Không còn tác dụng từ 01/12/2026 (bỏ luật dễ vỡ chỉ thùng mới); giữ cho app cũ. */
  allowReusedBoxForFragile: boolean;
  requireScan: boolean;
  /** (13/11/2026) Niêm phong phải kèm ảnh bằng chứng. */
  requireSealPhoto: boolean;
  /** AOFP-224 — túi niêm phong (PACKAGING_STANDARD §4.3, §6). */
  mailerEnabled: boolean;
  mailerMarginWidthMm: number;
  mailerMarginLengthMm: number;
  mailerMaxThicknessMm: number;
  splitMinSavingVnd: number;
  estFeeFirstStepVnd: number;
  estFeePerExtraStepVnd: number;
  /** AOFP-772 — ngưỡng tự học từ cấu hình lại: tự bật luật (số lần, số người), tự tắt khi bị sửa ngược, số ngày hết hạn đề xuất lẻ. */
  autoRuleMinCount: number;
  autoRuleMinUsers: number;
  autoRuleReverseToDisable: number;
  proposalExpireDays: number;
  /** (09/11/2026) Phần văn phong system prompt AI đang có hiệu lực (đã bù mặc định). */
  guideStylePrompt: string;
  /** true = đang dùng DEFAULT_GUIDE_STYLE_PROMPT (chưa ai sửa hoặc đã khôi phục). */
  guideStylePromptIsDefault: boolean;
  /** Phần lõi cố định đứng trước / sau văn phong — chỉ để Admin xem trọn system prompt, không sửa được. */
  guidePromptCoreHead: string;
  guidePromptCoreTail: string;
  /** Văn phong mặc định trong code — FE hiện khi Admin bấm khôi phục. */
  guideStylePromptDefault: string;
  updatedBy: string | null;
  updatedAt: Date | null;
}

export const DEFAULT_PACKING_SETTINGS: ActivePackingSettings = {
  version: null,
  abnormalWeightThreshold: 0.2,
  weightToleranceMinG: null,
  weightToleranceMaxG: null,
  fragileCushionMm: DEFAULT_FRAGILE_CUSHION_MM,
  defaultPrefer: 'fewest_parcels',
  maxParcelsPerOrder: null,
  allowReusedBoxForFragile: false,
  requireScan: false,
  requireSealPhoto: false,
  mailerEnabled: true,
  mailerMarginWidthMm: 20,
  mailerMarginLengthMm: 30,
  mailerMaxThicknessMm: 80,
  splitMinSavingVnd: 5000,
  estFeeFirstStepVnd: 22000,
  estFeePerExtraStepVnd: 2500,
  autoRuleMinCount: 5,
  autoRuleMinUsers: 2,
  autoRuleReverseToDisable: 3,
  proposalExpireDays: 30,
  guideStylePrompt: DEFAULT_GUIDE_STYLE_PROMPT,
  guideStylePromptIsDefault: true,
  guidePromptCoreHead: GUIDE_PROMPT_CORE_HEAD,
  guidePromptCoreTail: GUIDE_PROMPT_CORE_TAIL,
  guideStylePromptDefault: DEFAULT_GUIDE_STYLE_PROMPT,
  updatedBy: null,
  updatedAt: null,
};

@Injectable()
export class PackingSettingsService {
  constructor(
    @InjectModel(PackingSettings.name) private readonly settingsModel: Model<PackingSettingsDocument>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async get(): Promise<ActivePackingSettings> {
    const doc = await this.settingsModel.findOne({ is_active: true }).sort({ version: -1 }).lean();
    if (!doc) return { ...DEFAULT_PACKING_SETTINGS };
    // `.lean()` không áp default → bản lưu trước AOFP-224 thiếu các trường túi niêm phong.
    const m = doc as Partial<
      Pick<
        PackingSettings,
        | 'mailer_enabled'
        | 'mailer_margin_width_mm'
        | 'mailer_margin_length_mm'
        | 'mailer_max_thickness_mm'
        | 'split_min_saving_vnd'
        | 'est_fee_first_step_vnd'
        | 'est_fee_per_extra_step_vnd'
        | 'guide_style_prompt'
        | 'auto_rule_min_count'
        | 'auto_rule_min_users'
        | 'auto_rule_reverse_to_disable'
        | 'proposal_expire_days'
      >
    >;
    const d = DEFAULT_PACKING_SETTINGS;
    const stylePrompt = m.guide_style_prompt ?? null;
    // 07/12/2026 (rà nhập bậy 10.12) — bản lưu cũ vượt trần mới vẫn giữ trong DB, khi dùng thì áp trần.
    return capToleranceSettings({
      version: doc.version,
      abnormalWeightThreshold: doc.abnormal_weight_threshold,
      weightToleranceMinG: doc.weight_tolerance_min_g ?? null,
      weightToleranceMaxG: doc.weight_tolerance_max_g ?? null,
      fragileCushionMm: doc.fragile_cushion_mm,
      defaultPrefer: doc.default_prefer === 'fullest' ? 'fullest' : d.defaultPrefer,
      maxParcelsPerOrder: doc.max_parcels_per_order,
      allowReusedBoxForFragile: doc.allow_reused_box_for_fragile,
      requireScan: doc.require_scan,
      requireSealPhoto: doc.require_seal_photo ?? false,
      mailerEnabled: m.mailer_enabled ?? d.mailerEnabled,
      mailerMarginWidthMm: m.mailer_margin_width_mm ?? d.mailerMarginWidthMm,
      mailerMarginLengthMm: m.mailer_margin_length_mm ?? d.mailerMarginLengthMm,
      mailerMaxThicknessMm: m.mailer_max_thickness_mm ?? d.mailerMaxThicknessMm,
      splitMinSavingVnd: m.split_min_saving_vnd ?? d.splitMinSavingVnd,
      estFeeFirstStepVnd: m.est_fee_first_step_vnd ?? d.estFeeFirstStepVnd,
      estFeePerExtraStepVnd: m.est_fee_per_extra_step_vnd ?? d.estFeePerExtraStepVnd,
      autoRuleMinCount: m.auto_rule_min_count ?? d.autoRuleMinCount,
      autoRuleMinUsers: m.auto_rule_min_users ?? d.autoRuleMinUsers,
      autoRuleReverseToDisable: m.auto_rule_reverse_to_disable ?? d.autoRuleReverseToDisable,
      proposalExpireDays: m.proposal_expire_days ?? d.proposalExpireDays,
      guideStylePrompt: stylePrompt ?? d.guideStylePrompt,
      guideStylePromptIsDefault: stylePrompt === null,
      guidePromptCoreHead: d.guidePromptCoreHead,
      guidePromptCoreTail: d.guidePromptCoreTail,
      guideStylePromptDefault: d.guideStylePromptDefault,
      updatedBy: doc.updated_by?.toString() ?? null,
      updatedAt: doc.created_at ?? null,
    });
  }

  /** Lưu bản MỚI: trường không gửi giữ giá trị hiện tại. `max_parcels_per_order: null` = bỏ giới hạn. */
  async update(dto: UpdatePackingSettingsDto, userId: string, role: UserRole): Promise<ActivePackingSettings> {
    const current = await this.get();
    if (dto.expected_version !== undefined && dto.expected_version !== current.version) {
      throw this.conflict(current.version);
    }
    const tolerance = this.resolveTolerance(dto, current, role);
    if (dto.require_seal_photo === true && !readCloudinaryConfig(process.env)) {
      throw new AppException(
        PACKING_ERROR_CODES.SEAL_PHOTO_STORAGE_MISSING,
        'Server chưa cấu hình nơi lưu ảnh (Cloudinary) — bật bắt buộc ảnh sẽ chặn mọi lần niêm phong.',
        HttpStatus.CONFLICT,
      );
    }
    const latest = await this.settingsModel.findOne().sort({ version: -1 }).select('version').lean();
    const version = (latest?.version ?? 0) + 1;
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        await this.settingsModel.create(
          [
            {
              version,
              abnormal_weight_threshold: tolerance.abnormalWeightThreshold,
              weight_tolerance_min_g: tolerance.weightToleranceMinG,
              weight_tolerance_max_g: tolerance.weightToleranceMaxG,
              fragile_cushion_mm: dto.fragile_cushion_mm ?? current.fragileCushionMm,
              default_prefer: dto.default_prefer ?? current.defaultPrefer,
              max_parcels_per_order:
                dto.max_parcels_per_order === undefined ? current.maxParcelsPerOrder : dto.max_parcels_per_order,
              allow_reused_box_for_fragile: dto.allow_reused_box_for_fragile ?? current.allowReusedBoxForFragile,
              require_scan: dto.require_scan ?? current.requireScan,
              require_seal_photo: dto.require_seal_photo ?? current.requireSealPhoto,
              mailer_enabled: dto.mailer_enabled ?? current.mailerEnabled,
              mailer_margin_width_mm: dto.mailer_margin_width_mm ?? current.mailerMarginWidthMm,
              mailer_margin_length_mm: dto.mailer_margin_length_mm ?? current.mailerMarginLengthMm,
              mailer_max_thickness_mm: dto.mailer_max_thickness_mm ?? current.mailerMaxThicknessMm,
              split_min_saving_vnd: dto.split_min_saving_vnd ?? current.splitMinSavingVnd,
              est_fee_first_step_vnd: dto.est_fee_first_step_vnd ?? current.estFeeFirstStepVnd,
              est_fee_per_extra_step_vnd: dto.est_fee_per_extra_step_vnd ?? current.estFeePerExtraStepVnd,
              auto_rule_min_count: dto.auto_rule_min_count ?? current.autoRuleMinCount,
              auto_rule_min_users: dto.auto_rule_min_users ?? current.autoRuleMinUsers,
              auto_rule_reverse_to_disable: dto.auto_rule_reverse_to_disable ?? current.autoRuleReverseToDisable,
              proposal_expire_days: dto.proposal_expire_days ?? current.proposalExpireDays,
              // undefined = giữ nguyên; null = khôi phục mặc định.
              guide_style_prompt:
                dto.guide_style_prompt === undefined
                  ? current.guideStylePromptIsDefault
                    ? null
                    : current.guideStylePrompt
                  : (dto.guide_style_prompt?.trim() ?? null),
              updated_by: new Types.ObjectId(userId),
              is_active: true,
            },
          ],
          { session },
        );
        await this.settingsModel.updateMany(
          { version: { $ne: version }, is_active: true },
          { $set: { is_active: false } },
          { session },
        );
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000) {
        throw this.conflict(current.version);
      }
      throw error;
    } finally {
      await session.endSession();
    }
    return this.get();
  }

  /**
   * Sai số cân sau khi áp bản gửi lên. Chỉ Admin được ĐỔI; vai trò khác gửi lại đúng giá trị
   * đang dùng thì vẫn qua (web và app gửi kèm ngưỡng mỗi lần lưu quy tắc khác).
   */
  private resolveTolerance(
    dto: UpdatePackingSettingsDto,
    current: ActivePackingSettings,
    role: UserRole,
  ): WeightTolerance {
    const next: WeightTolerance = {
      abnormalWeightThreshold: dto.abnormal_weight_threshold ?? current.abnormalWeightThreshold,
      // undefined = giữ nguyên; null = bỏ mức này.
      weightToleranceMinG:
        dto.weight_tolerance_min_g === undefined ? current.weightToleranceMinG : dto.weight_tolerance_min_g,
      weightToleranceMaxG:
        dto.weight_tolerance_max_g === undefined ? current.weightToleranceMaxG : dto.weight_tolerance_max_g,
    };
    const changed =
      next.abnormalWeightThreshold !== current.abnormalWeightThreshold ||
      next.weightToleranceMinG !== current.weightToleranceMinG ||
      next.weightToleranceMaxG !== current.weightToleranceMaxG;
    if (!changed) return next;
    if (role !== UserRole.ADMIN) {
      throw new AppException(
        PACKING_ERROR_CODES.TOLERANCE_ADMIN_ONLY,
        'Chỉ Admin được chỉnh sai số cân.',
        HttpStatus.FORBIDDEN,
      );
    }
    if (
      next.weightToleranceMinG !== null &&
      next.weightToleranceMaxG !== null &&
      next.weightToleranceMinG > next.weightToleranceMaxG
    ) {
      throw new AppException(
        PACKING_ERROR_CODES.TOLERANCE_INVALID,
        'Mức được lệch ít nhất không được lớn hơn mức được lệch nhiều nhất.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return next;
  }

  private conflict(version: number | null): AppException {
    return new AppException(
      PACKING_ERROR_CODES.SETTINGS_CONFLICT,
      'Cài đặt đóng gói vừa được người khác lưu — tải lại rồi lưu lại.',
      HttpStatus.CONFLICT,
      { version },
    );
  }
}
