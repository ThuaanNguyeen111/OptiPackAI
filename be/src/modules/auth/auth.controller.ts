import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  Redirect,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService, LoginResult, MfaRequiredResult } from './auth.service';
import { GoogleOAuthErrorCode } from '../../common/constants/messages.constants';
import { CurrentUser } from './decorators/current-user.decorator';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  GoogleMobileLoginDto,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  ResetPasswordDto,
  VerifyMfaSetupDto,
  SetupMfaDto,
  GoogleLoginCodeDto,
  GoogleMfaLoginDto,
} from './dto';
import {
  GoogleAccountInactiveException,
  GoogleAccountLockedException,
  GoogleAccountNotRegisteredException,
  GoogleEmailNotVerifiedException,
  GoogleStateInvalidException,
} from './exceptions/google-auth.exceptions';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import type { AuthenticatedUser } from './interfaces/authenticated-request.interface';
import type { RequestMeta, TokenPair } from './services/token.service';
import { NoFeatureGate } from '../role-permissions/feature-scope';

const OAUTH_STATE_COOKIE = 'op_oauth_state';

/** Đọc 1 cookie từ header `Cookie` (BE không dùng cookie-parser). */
export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return undefined;
}

@ApiTags('Auth')
@NoFeatureGate('Đăng nhập / token — mọi người dùng')
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  private extractMeta(req: Request): RequestMeta {
    const rawUserAgent: unknown = req.headers['user-agent'];
    const userAgent =
      typeof rawUserAgent === 'string' ? rawUserAgent : undefined;

    return {
      ip_address: req.ip,
      user_agent: userAgent,
    };
  }

  //!=============================================
  // FIX #35: Nhận diện ĐÚNG loại lỗi Google OAuth (nhờ instanceof, không đoán
  // qua nội dung message) -> trả về mã lỗi NGẮN GỌN, RIÊNG BIỆT cho từng
  // trường hợp qua query param cho FE - thay vì gộp chung 1 mã lỗi cho mọi
  // tình huống như trước đây.
  //!=============================================
  private mapGoogleErrorToCode(err: unknown): GoogleOAuthErrorCode {
    if (err instanceof GoogleStateInvalidException)
      return GoogleOAuthErrorCode.INVALID_STATE;
    if (err instanceof GoogleEmailNotVerifiedException)
      return GoogleOAuthErrorCode.EMAIL_NOT_VERIFIED;
    if (err instanceof GoogleAccountNotRegisteredException)
      return GoogleOAuthErrorCode.ACCOUNT_NOT_REGISTERED;
    if (err instanceof GoogleAccountInactiveException)
      return GoogleOAuthErrorCode.ACCOUNT_INACTIVE;
    if (err instanceof GoogleAccountLockedException)
      return GoogleOAuthErrorCode.ACCOUNT_LOCKED;
    return GoogleOAuthErrorCode.SERVER_ERROR;
  }

  //!=============================================
  // 1. ĐĂNG NHẬP
  //!=============================================
  @ApiOperation({
    summary: 'Đăng nhập vào hệ thống (tài khoản do Admin tạo sẵn)',
  })
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body() loginDto: LoginDto,
    @Req() req: Request,
  ): Promise<LoginResult | MfaRequiredResult> {
    return this.authService.login({
      email: loginDto.email,
      password: loginDto.password,
      mfaToken: loginDto.mfa_token,
      backupCode: loginDto.backup_code,
      deviceToken: loginDto.device_token,
      meta: this.extractMeta(req),
    });
  }

  //!=============================================
  // 2. QUÊN MẬT KHẨU (tự động qua email — FIX #2)
  //!=============================================
  @ApiOperation({ summary: 'Gửi email hướng dẫn đặt lại mật khẩu' })
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
  ): Promise<{ message: string }> {
    return this.authService.forgotPassword(dto.email);
  }

  @ApiOperation({ summary: 'Đặt lại mật khẩu bằng token nhận được qua email' })
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  async resetPassword(
    @Body() dto: ResetPasswordDto,
  ): Promise<{ message: string }> {
    return this.authService.resetPassword(dto.token, dto.new_password);
  }

  //!=============================================
  // 3. ĐỔI MẬT KHẨU
  //!=============================================
  @ApiOperation({
    summary: 'Đổi mật khẩu (bắt buộc nếu must_change_password = true)',
  })
  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post('change-password')
  async changePassword(
    @Body() changePasswordDto: ChangePasswordDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ message: string }> {
    await this.authService.changePassword(
      user.userId,
      changePasswordDto.current_password,
      changePasswordDto.new_password,
    );
    return {
      message:
        'Đổi mật khẩu thành công. Mọi phiên đăng nhập khác đã bị đăng xuất.',
    };
  }

  //!=============================================
  // MFA
  //!=============================================
  @ApiOperation({
    summary:
      'Bước 1: Sinh QR code MFA (qrDataUrl = ảnh PNG data-URL). MFA đang bật thì phải gửi current_token hoặc password (401 AUTH_MFA_REAUTH_REQUIRED); MFA cũ giữ nguyên tới khi verify mã mới.',
  })
  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('mfa/setup')
  async setupMfa(
    @Body() dto: SetupMfaDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ otpauthUrl: string; qrDataUrl: string }> {
    return this.authService.setupMfa(user.userId, user.email, {
      currentToken: dto.current_token,
      password: dto.password,
    });
  }

  @ApiOperation({ summary: 'Bước 2: Xác thực mã TOTP để kích hoạt MFA' })
  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post('mfa/verify')
  async verifyMfaSetup(
    @Body() verifyDto: VerifyMfaSetupDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ message: string; backup_codes: string[] }> {
    return this.authService.verifyMfaSetup(user.userId, verifyDto.token);
  }

  //!=============================================
  // 4. REFRESH TOKEN
  //!=============================================
  @ApiOperation({ summary: 'Làm mới access token bằng refresh token' })
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
  ): Promise<TokenPair> {
    return this.authService.refreshAccessToken(
      dto.refresh_token,
      this.extractMeta(req),
    );
  }

  //!=============================================
  // 5. ĐĂNG XUẤT
  //!=============================================
  @ApiOperation({ summary: 'Đăng xuất khỏi hệ thống (thu hồi refresh token)' })
  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(@Body() dto: LogoutDto, @CurrentUser() user: AuthenticatedUser): Promise<{ message: string }> {
    // 10/11/2026 — app mobile gửi kèm `push_token` để BE gỡ máy khỏi danh sách nhận push.
    return this.authService.logout(dto.refresh_token, user.userId, dto.push_token);
  }

  //!=============================================
  // GOOGLE — APP MOBILE (10/11/2026, BE_MOBILE_CHECKLIST mục 12)
  //!=============================================
  @ApiOperation({
    summary:
      'Đăng nhập Google trên app mobile: gửi id_token từ google_sign_in (serverClientId = client Web của BE). Chỉ tài khoản đã có; trả cùng dạng POST /auth/login. Lỗi: AUTH_GOOGLE_ID_TOKEN_INVALID, AUTH_GOOGLE_ACCOUNT_NOT_REGISTERED, AUTH_GOOGLE_EMAIL_NOT_VERIFIED, AUTH_ACCOUNT_INACTIVE, AUTH_PASSWORD_DEADLINE_LOCKED.',
  })
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Post('google/mobile')
  async googleMobile(
    @Body() dto: GoogleMobileLoginDto,
    @Req() req: Request,
  ): Promise<LoginResult | MfaRequiredResult> {
    return this.authService.googleMobileLogin(dto.id_token, this.extractMeta(req));
  }

  @ApiOperation({
    summary:
      "đổi login_code trên URL /oauth-success lấy kết quả đăng nhập Google (dùng 1 lần, sống 60 giây).", description: "Lỗi: AUTH_GOOGLE_LOGIN_CODE_INVALID.",
  })
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Post('google/exchange')
  async googleExchange(@Body() dto: GoogleLoginCodeDto): Promise<LoginResult | MfaRequiredResult> {
    return this.authService.exchangeGoogleLoginCode(dto.login_code);
  }

  @ApiOperation({
    summary:
      "tài khoản bật MFA đăng nhập Google → nhận { mfa_required, mfa_challenge }; gửi challenge + mfa_token (hoặc backup_code) để lấy token.", description: "Lỗi: AUTH_GOOGLE_MFA_CHALLENGE_INVALID, AUTH_MFA_TOKEN_INVALID, AUTH_MFA_BACKUP_CODE_INVALID.",
  })
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Post('google/mfa')
  async googleMfa(@Body() dto: GoogleMfaLoginDto, @Req() req: Request): Promise<LoginResult> {
    return this.authService.googleMfaLogin(
      dto.mfa_challenge,
      { mfaToken: dto.mfa_token, backupCode: dto.backup_code },
      this.extractMeta(req),
    );
  }

  //!=============================================
  // GOOGLE OAUTH
  //!=============================================
  @ApiOperation({ summary: 'Khởi tạo đăng nhập Google OAuth' })
  @ApiQuery({
    name: 'code_challenge',
    required: false,
    description: 'PKCE — bắt buộc với Mobile',
  })
  @Get('google')
  @Redirect()
  googleAuth(
    @Res({ passthrough: true }) res: Response,
    @Query('code_challenge') codeChallenge?: string,
  ): { url: string } {
    const state = this.authService.generateOAuthState();
    // AOFP-338 F-50 — state chỉ hợp lệ trên đúng trình duyệt đã bấm "Đăng nhập Google" (chống login CSRF).
    res.cookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.configService.get<string>('NODE_ENV') === 'production',
      maxAge: 5 * 60 * 1000,
      path: '/',
    });
    return {
      url: this.authService.getGoogleAuthorizationUrl(state, codeChallenge),
    };
  }

  @ApiOperation({ summary: 'Google OAuth Callback (được Google tự động gọi)' })
  @Get('google/callback')
  @Redirect()
  async googleAuthCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('code_verifier') codeVerifier: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ url: string }> {
    const frontendUrl = this.configService.get<string>(
      'CLIENT_REDIRECT_CALLBACK',
      'http://localhost:5173/oauth-success',
    );
    const stateFromBrowser = readCookie(req.headers.cookie, OAUTH_STATE_COOKIE);
    res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
    if (!state || stateFromBrowser !== state) {
      return { url: `${frontendUrl}?error=${GoogleOAuthErrorCode.INVALID_STATE}` };
    }

    if (!code) {
      return {
        url: `${frontendUrl}?error=${GoogleOAuthErrorCode.MISSING_CODE}`,
      };
    }

    try {
      const result = await this.authService.googleLogin(
        code,
        state,
        this.extractMeta(req),
        codeVerifier,
      );
      // AOFP-333 — không đặt token lên URL (lịch sử trình duyệt, log): FE đổi login_code qua POST.
      const loginCode = await this.authService.stashGoogleResult(result);
      return { url: `${frontendUrl}?login_code=${loginCode}` };
    } catch (err: unknown) {
      //!=============================================
      // FIX #35: trước đây "catch {}" mù, gộp MỌI lỗi thành 1 mã
      // "account_not_found" - giờ phân loại rõ ràng qua mapGoogleErrorToCode().
      //!=============================================
      const errorCode = this.mapGoogleErrorToCode(err);
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Google OAuth callback thất bại → error=${errorCode}: ${message}`,
      );
      return { url: `${frontendUrl}?error=${errorCode}` };
    }
  }
}
