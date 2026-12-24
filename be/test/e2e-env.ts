// AOFP-312 — biến môi trường cho e2e, nạp TRƯỚC khi import AppModule (jest setupFiles).
// ConfigModule không ghi đè biến đã có, nên be/.env (có thể trỏ Atlas thật) không lọt vào.
// Mongo phải là replica set (transaction): `docker compose --profile local-db up -d mongodb`.
const uri = process.env.E2E_MONGODB_URI ?? 'mongodb://localhost:27017/optipackai_e2e?replicaSet=rs0&directConnection=true';
// Test xoá sạch DB này giữa các case — chặn chạy nhầm vào DB thật.
if (!/\/[^/?]*e2e[^/?]*(\?|$)/.test(uri)) throw new Error(`E2E_MONGODB_URI phải trỏ DB có chữ "e2e" trong tên: ${uri}`);
process.env.MONGODB_URI = uri;

const defaults: Record<string, string> = {
  JWT_ACCESS_SECRET: 'e2e-access-secret',
  JWT_REFRESH_SECRET: 'e2e-refresh-secret',
  TOKEN_ENCRYPTION_KEY: '0'.repeat(64),
  AURELLE_APP_KEY: 'e2e',
  AURELLE_APP_SECRET: 'e2e',
  AURELLE_REDIRECT_URI: 'http://localhost/e2e',
  LAZADA_APP_KEY: 'e2e',
  LAZADA_APP_SECRET: 'e2e',
  LAZADA_REDIRECT_URI: 'http://localhost/e2e',
  TIKTOK_APP_KEY: 'e2e',
  TIKTOK_APP_SECRET: 'e2e',
  GOOGLE_CLIENT_ID: 'e2e',
  MAIL_HOST: 'localhost',
  MAIL_USER: 'e2e@example.invalid',
  MAIL_PASSWORD: 'e2e',
  // Không gọi dịch vụ ngoài: CP-SAT tắt (BRKGA vẫn chạy), AI không có key → câu mẫu.
  PACKER_ENABLED: 'false',
  // Hãng GHN (kind=live trong DB) nhưng adapter mô phỏng — không gọi mạng.
  CARRIER_MODE: 'mock',
  AI_API_KEY: '',
  // Website đặt đơn xong bắn webhook tới backend ở cổng 3000 — chặn để test không chạm backend dev đang chạy.
  AURELLE_WEBHOOK_URL: 'http://127.0.0.1:9/e2e',
  CHOPHIEN_WEBHOOK_URL: 'http://127.0.0.1:9/e2e',
  // Chợ Phiên: khoá mặc định của website giả lập (lost-parcel.e2e-spec.ts bật nó ở cổng này).
  AURELLE_MOCK_PORT: '4199',
  CHOPHIEN_APP_KEY: '500123',
  CHOPHIEN_APP_SECRET: 'mock-secret',
  CHOPHIEN_SELLER_ID: '200000000201',
  CHOPHIEN_REDIRECT_URI: 'http://localhost/e2e',
  CHOPHIEN_AUTH_API_BASE_URL: 'http://127.0.0.1:4199/rest',
  CHOPHIEN_API_BASE_URL: 'http://127.0.0.1:4199/rest',
};
for (const [key, value] of Object.entries(defaults)) process.env[key] ??= value;
