import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SchedulerRegistry } from '@nestjs/schedule';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { isSwaggerEnabled } from './common/utils/swagger-enabled.util';
import { isBackgroundJobsDisabled, stopBackgroundJobs } from './common/utils/background-jobs.util';

async function bootstrap(): Promise<void> {
  // rawBody: true — BẮT BUỘC cho webhook AURELLE (marketplace-webhooks/):
  // chữ ký HMAC (Mục 8.1 AURELLE_MARKETPLACE_DESIGN.md) tính trên BODY
  // GỐC (Buffer, chưa qua JSON.parse) — Nest tự lưu vào `req.rawBody` khi
  // bật cờ này, KHÔNG cần middleware `express.raw()` thủ công.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  // AOFP-338 F-50 — chỉ tin X-Forwarded-For từ proxy trong mạng nội bộ (nginx, ingress): throttle đếm theo IP
  // khách thật thay vì IP proxy (mọi người chung 1 bộ đếm), và khách gọi thẳng không giả IP được.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');

  app.use(helmet());
  app.use(compression());

  const configuredCorsOrigins = process.env.CORS_ORIGIN
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const corsOrigins = configuredCorsOrigins?.length
    ? configuredCorsOrigins
    : ['http://localhost:5173'];
  // Dev: storefront AURELLE (3001) + shop 2 (3002, AOFP-394).
  if (process.env.NODE_ENV !== 'production') {
    for (const dev of ['http://localhost:3001', 'http://localhost:3002']) if (!corsOrigins.includes(dev)) corsOrigins.push(dev);
  }
  app.enableCors({ origin: corsOrigins, credentials: true });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, 
      forbidNonWhitelisted: true, 
      transform: true,
    }),
  );

  // Chuẩn hóa MỌI response lỗi (kể cả lỗi ValidationPipe phía trên và
  // lỗi không lường trước) về đúng 1 hình dạng có error_code — xem
  // common/filters/global-exception.filter.ts
  app.useGlobalFilters(new GlobalExceptionFilter());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('OptiPack AI API')
    .setDescription(
      'AI-Assisted Omnichannel Order Fulfillment and Packaging Optimization System',
    )
    .setVersion('1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'JWT-auth',
    )
    .build();
  // Swagger: luôn bật khi chạy dev; production mặc định TẮT (không lộ bản đồ API
  // ra ngoài), bật lại bằng SWAGGER_ENABLED=true (VD server demo cho FE xem API).
  if (isSwaggerEnabled(process.env)) {
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  // Nhận SIGTERM/SIGINT (deploy, k8s đổi pod) → Nest đóng app gọn gàng: ngừng
  // nhận kết nối mới, chạy onModuleDestroy (Redis, Mongo, interval...) thay vì
  // bị tắt ngang giữa lúc đang ghi.
  app.enableShutdownHooks();

  // 21/12/2026 — BE máy dev chung DB với server: DISABLE_BACKGROUND_JOBS=true thì dừng mọi cron (cron được
  // đăng ký lúc init) để không tranh việc nền với server. Xem common/utils/background-jobs.util.ts.
  await app.init();
  if (isBackgroundJobsDisabled(process.env)) stopBackgroundJobs(app.get(SchedulerRegistry), new Logger('BackgroundJobs'));

  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
