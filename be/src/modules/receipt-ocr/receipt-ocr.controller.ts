import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { ScanReceiptDto } from './dto/scan-receipt.dto';
import { ReceiptOcrService, type ReceiptOcrScanView } from './receipt-ocr.service';
import { Features } from '../role-permissions/feature-scope';
import { ProofPhotosService, type StoredPhoto } from '../proof-photos/proof-photos.service';
import { RECEIPT_PHOTO_FOLDER } from '../proof-photos/proof-photo.util';

/** 11/11/2026 — đọc phiếu NCC bằng AI để đối chiếu số lượng khi nhập kho / mua vật liệu. */
@ApiTags('Receipt OCR')
@ApiBearerAuth('JWT-auth')
@Features('inventory', 'picking', 'packaging_materials')
@Controller('receipt-ocr')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReceiptOcrController {
  constructor(
    private readonly receiptOcr: ReceiptOcrService,
    private readonly proofPhotos: ProofPhotosService,
  ) {}

  @Post()
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      "Đọc ảnh phiếu NCC (OCR) → NCC, ngày, số phiếu, mã lô + các dòng { index, text, code, quantity, unit, match } + scanId. `match` = SKU khớp nhất (dò mã, rồi tên) kèm ô ở kho `warehouse_id`, null = không tìm thấy.", description: "KHÔNG cộng tồn. Gửi `ocr_scan_id` + `ocr_line_index` từng dòng khi lưu phiếu nhập / mua vật liệu để BE đối chiếu. Lỗi: 503 WH_RECEIPT_OCR_UNAVAILABLE, 503 WH_RECEIPT_OCR_FAILED → nhập tay (phân biệt bằng errorCode).",
  })
  async scan(@Body() dto: ScanReceiptDto, @CurrentUser() user: AuthenticatedUser): Promise<ReceiptOcrScanView> {
    return this.receiptOcr.scan(dto.photo_urls, user.userId, dto.warehouse_id);
  }

  @Get('photos')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiQuery({ name: 'cursor', required: false, description: '`nextCursor` của trang trước' })
  @ApiOperation({
    summary:
      "Ảnh phiếu NCC đã tải lên (thư mục optipack/receipts), mới nhất trước, 24 ảnh/trang → { photos: [{ url, createdAt, width, height }], nextCursor }.", description: "URL dùng thẳng cho `document_photo_urls` / POST /receipt-ocr. Lỗi: 503 PROOF_PHOTO_NOT_CONFIGURED, 503 PROOF_PHOTO_LIST_FAILED.",
  })
  async photos(@Query('cursor') cursor?: string): Promise<{ photos: StoredPhoto[]; nextCursor: string | null }> {
    const c = typeof cursor === 'string' && /^[A-Za-z0-9]{1,200}$/.test(cursor) ? cursor : undefined;
    return this.proofPhotos.listRecent(RECEIPT_PHOTO_FOLDER, c);
  }
}
