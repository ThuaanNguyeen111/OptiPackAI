import { HttpStatus, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { Connection, Model, Types } from 'mongoose';
import { AppException } from '../../../common/exceptions/app-exception';
import { RedisCacheService } from '../../../common/redis/redis-cache.service';
import { UserRole } from '../../../common/enums/user-role.enum';
import { MailService } from '../../mail/mail.service';
import { NotificationType } from '../../notifications/enums/notification-type.enum';
import { NotificationsService } from '../../notifications/notifications.service';
import { TokenService } from '../../auth/services/token.service';
import { AdminUpdateUserDto } from '../dto/admin-update-user.dto';
import { CreateUserDto } from '../dto/create-user.dto';
import { UpdateProfileDto } from '../dto/update-profile.dto';
import { SetLeaveDto } from '../dto/set-leave.dto';
import { User, UserDocument } from '../schemas/user.schema';
import { USER_ERROR_CODES } from '../users.errors';
import { recordActivity } from '../../activity-log/activity-log.util';
import { ActivityLog, type ActivityLogDocument } from '../../activity-log/schemas/activity-log.schema';
import { ROLE_LABELS } from '../../history/history.labels';

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

export interface CreatedUserResult {
  user: UserDocument;
  temporaryPassword: string;
}

export interface PaginatedUsers {
  data: UserDocument[];
  total: number;
  page: number;
  limit: number;
}

// hạn đổi mật khẩu — 72 giờ kể từ lúc must_change_password bật lên
const MUST_CHANGE_PASSWORD_WINDOW_MS = 72 * 60 * 60 * 1000;
/** 22/10/2026 — vai trò được bật nghỉ phép (người được hệ thống giao việc vận hành). */
const LEAVE_ROLES: UserRole[] = [UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF, UserRole.SHIPPING_COORDINATOR];

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  private readonly MAX_FAILED_ATTEMPTS = 5;
  private readonly LOCK_DURATION_MS = 15 * 60 * 1000; // 15 phút

  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    // FIX #33: cần Connection để mở Mongoose transaction (session) khi 1 thao
    // tác nghiệp vụ ghi nhiều hơn 1 collection (User + RefreshToken) - đảm
    // bảo tất cả cùng thành công hoặc cùng bị hủy, không để nửa vời.
    @InjectConnection()
    private readonly connection: Connection,
    private readonly tokenService: TokenService,
    private readonly redisCache: RedisCacheService,
    private readonly mailService: MailService,
    private readonly notificationsService: NotificationsService,
    // AOFP-335 — sổ hoạt động cho thao tác Admin trên tài khoản. Optional: test cũ không truyền.
    @Optional() @InjectModel(ActivityLog.name)
    private readonly activityModel?: Model<ActivityLogDocument>,
  ) {}

  /**
   * AOFP-335 — luật bảo vệ khi Admin thao tác tài khoản:
   * - Admin cuối cùng còn hoạt động không bị hạ quyền / khoá (409 USR_LAST_ADMIN);
   * - không tự khoá, tự đổi vai trò, tự reset mật khẩu (403 USR_SELF_ACTION_FORBIDDEN).
   * shortcut: đếm rồi ghi không nằm trong transaction — 2 Admin khoá nhau cùng lúc vẫn lọt; thêm khoá khi có nhiều Admin.
   */
  private async assertAdminActionAllowed(
    actorId: string | undefined,
    targetId: string,
    removesAdmin: boolean,
  ): Promise<void> {
    if (removesAdmin) {
      const target = await this.userModel.findById(targetId);
      if (target?.role === UserRole.ADMIN && target.is_active) {
        const activeAdmins = await this.userModel.countDocuments({ role: UserRole.ADMIN, is_active: true });
        if (activeAdmins <= 1) {
          throw new AppException(
            USER_ERROR_CODES.LAST_ADMIN,
            'Đây là Admin cuối cùng còn hoạt động — không thể hạ quyền hoặc vô hiệu hóa.',
            HttpStatus.CONFLICT,
          );
        }
      }
    }
    if (actorId !== undefined && actorId === targetId) {
      throw new AppException(
        USER_ERROR_CODES.SELF_ACTION_FORBIDDEN,
        'Không thể thao tác trên tài khoản của chính bạn',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private async logUserActivity(action: string, summary: string, actorId: string | undefined, user: UserDocument): Promise<void> {
    await recordActivity(this.activityModel, {
      category: 'auth',
      action,
      summary,
      actorId: actorId ?? null,
      entityType: 'user',
      entityId: user.id,
      entityCode: user.email,
    });
  }

  //!=============================================
  // 1. ADMIN TẠO TÀI KHOẢN NHÂN VIÊN
  //!=============================================
  async createByAdmin(createDto: CreateUserDto, adminId: string): Promise<CreatedUserResult> {
    const email = createDto.email.toLowerCase().trim();
    // ĐÃ THAY ĐỔI 2026-09-14: chặn email trùng KỂ CẢ tài khoản đã vô hiệu hóa.
    // Trước đây chỉ lọc is_active:true → tạo user mới trùng email cũ (không ghi đè,
    // nhưng vẫn ra 2 tài khoản cùng email). Không tạo mới, không ghi đè.
    const existing = await this.userModel.findOne({ email });
    if (existing) {
      const existingUserId = existing.id;
      if (!existing.is_active) {
        throw new AppException(
          USER_ERROR_CODES.EMAIL_INACTIVE,
          'Email này thuộc tài khoản đã bị vô hiệu hóa.',
          HttpStatus.CONFLICT,
          { email, existingUserId, is_active: false },
        );
      }
      throw new AppException(
        USER_ERROR_CODES.EMAIL_IN_USE,
        'Email này đã được sử dụng cho tài khoản khác. Không thể tạo mới.',
        HttpStatus.CONFLICT,
        { email, existingUserId, is_active: true },
      );
    }

    const temporaryPassword = this.generateTemporaryPassword();
    const hashedPassword = await bcrypt.hash(temporaryPassword, 12);

    try {
      const user = await this.userModel.create({
        name: createDto.name,
        email,
        role: createDto.role,
        password: hashedPassword,
        must_change_password: true,
        //bắt đầu đếm 72h ngay từ lúc tạo tài khoản
        must_change_password_by: new Date(Date.now() + MUST_CHANGE_PASSWORD_WINDOW_MS),
        created_by: new Types.ObjectId(adminId),
      });

      void this.mailService.sendWelcomeTempPassword({
        to: user.email,
        name: user.name,
        temporaryPassword,
      });
      await this.logUserActivity(
        'user.created',
        `Tạo tài khoản ${user.email} (${ROLE_LABELS[user.role] ?? String(user.role)})`,
        adminId,
        user,
      );

      return { user, temporaryPassword };
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new AppException(
          USER_ERROR_CODES.EMAIL_IN_USE,
          'Email này đã được sử dụng cho tài khoản khác. Không thể tạo mới.',
          HttpStatus.CONFLICT,
          { email },
        );
      }
      throw error;
    }
  }

  //!=============================================
  // 2. TRUY VẤN
  //!=============================================
  findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email: email.toLowerCase().trim() });
  }

  async findById(id: string): Promise<UserDocument> {
    const user = await this.userModel.findById(id);
    if (!user) throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });
    return user;
  }

  //!=============================================
  // phân trang
  //!=============================================
  async findAll(
    filters: { role?: UserRole; is_active?: boolean } = {},
    page = 1,
    limit = 20,
  ): Promise<PaginatedUsers> {
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.userModel
        .find(filters)
        .select(
          '-password -mfa_secret -mfa_pending_secret -mfa_backup_codes -reset_password_token_hash',
        )
        .skip(skip)
        .limit(limit),
      this.userModel.countDocuments(filters),
    ]);
    return { data, total, page, limit };
  }

  //!=============================================
  // 3. ĐỔI MẬT KHẨU (bắt buộc lần đầu, tự nguyện, hoặc Admin reset hộ)
  //!=============================================
  async changePassword(userId: string, newPassword: string): Promise<void> {
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await this.userModel.findByIdAndUpdate(userId, {
      password: hashedPassword,
      must_change_password: false,
      must_change_password_by: null,
    });
    // JwtStrategy đọc Redis trước Mongo — không xóa cache thì /users/me vẫn 403
    await this.redisCache.invalidateUserAuthState(userId);
  }

  //!=============================================
  // FIX #15: Admin reset mật khẩu hộ nhân viên. Đồng thời thu hồi mọi session
  // cũ của user đó. Cũng chính là cách Admin "mở khóa" 1 tài khoản
  // đã bị khóa cứng do quá hạn 72h — vì hàm này set lại
  // must_change_password_by mới, xóa trạng thái khóa cũ.
  //!=============================================
  async adminResetPassword(
    userId: string,
    actorId?: string,
  ): Promise<{ temporaryPassword: string }> {
    await this.assertAdminActionAllowed(actorId, userId, false);
    const temporaryPassword = this.generateTemporaryPassword();
    const hashedPassword = await bcrypt.hash(temporaryPassword, 12);

    //!=============================================
    // FIX #33: bọc 2 thao tác ghi (User + RefreshToken) trong 1 Mongoose
    // transaction - hoặc cả 2 cùng thành công, hoặc MongoDB tự rollback hết,
    // không để xảy ra tình huống đổi password xong nhưng chưa kịp revoke
    // token cũ (xem giải thích transaction trong CLAUDE.md, mục Database
    // Design Standards).
    //
    // STRICT FIX: KHÔNG dùng biến `let user: UserDocument | null` khai NGOÀI
    // rồi gán bên TRONG closure của withTransaction() như bản cũ - TypeScript
    // không narrow được kiểu chính xác qua ranh giới closure (dù logic đúng
    // lúc runtime, compiler vẫn coi `user` có thể là `null`/`never` sau đó,
    // gây lỗi "unsafe assignment"/"unnecessary conditional" dây chuyền).
    // Cách đúng: để callback TRẢ VỀ document qua return - withTransaction()
    // của Mongoose forward đúng giá trị return đó ra ngoài với kiểu chính
    // xác, không cần biến trung gian nào cả.
    //!=============================================
    const session = await this.connection.startSession();
    let user: UserDocument;

    try {
      user = await session.withTransaction(async () => {
        const updated = await this.userModel.findByIdAndUpdate(
          userId,
          {
            password: hashedPassword,
            must_change_password: true,
            must_change_password_by: new Date(
              Date.now() + MUST_CHANGE_PASSWORD_WINDOW_MS,
            ),
            failed_login_attempts: 0,
            locked_until: null,
          },
          { new: true, session },
        );
        if (!updated) throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });

        await this.tokenService.revokeAllForUser(userId, session);
        return updated;
      });
    } finally {
      await session.endSession();
    }

    //!=============================================
    // Redis KHÔNG nằm trong Mongoose transaction (khác hệ CSDL) - chỉ nên
    // xóa cache SAU KHI transaction Mongo đã commit thành công, tránh xóa
    // cache rồi lại phải rollback Mongo (thứ tự này an toàn hơn ngược lại).
    //!=============================================
    await this.redisCache.invalidateUserAuthState(userId);

    void this.mailService.sendWelcomeTempPassword({
      to: user.email,
      name: user.name,
      temporaryPassword,
      reason: 'reset',
    });
    await this.logUserActivity('user.password_reset', `Reset mật khẩu tài khoản ${user.email}`, actorId, user);

    return { temporaryPassword };
  }

  async updateLastLogin(userId: string): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, {
      last_login_at: new Date(),
    });
    await this.redisCache.invalidateUserAuthState(userId);
  }

  async syncGoogleAvatar(
    user: UserDocument,
    googlePicture: string,
  ): Promise<void> {
    if (!user.avatar) {
      user.avatar = googlePicture;
      await user.save();
    }
  }

  //!=============================================
  // Account lockout — đếm login sai liên tiếp, khóa 15 phút sau 5 lần sai.
  //!=============================================
  async incrementFailedLoginAttempts(userId: string): Promise<void> {
    const updated = await this.userModel.findByIdAndUpdate(
      userId,
      { $inc: { failed_login_attempts: 1 } },
      { new: true },
    );

    if (updated && updated.failed_login_attempts >= this.MAX_FAILED_ATTEMPTS) {
      await this.userModel.findByIdAndUpdate(userId, {
        locked_until: new Date(Date.now() + this.LOCK_DURATION_MS),
        failed_login_attempts: 0,
      });
    }
  }

  async resetFailedLoginAttempts(userId: string): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, {
      failed_login_attempts: 0,
      locked_until: null,
    });
  }

  isLocked(user: UserDocument): boolean {
    return !!(user.locked_until && user.locked_until.getTime() > Date.now());
  }

  //!=============================================
  // Kiểm tra xem user có đang quá hạn 72h chưa đổi mật khẩu không —
  // dùng ở AuthService.login() để chặn NGAY LÚC ĐANG login (JwtStrategy chỉ
  // chặn được các request SAU KHI đã có token, còn login() phải tự kiểm tra
  // vì lúc đó CHƯA CÓ token để JwtStrategy chạy).
  //!=============================================
  isPastPasswordDeadline(user: UserDocument): boolean {
    return !!(
      user.must_change_password &&
      user.must_change_password_by &&
      user.must_change_password_by.getTime() < Date.now()
    );
  }

  //!=============================================
  // Quản lý MFA secret — dùng bởi AuthService khi setup/verify/login
  //!=============================================
  // AOFP-333 — chỉ lưu secret chờ; MFA đang bật giữ nguyên tới khi verify mã mới.
  async setPendingMfaSecret(userId: string, secret: string): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, { mfa_pending_secret: secret });
  }

  async enableMfa(userId: string, secret: string, hashedBackupCodes: string[]): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, {
      mfa_enabled: true,
      mfa_secret: secret,
      mfa_backup_codes: hashedBackupCodes,
      $unset: { mfa_pending_secret: 1 },
    });
  }

  //!=============================================
  // Xóa đúng 1 mã backup vừa dùng (hash đã khớp ở MfaService.verifyBackupCode()).
  // AOFP-338 F-50 — xoá có điều kiện bằng 1 lệnh: 2 lần đăng nhập cùng lúc cùng mã thì chỉ 1 lần
  // xoá được (trả true); lần kia nhận false và bị từ chối. Trước đây đọc–splice–save nên cả 2 cùng qua.
  //!=============================================
  async consumeBackupCode(userId: string, usedHash: string): Promise<boolean> {
    if (!usedHash) return false;
    const res = await this.userModel.updateOne(
      { _id: new Types.ObjectId(userId), mfa_backup_codes: usedHash },
      { $pull: { mfa_backup_codes: usedHash } },
    );
    return res.modifiedCount === 1;
  }

  //!=============================================
  // Admin tắt MFA hộ user bị khóa (mất điện thoại, dùng hết mã dự
  // phòng). Xóa sạch secret + backup codes cũ — nếu user muốn bật lại, phải
  // setup MFA từ đầu
  //!=============================================
  async adminDisableMfa(userId: string): Promise<void> {
    const user = await this.userModel.findByIdAndUpdate(userId, {
      mfa_enabled: false,
      mfa_secret: null,
      mfa_backup_codes: [],
      $unset: { mfa_pending_secret: 1 },
    });
    if (!user) throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });
    await this.redisCache.invalidateUserAuthState(userId);

    // Chỉ báo khi MFA thực sự đang bật (document trả về là bản TRƯỚC khi update).
    // Lỗi cổng thông báo không được làm fail thao tác tắt MFA.
    if (user.mfa_enabled) {
      try {
        const { title, message } = this.notificationsService.buildMfaDisabledMessage({
          name: user.name,
        });
        await this.notificationsService.notify({
          recipientUserId: userId,
          type: NotificationType.MFA_DISABLED,
          severity: 'warning',
          title,
          message,
          relatedEntityType: 'user',
          relatedEntityId: userId,
        });
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Tắt MFA thành công nhưng gửi thông báo thất bại cho user ${userId}: ${reason}`);
      }
    }
  }

  //!=============================================
  // User tự sửa hồ sơ (phone/address/avatar) — DÙNG DTO riêng, không
  // cho phép sửa email/role/is_active
  //!=============================================
  async updateProfile(
    userId: string,
    dto: UpdateProfileDto,
  ): Promise<UserDocument> {
    const user = await this.userModel.findByIdAndUpdate(userId, dto, {
      new: true,
    });
    if (!user) throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });
    return user;
  }

  //!=============================================
  //Admin sửa thông tin user khác (tên, role, phone, address,
  // employee_code, department) — KHÔNG sửa được email/password qua đây.
  //!=============================================
  async adminUpdateUser(
    userId: string,
    dto: AdminUpdateUserDto,
    actorId?: string,
  ): Promise<UserDocument> {
    if (dto.role !== undefined) {
      await this.assertAdminActionAllowed(actorId, userId, dto.role !== UserRole.ADMIN);
    }
    const user = await this.userModel.findByIdAndUpdate(userId, dto, {
      new: true,
    });
    if (!user) throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });

    await this.redisCache.invalidateUserAuthState(userId);
    if (dto.role !== undefined) {
      await this.logUserActivity(
        'user.role_changed',
        `Đặt vai trò tài khoản ${user.email}: ${ROLE_LABELS[dto.role] ?? String(dto.role)}`,
        actorId,
        user,
      );
    }
    return user;
  }

  async setPasswordResetToken(
    userId: string,
    tokenHash: string,
    expiresInMinutes: number,
  ): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, {
      reset_password_token_hash: tokenHash,
      reset_password_expires: new Date(
        Date.now() + expiresInMinutes * 60 * 1000,
      ),
    });
  }

  async findByValidResetToken(tokenHash: string): Promise<UserDocument | null> {
    return this.userModel.findOne({
      reset_password_token_hash: tokenHash,
      reset_password_expires: { $gt: new Date() },
    });
  }

  async clearPasswordResetToken(userId: string): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, {
      reset_password_token_hash: null,
      reset_password_expires: null,
    });
  }

  //!=============================================
  // 4. XÓA MỀM / KÍCH HOẠT LẠI
  //!=============================================
  async deactivate(userId: string, actorId?: string): Promise<void> {
    await this.assertAdminActionAllowed(actorId, userId, true);
    // FIX #33: cùng nguyên tắc transaction như adminResetPassword() ở trên
    const session = await this.connection.startSession();
    let email = '';
    try {
      await session.withTransaction(async () => {
        const user = await this.userModel.findByIdAndUpdate(
          userId,
          { is_active: false },
          { session },
        );
        if (!user) throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });
        email = user.email;

        await this.tokenService.revokeAllForUser(userId, session);
      });
    } finally {
      await session.endSession();
    }

    await this.redisCache.invalidateUserAuthState(userId);
    await recordActivity(this.activityModel, {
      category: 'auth',
      action: 'user.deactivated',
      summary: `Vô hiệu hóa tài khoản ${email}`,
      actorId: actorId ?? null,
      entityType: 'user',
      entityId: userId,
      entityCode: email,
    });
  }

  //!=============================================
  // Kích hoạt lại tài khoản đã xóa mềm  (nhân viên nghỉ rồi quay lại làm,
  // hoặc Admin xóa mềm nhầm).
  //!=============================================
  async reactivate(userId: string): Promise<void> {
    const user = await this.userModel.findByIdAndUpdate(userId, {
      is_active: true,
    });
    if (!user) throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });
    await this.redisCache.invalidateUserAuthState(userId);
  }

  //!=============================================
  // 22/10/2026 — NGHỈ PHÉP: không xóa mềm, không thu hồi phiên đăng nhập; chỉ
  // để hệ thống KHÔNG giao việc lấy hàng/đóng gói (order-groups, packing đọc field).
  // Việc đang giữ KHÔNG tự chuyển người — chỉ Admin dùng "Đổi người".
  //!=============================================
  async setLeave(userId: string, dto: SetLeaveDto): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });
    }
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException({ error_code: USER_ERROR_CODES.NOT_FOUND, message: 'Không tìm thấy người dùng' });
    if (!LEAVE_ROLES.includes(user.role)) {
      throw new AppException(
        USER_ERROR_CODES.LEAVE_NOT_STAFF,
        'Nghỉ phép chỉ áp dụng cho nhân viên kho, đóng gói và điều phối vận chuyển.',
        HttpStatus.UNPROCESSABLE_ENTITY,
        { userId, role: user.role },
      );
    }
    let until: Date | null = null;
    if (dto.on_leave && dto.until) {
      until = new Date(dto.until);
      if (until.getTime() <= Date.now()) {
        throw new AppException(
          USER_ERROR_CODES.LEAVE_UNTIL_PAST,
          'Hạn nghỉ phép phải ở tương lai.',
          HttpStatus.BAD_REQUEST,
          { until: dto.until },
        );
      }
    }
    user.on_leave = dto.on_leave;
    user.on_leave_until = dto.on_leave ? until : null;
    const note = dto.note?.trim();
    user.on_leave_note = dto.on_leave && note ? note : null;
    user.on_leave_since = dto.on_leave ? (user.on_leave_since ?? new Date()) : null;
    await user.save();
    this.logger.log(
      dto.on_leave
        ? `Nhân viên ${user.email} bắt đầu nghỉ phép${until ? ` đến ${until.toISOString()}` : ''}.`
        : `Nhân viên ${user.email} đi làm lại.`,
    );
    return user;
  }

  private generateTemporaryPassword(): string {
    return randomBytes(9).toString('hex');
  }
}
