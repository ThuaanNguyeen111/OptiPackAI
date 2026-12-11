import { Body, Controller, Get, Param, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { NoFeatureGate } from '../role-permissions/feature-scope';
import { MAX_PROOF_PHOTO_BYTES, MAX_PROOF_PHOTOS } from './proof-photo.util';
import { PhotoHandoffService, type HandoffInfo } from './photo-handoff.service';
import { HandoffCodeDto } from './dto/handoff-code.dto';
import type { ProofPhotoFile } from './proof-photos.service';

/** AOFP-525 — trang chụp trên điện thoại: không đăng nhập, mã 10 phút là chìa khoá. */
@ApiTags('Proof Photos')
@NoFeatureGate('Điện thoại quét QR chụp ảnh, xác thực bằng mã ngắn hạn do người đã đăng nhập tạo')
@Throttle({ default: { limit: 120, ttl: 60000 } }) // quét liên tục ~1 mã/giây
@Controller('photo-handoff')
export class PhotoHandoffController {
  constructor(private readonly handoff: PhotoHandoffService) {}

  @Get(':token')
  @ApiOperation({ summary: 'Mã chụp còn dùng được không (AOFP-525).', description: 'Trả nhãn, số ảnh đã gửi và hạn. 404 PROOF_PHOTO_HANDOFF_EXPIRED khi hết hạn.' })
  @ApiQuery({ name: 'device', description: 'AOFP-527 — mã ngẫu nhiên của điện thoại (lưu ở trình duyệt). Điện thoại đầu tiên giữ mã; máy khác nhận 409 PROOF_PHOTO_HANDOFF_TAKEN.' })
  async info(@Param('token') token: string, @Query('device') device?: string): Promise<HandoffInfo> {
    return this.handoff.info(token, device);
  }

  @Post(':token/photos')
  @UseInterceptors(FilesInterceptor('files', MAX_PROOF_PHOTOS, { limits: { fileSize: MAX_PROOF_PHOTO_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { files: { type: 'array', items: { type: 'string', format: 'binary' } } } } })
  @ApiOperation({ summary: 'Điện thoại gửi ảnh theo mã (AOFP-525).', description: '1–3 ảnh mỗi lần, tối đa `max` ảnh mỗi mã (số chỗ ảnh còn trống của kiện lúc tạo mã, ≤ 10).' })
  @ApiQuery({ name: 'device', description: 'AOFP-527 — như GET :token.' })
  async add(@Param('token') token: string, @Query('device') device?: string, @UploadedFiles() files?: ProofPhotoFile[]): Promise<{ count: number; max: number }> {
    return this.handoff.add(token, device, files ?? []);
  }

  @Post(':token/codes')
  @ApiOperation({ summary: 'Điện thoại gửi 1 mã vạch vừa quét (AOFP-526).', description: 'Chỉ nhận với mã nối loại `scan`. Web của người tạo mã lấy về và ghi nhận như bắn súng quét.' })
  @ApiQuery({ name: 'device', description: 'AOFP-527 — như GET :token.' })
  async addCode(@Param('token') token: string, @Body() dto: HandoffCodeDto, @Query('device') device?: string): Promise<{ count: number; max: number }> {
    return this.handoff.addCode(token, device, dto.code);
  }
}
