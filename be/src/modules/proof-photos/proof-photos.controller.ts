import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query, Req, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Request } from 'express';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AppException } from '../../common/exceptions/app-exception';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { MAX_PROOF_PHOTO_BYTES, MAX_PROOF_PHOTOS, PROOF_PHOTO_FOLDER, RECEIPT_PHOTO_FOLDER } from './proof-photo.util';
import { PROOF_PHOTO_ERROR_CODES } from './proof-photos.errors';
import { ProofPhotosService, type ProofPhotoFile, type UploadedProofPhoto } from './proof-photos.service';
import { Features } from '../role-permissions/feature-scope';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { CreatePhotoHandoffDto } from './dto/create-photo-handoff.dto';
import { HandoffBoardDto } from './dto/handoff-board.dto';
import { PhotoHandoffService, type CreatedHandoff, type HandoffItems } from './photo-handoff.service';

const PHOTO_ROLES = [UserRole.ADMIN, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF, UserRole.SHIPPING_COORDINATOR];

/** 10/11/2026 — Ảnh bằng chứng (BE_MOBILE_CHECKLIST mục 4). */
@ApiTags('Proof Photos')
@ApiBearerAuth('JWT-auth')
@Features('packing', 'picking', 'shipping', 'order_groups', 'returns')
@Controller('proof-photos')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProofPhotosController {
  constructor(
    private readonly proofPhotos: ProofPhotosService,
    private readonly handoff: PhotoHandoffService,
  ) {}

  @Post('handoff')
  @Roles(...PHOTO_ROLES)
  @ApiOperation({
    summary: 'Tạo mã chụp bằng điện thoại (AOFP-525).',
    description:
      'Trả mã sống 10 phút + ảnh QR (data URL) trỏ tới trang /chup-anh/<mã> của web. Điện thoại quét QR, chụp và gửi ảnh lên không cần đăng nhập; web gọi GET /proof-photos/handoff/:token vài giây một lần để lấy link ảnh.',
  })
  async createHandoff(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreatePhotoHandoffDto, @Req() req: Request): Promise<CreatedHandoff> {
    // Link QR theo đúng trang web đang mở (trình duyệt gửi Origin, CORS đã lọc). Thiếu Origin hoặc web mở bằng
    // localhost (điện thoại không mở được) thì dùng FRONTEND_URL.
    const origin = req.headers.origin;
    const usable = typeof origin === 'string' && /^https?:\/\/[^/]+$/.test(origin) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin);
    const webOrigin = usable ? origin : (process.env.FRONTEND_URL ?? 'http://localhost:5173');
    return this.handoff.create(user.userId, dto.label ?? '', webOrigin, dto.kind, dto.max);
  }

  @Get('handoff/:token')
  @Roles(...PHOTO_ROLES)
  @ApiOperation({ summary: 'Ảnh / mã vạch điện thoại đã gửi theo mã nối (AOFP-525, AOFP-526).', description: 'Chỉ người tạo mã đọc được. 404 PROOF_PHOTO_HANDOFF_EXPIRED khi mã hết hạn.' })
  async handoffPhotos(@CurrentUser() user: AuthenticatedUser, @Param('token') token: string): Promise<HandoffItems> {
    return this.handoff.photosFor(user.userId, token);
  }

  @Put('handoff/:token/board')
  @Roles(...PHOTO_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Gửi danh sách cần quét cho điện thoại (AOFP-534).',
    description: 'Chỉ mã loại `scan`, chỉ người tạo mã. Điện thoại đọc lại qua GET /photo-handoff/:token (trường `board`). Ghi đè bảng cũ.',
  })
  async setHandoffBoard(@CurrentUser() user: AuthenticatedUser, @Param('token') token: string, @Body() dto: HandoffBoardDto): Promise<void> {
    await this.handoff.setBoard(user.userId, token, dto);
  }

  @Delete('handoff/:token')
  @Roles(...PHOTO_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Đóng mã nối điện thoại (AOFP-527).', description: 'Web bấm Xong / Ngắt. Điện thoại đang mở trang thấy mã hết hạn. Chỉ người tạo mã; mã không có thì bỏ qua.' })
  async revokeHandoff(@CurrentUser() user: AuthenticatedUser, @Param('token') token: string): Promise<void> {
    await this.handoff.revoke(user.userId, token);
  }

  @Post()
  @Roles(...PHOTO_ROLES)
  @UseInterceptors(FilesInterceptor('files', MAX_PROOF_PHOTOS, { limits: { fileSize: MAX_PROOF_PHOTO_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { files: { type: 'array', items: { type: 'string', format: 'binary' } } },
    },
  })
  @ApiOperation({
    summary:
      "Tải ảnh bằng chứng.", description: "Nhận 1–3 tệp JPG, PNG, WebP hoặc HEIC trong field files, mỗi ảnh tối đa 10 MB. Dùng URL trả về trong photo_urls cho các thao tác giao hàng, kiểm hàng hoàn, báo lỗi và niêm phong kiện. Ảnh đầu ra tối đa 1600 px. Trả 503 PROOF_PHOTO_NOT_CONFIGURED khi dịch vụ ảnh chưa được cấu hình.",
  })
  @ApiQuery({ name: 'purpose', required: false, enum: ['proof', 'receipt'], description: "`receipt` = ảnh phiếu nhập/phiếu giao hàng NCC (gửi kèm `document_photo_urls` khi nhập kho, mua vật liệu). `receipt` nhận thêm file PDF: lưu trang đầu thành ảnh JPG." })
  async upload(@UploadedFiles() files?: ProofPhotoFile[], @Query('purpose') purpose?: string): Promise<{ photos: UploadedProofPhoto[] }> {
    if (purpose !== undefined && purpose !== 'proof' && purpose !== 'receipt') {
      throw new AppException(PROOF_PHOTO_ERROR_CODES.INVALID_PURPOSE, 'purpose chỉ nhận "proof" hoặc "receipt".', HttpStatus.BAD_REQUEST);
    }
    const folder = purpose === 'receipt' ? RECEIPT_PHOTO_FOLDER : PROOF_PHOTO_FOLDER;
    return { photos: await this.proofPhotos.upload(files ?? [], folder) };
  }
}
