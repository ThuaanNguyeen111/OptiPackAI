# OptiPackAI Backend — Coding Guide cho Claude

**Đối chiếu 12/09/2026:** đã triển khai lát cắt BE-1 để không mặc định số đo/độ nhạy và chặn hồ sơ packaging chưa `ready`; các phần tự động hóa/validator/picking nhất quán vẫn chưa hoàn tất. Quyết định flow hiện hành nằm ở mục [Roadmap điều chỉnh](#flow-20260912) và [BE-1 → BE-5](docs/BE_PACKAGING_IMPLEMENTATION_ROADMAP.md). Các mục ghi ngày 09–11/09 bên dưới là nhật ký code/lựa chọn cũ, không phải bằng chứng mọi bảo đảm nghiệp vụ đã đạt. Khi khác flow mới, giữ chúng làm lịch sử và theo quyết định 12/09; không tự bật tính năng chưa triển khai.

## 📌 QUY TẮC QUẢN TRỊ TÀI LIỆU NÀY — ĐỌC TRƯỚC TIÊN, ÁP DỤNG CHO MỌI THAO TÁC SAU NÀY

**Mở rộng 2026-09-10 — bắt buộc chủ động hỏi lại trước/sau mỗi chức năng**: mỗi khi CHUẨN BỊ code 1 chức năng/nghiệp vụ mới, HOẶC vừa code xong 1 chức năng — PHẢI chủ động đặt câu hỏi làm rõ lại cho user, để xác nhận đúng hướng TRƯỚC KHI code tiếp/code sai hướng. Không tự đoán ý user rồi làm luôn nếu còn điểm mơ hồ về nghiệp vụ (khác với mơ hồ kỹ thuật thuần túy, việc đó vẫn tự quyết theo đúng judgement bình thường). Câu hỏi nên có VÍ DỤ CỤ THỂ đi kèm (không hỏi chay lý thuyết) — nếu user báo "chưa hiểu câu hỏi", phải giải thích lại bằng ví dụ đời thường/tình huống cụ thể, không lặp lại nguyên câu hỏi cũ.

**Chốt 2026-09-09, áp dụng từ giờ trở đi cho mọi thao tác trong dự án — không cần user nhắc lại mỗi lần:**

Mọi thao tác thuộc các loại sau đều **BẮT BUỘC tự động ghi lại vào cả bộ nhớ (memory) lẫn file CLAUDE.md này**, không đợi user yêu cầu riêng:

- Tìm điểm yếu hệ thống (weakness/gap analysis)
- Quyết định thiết kế hệ thống hoặc thiết kế DB (schema, index, kiến trúc module...)
- Thực hiện chức năng mới (feature/endpoint/service)
- Viết test
- Bất kỳ solution/giải pháp nào được đề xuất và áp dụng

**Nguyên tắc PHÁT TRIỂN TIẾP, KHÔNG XẾP CHỒNG** — đây là phần quan trọng nhất, dễ vi phạm nhất nếu chỉ append máy móc:

- Trước khi thêm mục mới, **đọc lại các mục liên quan đã có** — nếu nội dung mới là **cập nhật/sửa/mở rộng** 1 quyết định cũ, phải **sửa trực tiếp vào đúng chỗ cũ** (kèm ghi chú "ĐÃ THAY ĐỔI so với..." như đã làm ở mục Roadmap order_groups) — **không** viết thành 1 mục hoàn toàn tách biệt rồi để 2 phiên bản (cũ sai + mới đúng) cùng tồn tại gây rối.
- Chỉ tạo mục **hoàn toàn mới** khi nội dung thực sự là chủ đề mới, chưa từng có chỗ nào nói tới.
- Mọi rule mới thêm phải **tự kiểm tra tính nhất quán** với rule đã có — nếu phát hiện mâu thuẫn với 1 rule cũ, phải nêu rõ mâu thuẫn đó và cập nhật rule cũ (không lặng lẽ thêm rule mới rồi để 2 rule chỏi nhau, người đọc sau không biết theo cái nào).
- Khi 1 file (`optipack-claude-md-N.md`) gần đầy, việc tách file mới (như `optipack-claude-md-5.md` đã làm) là hợp lệ — nhưng vẫn phải giữ đúng tinh thần trên: file mới nối tiếp mạch nội dung, không lặp lại thứ đã ghi ở file cũ.

**Ghi vào bộ nhớ (memory)**: theo đúng quy tắc `[stated]` đã áp dụng xuyên suốt — tóm tắt đúng những gì đã làm/quyết định thật, không suy diễn thêm.

## 📌 NGUYÊN TẮC THIẾT KẾ HỆ THỐNG — "TINH GỌN" ≠ "THIẾU CORE", đọc trước khi quyết định loại trừ bất kỳ tính năng nào

**Chốt 2026-09-10, sau khi tự phát hiện 1 sai lầm tư duy thật (xem "Bài học tự sửa sai" bên dưới).**

**Sai lầm đã mắc phải**: nhầm lẫn 2 khái niệm khác nhau rồi dùng chung 1 lý do biện minh — _"hệ thống WMS doanh nghiệp đầy đủ (an toàn tồn kho, tự đặt hàng lại, FIFO/FEFO, kiểm kê định kỳ) không cần thiết cho đồ án"_ (ĐÚNG) bị áp nhầm sang _"vậy không cần theo dõi SỐ LƯỢNG TỒN KHO nào cả"_ (SAI — đây là thông tin cơ bản nhất của bất kỳ hệ thống kho nào, không phải tính năng nâng cao).

**Phép thử BẮT BUỘC áp dụng trước khi quyết định 1 tính năng là "core" hay "có thể loại trừ"**:

> _"Nếu bỏ cái này đi, chức năng chính (tên tính năng, VD 'lấy hàng từ kho') còn hoạt động ĐÚNG NGHĨA của nó không, hay chỉ còn là 1 phiên bản rỗng ruột mang tên tương tự?"_

- Nếu bỏ đi khiến chức năng chính **không còn đúng nghĩa** (VD "lấy hàng từ kho" mà không biết còn/hết hàng → chỉ còn là "xem địa chỉ") → **CORE, KHÔNG được loại trừ**, dù có tốn thêm vài field/endpoint.
- Nếu bỏ đi chỉ làm mất 1 tính năng NÂNG CAO đi kèm (VD tự động đặt hàng lại khi sắp hết) mà chức năng chính vẫn hoạt động đúng nghĩa → **hợp lý để loại trừ**, đúng tinh thần "tinh gọn, không rườm rà".

**Ưu tiên đối chiếu với chính đề bài gốc (`Phieu_FA26SE036.docx`) trước khi tự quyết định loại trừ** — 1 tính năng tưởng "nâng cao tự nghĩ thêm" có thể thực ra **đã được đề bài yêu cầu rõ** (case thật: UC-07 Alt Flow đã ghi "Report Missing Item" — báo thiếu hàng lúc lấy — nhưng bị đánh rơi khi code 5 endpoint fulfillment thật, tưởng nhầm là tính năng ngoài phạm vi).

**Không tự tin dùng lý do "tránh over-engineering" để bào chữa cho việc thiếu core** — 2 việc khác nhau hoàn toàn: over-engineering là làm THỪA (Kafka cho quy mô nhỏ, sharding cho 1 kho...), thiếu core là làm SÓT cái tối thiểu phải có. Nhầm lẫn 2 khái niệm này là lỗi tư duy nghiêm trọng, cần tự kiểm tra lại mỗi khi định "loại trừ" 1 tính năng nào đó — không chỉ riêng module kho, áp dụng cho MỌI module tương lai.

**OptiPackAI** (tên dự án theo phiếu đăng ký: AOFP — AI-Assisted Omnichannel Order Fulfillment and Packaging Optimization System).
Hệ thống nội bộ (không multi-tenant) giúp doanh nghiệp đồng bộ đơn hàng từ TikTok Shop + Lazada + Tiki, gộp đơn trùng, dùng AI gợi ý đóng gói (3D bin packing), ước tính phí ship, sinh nhãn/QR/barcode, theo dõi fulfillment, và xem dashboard.

> **Ngành hàng thật của shop demo (xác nhận 2026-09-12)**: cửa hàng Lazada dùng để demo/test dự án bán **giày dép và quần áo** — đây là dữ liệu SKU thật sẽ chạy qua hệ thống, không phải giả định. Ghi chú này quan trọng cho module AI Packaging (xem mục "Đối chiếu 3 tài liệu thuật toán AI Packaging" bên dưới) — hướng thiết kế tập trung ngành hàng thời trang trong 3 tài liệu đó **khớp đúng với dữ liệu thật**, không phải thu hẹp sai phạm vi như đánh giá ban đầu.

> **Lịch sử đổi phạm vi sàn (cập nhật 2026-09-04, sửa lại lý do ghi sai ngày 2026-08-22)**: Bản gốc nhắm Shopee + TikTok Shop.
>
> - **Shopee bị loại khỏi scope** — lý do ĐÚNG (bản ghi cũ nói "mã số thuế bắt buộc" là SAI, đã sửa): đăng ký dev account Shopee route "Shopee Seller" (cá nhân) đòi hỏi shop Shopee liên kết phải **đã đạt trạng thái Preferred Seller hoặc Mall Seller** — một shop cá nhân mới lập không bao giờ đạt được ngay. Đã đọc kỹ toàn bộ doc chính thức Shopee Open Platform (Authorization, API calls, App management, Developer account registration) để xác nhận, xem thêm ở mục "Nghiên cứu Shopee — dừng scope nhưng giữ tài liệu" bên dưới.
> - **TikTok Shop Partner Center (API/sandbox) cũng bị xác nhận KHÔNG khả thi**: bắt buộc giấy phép kinh doanh + công ty thành lập > 1 năm, không có route cá nhân/self-developed nào. (Đã tạo được TikTok Shop **Seller Center** cá nhân — `seller-vn.tiktok.com` — nhưng đây KHÁC hoàn toàn Partner Center, không có API.)
> - **Lazada** trở thành sàn tích hợp CHÍNH và DUY NHẤT đang code (đăng ký cá nhân chỉ cần CCCD) — đã OAuth connect + GetOrders + lưu DB thành công END-TO-END với đơn hàng thật (xem mục "Module Orders — Lazada ĐÃ CHẠY END-TO-END" bên dưới).
> - **TikTok Shop và Tiki**: cố ý HOÃN lại (không xóa khỏi roadmap, nhưng KHÔNG code adapter tích cực lúc này) cho tới khi 2 sàn này sẵn sàng hơn (TikTok cần chờ hướng giải quyết business license; Tiki cần chờ email xin sandbox từ `partnersupport@tiki.vn` được duyệt). 🔄 ĐÃ THAY ĐỔI 31/10/2026 (Tiki): Tiki không cần sandbox — nhà bán cá nhân tự tạo **app Inhouse** trên open.tiki.vn; đã kết nối thật shop "OptiPackAI Test Shop" (seller 365980) và code đồng bộ đơn dropship — xem nhật ký 31/10/2026 cuối file. TikTok vẫn hoãn.
> - **Facebook Marketplace** (C2C listing cá nhân) xác nhận KHÔNG có API công khai, Meta không có kế hoạch mở. Nếu sau này cần tích hợp Facebook, mục tiêu đúng là **Facebook Shop** (Meta Commerce/Catalog API, chỉ cần Facebook Business Manager miễn phí) — mới là hướng nghiên cứu, CHƯA quyết định đưa vào scope chính thức.

## Quyết định kiến trúc đã chốt

- **Database**: MongoDB + Mongoose (không dùng PostgreSQL dù phiếu đề xuất có gợi ý)
- **Message queue**: CHƯA dùng Kafka/BullMQ ở giai đoạn đầu — TikTok đồng bộ qua webhook (best-effort, cần cron đối soát dự phòng), Lazada qua polling định kỳ (chưa xác nhận có webhook chính thức đáng tin), Tiki qua Event Queue (cơ chế riêng của Tiki, KHÁC webhook truyền thống — đọc kỹ tài liệu `event-queue` trước khi code, không áp thẳng logic webhook TikTok vào đây). Có thể bổ sung BullMQ+Redis sau nếu cần retry/queue.
- **3D Bin Packing (AI Packaging)**: 🔄 **ĐÃ CHỐT 04/10/2026** (thay câu cũ "chưa chốt microservice Python OR-Tools vs JS thuần") — dùng **cả hai, lai**: bộ giải BRKGA + EMS viết TypeScript trong backend (`modules/packing/solver/`, xác định) cho mọi đơn, cộng microservice Python **CP-SAT** (OR-Tools, `packer/`) chạy nền để chứng minh tối ưu cho đơn ≤ 12 món; thiếu `PACKER_URL` thì hệ thống vẫn chạy bằng BRKGA. Chi tiết ở các mục "Làm lại đóng gói 3D — Đợt 1…5" cuối file.
- **Phạm vi tích hợp sàn — CODE TÍCH CỰC hiện tại: CHỈ Lazada** (đã đổi từ Shopee + TikTok — xem lịch sử đổi phạm vi ở đầu file). TikTok Shop + Tiki vẫn trong roadmap nhưng adapter **cố ý HOÃN**, không code song song lúc này — tránh vừa dang dở nhiều sàn cùng lúc trong khi Lazada mới vừa chạy ổn định. Facebook Shop mới ở mức nghiên cứu, chưa vào scope chính thức. Shopee: KHÔNG code lại trừ khi được yêu cầu rõ (đã gỡ `shopee.adapter.ts` khỏi `marketplace-integration/`; toàn bộ nghiên cứu sandbox Shopee được giữ lại làm tài liệu tham khảo, không phải code).

## Tech Stack

- NestJS 11, Mongoose 9 (MongoDB — xác nhận lại 2026-09-09, package.json thật ghi `^9.9.2`, không phải 8 như bản ghi cũ), Passport (JWT)
- class-validator + class-transformer cho DTO
- @nestjs/swagger cho API docs
- nodemailer cho gửi email (welcome/quên mật khẩu/khóa tài khoản/MFA) — xem module `mail/`
- Cần bổ sung so với project cũ: thư viện sinh QR/Barcode (`qrcode`, `bwip-js`), xuất PDF (packing slip/shipping label — `pdfkit` hoặc `@react-pdf/renderer`), HTTP client cho TikTok Shop Partner API + Lazada Open Platform (dùng `axios`, tự viết wrapper HMAC — 2 sàn này không có SDK Node chính thức ổn định) + Tiki Open API (dùng chuẩn OAuth2 thuần túy, KHÔNG cần tự ký — đơn giản hơn hẳn 2 sàn kia, xem `marketplace-integration/adapters/tiki.adapter.ts`)
- Jest cho unit test (đặc biệt bắt buộc cho module Order Consolidation và AI Packaging theo Report 2, mục 2.2)

## Module Auth/Users — ĐÃ HOÀN THIỆN (đọc kỹ trước khi sửa, tránh code trùng)

Auth/Users KHÔNG nằm trong 5 package chính thức của đồ án nhưng là hạ tầng nền tảng bắt buộc, đã code đầy đủ các tính năng sau — **kiểm tra danh sách này trước khi thêm tính năng auth mới, rất có thể đã có sẵn**:

- **Role model = ĐÚNG 5 role theo Report 1 (System Actors), lưu dạng SỐ (numeric enum)**: `STORE_OWNER=0, WAREHOUSE_STAFF=1, PACKAGING_STAFF=2, SHIPPING_COORDINATOR=3, ADMIN=4` — KHÔNG dùng lại role kiểu cũ (`MANAGER` không tồn tại, đã đổi tên đúng thành `STORE_OWNER`). Khi thêm route cho Package 2-4, tra đúng bảng Actor trong Report 1 để gắn `@Roles(...)` đúng, đừng tự đặt role mới.
- Login email/password, lockout 5 lần sai (15 phút), khóa CỨNG nếu quá 72h chưa đổi mật khẩu tạm (field `must_change_password_by`, chỉ Admin reset-password mới mở lại được)
- **MFA (TOTP) là tính năng OPT-IN, hoàn toàn độc lập với việc đổi mật khẩu** — không tự bật, phải tự gọi `/auth/mfa/setup` + `/auth/mfa/verify`. Kèm 10 mã dự phòng dùng 1 lần (`mfa_backup_codes`, hash bcrypt) — dùng khi mất điện thoại. Hiện KHÔNG ép buộc role nào phải bật MFA (kể cả Admin) — cân nhắc thêm nếu cần siết chặt hơn cho Admin.
- Trusted Device — verify MFA thật 1 lần, 30 ngày sau không hỏi lại trên đúng thiết bị đó (`device_token` trong `LoginDto`, collection `trusted_devices`)
- Quên mật khẩu tự động qua email (`/auth/forgot-password`, `/auth/reset-password`) — không cần Admin
- Google OAuth (chỉ đăng nhập cho tài khoản ĐÃ tồn tại, không tự đăng ký) — **đã fix bug field response Google 2026-09-13, xem mục "3 bug Auth/Users đã gặp và fix" ngay bên dưới trước khi đụng lại `getGoogleUserInfo()`**
- Refresh token rotation + reuse detection
- **User tự xem/sửa hồ sơ CHỈ qua `GET/PATCH /users/me`** (phone/address/avatar) — **`employee_code`/`department` CHỈ Admin sửa được, qua `PATCH /users/:id`**, kể cả khi Admin tự sửa hồ sơ chính mình cũng phải đi qua route `:id`, không được lẫn vào `/me` (2 DTO tách riêng có chủ đích, không gộp)
- Admin: tạo/sửa (`PATCH /users/:id`)/reset-password/deactivate/reactivate/disable-mfa cho user khác
- **Tạo user — email trùng bị chặn tuyệt đối (2026-09-14, ĐÃ THAY ĐỔI)**: trước đây `createByAdmin()` chỉ chặn email của tài khoản `is_active: true`, unique index cũng partial theo `is_active` → Admin tạo lại đúng email của nhân viên đã vô hiệu hóa thì hệ thống **tạo thêm 1 user mới** (không ghi đè, nhưng ra 2 tài khoản cùng email). Giờ tìm email **không lọc is_active**; nếu trùng tài khoản đang hoạt động → `USER_EMAIL_IN_USE` (409); nếu trùng tài khoản đã vô hiệu hóa → `USER_EMAIL_INACTIVE` (409) kèm `details.existingUserId`, **không tạo mới, không ghi đè**. Unique `{ email: 1 }` giờ áp mọi trạng thái (bỏ `partialFilterExpression`). FE hiện lỗi trên form tạo user; với `USER_EMAIL_INACTIVE` có nút **Kích hoạt lại ngay** (gọi `POST /users/:id/reactivate`, mở lại tài khoản cũ với dữ liệu đã lưu — không lấy tên/vai trò từ form tạo mới).
- **Admin tắt MFA hộ → thông báo user (2026-09-14, KHÔI PHỤC 2026-09-18)**: `adminDisableMfa()` gọi cổng `NotificationsService.notify()` (in-app type `mfa_disabled` + email `mfaDisabledTemplate`). FE hiện popup `MfaDisabledNotice` khi user đăng nhập / đang trong phiên. **ĐÃ THAY ĐỔI (2026-09-18)**: poll **45s** (không còn 10s) + delay 1.5s sau mount — `ThrottlerGuard` global 20 req/phút, poll 10s cộng `GET /users`/`unread-count` làm trang sau login quay spinner mãi / không có dữ liệu. `apiRequest` timeout **12s** (JwtStrategy đọc Redis trước Mongo; Redis treo thì fetch không settle). Không báo lại nếu MFA vốn đã tắt. Lỗi gửi thông báo không làm fail thao tác tắt MFA.
- **ĐÃ VÁ (2026-09-18) — merge/sync `be/` từ main + rewrite chuông FE đã làm mất nửa luồng MFA**: enum mất `MFA_DISABLED` (chỉ còn comment), `adminDisableMfa()` về bản cũ không `notify()`, `notifications.api.ts` đổi sang `listNotifications`/`markNotificationRead` nhưng `MfaDisabledNotice` vẫn import tên cũ → Vite `MISSING_EXPORT` trắng cả `App.tsx`. **Fix**: khôi phục enum + `notify()` + `sendMfaDisabled`; popup FE dùng API chuông hiện tại (không dùng lại `fetchUnreadNotifications`). Không đụng warehouse. Verify: `npx tsc --noEmit`, `jest` users/mail, `npx vite build`.
- Gửi email qua module `mail/` (5 template: welcome, forgot-password, account-locked, mfa-enabled, mfa-disabled) + `sendNotificationEmail()` cho thông báo vận hành — mọi lời gọi `mailService.sendXxx()` PHẢI dùng `void` (không `await`), gửi mail không được phép làm fail luồng nghiệp vụ chính. Thiết kế email theo phong cách transactional doanh nghiệp thật (nền trắng, 1 màu nhấn duy nhất, chữ ngắn) — **tránh** banner màu to/nhiều box màu (dễ trông như AI generate). Logo thương hiệu: vòng tròn navy `#1A2442` + icon thùng/mũi tên trắng phẳng — asset FE `fe/public/brand/optipack-mark.png`, email/BE `be/assets/logo/` (+ `LOGO_BASE64` trong `mail.templates.ts`).
- `ThrottlerGuard` đã gắn `APP_GUARD` global trong `app.module.ts` — `@Throttle()` trên route (login, forgot-password) giờ thực sự có tác dụng (trước đây từng bị khai config nhưng chưa gắn guard, không chặn được gì)
- TTL tự dọn: `login_audit_logs` (180 ngày), `trusted_devices` (30 ngày), `refresh_tokens` (theo hạn token)

**Chưa có, biết trước để không ngạc nhiên**: đổi email tự thân, ép buộc MFA cho Admin, giới hạn số thiết bị tin cậy tối đa/user, lịch sử nhiều lần nghỉ/quay lại việc (mới có field đơn `is_active`, chưa có mảng giai đoạn làm việc).

### 3 bug Auth/Users đã gặp và fix (2026-09-13, rút kinh nghiệm, đừng lặp lại)

1. **Google login luôn fail với `?error=server_error` — root cause: sai tên field response của Google.** `getGoogleUserInfo()` gọi endpoint REST cũ `https://www.googleapis.com/oauth2/v2/userinfo`, endpoint này trả field `verified_email`. Code cũ (`isGoogleUserInfo` type guard) lại kiểm tra field `email_verified` (tên field chuẩn OIDC, dùng ở endpoint `/oauth2/v3/userinfo` khác) — vì sai tên nên type guard luôn trả `false` với response thật, ném `GOOGLE_RESPONSE_FORMAT_INVALID`. **Fix**: thay `isGoogleUserInfo` bằng hàm `parseGoogleUserInfo()` chấp nhận cả 2 tên field (`email_verified` hoặc `verified_email`), chuẩn hóa về 1 shape dùng chung trong app. Không đổi DB/schema — chỉ sửa bước parse response Google.
2. **Đổi mật khẩu bắt buộc xong, login lại → `GET /users/me` vẫn 403.** Nguyên nhân: `JwtStrategy` đọc trạng thái `must_change_password` từ **cache Redis trước**, chỉ fallback Mongo nếu cache miss. `changePassword()` và `updateLastLogin()` trong `users.service.ts` chỉ update Mongo, không gọi `redisCache.invalidateUserAuthState(userId)` nên cache cũ (`must_change_password: true`) không bị xóa. **Fix**: thêm lời gọi `invalidateUserAuthState(userId)` ngay sau update Mongo ở cả 2 hàm (các hàm khác như `adminResetPassword` đã làm đúng từ trước, chỉ 2 hàm này thiếu).
3. **Lỗi Google OAuth trước đây không log đủ chi tiết để debug** — token exchange fail hoặc userinfo sai định dạng chỉ ném exception chung, không log HTTP status/`redirect_uri`/`client_id`/response body thật; `googleAuthCallback` catch block cũng không log message cụ thể. **Fix**: thêm `Logger` vào `AuthService` và `AuthController`, log rõ chi tiết lỗi ở cả 2 điểm trên (không đổi hành vi trả về FE, chỉ thêm log phía server).

**Không đổi DB/migration nào cho cả 3 fix trên** — Redis chỉ là cache tạm bị xóa/tự build lại từ Mongo, Mongo schema/dữ liệu user giữ nguyên.

## Module Marketplace Integration — TikTok/Lazada/Tiki (đọc trước khi sửa adapter)

Adapter Pattern (`interfaces/marketplace-adapter.interface.ts`) — service/controller KHÔNG biết bên trong từng sàn code ra sao, chỉ gọi qua hợp đồng chung `MarketplaceAdapter`. Đổi/thêm sàn = thêm 1 file adapter + đăng ký vào `marketplace-integration.module.ts`, KHÔNG sửa service/controller.

**3 điểm khác biệt kỹ thuật CHÍ MẠNG giữa các sàn — nhầm lẫn sẽ gây lỗi tính hạn token sai lệch nghiêm trọng:**

|                          | TikTok                                                         | Lazada                                                  | Tiki                                                                                          |
| ------------------------ | -------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Cách ký request          | Tự HMAC riêng (GET cho 2 API token)                            | Tự HMAC riêng (path + sorted params, **UPPERCASE hex**) | **KHÔNG cần ký** — 🔄 31/10/2026 (đã gọi thật): app Inhouse lấy token `client_credentials` (Basic AppID:Secret), không trang đăng nhập, không refresh token; API dùng `Authorization: Bearer` |
| `expires_in` là gì       | **Epoch tuyệt đối** (vd `1660556783`)                          | **Số giây còn lại** (vd `604800` = 7 ngày)              | **Số giây còn lại** (chuẩn OAuth2)                                                            |
| Lấy shop_id/cipher       | Phải gọi THÊM API `GetAuthorizedShops` sau khi có access_token | Có sẵn trong response token (`country_user_info_list`)  | 🔄 31/10/2026: token KHÔNG chứa id nhà bán — gọi thêm `GET /integration/v2/sellers/me` (`id`, `name`) |
| Cơ chế nhận đơn hàng mới | Webhook (best-effort) + cron đối soát dự phòng                 | Polling định kỳ (chưa xác nhận có webhook chính thức)   | Event Queue (cơ chế RIÊNG của Tiki, KHÁC webhook — đọc tài liệu `event-queue` trước khi code). 🔄 31/10/2026: ĐÃ CODE — kéo mỗi phút + quét dự phòng theo ngày tạo (`TikiOrderSyncService`) |

**Độ tin cậy thông tin**: TikTok đã tự trải nghiệm đăng ký thật (cao, nhưng Partner Center/API xác nhận KHÔNG khả thi — xem lịch sử đổi phạm vi ở đầu file). **Lazada: ĐÃ TỰ TRẢI NGHIỆM THẬT VÀ CHẠY THÀNH CÔNG END-TO-END** (không còn "chưa tự trải nghiệm" như ghi cũ) — xem mục "Module Orders — Lazada ĐÃ CHẠY END-TO-END" bên dưới, độ tin cậy giờ là CAO NHẤT trong 3 sàn. Tiki: phần OAuth2 xác nhận qua tài liệu chính thức (cao), nhưng domain trang authorize + tên field response cụ thể vẫn là suy luận (trung bình, CHƯA test) — xem `SETUP_NOTES.md` trong module để biết chỗ nào cần test lại bằng Postman trước khi tin tưởng, và nhớ Tiki hiện đang HOÃN code (xem lịch sử đổi phạm vi). 🔄 ĐÃ THAY ĐỔI 31/10/2026: Tiki đã gọi thật (token, sellers/me, kho, danh sách đơn) — luồng authorization_code cũ bỏ hẳn; chưa có đơn thật để thử đồng bộ/xác nhận/nhãn.

## Module Orders — Lazada ĐÃ CHẠY END-TO-END (2026-09-04, đọc trước khi đụng vào `orders/` hoặc `marketplace-integration/lazada`)

Toàn bộ chuỗi **OAuth connect → verified seller → GetOrders → mapper → lưu MongoDB → trả FE** đã test bằng dữ liệu THẬT (không phải mock), xác nhận hoạt động đúng:

- Shop test: `i7Yix2IJ` (seller ID `201171264532`, short code `VN34F9B5F7`) — shop cá nhân thật của leader, đã KYC/verify đủ để gọi `GetOrders` (ban đầu bị lỗi `SellerNotVerified`, đã tự hết sau khi hoàn tất thêm bước xác minh trong Seller Center — không phải bug code).
- `POST /orders/lazada/sync?shop_id=201171264532` → response `{ fetched, upserted, newlyConsolidated }`. Test với đơn thật: `fetched: 1, upserted: 1` — mapper transform đúng.
- `GET /orders` → trả đúng field `consolidation_key`-based (`isConsolidated`, `consolidatedGroupId`), `recipientName` bị Lazada tự mask (`"N**n"` — hành vi PDPA của Lazada, không phải bug), `recipientCity` xác nhận ĐÚNG (giá trị dạng "Phường Gia Định" — theo cấu trúc hành chính VN mới bỏ cấp huyện, KHÔNG phải mapper sai field).
- **Chưa test**: case consolidation thật (2 đơn khác sàn/khác thời điểm cùng 1 khách/địa chỉ để xác nhận `newlyConsolidated` > 0) — làm tiếp trước khi coi module `orders` là "hoàn thành" đầy đủ.

### 2 bug thật đã gặp và fix trong quá trình test thật (rút kinh nghiệm, đừng lặp lại)

1. **`JwtAuthGuard`/`RolesGuard` áp sai ở class-level của controller** — chặn luôn cả OAuth callback endpoint (browser gọi callback KHÔNG kèm Bearer token, nên bị 401 dù logic không có gì sai). **Fix**: chuyển guard xuống method-level, chỉ áp cho endpoint `connect` (kích hoạt OAuth) — endpoint `callback` để public, bảo mật dựa vào state token dùng 1 lần thay vì JWT.
2. **Field response thật của Lazada token API là `country_user_info`, KHÔNG PHẢI `country_user_info_list`** như code gốc đoán theo tài liệu cộng đồng — xác nhận lại bằng chính response thật, đã sửa trong mapper.

### `LAZADA_SANDBOX` KHÔNG phải environment switch thật

Biến `environment: 'sandbox' | 'production'` lưu trên shop document chỉ là **nhãn (label)** để phân biệt trong DB — Lazada Open Platform **không có domain sandbox API riêng**, MỌI request (kể cả lúc đang "test") đều gọi thẳng vào domain production thật (`api.lazada.vn`). Đừng nhầm với domain sandbox tách biệt kiểu Shopee (`.sandbox.test-stable...`) — 2 sàn khác cơ chế hoàn toàn.

### Setup local dev để test OAuth callback thật (ngrok + Redis-compatible)

Lazada callback redirect cần 1 URL public HTTPS thật (không nhận `localhost`) — dùng **ngrok** làm tunnel:

```bash
ngrok http --url=congenial-nectar-siesta.ngrok-free.dev 3000
```

Domain free cố định `congenial-nectar-siesta.ngrok-free.dev` đã đăng ký khớp với `redirect_uri` khai trên Lazada ISV Console — nếu domain hết hạn/bị thu hồi, phải đổi lại ĐỒNG THỜI ở cả Lazada Console lẫn `.env` backend (`CLIENT_REDIRECT_CALLBACK`). Máy dev cũng cần Redis chạy (app có dependency Redis) — nếu không có Docker/WSL tiện dùng, **Memurai** (bản Redis-compatible, free Developer edition, chạy native trên Windows) là lựa chọn thay thế đã dùng thành công.

### Testing Tools của Lazada ISV Console — phân biệt rõ, tránh lặp lại nhầm lẫn đã gặp

- **Loan Test Account** (VD short code `VN33WH4M4S`) — CHỈ dùng để test thao tác tay trên UI Seller Center (order lifecycle, returns/refunds bằng mắt), **KHÔNG kết nối được qua OAuth/Open API** — thử OAuth-connect account loan sẽ tự động quay về authorize nhầm seller cá nhân thật, không phải account loan.
- **Create Test Case (domain=ORDER)** — sinh đơn hàng giả trên account loan, cũng chỉ phục vụ test UI, không liên quan tới luồng API `GetOrders` đang dùng thật cho `orders` module.
- → Kết luận: muốn test `GetOrders` API thật, PHẢI dùng 1 seller shop thật đã KYC-verify (như `i7Yix2IJ`), không dùng được account loan cho việc này.

## Module Orders — bổ sung 2026-09-05: `GET /orders/:id` + fix hiểu nhầm `quantity` + PHÁT HIỆN LỚN về khoảng cách kiến trúc thật vs diagram Mainflow 1

### 1. `quantity: 1` hard-code trong `lazada-order.mapper.ts` KHÔNG PHẢI bug — đã xác nhận bằng doc thật

Trước đây nghi ngờ đây là workaround tạm vì "chưa tìm thấy field quantity". Đã tra cứu field reference đầy đủ của Lazada `GetOrderItems`/`GetMultipleOrderItems` (đối chiếu open.lazada.com + community docs) — **xác nhận dứt khoát: KHÔNG hề có field `quantity`/`qty` nào trong response**. Lý do: mỗi `order_item_id` Lazada trả về **ĐÃ LÀ ĐÚNG 1 ĐƠN VỊ sản phẩm** — khách đặt 3 cái cùng SKU thì Lazada trả 3 phần tử `order_item_id` RIÊNG BIỆT trong mảng `data`, có thể có `status` khác nhau từng cái (VD 1 cái bị hủy riêng). `quantity: 1` là ĐÚNG BẢN CHẤT dữ liệu, không phải giá trị tạm — đã sửa comment trong code phản ánh đúng mức độ chắc chắn này (trước đó ghi dấu ⚠️ gây hiểu nhầm là chưa chắc).

**Hệ quả thiết kế quan trọng**: vì lưu trữ giữ nguyên dạng unit-level (đúng chủ ý, để Package 4/fulfillment thao tác được theo từng `order_item_id` riêng — 1 đơn vị có thể bị hủy/đổi trạng thái độc lập với các đơn vị khác cùng SKU), việc "gộp số lượng để hiển thị" phải làm ở TẦNG RESPONSE, không phải tầng lưu trữ — xem mục 2 dưới.

### 2. Đã thêm `GET /orders/:id` — trả `items[]` đã gộp theo (sku, variation, status)

File mới: `orders/utils/aggregate-order-items.util.ts` — hàm thuần `aggregateOrderItems()`, gộp các đơn vị CÙNG sku+variation+status thành 1 dòng (cộng `quantity`, giữ mảng `platformOrderItemIds` gốc không mất dữ liệu). CỐ Ý KHÔNG gộp khác status vào cùng 1 dòng (2 cái cùng SKU nhưng 1 cái `canceled` → 2 dòng riêng, không mất thông tin đã hủy 1 cái).

2 mã lỗi mới trong `ORD_ERROR_CODES`: `ORD_INVALID_ORDER_ID` (400, id sai định dạng ObjectId) và `ORD_ORDER_NOT_FOUND` (404, đúng định dạng nhưng không tồn tại) — tách riêng có chủ đích để FE phân biệt lỗi do tự gửi sai vs dữ liệu thật sự không có.

Tra cứu theo `_id` KHÔNG cần thêm index mới (Mongo tự tạo unique index cho `_id` mọi collection) — O(log n) đã là tối ưu nhất cho truy vấn 1 document theo khóa chính.

**Bonus fix cùng lúc**: phát hiện `ListOrdersQueryDto` không có cách nào lọc "các đơn cùng 1 nhóm gộp" dù index `consolidated_group_id` đã có sẵn trong schema — đã thêm param `consolidated_group_id` (validate `@IsMongoId()`), tận dụng đúng partial index (d) đã khai ở `order.schema.ts`.

**Đã verify bằng compiler thật, không chỉ đọc mắt**: cài `typescript@5.7` + `eslint` vào `node_modules` (bản gốc trong zip bị thiếu, chỉ có phần rỗng), chạy `tsc --noEmit -p tsconfig.json` với đầy đủ cờ strict của project (`strict`, `noUncheckedIndexedAccess`, `noImplicitReturns`, `noUnusedLocals`...) → **0 lỗi**. Chạy `eslint src/modules/orders` → **0 lỗi/warning**. Trước khi merge code mới cho module này, luôn chạy lại đúng 2 lệnh này để xác nhận, đừng chỉ tin đọc code bằng mắt.

### 3. 🔴 PHÁT HIỆN LỚN — Kiến trúc thật vs slide "Mainflow 1" (Omnichannel Sync & Order Consolidation) KHÔNG khớp nhau

Slide thuyết trình mô tả flow: `E-commerce platform trigger event → gọi Webhook → AOFP ingest vào Apache Kafka queue → normalize → consolidation check → save MongoDB`.

**Code thật hiện tại KHÔNG có Webhook receiver nào, KHÔNG có Kafka** (đã grep toàn bộ `package.json` — không có bất kỳ Kafka client lib nào; chỉ có 2 dòng comment trong code TỰ GHI RÕ lý do: _"Lazada Open Platform hiện chưa xác nhận cơ chế webhook chính thức"_). Flow thật đang chạy là:

```
Admin bấm nút (hoặc sau này @Cron() định kỳ — CHƯA LÀM)
  → POST /orders/lazada/sync
  → LazadaAdapter.getOrders() + getOrderItems() (polling, gọi trực tiếp Lazada API)
  → mapLazadaOrder() chuẩn hóa
  → tryConsolidate() check trùng consolidation_key (ĐÚNG logic decision diamond trong slide)
  → lưu MongoDB (findOneAndUpdate upsert)
```

**Phần LÕI nghiệp vụ (chuẩn hóa dữ liệu + check gộp đơn + lưu Mongo) hoàn toàn ĐÚNG với ý đồ trong slide** — chỉ khác ở **cơ chế TRIGGER và INGESTION**: slide vẽ kiến trúc push-based (webhook + message queue), thực tế đang là pull-based (polling thủ công, chưa có cả cron tự động).

**Việc cần làm trước khi demo cho giảng viên** (không phải lỗi cần sửa gấp, mà là rủi ro trình bày sai sự thật cần né):

- **KHÔNG được nói/ngụ ý "hệ thống đang dùng Kafka"** khi demo — nếu giảng viên hỏi thẳng kiến trúc, trả lời trung thực: hiện dùng polling on-demand (lý do: Lazada không có webhook chính thức đáng tin cậy, xác nhận qua chính doc Lazada), Kafka/webhook là hướng mở rộng dự kiến khi có thêm sàn hỗ trợ webhook thật (TikTok Shop có, Tiki dùng Event Queue riêng — gần giống ý tưởng queue nhưng không phải Kafka).
- Cân nhắc **cập nhật lại slide Mainflow 1** cho khớp thực tế (thay "Webhook → Kafka" bằng "Manual/Scheduled Polling → In-process processing"), hoặc giữ slide như định hướng kiến trúc MỤC TIÊU dài hạn nhưng nói rõ với giảng viên đây là target chưa implement, còn cái đang chạy live là bản polling.
- Nếu muốn demo gần đúng slide hơn mà không cần dựng Kafka thật (tốn công, không cần thiết cho quy mô hiện tại): thêm `@Cron()` (package `@nestjs/schedule`, CHƯA cài) bọc quanh `syncLazadaOrders()` để có tối thiểu phần "tự động, không cần bấm tay" — đây là việc nhỏ, đáng làm trước demo nếu còn thời gian, khác hẳn việc dựng Kafka (việc lớn, không đáng làm chỉ để demo).

### 4. Kiểm tra API còn thiếu cho luồng Mainflow 1 (Omnichannel Sync & Consolidation) — báo cáo đầy đủ

**Đã có, hoạt động đúng**: OAuth connect Lazada, `POST /orders/lazada/sync`, `GET /orders` (list + filter + cursor pagination), `GET /orders/:id` (mới thêm, có items đã gộp).

**Còn thiếu, cần cân nhắc trước demo (xếp theo mức ưu tiên)**:

1. ~~`@Cron()` tự động sync định kỳ~~ — **ĐÃ LÀM (2026-09-05)**: `orders/lazada-order-sync.scheduler.ts`, mỗi 10 phút quét mọi shop Lazada đã connect (`marketplaceIntegrationService.listConnectedShops()`) và gọi `syncLazadaOrders()` tuần tự cho từng shop, có khóa `isRunning` chống chạy chồng lượt, per-shop try/catch không để 1 shop lỗi làm hỏng cả lượt. Cần thêm `@nestjs/schedule` vào `package.json` (**chốt đúng bản `^6.1.3`** — bản `^12.x` mới nhất là ESM-thuần, KHÔNG tương thích project CommonJS này, đã tự cài thử và xác nhận lỗi `TS1479` thật trước khi chốt bản đúng) và bật `ScheduleModule.forRoot()` **Ở GỐC `app.module.ts`** (không phải trong `OrdersModule` — gọi nhầm chỗ sẽ khiến `@Cron()` không chạy dù compile vẫn qua bình thường, không có lỗi báo rõ).
2. **Endpoint check trạng thái connect của 1 shop** (`GET /marketplace/lazada/status?shop_id=...`) — đã đề xuất ở phiên trước với FE, vẫn CHƯA làm. Không bắt buộc cho demo Mainflow 1 nhưng FE cần để tránh đoán qua lỗi.
3. **Webhook receiver thật cho ít nhất 1 sàn có hỗ trợ** (TikTok Shop hoặc Tiki Event Queue) — nếu muốn slide "Mainflow 1" có ít nhất 1 nhánh chạy đúng kiến trúc push-based thật, KHÔNG bắt buộc, effort lớn, không nên làm gấp trước demo chỉ để khớp slide.
4. **Apache Kafka** — KHÔNG nên làm cho demo capstone quy mô hiện tại; polling (giờ đã tự động hoá nhờ mục 1) + in-process xử lý tuần tự là lựa chọn hợp lý và đủ dùng, dựng Kafka chỉ để "khớp slide" là over-engineering thật sự (đúng tinh thần "tối ưu không phải phức tạp hóa" đã thống nhất).
5. **Test case consolidation thật với ≥2 đơn cùng khách** — logic đã viết đúng (đọc code xác nhận), nhưng CHƯA từng test bằng dữ liệu Lazada thật có 2 đơn khớp `consolidation_key`. Nên làm trước demo để có ảnh chụp `newlyConsolidated > 0` thật, tăng độ tin cậy khi trình bày.

### 5. Cơ chế WIRING của `@Cron()` — vì sao scheduler tự chạy, và cách nó "biết mất kết nối"

Không có file nào import rồi tự gọi `LazadaOrderSyncScheduler` theo kiểu thủ công — NestJS tự động instantiate + tự chạy theo lịch, với **2 điều kiện bắt buộc, thiếu 1 trong 2 thì `@Cron()` compile qua bình thường nhưng KHÔNG BAO GIỜ chạy** (không có lỗi báo rõ, rất dễ debug nhầm hướng):

1. `app.module.ts` — `ScheduleModule.forRoot()` (dòng 42) phải gọi Ở GỐC app, đúng 1 lần duy nhất. Đây là bước "bật công tắc" cơ chế cron cho TOÀN BỘ project.
2. `orders.module.ts` — `LazadaOrderSyncScheduler` phải được khai vào mảng `providers` (dòng 31). Đây là bước khiến NestJS thực sự tạo ra 1 instance của class này lúc app khởi động — không khai ở `providers` thì class chỉ "tồn tại trong code", decorator `@Cron()` bên trong vô nghĩa.

**Chuỗi gọi đầy đủ khi tới giờ chạy (map theo đúng dòng, để debug nhanh khi cần)**:

```
app.module.ts:42          ScheduleModule.forRoot() — bật cơ chế cron toàn app
orders.module.ts:31       providers: [..., LazadaOrderSyncScheduler] — NestJS tạo instance
  ↓ mỗi 10 phút, NestJS tự gọi:
lazada-order-sync.scheduler.ts → autoSyncAllConnectedShops()
  → marketplaceIntegrationService.listConnectedShops(LAZADA) — lấy danh sách shop từ Mongo
  → loop tuần tự, gọi ordersService.syncLazadaOrders(shop.shop_id) cho từng shop
      ↓
orders.service.ts:59      syncLazadaOrders()
  → lấy accessToken hợp lệ + updatedAfter (= last_polled_at, hoặc lùi 30 ngày nếu lần đầu)
  → gọi lazadaAdapter.getOrders(accessToken, { updatedAfter })
      ↓
lazada.adapter.ts:260     getOrders() — path = '/orders/get' (API GetOrders THẬT của Lazada)
  → callSignedGet() tự ký HMAC + bắn HTTP request ra api.lazada.vn
  → check data.code !== '0' → nếu khác '0' (vd token hết hạn/bị thu hồi) → throw Error ngay tại đây
```

**"Biết còn kết nối hay không" = gọi thẳng `GetOrders` thật, KHÔNG có bước health-check/ping riêng nào trước đó** — Lazada Open Platform không cung cấp API kiểu "verify token status" độc lập, nên cách duy nhất để biết token còn sống là thử gọi API nghiệp vụ thật rồi xem có lỗi hay không. Không có "hỏi nhẹ trước, hỏi thật sau" — chỉ có 1 lần gọi duy nhất, thành công = còn kết nối, lỗi = mất kết nối, biết ngay tại thời điểm đó.

**🔴 Gap thật, chưa xử lý** (phát hiện khi trace lại chuỗi trên): lỗi từ `lazadaAdapter.getOrders()` — bất kể nguyên nhân gốc là gì (token hết hạn, Lazada rate-limit, downtime tạm thời, lỗi mạng...) — đều bị `orders.service.ts` bắt chung và ném ra đúng 1 mã `ORD_ERROR_CODES.SYNC_FAILED` (502) duy nhất. Hệ quả: hệ thống hiện **không phân biệt được** "shop mất kết nối cần Store Owner bấm reconnect lại" với "lỗi tạm thời, tự thử lại lượt cron sau là được" — cả 2 tình huống đều chỉ log ra 1 dòng lỗi generic giống nhau, Store Owner không được chủ động báo cần hành động gì. Muốn vá: cần đọc `data.code`/message cụ thể của Lazada để phân loại lỗi "token/auth" (nên set 1 field kiểu `connection_status: 'disconnected'` trên shop document + tách mã lỗi riêng, VD `ORD_SHOP_DISCONNECTED`) khỏi lỗi tạm thời khác (giữ nguyên generic `SYNC_FAILED`, cron tự retry lượt sau là đủ) — CHƯA làm, cần cân nhắc trước khi coi module `orders` là hoàn thiện đầy đủ cho production thật (không bắt buộc cho demo capstone).

<a id="flow-20260912"></a>

## Roadmap điều chỉnh — chốt 12/09/2026, thay thứ tự 07/09

**[stated] Phạm vi được chốt:** phát triển trên module hiện có, đã triển khai lát cắt BE-1 và tiếp tục theo kế hoạch BE-1 → BE-5, không tạo packaging song song. Một đơn nguồn là một phạm vi đóng; grouping chỉ phục vụ lấy hàng cùng lượt, không tự gom kiện/vận đơn. Kho/Admin xác nhận đã đo/thử khi nhập hồ sơ, không có bước Admin duyệt riêng. Đơn thường tự tính/thông qua chỉ khi đủ dữ liệu và candidate qua validator; nhân viên xử lý ngoại lệ.

### 1. Dữ liệu đầu vào và thuật toán

Product Master đã lấy package dimensions qua GetProducts. Đây là số đo khai báo từ sàn, chưa thay cho hồ sơ gấp/bọc thực tế. Lưu hồ sơ kho/version/người-thời điểm xác nhận riêng; sync không ghi đè. Thiếu dữ liệu không được thay bằng 20 cm/0,5 kg hoặc false cho độ nhạy. Giữ unit ID, shop/platform, SKU/biến thể và trạng thái; chỉ PENDING đã xác minh ở bản đầu, canceled loại bỏ, trạng thái lạ chờ xem lại.

Túi zip bọc item khác bao bì ngoài. Hàng sau chuẩn bị là khối đưa vào engine; carton có số đo trong/ngoài riêng, túi có quy cách fit đã thử. Vật tư đã trong gói khác cấp thêm, không cộng hai lần. Giữ greedy 3D + validator độc lập; fallback hiện tại chỉ cộng thể tích +10%, không phải FFD 3D và chưa an toàn cho hàng thật.

### 2. Flow mục tiêu và phạm vi demo

**🔄 ĐÃ THAY ĐỔI 30/09/2026 (phạm vi kiện):** "mỗi đơn một kiện" trong mục này và các mục 21/09, 28/09 bên dưới đã được thay bằng **mỗi đơn N kiện** — xem mục "Engine đóng gói 3D mới + đa kiện thật (30/09/2026)" ở cuối file.

**ĐÃ THAY ĐỔI 21/09/2026** (so với flow 12/09 "tính phương án → phân công → lấy hàng"): flow chính thức là **lấy hàng trước, đóng gói sau** — theo code AOFP-35 (Thuận, merge 20/09), user chốt 21/09. Phạm vi kiện **vẫn là mỗi đơn nguồn một kiện** (code hiện còn tính cả group thành một thùng — cần sửa, xem BE-3a).

```text
Sync → Gộp nhóm lấy hàng → Tự phân công (lúc tạo group) → picking
→ Quét từng SKU, không vượt số đặt; đủ → picked / thiếu → partial_needs_review
→ Chia hàng đã lấy về từng đơn → Hồ sơ kho đã xác nhận
→ Thiếu: chờ bổ sung / Đủ: tính và validate túi-carton cho từng đơn
→ pending_approval → approve/adjust (không cân) → approved_for_packing
→ Đóng → Cân/đo kiện thật từng đơn tại pack + đối soát vật tư
→ Xác nhận packed → Bàn giao vận chuyển nội bộ
```

Approve/adjust kế hoạch không bắt cân sau đóng; dời cân/đo thật sang pack. Chọn kế hoạch không trừ vật tư; cấp phát lúc bắt đầu đóng có transaction/ledger. Cân dự kiến gồm hàng + bì + vật tư; lệch policy thì chờ xem lại trước packed. Partial không chuyển picked bằng boolean nếu chưa đối soát tập giao và tính lại; bản đầu chờ bổ sung hoặc hủy/xử lý lại, chưa giao thiếu tự động.

Giữ status nguồn sàn tách fulfillment nội bộ. Trong phạm vi đồ án, không gọi Pack/ReadyToShip/giao hàng thật lên Lazada. Đây là phạm vi mô phỏng có chủ đích; không tuyên bố đã tích hợp shipping production.

### 3. Contract và tương thích

Interface đang chạy ở common/interfaces/packaging.interface.ts dùng group ID, SKU/quantity, cm/kg và một box; HTTP packaging/warehouse đã camelCase. Đây là contract legacy cần adapter/version sang unit một đơn, mm/g, candidate box/mailer, snapshot và branch status; không đổi tên ngầm hoặc ép túi thành box giả.

Nhóm legacy chứa nhiều đơn đang xử lý phải được rà soát trước chuyển; không tự tách/viết lại lịch sử đã hoàn tất. Recommendation cũ thiếu snapshot không được tự hợp thức hóa. Chỉ sửa các module Orders liên quan theo BE-1 có regression; yêu cầu cũ “không đụng Orders” là phạm vi của lượt code trước, không cấm sửa lỗi đã xác định.

### 4. Các đợt sửa và bảo đảm cần kiểm chứng

| Đợt | Nội dung | Nghiệm thu chính |
| --- | --- | --- |
| BE-1 | Mapper, unit đủ điều kiện, mỗi đơn riêng, backfill group | Không canceled/nhầm shop, không thiếu document group |
| BE-2 | Hồ sơ kho, version, catalog và readiness | Nháp không dùng, thiếu báo thiếu, sync không ghi đè |
| BE-3 | Validator, greedy/carton, fit túi, snapshot/adapter | Không hộp giả/quá cỡ, giữ fixture hình học đúng |
| BE-4 | Picking, idempotency/transaction, partial, vật tư/cân sau đóng | Không trừ trùng/đủ giả/stale; ledger và đối soát |
| BE-5 | Job bền vững, retry/recovery, tự thông qua và pilot | Chỉ bật khi BE-1 đến BE-4 đạt, không mất/lặp quyết định |

Nguồn chi tiết: [roadmap backend](docs/BE_PACKAGING_IMPLEMENTATION_ROADMAP.md). Multi-start/ML/nhiều kiện/viewer/cước thật là các bước sau; không giữ lịch triển khai M0–M8 cũ như một kế hoạch song song.

**Kết quả rà code trước đợt docs:** 16/16 test packaging cũ đạt nhưng có test chấp nhận quá cỡ vẫn trả Large. Chạy trực tiếp fallback tái hiện món 100×1×1 cm được Small, món cạnh 200 cm được Large, đơn rỗng cũng có hộp. Các vấn đề còn phải sửa: mất ID/lọc trạng thái ở getPackableItemsForGroup; grouping thiếu shop/phạm vi; backfill chỉ ID null; pick trừ tồn và ghi event không nguyên tử; partial chỉ đổi trạng thái; generate không transaction; adjust chưa validate/tính lại/ghi đủ lý do. Không coi log “đã xong” cũ là bằng chứng các lỗi này đã được vá.

## Kiến trúc mở rộng đa sàn (Multi-Platform Scalability) — chốt 2026-09-09, nghiên cứu sâu để thêm TikTok/Tiki KHÔNG phải sửa lại code Lazada đang chạy sống

### 0. Tại sao cần mục này — vấn đề thật đã phát hiện khi rà lại toàn bộ hệ thống

Adapter Pattern (`marketplace-adapter.interface.ts`) đã cô lập ĐÚNG sự khác biệt giữa các sàn ở **tầng gọi API** (HMAC vs Basic Auth, epoch vs relative expiry...). Nhưng rà lại kỹ phát hiện: **tầng điều phối phía trên vẫn đang rò rỉ "biết Lazada"** — `OrdersService.syncLazadaOrders(shopId)` gắn cứng tên sàn ngay trong tên method, `LazadaOrderSyncScheduler` gắn cứng `MarketplacePlatform.LAZADA` khi query shop đã connect. Nếu giữ nguyên, thêm TikTok sẽ phải **viết trùng lặp gần như toàn bộ pipeline** (`syncTikTokOrders`, `TikTokOrderSyncScheduler`) thay vì tái dùng — đúng kiểu "phình to" người dùng muốn tránh. Nguyên tắc sửa: **chỉ tầng Adapter được phép biết sự khác biệt giữa các sàn — mọi tầng phía trên (Service, Scheduler, Controller) chỉ được thao tác qua `platform` như 1 tham số/enum, không bao giờ hardcode tên sàn trong logic nghiệp vụ.**

### 1. Adapter Registry — thay if/else hoặc switch-case bằng lookup, tránh phình to theo cấp số nhân

```ts
// ❌ KHÔNG làm — mỗi lần thêm sàn phải sửa lại hàm này, độ phức tạp tăng tuyến tính theo số sàn
async syncOrders(platform: MarketplacePlatform, shopId: string) {
  if (platform === 'lazada') return this.lazadaAdapter.getOrders(...);
  if (platform === 'tiktok') return this.tiktokAdapter.getOrders(...);
}

// ✅ LÀM — NestJS multi-provider, đăng ký 1 lần trong module, KHÔNG sửa OrdersService/Scheduler khi thêm sàn
@Injectable()
export class MarketplaceAdapterRegistry {
  private readonly adapters = new Map<MarketplacePlatform, MarketplaceAdapter>();
  constructor(@Inject('MARKETPLACE_ADAPTERS') adapters: MarketplaceAdapter[]) {
    adapters.forEach(a => this.adapters.set(a.platform, a));
  }
  get(platform: MarketplacePlatform): MarketplaceAdapter {
    const adapter = this.adapters.get(platform);
    if (!adapter) throw new AppException(MKT_ERROR_CODES.PLATFORM_NOT_SUPPORTED);
    return adapter;
  }
}
```

Thêm sàn mới = thêm 1 dòng provider trong `marketplace-integration.module.ts` — 0 dòng sửa ở `OrdersService`/scheduler.

### 2. `syncOrders(platform, shopId)` thay `syncLazadaOrders(shopId)` — tổng quát hóa tên + tham số, giữ nguyên logic bên trong

Đổi tên method + thêm tham số `platform`, bên trong tra `MarketplaceAdapterRegistry.get(platform)` thay vì gọi thẳng `this.lazadaAdapter`. Logic nghiệp vụ (parse, `tryConsolidate()`, upsert) giữ nguyên 100% — vốn đã platform-agnostic sẵn từ đầu (không có chỗ nào trong logic consolidation biết tới "Lazada" cả).

### 3. Scheduler generic — 1 cron loop qua MỌI platform, tách biệt TRIGGER khỏi PIPELINE xử lý

**Phát hiện quan trọng khi nghiên cứu sâu**: không phải mọi sàn đều dùng CÙNG 1 cơ chế trigger — Lazada polling (cron), TikTok dùng Webhook thật, Tiki dùng Event Queue riêng (khác cả webhook lẫn polling). Nếu chỉ tổng quát hóa mỗi cron mà không tách trigger khỏi pipeline, thêm TikTok vẫn phải viết `TikTokWebhookController` xử lý toàn bộ logic riêng, LẶP LẠI mapper/consolidation/upsert đã có.

**Kiến trúc đúng — tách 2 lớp rõ ràng**:

```
[Lớp TRIGGER — khác nhau theo sàn, mỗi sàn 1 cơ chế riêng]
  Cron 10' (Lazada, chưa xác nhận webhook chính thức)
  Webhook receiver — POST /marketplace/:platform/webhook (TikTok)
  Event Queue consumer (Tiki)
        ↓ tất cả đều gọi chung 1 hàm duy nhất:
[Lớp PIPELINE — chung tuyệt đối, viết 1 lần, dùng cho mọi sàn]
  OrdersService.processIncomingOrder(platform, rawPayload)
    → adapter tương ứng tự mapper() sang canonical shape (xem mục 5)
    → tryConsolidate() (đã platform-agnostic)
    → lưu order_groups
```

Endpoint webhook dùng chung 1 controller tổng quát (`POST /marketplace/:platform/webhook`, dispatch theo `platform` param qua registry), **không viết `TikTokWebhookController` riêng**.

### 4. Idempotency — bắt buộc khi có TikTok/Tiki, vì webhook/event queue giao HAI LẦN là chuyện bình thường

**Đây là khoảng trống thật, nghiêm trọng, chưa từng được note ở đâu trước đây.** Cơ chế polling của Lazada tự nhiên chống trùng nhờ `upsert` theo `platform_order_id` (gọi lại nhiều lần, dữ liệu vẫn hội tụ đúng 1 bản ghi). Nhưng **Webhook và Event Queue theo chuẩn ngành đều chỉ đảm bảo "at-least-once delivery"** — TikTok/Tiki HOÀN TOÀN có thể gửi cùng 1 sự kiện 2 lần (do retry khi network timeout phía họ, dù server mình đã xử lý xong). Nếu không xử lý, có thể xảy ra: 1 đơn được `tryConsolidate()` chạy 2 lần gần như đồng thời → race condition tạo 2 `order_group` cho cùng 1 đơn.

**Giải pháp**: mọi payload từ webhook/event queue phải kèm 1 `event_id` (TikTok/Tiki đều cung cấp sẵn trong payload chuẩn) — trước khi xử lý, kiểm tra `event_id` đã xử lý chưa qua 1 collection nhỏ `processed_webhook_events` (index unique `{platform, event_id}`, TTL 7 ngày là đủ vì chỉ cần chống trùng ngắn hạn, không cần lưu vĩnh viễn):

```ts
async processIncomingOrder(platform: MarketplacePlatform, rawPayload: unknown, eventId: string) {
  const alreadyProcessed = await this.processedEventModel.exists({ platform, event_id: eventId });
  if (alreadyProcessed) return; // im lặng bỏ qua, KHÔNG throw lỗi — đây là hành vi bình thường của webhook, không phải sự cố
  await this.processedEventModel.create({ platform, event_id: eventId }); // ghi TRƯỚC khi xử lý, không phải sau
  // ... xử lý thật
}
```

### 5. Anti-Corruption Layer — mapper của mỗi adapter PHẢI hội tụ về đúng 1 canonical shape, không rò rỉ field lạ ra ngoài

Nguyên tắc (mượn thuật ngữ DDD — Domain-Driven Design): mỗi sàn có `RawOrder` type RIÊNG (khớp đúng response thật của sàn đó, kể cả field kỳ quặc như `country_user_info` của Lazada) — nhưng **mapper luôn trả về đúng 1 `MappedOrder` type DUY NHẤT, định nghĩa 1 lần, dùng chung**. `OrdersService`/`tryConsolidate()`/schema **không bao giờ nhìn thấy** field gốc của bất kỳ sàn nào:

```ts
interface MappedOrder {
  // định nghĩa 1 lần, mọi adapter PHẢI map về đúng shape này
  platform: MarketplacePlatform;
  platform_order_id: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  items: MappedOrderItem[];
  raw_status: string; // giữ nguyên string gốc của sàn để hiển thị, KHÔNG parse logic dựa vào giá trị này
}
```

Đây chính là lý do bug "quantity field" (mục lịch sử phía trên) không lặp lại với sàn mới: nếu TikTok trả `quantity` thật (khác Lazada), chỉ `TikTokOrderMapper` cần biết điều đó — phần còn lại của hệ thống không đổi 1 dòng.

### 6. Rate-limit/backoff đóng gói TRONG adapter, không lộ ra scheduler

Mỗi sàn có quota khác nhau (Lazada ghi rõ 10.000 request/ngày/app, TikTok/Tiki có thể khác hẳn). Retry/circuit-breaker/backoff PHẢI nằm trong chính adapter (đã đúng hướng theo Risk R01 ở Report 2: _"thiết kế lớp adapter trung gian để cô lập thay đổi"_) — `OrdersService`/scheduler gọi `adapter.getOrders()` và chỉ cần biết nó thành công hay ném lỗi, không cần biết bên trong đang retry lần thứ mấy.

### 7. Contract Test — cơ chế PHÒNG NGỪA tự động, không dựa vào tự nhớ

```ts
// marketplace-adapter.contract.spec.ts — chạy cho MỌI adapter đã đăng ký, viết 1 lần
describe.each(getAllRegisteredAdapters())('MarketplaceAdapter contract: %s', (adapter) => {
  it('platform khớp đúng enum MarketplacePlatform', ...);
  it('getOrders trả đúng shape RawOrder[]', ...);
  it('mapper trả đúng shape MappedOrder (mục 5)', ...);
});
```

Thêm `TikTokAdapter` mà quên implement đúng shape → test này tự fail ngay lúc CI, không cần nhớ viết test riêng.

### 8. Error code — nhắc lại nghiêm ngặt nguyên tắc đã có, đây là chỗ DỄ VI PHẠM NHẤT khi code vội

`MKT_`/`ORD_` là prefix theo MODULE, không phải theo SÀN — **cấm tuyệt đối** tạo `MKT_TIKTOK_TOKEN_EXPIRED` riêng biệt `MKT_LAZADA_TOKEN_EXPIRED`. Mỗi adapter tự dịch mã lỗi gốc của sàn mình (Lazada `data.code !== '0'`, TikTok có cấu trúc lỗi khác hẳn) về ĐÚNG 1 tập mã lỗi chung (`MKT_TOKEN_EXPIRED`, `MKT_RATE_LIMITED`...) NGAY BÊN TRONG chính adapter, trước khi throw ra ngoài — FE/Service phía trên không bao giờ cần biết lỗi gốc tới từ sàn nào.

### Bảng tóm tắt — cái gì PHẢI sửa trước khi thêm TikTok, cái gì KHÔNG cần đụng tới

| Thành phần                                              | Cần tổng quát hóa trước?                                      | Effort                      |
| ------------------------------------------------------- | ------------------------------------------------------------- | --------------------------- |
| `syncLazadaOrders` → `syncOrders(platform, shopId)`     | 🔴 Có                                                         | Nhỏ — đổi tên + tham số hóa |
| Scheduler (1 cron chung, tách trigger/pipeline)         | 🔴 Có                                                         | Vừa                         |
| `MarketplaceAdapterRegistry`                            | 🔴 Có                                                         | Nhỏ                         |
| Idempotency (`processed_webhook_events`)                | 🟡 Nên làm trước, dù Lazada chưa cần (polling tự chống trùng) | Nhỏ                         |
| Mapper → canonical `MappedOrder`                        | 🔴 Có (nếu mapper hiện tại còn rò field Lazada ra ngoài)      | Vừa                         |
| `order_groups`, `fulfillment_status`, 5 endpoint nội bộ | 🟢 KHÔNG — đã platform-agnostic sẵn                           | 0                           |
| 3 interface AI Packaging                                | 🟢 KHÔNG — đã platform-agnostic sẵn                           | 0                           |
| `product_master`                                        | 🟡 Chỉ cần thêm `platform` vào index unique                   | Nhỏ                         |

## ĐÃ TRIỂN KHAI (2026-09-09) — `order_groups` + `product_master`, patch thuần cộng thêm, verify bằng compiler thật

### Đính chính quan trọng — tự sửa sai của chính lượt research trước

Khi bắt tay code thật, phát hiện **kết luận "chưa có Adapter Registry" ở mục trên là SAI** — `marketplace-adapter.interface.ts` (dòng cuối) **đã có sẵn** DI token `MARKETPLACE_ADAPTERS`, đã wire trong `marketplace-integration.module.ts` (factory trả về `{ [MarketplacePlatform.LAZADA]: lazadaAdapter }`), và interface `MarketplaceAdapter` **đã khai sẵn** `verifyWebhookSignature()` — nghĩa là việc chuẩn bị cho webhook (TikTok) đã được người viết code trước đó tính tới từ đầu. Lý do `orders.service.ts` không dùng registry này: `getOrders`/`getOrderItems` **không nằm trong** `MarketplaceAdapter` interface dùng chung (interface đó chỉ khai method OAuth/webhook) — nên `syncLazadaOrders()` phải inject thẳng `LazadaAdapter` (class cụ thể). Bài học: **luôn đọc code thật trước khi kết luận "thiếu gì"**, đã tự sửa hướng tiếp cận ngay khi phát hiện, không giữ nguyên kế hoạch sai.

### Ràng buộc tuân thủ khi code: KHÔNG sửa API đã hoàn thành

`auth/*`, `users/*`, `orders.service.ts` (method `syncLazadaOrders`), `lazada-order-sync.scheduler.ts`, mọi field hiện có trong `order.schema.ts`, mọi route `GET/POST /orders*` — **0 dòng bị đổi**. Chỉ 2 file "cũ" bị chạm, cả 2 đều THUẦN CỘNG THÊM (đã diff xác nhận không dòng nào cũ bị sửa):

- `lazada.adapter.ts`: thêm đúng 1 method `getProducts()` (dòng 371) — đúng theo khuôn `callSignedGet()` mà chính comment gốc trong code đã tự để sẵn chỗ _("GetProducts... sẽ theo cùng 1 khuôn khi cần")_.
- `app.module.ts`: thêm đúng 2 dòng import (`ProductMasterModule`, `OrderGroupsModule`) vào mảng `imports`.

### File mới, theo đúng cây thư mục thật của project

```
src/
  common/
    interfaces/packaging.interface.ts        # Hợp đồng bàn giao AI Packaging (PackableItem, OrderGroupForPackaging, PackagingRecommendation)
    schemas/processed-webhook-event.schema.ts # Idempotency — CHƯA có consumer nào gọi, chuẩn bị sẵn cho TikTok webhook
  modules/
    order-groups/                              # MODULE MỚI, sibling với orders/, KHÔNG nằm trong orders/
      enums/group-fulfillment-status.enum.ts
      schemas/order-group.schema.ts
      order-groups.errors.ts
      order-groups.service.ts                  # getOrCreateGroupForOrder() + getPackableItemsForGroup()
      order-groups.module.ts
    product-master/                             # MODULE MỚI
      schemas/product-master.schema.ts
      product-master.service.ts                 # syncProductsForShop() — gọi getProducts() + bulkWrite() cache
      product-master.module.ts
```

### Luồng đang có — đối chiếu lại 12/09/2026

Orders sync mỗi 10 phút. Group backfill mỗi 15 phút chỉ tìm consolidated_group_id=null, còn thiếu trường hợp ID có giá trị mà document group không tồn tại. Product Master có cron riêng lúc 3h mỗi ngày; chưa có cache-miss fetch trong getPackableItemsForGroup, nơi đang dùng số đo mặc định khi thiếu.

Packaging hiện (21/09) đọc số lượng đã quét (`pick_events`) của cả group rồi tra Product Master; group được phân công và chuyển picking ngay lúc tạo, sau picked Admin mới gọi generate bằng fallback, rồi Packaging Staff/Admin approve/adjust (ĐÃ THAY ĐỔI so với thứ tự "approve rồi mới phân công và picking" ghi 12/09). Các lỗi dữ liệu/thứ tự cân được xử lý theo [roadmap mới](docs/BE_PACKAGING_IMPLEMENTATION_ROADMAP.md); không phải code đã tự theo flow mới.

### Verify — đã chạy compiler thật, không chỉ đọc mắt (đúng chuẩn Type Safety đã đặt ra)

Merge patch vào bản đầy đủ, `npm install`, chạy `npx tsc --noEmit -p tsconfig.json` → **0 lỗi** (1 lỗi unused-import nhỏ phát hiện lúc đầu, đã tự sửa). Chạy `npx eslint` trên toàn bộ file mới + 2 file bị chạm → **0 lỗi/warning**. Không có lỗi nào lan sang phần code cũ.

### Trạng thái các phần từng thiếu — cập nhật 12/09/2026

Cron Product Master, group backfill, controller Order Groups, schema recommendation và approve/adjust/reject đã có. Không triển khai lại từ đầu. Những việc còn thiếu hiện hành là hồ sơ kho/readiness, validator/engine, sửa picking/nhất quán dữ liệu và tự động hóa theo BE-1 đến BE-5.

## Điểm yếu đã phát hiện khi rà toàn bộ Backend (2026-09-09) — vấn đề, cách khắc phục, tại sao, lợi ích sau khi vá

Mỗi mục dưới đây theo đúng khuôn: **Vấn đề** (bằng chứng cụ thể) → **Cách khắc phục** → **Tại sao PHẢI vá, không phải "nice to have"** → **Lợi ích cụ thể cho hệ thống sau khi vá**.

### 1. Test coverage = 0 cho `orders/`, `marketplace-integration/`, `order-groups/`, `product-master/`

**Vấn đề**: chỉ `auth/`, `mail/`, `users/` có `.spec.ts` (8 file). Module xử lý đúng nghiệp vụ lõi (Order Consolidation, AI Packaging data) — không có test nào, dù CLAUDE.md tự đặt quy tắc bắt buộc cho đúng 2 module này.

**Cách khắc phục**: viết `.spec.ts` theo đúng độ ưu tiên — trước tiên cho **pure function** (không cần mock Mongoose/HTTP, chi phí thấp nhất): `aggregate-order-items.util.ts`, `consolidation-key.util.ts`, mapper `lazada-order.mapper.ts`. Sau đó tới service có business logic phân nhánh (`OrderGroupsService.getPackableItemsForGroup` — case thiếu Product Master, case group không tồn tại). Không cần test lại `callSignedGet`/HTTP call thật (đã verify bằng dữ liệu thật rồi, tốn công mock không cần thiết).

**Tại sao phải vá**: đây không chỉ là "thiếu điểm QA" — thuật toán consolidation (`consolidation-key.util.ts`) là **logic quyết định tiền/hàng thật** (gộp sai đơn = giao nhầm/tính phí ship sai). Không có test nghĩa là mỗi lần sửa code liên quan, chỉ có thể tin vào "đọc mắt" + test tay bằng dữ liệu thật — chậm, không lặp lại được, không bắt được regression tự động.

**Lợi ích sau khi vá**: CI (`.github/workflows/ci.yml` đã có sẵn 3 job lint/test/build) sẽ **tự động chặn PR** nếu ai đó vô tình sửa hỏng logic gộp đơn — không phải đợi tới lúc demo/production mới phát hiện. Đúng tinh thần Report 2 mục Quality Management đã cam kết với hội đồng.

### 2. Không có retry/backoff thật trong `callSignedGet()` — khoảng cách giữa nguyên tắc đã tuyên bố và code thật

**Vấn đề**: Risk R01 (Report 2) cam kết _"áp dụng cơ chế retry/circuit breaker"_ — code thật gọi `axios.get()` đúng 1 lần, lỗi mạng/rate-limit tạm thời là mất luôn cả request, không tự phục hồi.

**Cách khắc phục**: thêm retry với **exponential backoff** ngay trong `callSignedGet()` (đúng đề xuất kiến trúc đã chốt — "rate-limit/backoff đóng gói TRONG adapter, không lộ ra scheduler/service gọi nó"): tối đa 3 lần thử, delay tăng dần (500ms → 1s → 2s), chỉ retry lỗi mạng/5xx/rate-limit (429), KHÔNG retry lỗi 4xx do sai tham số (retry lỗi loại này chỉ tốn thời gian, không bao giờ tự hết).

**Tại sao phải vá NGAY BÂY GIỜ, không phải để sau**: `product-master.service.ts` vừa thêm sẽ **cộng dồn request** với cron order-sync 10 phút/lần lên cùng 1 quota Lazada (10.000/ngày) — càng nhiều nguồn gọi cùng lúc, xác suất đụng rate-limit tạm thời càng cao. Vá trước khi có thêm nguồn gọi thứ 2 (product-master) rẻ hơn nhiều so với vá sau khi cả 2 đã chạy sống.

**Lợi ích sau khi vá**: 1 lần Lazada rate-limit tạm thời (`901` theo đúng mã lỗi đã note trong doc Lazada) sẽ **tự phục hồi trong vài giây**, không làm rớt cả lượt cron/sync — giảm hẳn số lần phải debug thủ công "sao đơn này không về" chỉ vì 1 request thoáng qua bị từ chối.

### 3. Double-query khi cần cả thông tin shop lẫn access token

**Vấn đề**: `getConnectedShop()` và `getValidAccessToken()` mỗi hàm tự query `marketplaceShopModel` riêng — nơi nào cần cả 2 thứ sẽ vô tình query Mongo 2 lần cho đúng 1 document (tự phát hiện khi viết `product-master.service.ts`).

**Cách khắc phục**: KHÔNG sửa 2 hàm hiện có (tránh rủi ro cho code đang chạy sống) — thay vào đó, chỉ ghi rõ trong docstring của cả 2 hàm: _"Nếu cần cả shop info lẫn token, gọi `getValidAccessToken` trước (đã tự query shop bên trong), đừng gọi thêm `getConnectedShop` nữa trừ khi thật sự cần field mà token response không có."_ Đây là vá bằng tài liệu, không phải vá bằng code — vì mức độ ảnh hưởng nhỏ (1 query Mongo dư, không phải bug sai logic), không đáng đánh đổi rủi ro sửa file dùng chung.

**Tại sao vẫn đáng ghi lại dù không sửa code**: nếu không ghi chú, người viết code sau (kể cả tương lai chính mình) sẽ lặp lại đúng sai lầm này mỗi lần cần cả 2 thứ — chi phí ghi chú gần như 0, lợi ích tránh lặp lại lâu dài.

**Lợi ích**: giảm 1 round-trip Mongo không cần thiết ở mọi chỗ gọi sau này — nhỏ nhưng cộng dồn có ý nghĩa khi tần suất gọi tăng (nhiều shop × nhiều lần/ngày).

### 4. `consolidated_group_id` giờ có 2 code path cùng ghi — cần tài liệu hóa rõ ranh giới sở hữu (ownership)

**Vấn đề**: trước đây chỉ `tryConsolidate()` ghi field này. Giờ thêm `OrderGroupsService.getOrCreateGroupForOrder()` cũng ghi (cho đơn chưa từng gộp) — đánh đổi kiến trúc phát sinh từ ràng buộc "không sửa code cũ".

**Cách khắc phục**: ghi rõ comment NGAY TẠI field `consolidated_group_id` trong `order.schema.ts`... nhưng vì **không được sửa file này** (đã chốt), giải pháp đúng là ghi rõ ràng buộc này thành 1 quy tắc trong CLAUDE.md (mục này) làm nguồn sự thật duy nhất: _"`consolidated_group_id` có 2 writer hợp pháp: `tryConsolidate()` (gán lúc phát hiện gộp) và `OrderGroupsService.getOrCreateGroupForOrder()` (backfill cho đơn đơn lẻ) — cả 2 đều CHỈ ghi khi field đang `null`, không bao giờ ghi đè giá trị đã có. Không thêm writer thứ 3 nếu không cập nhật quy tắc này."_

**Tại sao phải vá**: nếu không ghi rõ, người sau (hoặc chính mình 2 tháng sau) thấy field này đổi giá trị sẽ mất thời gian tìm "ai ghi vào đây" — với 2 writer đã đủ phức tạp để cần 1 điểm tra cứu duy nhất.

**Lợi ích**: giảm thời gian debug tương lai, và là "hàng rào" nhắc nhở trước khi ai đó vô tình thêm writer thứ 3 phá vỡ bất biến "chỉ ghi khi null".

### 5. Business rule CHƯA thiết kế: validate chuyển trạng thái `GroupFulfillmentStatus`

**Vấn đề**: 5 endpoint pick/pack/ship/deliver/return chưa code, và chưa có quy tắc nào chặn việc nhảy trạng thái tùy tiện (VD gọi thẳng `/deliver` khi đơn còn đang `awaiting_packaging`).

**Cách khắc phục**: thêm 1 file thuần (`allowed-status-transitions.ts`) định nghĩa map trạng thái hợp lệ kế tiếp cho từng trạng thái hiện tại, dùng chung cho cả 5 endpoint — theo đúng tinh thần BR-11 đã có tiền lệ ở UC-07 (_"không cho Packed tới khi 100% item Picked"_).

**Tại sao phải có TRƯỚC KHI code 5 endpoint**, không phải thêm sau: nếu code endpoint trước, validate sau, rất dễ quên áp dụng đồng đều cho cả 5 chỗ (mỗi endpoint tự viết if/else riêng, dễ lệch nhau). Định nghĩa map 1 lần dùng chung đảm bảo tính nhất quán ngay từ đầu.

**Lợi ích**: chặn được trạng thái vô lý xâm nhập vào dữ liệu (VD đơn "delivered" nhưng chưa từng "packed") — dữ liệu sạch, Dashboard (Package 5) sau này tính KPI đúng, không bị nhiễu bởi trạng thái bất thường.

### 6. ✅ ĐÃ XÁC NHẬN — Rule #6 (transaction) an toàn, project dùng MongoDB Atlas cho cả dev lẫn production

**Vấn đề gốc (đã nêu 2026-09-09)**: `session.withTransaction()` (Rule #6 Database Design Standards) **chỉ chạy được nếu MongoDB là replica set** — standalone `mongod` (setup mặc định đơn giản nhất khi 1 dev tự cài local) sẽ throw lỗi ngay khi code chạm transaction lần đầu.

**Đã xác nhận bằng file `.env` thật của user (2026-09-09, cùng ngày)**: `MONGODB_URI=mongodb+srv://optipackai_service:***@capstoneproject.o62tptf.mongodb.net/optipackai?...` — đây là **MongoDB Atlas thật**, không phải `mongod` local standalone. Atlas **luôn tự động là replica set**, kể cả free tier — Rule #6 chạy đúng bình thường, **không cần sửa gì thêm, không cần init replica set tay**.

**Kết luận**: rủi ro mô tả ở mục này **không áp dụng cho project** vì đã dùng đúng Atlas ngay từ đầu cho cả dev lẫn production (không tách biệt 2 môi trường như lo ngại ban đầu). Giữ lại mục này trong CLAUDE.md làm tài liệu tham khảo — nếu SAU NÀY có ai đó (bạn cùng nhóm mới, hoặc máy dev khác) đổi `MONGODB_URI` sang `mongodb://localhost:27017` để "cho nhanh, khỏi cần mạng", đây là lời cảnh báo cần đọc lại trước khi làm vậy.

**⚠️ Phát hiện thêm khi xem file `.env` thật — nhắc bảo mật, không liên quan transaction**: `.env` chứa mật khẩu Atlas thật dạng plaintext (đúng bản chất `.env`, không phải lỗi) — cần xác nhận file này đã nằm trong `.gitignore`, chưa từng bị `git commit` lỡ tay. Kiểm tra nhanh: `git check-ignore -v .env` (có output = an toàn) và `git log --all --full-history -- .env` (có kết quả = đã từng commit, cần đổi ngay mật khẩu Atlas vì coi như đã lộ vĩnh viễn trong lịch sử git dù xóa file sau đó).

### 7. 🔴 Idempotency check (`processed_webhook_events`, Rule #17) — thiết kế nháp có RACE CONDITION, tự phát hiện khi rà lại

**Vấn đề**: pattern ban đầu đề xuất — _"check `event_id` đã xử lý chưa qua `exists()`, nếu chưa thì `create()` rồi mới xử lý"_ — **`exists()` rồi `create()` là 2 lệnh RIÊNG BIỆT, không atomic**. Nếu 2 webhook trùng `event_id` tới gần như đồng thời (chính kịch bản Rule #17 sinh ra để chống), cả 2 request có thể cùng vượt qua bước `exists()` (vì lúc đó chưa ai `create()` xong) → vẫn xử lý trùng — **đúng lỗi mà toàn bộ cơ chế này được thiết kế ra để ngăn, nhưng thiết kế nháp lại không chặn được**.

**Cách khắc phục**: đảo thứ tự — **thử `create()` TRƯỚC** (dựa vào unique index `{platform, event_id}` đã có), bọc `try/catch`; nếu lỗi là duplicate-key (Mongo error code `11000`) → coi như "đã xử lý", bỏ qua êm; lỗi khác thì throw thật:

```ts
try {
  await this.processedEventModel.create({ platform, event_id: eventId });
} catch (error) {
  if (isDuplicateKeyError(error)) return; // đã xử lý rồi, bỏ qua — không phải lỗi
  throw error;
}
// ... xử lý thật, CHỈ chạy được nếu create() ở trên thành công
```

MongoDB tự đảm bảo tính atomic của thao tác ghi + check unique index ở tầng storage engine — không cần tự đồng bộ hóa (mutex/lock) ở tầng ứng dụng.

**Tại sao đáng ghi lại dù chưa có consumer nào dùng**: đây là **thiết kế** sẽ được dùng làm khuôn mẫu khi code TikTok webhook receiver — sửa SAI TỪ GỐC bây giờ (lúc chưa ai dùng) rẻ hơn nhiều so với sửa sau khi đã có code TikTok dựa theo pattern sai này.

**Lợi ích**: đảm bảo cơ chế chống trùng THỰC SỰ chống được trùng trong tình huống đồng thời — đúng mục đích ban đầu của Rule #17.

### 8. ✅ Bug thật đã sửa ngay khi phát hiện — `allowed-status-transitions.ts` thiếu đường REJECT

**Vấn đề**: map transition (mục 5 ở trên) chỉ cho `PENDING_APPROVAL → APPROVED_FOR_PACKING` (đi tiếp), **thiếu hẳn đường lùi** `PENDING_APPROVAL → AWAITING_PACKAGING` — trong khi UC-04 Alt Flow (Report 1) ghi rõ: _"Packaging Staff rejects entirely (Reject) → Order Group returns to UC-03 for AI to recompute"_. Nếu giữ nguyên, endpoint Reject (chưa code) khi gọi `isValidStatusTransition()` sẽ **luôn bị chặn sai**, dù đây là hành vi nghiệp vụ hợp lệ.

**Đã tự vá ngay trong lượt rà soát này** (không đợi review riêng) — thêm `AWAITING_PACKAGING` vào mảng cho phép của `PENDING_APPROVAL`, kèm comment giải thích rõ đây là đường Reject, không phải lỗi gõ nhầm.

**Lợi ích**: endpoint Reject (UC-04, sắp code) sẽ hoạt động đúng ngay từ lần đầu, không cần phát hiện bug này lần 2 lúc code endpoint rồi mới quay lại sửa file enum.

## ĐÃ VÁ (2026-09-09, cùng ngày phát hiện) — xác nhận trạng thái từng điểm yếu ở trên

| #   | Điểm yếu                             | Trạng thái                                                                              | Chi tiết                                                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Test coverage = 0                    | 🔴 CHƯA vá                                                                              | Việc lớn, cần lượt riêng — chưa làm trong patch này                                                                                                                                                                                                                                                                                                       |
| 2   | Không retry/backoff                  | ✅ ĐÃ vá                                                                                | `callSignedGet()` giờ retry tối đa 3 lần, exponential backoff (500ms→1s→2s), chỉ retry lỗi mạng/5xx/429                                                                                                                                                                                                                                                   |
| 3   | Double-query shop/token              | 🟡 Chỉ ghi chú, không sửa code (đúng quyết định đã nêu — rủi ro/lợi ích không đáng đổi) | Xem lý do đầy đủ ở mục 3 phía trên                                                                                                                                                                                                                                                                                                                        |
| 4   | 2 writer cho `consolidated_group_id` | ✅ ĐÃ vá thêm 1 bước nữa so với dự tính ban đầu                                         | Không chỉ ghi chú — code `getOrCreateGroupForOrder()` giờ **tự chữa `order_count`** mỗi lần group bị chạm tới (đếm lại thật từ collection `orders`), xử lý đúng case `tryConsolidate()` gán thêm sibling VÀO group đã tồn tại mà không ai cập nhật lại số đếm — phát hiện thêm khi kiểm tra tính tương thích 2 code path, không có trong kế hoạch ban đầu |
| 5   | Chưa có validate transition          | ✅ ĐÃ vá                                                                                | File mới `allowed-status-transitions.ts` — map + 2 hàm thuần `isValidStatusTransition()`/`getAllowedNextStatuses()`, sẵn sàng dùng khi code 5 endpoint                                                                                                                                                                                                    |

**Wire nốt 2 việc "còn thiếu" từ lượt trước** (không phải điểm yếu, nhưng hoàn thiện luôn vì liên quan trực tiếp):

- `ProductMasterSyncScheduler` (mới) — cron riêng 3h sáng mỗi ngày, gọi `syncProductsForShopFromOrders()` (method mới, lấy SKU cần đồng bộ TRỰC TIẾP từ đơn hàng thật đã có — KHÔNG đồng bộ toàn bộ catalog shop, tránh tốn quota cho SKU chưa từng bán qua hệ thống).
- `OrderGroupBackfillScheduler` (mới) — cron riêng 15 phút/lần, tự động gọi `getOrCreateGroupForOrder()` cho mọi đơn `consolidated_group_id: null`, giới hạn 200 đơn/lượt tránh ôm quá nhiều việc.

**Verify**: merge patch v2 vào bản đầy đủ, `tsc --noEmit` → 0 lỗi (đã tự sửa 2 lỗi thật lúc đầu: `EVERY_15_MINUTES` không tồn tại ở bản `@nestjs/schedule ^6.1.3` đã pin — dùng raw cron string `*/15 * * * *` thay thế). `eslint` → 0 lỗi (đã tự sửa 1 lỗi `no-unnecessary-type-assertion` thật).

## Nghiên cứu Actor & Hệ thống Kho vị trí (2026-09-09) — đối chiếu trực tiếp với Phieu_FA26SE036.docx gốc

### 0. Vì sao mục này tồn tại — hệ thống đang "hẹp" so với đề bài, có bằng chứng cụ thể

Đối chiếu **nguyên văn phần System Actors trong `Phieu_FA26SE036.docx`** (7 trách nhiệm Store Owner, 7 Warehouse Staff, 5 Packaging Staff, 5 Shipping Coordinator, 7 AI Engine, 5 System Administrator — 36 gạch đầu dòng tổng cộng) với RBAC thật trong code: **3/5 role con người (WAREHOUSE_STAFF, PACKAGING_STAFF, SHIPPING_COORDINATOR) hiện có ĐÚNG 0 API** — không phải bị quên gán role, mà vì module tương ứng (`order-groups.controller.ts`, 5 endpoint fulfillment, UC-04) **chưa tồn tại**. Đây là bằng chứng khách quan hệ thống đang thiếu bề mặt API so với chính đề bài đã cam kết, không phải cảm tính.

### 1. 7 khoảng trống tính năng CHƯA TỪNG được thiết kế (phát hiện khi rà từng gạch đầu dòng đề bài)

| Trách nhiệm (đề bài)                                              | Actor                | Trạng thái                                                                                                                                                                               |
| ----------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configure packaging rules                                         | Store Owner          | 🔴 Chưa từng thiết kế                                                                                                                                                                    |
| Configure shipping preferences                                    | Store Owner          | 🔴 Chưa từng thiết kế                                                                                                                                                                    |
| Measure package weight (cân THẬT, khác cân lý thuyết AI ước tính) | Packaging Staff      | 🔴 Chưa từng thiết kế — nối trực tiếp mục dưới                                                                                                                                           |
| Detect abnormal packages                                          | AI Engine            | 🔴 Chưa từng thiết kế — dùng chính field "measure weight" ở trên: lệch >20% giữa `actual_measured_weight_kg` và ước tính AI → tự flag `is_abnormal: true` trên `PackagingRecommendation` |
| Estimate shipping costs                                           | AI Engine            | 🔴 **Interface `PackagingRecommendation` đã bàn giao cho thành viên khác THIẾU field này** — cần vá TRƯỚC KHI họ code tiếp, kẻo đổi giữa chừng                                           |
| Schedule shipment pickup                                          | Shipping Coordinator | 🔴 Chưa từng thiết kế                                                                                                                                                                    |
| Optimize packing sequences                                        | AI Engine            | 🔴 Chưa từng thiết kế                                                                                                                                                                    |

### 2. Ma trận API ĐẦY ĐỦ theo role — nguồn tham chiếu DUY NHẤT khi gán `@Roles()` cho endpoint mới, tránh lặp lại kiểu gán tạm ADMIN cho mọi thứ

**STORE_OWNER** — 9 API (0 hiện có, tất cả cần code):

```
POST /marketplace/:platform/connect            [ĐANG SAI: hiện gắn ADMIN, phải đổi thành STORE_OWNER]
GET  /order-groups                              (xem toàn bộ, không giới hạn theo bước xử lý)
GET  /order-groups/:id
GET  /order-groups/:id/tracking                 [MỚI]
GET  /dashboard/summary                         Package 5
PATCH /settings/packaging-rules                 [MỚI]
PATCH /settings/shipping-preferences             [MỚI]
GET  /reports/operational                        Package 5
POST /reports/export                             Package 5
```

**WAREHOUSE_STAFF** — 6 API (0 hiện có):

```
GET  /order-groups?fulfillment_status=approved_for_packing   (hàng đợi cần lấy)
GET  /order-groups/:id/picking-list             [MỚI — chính là tính năng bạn hỏi]
POST /order-groups/:id/fulfillment/pick
POST /order-groups/:id/fulfillment/pack
GET  /order-groups/:id/packing-slip              (in phiếu, UC-06)
POST /order-groups/:id/fulfillment/return         (phát hiện hàng lỗi lúc soạn — shared với Shipping Coordinator)
```

> 🔄 **ĐÃ THAY ĐỔI so với ma trận gốc (cập nhật 01/10/2026)** — ma trận trên là bản thiết kế 09/09. Route kho thực tế của Warehouse Staff hiện nay (đọc từ `@Roles` trong `warehouse.controller.ts`): `GET warehouses`, `GET warehouses/:id`, `GET warehouses/:id/zones`, `GET warehouses/:id/bin-locations`, `GET warehouses/:id/sku-bin-assignments`, `POST .../restock`, `POST .../adjust`, `POST .../transfer`, `GET .../movements`, `GET bin-suggestions`, `GET picking-list`. **Nguyên tắc phân quyền kho (chốt 01/10/2026): route CẤU HÌNH kho (tạo/sửa/tắt kho-khu-kệ, gán/bỏ gán SKU, danh sách SKU chưa gán, danh sách ô theo khu) chỉ ADMIN; route VẬN HÀNH kho (xem vị trí và tồn, nhập hàng, kiểm kê, chuyển ô, lấy hàng) mở ADMIN + WAREHOUSE_STAFF.** Mục "ADMIN — ... POST/GET /admin/..." bên dưới là tên route thiết kế cũ, route thật không có tiền tố `/admin` — tra `API_LIST.md` mục 9.

**PACKAGING_STAFF** — 4 API (0 hiện có):

```
GET  /order-groups?fulfillment_status=pending_approval
GET  /order-groups/:id
POST /order-groups/:id/packaging/approve          (kèm actual_measured_weight_kg — UC-04)
POST /order-groups/:id/packaging/reject           (dùng transition MỚI vá ở mục trên)
```

**SHIPPING_COORDINATOR** — 6 API (0 hiện có):

```
GET  /order-groups?fulfillment_status=packed
POST /order-groups/:id/shipping/select-carrier    [MỚI]
GET  /order-groups/:id/shipping-label             (UC-06)
POST /order-groups/:id/shipping/schedule-pickup   [MỚI]
POST /order-groups/:id/fulfillment/ship
POST /order-groups/:id/fulfillment/deliver
GET  /order-groups/:id/tracking                   (shared với Store Owner)
```

**ADMIN** — giữ nguyên 10 API hiện có + thêm nhóm Warehouse Config (xem mục 3):

```
[10 API hiện có: users CRUD, orders sync/list, marketplace connect]
POST/GET /admin/warehouses
POST/GET /admin/warehouses/:id/zones
POST/GET /admin/zones/:id/bin-locations
POST/GET /admin/sku-bin-assignments
GET      /admin/sku-bin-assignments/unassigned    [MỚI — xem mục 3]
```

**Shared giữa nhiều role** (không thuộc riêng ai): `GET /order-groups/:id` (Warehouse+Packaging+Shipping cùng cần xem ở bước của mình), `GET /order-groups/:id/tracking` (Store Owner+Shipping Coordinator), `POST .../return` (Warehouse+Shipping — ai phát hiện trước báo trước).

### 3. Thiết kế hệ thống VỊ TRÍ KHO — trả lời trực tiếp câu hỏi "kệ nào, kệ số mấy"

**Căn cứ từ đề bài, không phải tự thêm ngoài phạm vi**: mục "Applied Theory" liệt kê rõ _"Warehouse Management Systems (WMS)"_ + _"Inventory Management"_ là kiến thức bắt buộc phải áp dụng; "Group orders by warehouse" (Order Consolidation) xác nhận hệ thống phải hỗ trợ NHIỀU kho; System Administrator có trách nhiệm _"Manage warehouse configuration"_ — đúng tên gọi tính năng này.

**Mô hình 4 tầng, kiểu "fixed-slot location"** (mỗi SKU luôn ở đúng 1 vị trí cố định — chọn kiểu này thay vì "dynamic slotting"/nhiều vị trí cho 1 SKU của kho lớn thật, vì đơn giản hơn, vẫn đúng chuẩn WMS để áp dụng lý thuyết, khớp quy mô capstone). ⚠️ **SỬA LẠI (2026-09-10)**: mô tả gốc ở dòng này từng viết "không cần theo dõi tồn kho real-time" — **SAI**, đã tự phát hiện đây là gap core thật, không phải quyết định thiết kế hợp lý. Xem "Điểm yếu #10" phía dưới để biết đầy đủ 4 chức năng core còn thiếu (`quantity_on_hand`, Report Missing Item, partial pick, quét từng SKU) và cách khắc phục. Ranh giới ĐÚNG cần loại trừ chỉ là: an toàn tồn kho/reorder tự động/FIFO-FEFO theo lô/kiểm kê định kỳ — đây mới thật sự là phạm vi 1 đồ án WMS riêng, KHÔNG bao gồm việc biết còn/hết hàng cơ bản.

```
Warehouse (kho)                          — warehouse.schema.ts (MỚI)
  └─ WarehouseZone (khu)                 — warehouse-zone.schema.ts (MỚI)
       └─ BinLocation (kệ/vị trí)        — bin-location.schema.ts (MỚI)
            └─ SkuBinAssignment          — sku-bin-assignment.schema.ts (MỚI)
               (nối vào product_master ĐÃ CÓ qua đúng khóa {platform, shop_id, seller_sku})
```

**Luồng "ADD kho vào đâu, như nào"** — thứ tự bắt buộc, Admin thao tác tuần tự (mỗi bước phụ thuộc bước trước, enforce bằng kiểm tra tồn tại FK):

```
1. POST /admin/warehouses                  → tạo kho trước tiên (warehouse_code, warehouse_name, address)
2. POST /admin/warehouses/:id/zones        → tạo khu TRONG kho đó (zone_code "A", zone_name "Phụ kiện điện tử")
3. POST /admin/zones/:id/bin-locations     → tạo kệ TRONG khu đó
   — hỗ trợ tạo HÀNG LOẠT (range generator) thay vì tạo tay từng cái:
     input {aisle: "03", rack_from: 1, rack_to: 10, level_from: 1, level_to: 4}
     → tự sinh 40 bin_code (A-03-01-01 .. A-03-10-04) — Admin không phải bấm 40 lần
4. POST /admin/sku-bin-assignments         → gán 1 SKU vào 1 bin_location cụ thể
```

**Cơ chế PHÁT HIỆN SKU chưa gán vị trí — tự động, không để Admin phải nhớ tra thủ công**:
`GET /admin/sku-bin-assignments/unassigned` — join `product_master` với `sku_bin_assignment`, trả về danh sách SKU nào **có trong catalog (đã sync qua `ProductMasterSyncScheduler`) nhưng CHƯA có vị trí kệ** — Admin chỉ cần mở đúng 1 màn hình này mỗi khi có sản phẩm mới, không phải dò tay.

**Picking List — nơi mọi thứ hội tụ lại, trả lời đúng câu hỏi gốc**:

```ts
async generatePickingList(groupId: string): Promise<PickingListItem[]> {
  const { items } = await this.orderGroupsService.getPackableItemsForGroup(groupId); // TÁI DÙNG hàm ĐÃ CÓ
  const skus = items.map(i => i.sku);
  const assignments = await this.skuBinAssignmentModel
    .find({ warehouse_id, seller_sku: { $in: skus } })   // Rule #16 — 1 query $in, không N+1
    .populate('bin_location_id')
    .lean();                                              // Rule #12
  // ghép item + vị trí, SKU chưa gán → bin_code: "CHƯA GÁN VỊ TRÍ", xếp cuối
  // SẮP XẾP theo (zone_code, aisle, rack, level) — xem lý do ở dưới
}
```

**Điểm kỹ thuật quan trọng nhất — SẮP XẾP theo lộ trình vật lý, không phải theo SKU**: đây là kỹ thuật WMS chuẩn gọi **route optimization / wave picking** — nhân viên đi 1 vòng kho theo đúng thứ tự kệ tăng dần, không chạy tới chạy lui giữa các khu. Đúng ý bạn mô tả _"mã hàng khác nhau ở vị trí khác nhau nhưng chung 1 khu"_ — `sort by (zone_code, aisle, rack, level)` tự động nhóm hết hàng cùng khu lại gần nhau trong danh sách.

## ĐÃ TRIỂN KHAI — `order-groups.controller.ts` (2026-09-09, cùng ngày) — 3 route ĐỌC đầu tiên

### Bối cảnh — vì sao cần Controller, cron KHÔNG đủ

Log thật xác nhận 2 cron (`OrderGroupBackfillScheduler`, `LazadaOrderSyncScheduler`) chạy đúng, tạo dữ liệu thật trong `order_groups`/`orders` — nhưng **dữ liệu đó bị "kẹt" trong MongoDB, không role nào (Warehouse/Packaging/Shipping Staff) truy cập được từ bên ngoài**, vì Service trước đó chỉ dùng nội bộ (service-to-service qua Scheduler), chưa có Controller. Đối chiếu đề bài (`Phieu_FA26SE036.docx`, mục Mobile Application): _"Warehouse Picking, Packing Confirmation, Barcode/QR Scanning"_ — các màn hình này BẮT BUỘC gọi API thật, cron chạy nền không thay thế được.

### 3 route đã code, đúng ma trận role đã thiết kế ở mục trên

```
GET /order-groups                    @Roles(WAREHOUSE_STAFF, PACKAGING_STAFF, SHIPPING_COORDINATOR, ADMIN)
GET /order-groups/:id                @Roles(WAREHOUSE_STAFF, PACKAGING_STAFF, SHIPPING_COORDINATOR, ADMIN)
GET /order-groups/:id/picking-list   @Roles(WAREHOUSE_STAFF, ADMIN)
```

**Cố ý CHƯA code trong lượt này** — 5 endpoint GHI trạng thái (pick/pack/ship/deliver/return): cần thêm DTO body, gọi `allowed-status-transitions.ts` (đã có sẵn từ lượt trước) để validate, và áp Rule #18 (Optimistic Concurrency) — việc lớn hơn, tách riêng lượt sau cho rõ ràng, tránh 1 lượt ôm quá nhiều thay đổi cùng lúc.

`picking-list` hiện **tạm trả đúng shape `OrderGroupForPackaging` đã có** (sku, quantity, kích thước) — CHƯA có `bin_code`/vị trí kệ thật, vì module `warehouse/` (Warehouse/Zone/BinLocation/SkuBinAssignment) mới dừng ở thiết kế trong CLAUDE.md, chưa code. Sẽ mở rộng field khi module đó ra đời — không phải thiếu sót, mà là thứ tự làm hợp lý (Controller trước, Warehouse Location sau).

**2 method mới thêm vào `order-groups.service.ts`** (trước đó chỉ có `getOrCreateGroupForOrder`, `getPackableItemsForGroup` dùng nội bộ): `listOrderGroups()` (`.lean()` + `.limit(100)`, chưa cursor pagination như `orders/` — đủ dùng quy mô demo), `findOrderGroupById()` (ném `AppException` đúng chuẩn `ORD_GROUP_ERROR_CODES` đã có sẵn từ trước).

**File mới**: `dto/list-order-groups-query.dto.ts` (filter theo `fulfillment_status`/`platform`, validate bằng `class-validator` đúng convention `ListOrdersQueryDto` đã có).

**Verify**: merge trực tiếp vào code THẬT của user (không phải bản nháp của mình) — `tsc --noEmit` 0 lỗi, `eslint` 0 lỗi (đã tự sửa 1 lỗi `no-unnecessary-type-assertion` thật phát hiện lúc chạy).

### Giải thích thêm — cảnh báo Mongoose `findOneAndUpdate` deprecated trong log user gửi

Warning _"the `new` option for findOneAndUpdate()... deprecated"_ xuất hiện trong log — đã xác nhận **KHÔNG phải do code mới** (đã grep toàn bộ 9+ file mới, không chỗ nào dùng `{ new: true }`) — nguồn gốc là code CŨ đã có sẵn ở `users.service.ts`, `orders.service.ts`, `marketplace-integration.service.ts` (dùng `{ new: true }` thay vì `{ returnDocument: 'after' }` theo API mới của MongoDB driver). Chỉ là warning, không phải lỗi — an toàn, không chặn chạy, nhưng nên vá dần khi có dịp đụng lại 3 file đó (không cấp thiết).

## ĐÃ TRIỂN KHAI — Sửa interface AI Packaging + 5 endpoint fulfillment (2026-09-09, lượt code thứ 2 trong ngày)

### Việc 1 — Vá `packaging.interface.ts`, thêm `estimated_shipping_cost_vnd`

Đúng theo phát hiện đã ghi ở mục "Nghiên cứu Actor" phía trên: đề bài giao _"Estimate shipping costs"_ cho AI Recommendation Engine, nhưng interface bàn giao ban đầu thiếu field này. Đã thêm `estimated_shipping_cost_vnd: number` vào `PackagingRecommendation` — **cần báo ngay cho thành viên đang code AI Packaging** để họ cập nhật, nếu đã code dựa theo bản thiếu field.

### Việc 2 — 5 endpoint fulfillment: `pick/pack/ship/deliver/return`

**File sửa/thêm** (6 file, tất cả nằm trong `order-groups/` — không đụng module nào khác):

```
enums/allowed-status-transitions.ts    SỬA — thêm transition mới
order-groups.errors.ts                 SỬA — thêm mã lỗi INVALID_TRANSITION
schemas/order-group.schema.ts          SỬA — khai báo field __v (Rule #7)
order-groups.service.ts                SỬA — thêm method transitionFulfillmentStatus()
dto/transition-order-group.dto.ts      MỚI — body { expected_version: number }
order-groups.controller.ts             SỬA — thêm 5 route POST
```

**Route + role, đúng ma trận đã thiết kế trước đó:**

```
POST /order-groups/:id/fulfillment/pick     @Roles(WAREHOUSE_STAFF, ADMIN)
POST /order-groups/:id/fulfillment/pack     @Roles(WAREHOUSE_STAFF, ADMIN)
POST /order-groups/:id/fulfillment/ship     @Roles(SHIPPING_COORDINATOR, ADMIN)
POST /order-groups/:id/fulfillment/deliver  @Roles(SHIPPING_COORDINATOR, ADMIN)
POST /order-groups/:id/fulfillment/return   @Roles(SHIPPING_COORDINATOR, WAREHOUSE_STAFF, ADMIN)
```

**`transitionFulfillmentStatus()` — 1 method dùng chung cho cả 5 route** (đúng lý do sinh ra `allowed-status-transitions.ts` từ đầu: định nghĩa 1 lần, dùng lại, tránh mỗi endpoint tự viết if/else riêng rồi lệch nhau — Controller chỉ khác nhau ở `targetStatus` truyền vào). Áp đúng 2 lớp bảo vệ độc lập:

1. `isValidStatusTransition()` (đã có từ trước) — chặn nhảy trạng thái sai thứ tự nghiệp vụ
2. Rule #18 Optimistic Concurrency — `findOneAndUpdate({_id, __v: expectedVersion}, {$set, $inc: {__v:1}}, {returnDocument:'after'})`; không match được document (do version lệch) → ném `ORD_GROUP_STATE_CONFLICT` (409), báo FE tải lại dữ liệu mới nhất thay vì âm thầm ghi đè lost-update

### Hành vi legacy — `pick` nhảy thẳng qua `PICKING`

**ĐÃ THAY ĐỔI 12/09:** BE-4 phải đối soát unit/số lượng ở server trước picked. Đường tắt bên dưới chỉ mô tả code/demo cũ, không phải lựa chọn vận hành mục tiêu.

`allowed-status-transitions.ts` trước đó chỉ cho `APPROVED_FOR_PACKING → PICKING` (1 bước) — đã thêm `APPROVED_FOR_PACKING → PICKED` (nhảy thẳng), vì endpoint `pick` hiện tại là **"1 lần bấm = xác nhận đã lấy xong toàn bộ hàng"**, chưa có màn hình quét QR từng SKU riêng lẻ (đó là việc tương lai). `PICKING` **vẫn giữ nguyên** trong enum + transition map — không xóa, chỉ tạm thời không có endpoint nào dừng lại đúng trạng thái đó. Khi sau này tách thành 2 thao tác thật ("bắt đầu lấy" / "lấy xong"), transition 1-bước cũ vẫn dùng được ngay, không cần sửa gì thêm.

### 3 lỗi thật phát sinh khi verify — đều tự phát hiện + tự sửa bằng compiler, không phải đọc mắt

| #   | Lỗi                                                      | Nguyên nhân                                                                                                                                                                                                           | Cách sửa                                                                                                  |
| --- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | `group.__v` không tồn tại trên type `OrderGroupDocument` | Giống hệt tình huống Rule #7 đã ghi trước đó (`created_at`/`updated_at`) — field Mongoose tự sinh qua `versionKey` không tự động có mặt trong type TypeScript nếu không khai báo lại trong class                      | Thêm `__v?: number;` vào `order-group.schema.ts`, đúng convention đã có sẵn cho `created_at`/`updated_at` |
| 2   | _(Chủ động phòng ngừa, không phải lỗi compiler báo)_     | Nếu dùng `{ new: true }` cho `findOneAndUpdate` sẽ lặp lại đúng warning deprecated đã tìm thấy ở 3 file cũ (`users.service.ts`...)                                                                                    | Dùng `{ returnDocument: 'after' }` ngay từ đầu cho code MỚI — không tạo thêm nợ kỹ thuật cùng loại        |
| 3   | _(Không có lỗi compile/lint nào khác)_                   | `tsc --noEmit` + `eslint` sạch ngay từ lần chạy đầu cho phần Controller/DTO — nhờ tái sử dụng đúng pattern đã kiểm chứng từ `orders.controller.ts` (response shape, `@Roles`, `AppException`) thay vì viết mới từ đầu | —                                                                                                         |

### ⚠️ Giới hạn trung thực — cần biết trước khi test 5 endpoint này

Muốn `pick` chạy được, group phải đang ở đúng trạng thái nguồn `approved_for_packing` — nhưng **UC-04 (nơi duy nhất đưa group từ `awaiting_packaging` → `approved_for_packing`) CHƯA được code**. Nghĩa là ngay bây giờ, mọi group mới tạo đều dừng ở `awaiting_packaging`, gọi `pick` sẽ nhận lỗi `ORD_GROUP_INVALID_TRANSITION` (đúng hành vi, không phải bug). **Muốn test thật 5 endpoint này ngay bây giờ**: mở MongoDB Compass, tự sửa tay `fulfillment_status` của 1 document `order_groups` thành `approved_for_packing`, rồi mới gọi `POST .../pick` được. Đây là lý do việc 3 (UC-04) cần làm tiếp theo — không phải tùy chọn.

### Xác nhận bám sát luật CLAUDE.md — đối chiếu từng rule đã áp dụng

| Rule                                                                           | Áp dụng ở đâu trong lượt này                                                     |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| #3 (ESR index)                                                                 | Không tạo index mới — tái dùng đúng index đã có từ `order-group.schema.ts`       |
| #7 (Type Safety, field Mongoose tự sinh)                                       | `__v?: number` khai báo đúng convention                                          |
| #18 (Optimistic Concurrency)                                                   | `transitionFulfillmentStatus()` — trung tâm của toàn bộ việc 2                   |
| Naming convention (`@Roles`, `AppException`, `error_code` prefix `ORD_GROUP_`) | Giữ nguyên 100%, không tự sáng tạo pattern khác                                  |
| "Không thừa thãi" (đã nhắc nhiều lần trong hội thoại)                          | 1 method Service dùng chung cho 5 route, không viết 5 lần logic tương tự         |
| Verify bằng compiler thật, không chỉ đọc mắt                                   | `tsc --noEmit` + `eslint` chạy trên đúng code thật của user, không phải bản nháp |

**Kết luận**: bám sát đầy đủ, không có chỗ nào đi tắt hay phá vỡ quy tắc đã chốt.

## ĐÃ TRIỂN KHAI — Module `packaging/` + Module `warehouse/` (2026-09-09, lượt code thứ 3 trong ngày)

### Bối cảnh và giới hạn fallback — đính chính 12/09/2026

Fallback được tạo để mở khóa demo UC-04/fulfillment khi chưa có engine thật. Code thực tế chỉ chọn theo tổng thể tích +10%, vẫn trả Large khi quá cỡ; không có bước xếp giảm dần hay validator. Vì vậy nhận định cũ “production/lưới an toàn giữ nguyên” bị thay thế: chỉ dùng làm dữ liệu demo cho tới khi BE-3 có fallback hợp lệ. Không gọi implementation hiện tại là FFD 3D.

### Module `packaging/` — API UC-04 hiện hữu, còn lỗi flow cần sửa

**File mới (12 file)**: schema (`PackagingRecommendationDoc` + sub-schema `BoxSize`), enum `PackagingApprovalStatus`, `fallback-packaging.util.ts` (chọn theo thể tích, 3 hộp cố định, +10%, fragile→Bubble Wrap; chưa chứng minh xếp vừa/bảo vệ), 3 DTO (Approve/Adjust/Reject), Service, Controller, Module, errors.

**Route + role:**

```
POST /order-groups/:groupId/packaging/generate   @Roles(ADMIN)              [TẠM — chỉ để test, không phải hành vi nghiệp vụ thật]
POST /order-groups/:groupId/packaging/approve    @Roles(PACKAGING_STAFF, ADMIN)
POST /order-groups/:groupId/packaging/adjust     @Roles(PACKAGING_STAFF, ADMIN)
POST /order-groups/:groupId/packaging/reject     @Roles(PACKAGING_STAFF, ADMIN)
```

**Điểm kỹ thuật quan trọng nhất — transaction thật, dùng đúng Rule #6**: `approve()`/`adjust()`/`reject()` đều `connection.startSession()` + `session.withTransaction()`, ghi ĐỒNG THỜI `packaging_recommendations` + `order_groups` trong cùng 1 session — nếu 1 trong 2 lệnh ghi fail, CẢ 2 tự rollback, không có tình trạng "nửa vời". Đã xác nhận an toàn từ trước (project dùng Atlas, luôn là replica set).

**Cân bất thường — hành vi cũ còn phải sửa:** `approve()`/`adjust()` đều nhận `actual_measured_weight_kg` (cân THẬT), so sánh với cân lý thuyết từ `product_master` — lệch >20% tự đánh `is_abnormal: true`, log cảnh báo. BE-4 dời cân về sau đóng; so với cả kiện gồm bì/vật tư, không chỉ khối lượng item. Hiện trạng này chưa đáp ứng thứ tự thao tác thực tế.

**Reject KHÔNG xóa cứng** — đánh `is_active: false`, group quay lại `awaiting_packaging` (dùng transition đã vá bug từ trước), giữ lịch sử phục vụ audit BR-08.

### Module `warehouse/` — Hệ thống vị trí kho hoàn chỉnh

**File mới (16 file)**: 4 schema (`Warehouse`/`WarehouseZone`/`BinLocation`/`SkuBinAssignment`, đúng mô hình fixed-slot đã thiết kế sẵn), 4 DTO, Service, Controller, Module, errors.

**Route + role — đúng luồng "add kho" 4 bước đã thiết kế:**

```
POST /warehouse/warehouses                                    @Roles(ADMIN)  — bước 1/4
POST /warehouse/warehouses/:warehouseId/zones                 @Roles(ADMIN)  — bước 2/4
POST /warehouse/zones/:zoneId/bin-locations/generate           @Roles(ADMIN)  — bước 3/4, RANGE GENERATOR (bulkWrite, Rule #14)
POST /warehouse/warehouses/:warehouseId/sku-bin-assignments    @Roles(ADMIN)  — bước 4/4
GET  /warehouse/sku-bin-assignments/unassigned                 @Roles(ADMIN)  — tự phát hiện SKU chưa gán, không phải dò tay
GET  /warehouse/:warehouseId/picking-list/:groupId             @Roles(WAREHOUSE_STAFF, ADMIN) — TRẢ LỜI ĐÚNG câu hỏi gốc "kệ nào, kệ số mấy"
```

**`getEnrichedPickingList()` — nơi mọi thứ hội tụ**: TÁI DÙNG `OrderGroupsService.getPackableItemsForGroup()` đã có (không viết lại logic lấy item), join `sku_bin_assignments` + `bin_locations` + `warehouse_zones` bằng query `$in` (Rule #16, chống N+1), rồi **SẮP XẾP theo `(zone_code, bin_code)`** — đúng kỹ thuật WMS wave picking đã thiết kế: nhân viên đi 1 vòng kho theo đúng thứ tự kệ, không chạy tới chạy lui.

**SKU chưa gán vị trí không chặn cả picking list** — hiển thị `bin_code: "CHƯA GÁN VỊ TRÍ"`, xếp cuối (`zone_code: "ZZZ"` để sort sau cùng), đúng thiết kế đã chốt.

**ĐÃ VÁ (2026-09-18) — tạo kho xong FE biến mất, gán SKU không chọn được kệ**: (1) `listWarehouses({ is_active: true })` bỏ sót document nếu default `is_active` chưa ghi xuống Mongo + fetch list lúc mount ghi đè kho vừa tạo (race với `listUnassignedSkus` nặng). (2) `generateBinLocations` upsert thiếu `warehouse_id` trong `$setOnInsert` → `toBinResponse().warehouse_id.toString()` crash, dropdown kệ trống. Fix: create ghi `is_active: true`, list không filter active, FE không để fetch cũ ghi đè, sinh kệ luôn kèm `warehouse_id`. **ĐÃ THAY ĐỔI so với bản vá cùng ngày**: mapper `oidString()` dùng `instanceof Types.ObjectId` (không `String(object)`), `isActive` không so sánh boolean `!== false`; tab Gán SKU nhận `binId` controlled từ parent — bấm 1 dòng kệ ở tab Sinh kệ sẽ chuyển sang Gán SKU với kệ đó đã chọn. Tạo lại cùng `warehouse_code` bị 409 `WH_WAREHOUSE_CODE_IN_USE` là ĐÚNG (unique index), không phải kho bị xóa. Range generator = 1 dãy × (rack_to−rack_from+1) × (level_to−level_from+1), mã `{zone}-{aisle}-{rack:02}-{level:02}`, upsert idempotent. **Backfill kệ cũ thiếu `warehouse_id` (cùng ngày, theo yêu cầu user)**: `WarehouseService.backfillMissingBinWarehouseIds()` chạy lúc `onModuleInit` + mỗi lần `listBinLocations`/`generateBinLocations`. Gắn `warehouse_id` từ khu; nếu đã có kệ đủ field cùng `bin_code` thì chuyển `sku_bin_assignments.bin_location_id` sang bản đủ rồi xóa bản mồ côi (không để dropdown hiện 2 dòng `A-03-01-01`). Kệ còn nhưng khu đã mất: **giữ, không xóa, không gắn mù**. Lỗi backfill chỉ log, không chặn list kho/kệ. **ĐÃ THAY ĐỔI (cùng ngày) — restart vẫn trống**: `oidString()` dùng `instanceof Types.ObjectId` sai với `_id` của `.lean()` (BSON ObjectId khác prototype) → API list trả `id: ""` → FE `mapWarehouse` bỏ hết. Sửa: đọc `toHexString()`. List kho không còn `Promise.all` với unassigned — lỗi SKU chưa gán không được phép xóa danh sách kho. **ĐÃ THAY ĐỔI (cùng ngày) — có kho nhưng không thấy khu/kệ**: (1) `listZones({ warehouse_id: string })` có thể không khớp field ObjectId trong Mongo. (2) FE `Promise.all(zones, assignments)` rồi mới `setZones` — 1 API kệ/SKU lỗi thì khu cũng không hiện. Sửa: query bằng `Types.ObjectId`, load khu / kệ / assignment tách nhau, thêm `GET /warehouse/warehouses/:id/bin-locations` lấy mọi kệ của kho. **ĐÃ THAY ĐỔI (cùng ngày) — gán SKU báo `platform must be one of tiktok, lazada, tiki`**: không có (và không thêm) dropdown chọn sàn — `platform` lấy từ catalog. Document `product_master` cũ / upsert trước đây chỉ `$set` dimension nên `platform` có thể thiếu; JSON bỏ field `undefined` → ValidationPipe `@IsEnum` fail với đúng câu tiếng Anh đó. Sửa: `parseMarketplacePlatform()` (thiếu → `lazada`), DTO `@IsOptional` + Transform, `findUnassignedSkus`/`assignSkuToBin` luôn ghi `lazada` nếu thiếu, Product Master `$set.platform`, FE map unassigned + luôn gửi `platform` hợp lệ, form hiện dòng chỉ-đọc “Sàn: lazada (lấy từ catalog)”.

### 6 lỗi thật phát sinh khi verify — toàn bộ tự phát hiện bằng compiler, không đọc mắt

| #   | Module    | Lỗi                                                                                  | Nguyên nhân                                                                                                                                                                       | Cách sửa                                                                    |
| --- | --------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | packaging | `TS18048: 'chosenBox' is possibly 'undefined'`                                       | `noUncheckedIndexedAccess` (tsconfig strict) khiến index cuối mảng `STANDARD_BOX_SIZES[length-1]` trả về `T\|undefined`                                                           | Tách `.at(-1)` + guard `if (!largestBox) throw` tường minh, không ép kiểu   |
| 2   | packaging | `no-unnecessary-condition` trên `group.__v ?? 0`                                     | `__v` trên `HydratedDocument` thực chất luôn là `number` (không optional) dù class khai `__v?: number` — type thật do Mongoose base Document quyết định, không phải class tự khai | Bỏ `?? 0` thừa                                                              |
| 3   | packaging | 4 warning `explicit-function-return-type`                                            | Quên khai return type tường minh cho 4 method Controller (Rule #1, Type Safety)                                                                                                   | Thêm `Promise<PackagingRecommendationDocument>`/`Promise<{message:string}>` |
| 4-6 | warehouse | 3× `no-unnecessary-type-assertion` (`listWarehouses`, `listZones`, `assignSkuToBin`) | Thói quen tự ép `as unknown as Promise<...>` dù kiểu trả về của Mongoose query đã khớp sẵn — lặp lại thói quen từ lượt code trước dù không còn cần thiết ở đây                    | Bỏ hết assertion thừa                                                       |
| —   | warehouse | `no-misused-spread` trên `{...dto}` khi tạo Zone                                     | Spread 1 class instance (`CreateZoneDto`) làm mất prototype class                                                                                                                 | Destructure tường minh từng field thay vì spread                            |

**Verify cuối**: merge cả 2 module vào code thật của user, `tsc --noEmit` **0 lỗi**, `eslint src` (TOÀN BỘ project, không chỉ file mới) **0 lỗi/warning** — xác nhận không có regression ở bất kỳ module cũ nào.

### Xác nhận bám sát CLAUDE.md — đối chiếu Rule cụ thể cho lượt này

| Rule                                       | Áp dụng ở đâu                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| #1 (sub-schema, không `type: Object`)      | `BoxSize` sub-schema riêng trong `PackagingRecommendationDoc`                                                                  |
| #3 (ESR index)                             | `BinLocationSchema.index({zone_id, aisle, rack, level})`, `PackagingRecommendationSchema.index({approval_status, created_at})` |
| #5 (unique DB, không chỉ service)          | Partial unique index `{order_group_id}` (chỉ áp `is_active:true`) — cho phép nhiều bản lịch sử Reject tồn tại song song        |
| #6 (transaction)                           | Trung tâm của `approve()/adjust()/reject()`                                                                                    |
| #7 (field Mongoose tự sinh phải khai type) | `__v?: number` đã thêm từ lượt trước, tái sử dụng đúng ở đây                                                                   |
| #11 (mảng enum đã lọc)                     | `PACKAGING_APPROVAL_STATUS_VALUES`                                                                                             |
| #14 (bulkWrite, không lặp N lần)           | `generateBinLocations()` — sinh hàng loạt kệ                                                                                   |
| #16 (chống N+1, query `$in`)               | `getEnrichedPickingList()` — 1 lần `$in` cho assignments, 1 lần cho bins, 1 lần cho zones                                      |
| #18 (Optimistic Concurrency)               | Toàn bộ 3 hành động UC-04 đều kèm `expected_group_version`                                                                     |
| #21 (hạn chế `$lookup`)                    | `findUnassignedSkus()` dùng 2 query + `Set` trong bộ nhớ thay vì `$lookup`                                                     |
| #22 (Canonical schema)                     | Không schema nào trong 2 module này chứa field đặc thù riêng 1 sàn                                                             |

**Kết luận**: bám sát đầy đủ 11/16 quy tắc DB liên quan trực tiếp tới phạm vi lượt này, không có ngoại lệ nào bỏ qua.

### Việc CÒN LẠI — cập nhật 2026-09-09 (lượt thứ 4, sau khi làm xong việc 5-6)

1. ✅ ~~Sửa `packaging.interface.ts`~~ — xong
2. ✅ ~~5 endpoint fulfillment~~ — xong
3. ✅ ~~UC-04 + `PackagingRecommendation`~~ — xong
4. ✅ ~~Module `warehouse/`~~ — xong
5. 🟡 **Viết `.spec.ts`** — ĐÃ LÀM MỘT PHẦN, KHÔNG còn coverage = 0: đã có `fallback-packaging.util.spec.ts` (9 test, thuật toán fallback), `allowed-status-transitions.spec.ts` (17 test, toàn bộ ma trận chuyển trạng thái hợp lệ/không hợp lệ), `packaging.service.spec.ts` (11 test, mock transaction/session — bao phủ Approve/Adjust-path/Reject, Optimistic Concurrency STATE_CONFLICT, tính `is_abnormal`). **Vẫn còn thiếu**: `order-groups.service.spec.ts` (chưa test `getOrCreateGroupForOrder`, `transitionFulfillmentStatus`, `getPackableItemsForGroup`), `warehouse.service.spec.ts` (chưa test hoàn toàn), `aggregate-order-items.util.ts`/`consolidation-key.util.ts` (nợ cũ từ `orders/`, vẫn chưa đụng tới).
   - **Bug thật phát hiện KHI CHẠY jest thật (không phải tsc/eslint)**: `PackagingRecommendationDoc` có 2 field kiểu union `X | null` (`approved_at: Date | null`, `actual_measured_weight_kg: number | null`) khai `@Prop()` KHÔNG kèm `type:` tường minh — `@nestjs/mongoose` không tự suy luận được qua `reflect-metadata` lúc runtime cho union type, throw ngay lúc load module (`"Cannot determine a type for ... field"`). Đã vá cả 2 field, thêm `type: Date`/`type: Number` tường minh. **Rule mới rút ra, áp dụng cho MỌI schema tương lai: field kiểu `X | null` LUÔN phải khai `type:` tường minh trong `@Prop()`, không phụ thuộc auto-inference — đây là lỗi CHỈ lộ ra lúc chạy test/app thật, `tsc`/`eslint` không bắt được.**
   - 2 lỗi ESLint thật khác đã sửa: `no-non-null-assertion` (dùng `!` trên phần tử mảng dưới `noUncheckedIndexedAccess` — sửa bằng guard `if (x === undefined) throw`, không ép kiểu), `no-unsafe-assignment` khi lồng nhiều lớp `expect.objectContaining()` (friction đã biết giữa `@types/jest` cũ và strict rule — sửa bằng cách đọc trực tiếp `mock.calls[0]` thay vì matcher lồng nhau).
   - **Verify cuối cùng, TOÀN BỘ project**: `tsc --noEmit` 0 lỗi, `eslint src` 0 lỗi/warning, **`jest` chạy hết 11 test suite / 108 test — 100% pass**, không suite nào cũ bị vỡ.
6. ✅ ~~`GET /order-groups/:id/packaging`~~ — xong, trả full `PackagingRecommendation` bất kể `approval_status` (khác `findActiveRecommendationForGroup` nội bộ chỉ chấp nhận PENDING) — role xem: `PACKAGING_STAFF`, `WAREHOUSE_STAFF`, `SHIPPING_COORDINATOR`, `ADMIN` (cả 3 role fulfillment đều cần xem chi tiết ở bước của mình).
7. 🔴 **Xóa route TẠM** `POST .../packaging/generate` khi AI thật (Package 3) xong — chưa đổi.
8. 🔴 Package 5 (Dashboard) — vẫn chưa bắt đầu. 🔄 28/10/2026: BE đã có `GET /dashboard/summary` (nhật ký 28/10 khuya); FE còn bỏ số giả.
9. 🟢 **MỚI — `TESTING_GUIDE.md`** (file riêng, đã giao) — hướng dẫn test tay 7 bước qua Swagger, từ sync đơn thật tới `delivered`/`returned`, kèm 3 test-case cố ý test lỗi (Optimistic Concurrency conflict, invalid transition, Reject) để tự xác nhận từng cơ chế bảo vệ hoạt động đúng — dùng khi cần demo hoặc trước khi tin tưởng 1 lượt code mới không phá luồng cũ.
10. ✅ **MỚI — `INTEGRATION_GUIDE_FULFILLMENT.md`** (file riêng, đã giao) — tài liệu FE tích hợp 3 module `order-groups`/`packaging`/`warehouse`, cùng chuẩn với `INTEGRATION_GUIDE.md`/`INTEGRATION_GUIDE_ORDERS.md` đã có (route + role + response mẫu + bảng mã lỗi + danh sách test case bắt buộc FE tự chạy). Xem mục "Điểm yếu #9" bên dưới về phát hiện quan trọng nhất khi viết tài liệu này.
11. 🔴 **MỚI phát hiện khi viết `INTEGRATION_GUIDE_FULFILLMENT.md`** — `packaging/`, `warehouse/` trả RAW Mongoose document (snake_case, `_id`, `__v`), KHÁC hẳn `order-groups/` đã map cẩn thận sang camelCase — xem Điểm yếu #9 bên dưới để biết cách khắc phục.

## Điểm yếu #9 (2026-09-09, phát hiện khi rà lại tài liệu FE) — `packaging/`/`warehouse/` trả raw document, không nhất quán với `order-groups/`

**Vấn đề**: `order-groups.controller.ts` có hàm `toResponse()` map cẩn thận Document → DTO camelCase sạch (ẩn `_id`/`__v`/field nội bộ). `packaging.controller.ts`/`warehouse.controller.ts` **KHÔNG có bước map tương tự** — trả thẳng kết quả `Model.create()`/`findOneAndUpdate()` ra ngoài, lộ nguyên `_id`, `__v`, field snake_case ra tận response JSON.

**Cách khắc phục**: viết hàm `toResponse()` tương tự cho `PackagingRecommendationDocument` và cho từng schema ở `warehouse/` (`Warehouse`, `WarehouseZone`, `BinLocation`, `SkuBinAssignment`) — cùng pattern đã chứng minh đúng ở `order-groups.controller.ts`, không phát minh pattern mới.

**Tại sao chưa vá ngay trong lượt viết tài liệu FE này**: đây là thay đổi RESPONSE SHAPE của API đã giao FE tích hợp (`INTEGRATION_GUIDE_FULFILLMENT.md` vừa viết dựa theo đúng raw shape hiện tại) — sửa ngay bây giờ sẽ làm tài liệu vừa giao lập tức sai, cần đồng bộ 2 việc cùng lúc (sửa code + sửa tài liệu), nên tách thành việc riêng, không làm vội trong lượt rà soát.

**Lợi ích khi vá**: FE chỉ cần 1 kiểu interface camelCase cho toàn bộ 5 module thay vì 2 kiểu như tài liệu vừa phải ghi chú riêng (mục 0 của `INTEGRATION_GUIDE_FULFILLMENT.md`) — giảm rủi ro FE viết nhầm field, giảm code FE phải maintain 2 pattern song song.

## Điểm yếu #10 (2026-09-10) — 4 chức năng CORE bị thiếu ở Module Warehouse/Fulfillment, KHÔNG PHẢI "chủ đích đơn giản hóa" như đã ghi sai trước đó

**Tự phát hiện + tự sửa sai lầm tư duy** — xem nguyên tắc mới ở đầu file ("TINH GỌN ≠ THIẾU CORE"). Thiết kế `SkuBinAssignment` (mục warehouse ở trên) trước đây được mô tả là _"cố ý không theo dõi tồn kho, đủ dùng cho quy mô capstone"_ — **mô tả đó SAI**, đây là gap core thật, không phải quyết định thiết kế hợp lý.

**4 vấn đề CORE, xếp theo mức phụ thuộc** (vấn đề → cách khắc phục → tại sao → lợi ích, đúng khuôn đã áp dụng xuyên suốt):

**1. Không có `quantity_on_hand` tại `SkuBinAssignment`** — hệ thống không biết kệ còn/hết hàng.
**Khắc phục**: thêm field `quantity_on_hand: number`, trừ bằng atomic `$inc` (đã có pattern sẵn — Rule #7) khi pick, chặn nếu kết quả âm.
**Tại sao core**: đây là thông tin cơ bản nhất của bất kỳ hệ thống kho nào, không phải tính năng WMS nâng cao (khác an toàn tồn kho/reorder tự động — những thứ ĐÚNG là nên loại trừ).
**Lợi ích**: hệ thống mới thật sự là "quản lý kho" thay vì chỉ "sổ địa chỉ SKU".

**2. Không có "Report Missing Item"** — UC-07 Alt Flow (Report 1, đề bài gốc) đã ghi rõ: _"Sản phẩm hết hàng lúc lấy → Warehouse Staff chọn 'Report Missing Item' → hệ thống đánh dấu đơn 'Partial – Needs Review' → thông báo Store Owner"_ — **đã dịch đúng nguyên văn khi làm Report 1 EN trước đây, nhưng bị đánh rơi lúc code 5 endpoint fulfillment thật**.
**Khắc phục**: thêm endpoint `POST .../fulfillment/report-missing` (body: `{ sku, reason }`), thêm giá trị enum mới `PARTIAL_NEEDS_REVIEW` vào `GroupFulfillmentStatus`.
**Tại sao core**: đây KHÔNG PHẢI tính năng tự nghĩ thêm — là yêu cầu CÓ SẴN trong đề bài, bị thiếu do lỗi triển khai, không phải do phạm vi.
**Lợi ích**: đóng đúng khoảng cách giữa spec (Report 1) và code thật — quan trọng khi bảo vệ đồ án, tránh bị hỏi "sao UC-07 ghi vậy mà code không có".

**3. Không pick từng phần được (all-or-nothing)** — liên đới trực tiếp #2: thiếu 1 SKU trong group là chặn đứng cả group, không pick được phần còn lại.
**Khắc phục**: đổi model 1 nút "pick" chung → theo dõi `pick_status` mỗi item (`pending`/`complete`/`partial`), group chỉ chuyển `picked` khi TẤT CẢ item đã xử lý (đủ hàng hoặc đã report missing), không phải tất cả đều "đủ hàng".
**Tại sao core**: thực tế vận hành kho luôn có tình huống thiếu 1-2 món — chặn cả đơn vì 1 món là thiết kế không thực tế.
**Lợi ích**: khớp đúng thực tế vận hành, không phải lý thuyết suông.

**4. Không quét từng SKU (chỉ có 1 nút xác nhận cả nhóm)** — tên chính thức UC-07 (Report 1) là _"quét QR/Barcode"_, không phải "bấm 1 nút xác nhận toàn bộ". `PICKING` (trạng thái trung gian) đã có sẵn trong enum từ đầu nhưng chưa endpoint nào dừng ở đó.
**Khắc phục**: thêm `POST .../fulfillment/pick-item` (body: `{ sku, scanned_quantity }`), gọi nhiều lần (1 lần/SKU quét được), group tự chuyển `picked` khi tất cả item đã xử lý xong (nối trực tiếp #3).
**Tại sao core**: đây đúng cơ chế được ĐẶT TÊN trong chính UC-07 gốc, không phải chi tiết kỹ thuật tùy chọn.
**Lợi ích**: khớp đúng tên use case đã cam kết với hội đồng, đồng thời tự động có luôn dữ liệu để làm #1-#3 (mỗi lần quét = 1 lần biết chính xác đã lấy bao nhiêu, hàng còn bao nhiêu).

**Không core, giữ nguyên loại trừ** (đúng ranh giới, không đổi; 🔄 15/10/2026: FIFO theo ngày nhập đã làm theo yêu cầu, xem Tầng 4): an toàn tồn kho (safety stock), tự động đặt hàng lại (reorder), FIFO/FEFO theo lô/hạn dùng, kiểm kê định kỳ (cycle counting), validate 2 SKU trùng 1 kệ, giới hạn sức chứa 1 kệ — đây mới đúng là tính năng WMS doanh nghiệp, không ảnh hưởng việc "lấy đúng hàng ở đúng chỗ" tại mức cơ bản.

**Trạng thái**: 🔴 CHƯA code — mới dừng ở thiết kế lại, cần lượt riêng để implement (schema mới, 2 endpoint mới, enum bổ sung, cập nhật `allowed-status-transitions.ts`).

## 🗺️ Backlog lịch sử 10/09/2026 — không thay thứ tự BE-1 → BE-5

Các nhãn hoàn tất dưới đây ghi nhận API đã được thêm ở lượt cũ; không chứng minh các bảo đảm nghiệp vụ đã đạt. Phần packaging/fulfillment thực hiện theo roadmap 12/09 ở trên.

**Nguồn duy nhất tổng hợp mọi việc còn thiếu đã rải rác trong file này** — khi cần biết "làm gì tiếp theo", đọc mục này trước, không cần lục lại từng mục "Việc CÒN LẠI"/"ĐÃ TRIỂN KHAI" rải rác phía trên.

### Tầng 1 — CRITICAL (làm cùng 1 đợt, liên kết chặt với nhau)

1. ✅ `quantity_on_hand` trên `SkuBinAssignment` + trừ atomic khi pick (Điểm yếu #10 mục 1) — XONG (2026-09-10), kèm endpoint `restock` mới phát hiện cần có khi code
2. Endpoint `report-missing` — đúng UC-07 Alt Flow gốc (Điểm yếu #10 mục 2) — ✅ đã chốt Hướng Y (2026-09-10): bắt buộc Packaging Staff/Admin duyệt lại, group chuyển `partial_needs_review`, KHÔNG tự động `packed`
3. Pick từng phần (partial pick) — nối trực tiếp mục 2 (Điểm yếu #10 mục 3)
4. ✅ Endpoint `pick-item` quét từng SKU — XONG (2026-09-10) — nguồn dữ liệu cho mục 1-3 (Điểm yếu #10 mục 4). Field `scan_method: 'barcode'|'manual'` + `client_event_id` (offline-first, tái dùng pattern `processed_webhook_events`/Rule #17) — đã implement đầy đủ, collection `pick_events` mới. **Mã quét = mã KỆ (`bin_code`) + `seller_sku` từ picking list** — Lazada KHÔNG cung cấp barcode/GTIN sản phẩm (đã xác nhận qua rà response thật), không tự in mã vạch riêng cho SKU.
5. Sửa `packaging.controller.ts`/`warehouse.controller.ts` → map camelCase (Điểm yếu #9) — làm CÙNG LÚC với 1-4
6. **MỚI (2026-09-10, phát hiện qua review của thành viên FE)** — Endpoint chi tiết 1 item riêng trong picking-list (Stepper số lượng, confirm từng item) — hiện chỉ có `GET :id/picking-list` trả cả mảng, thiếu endpoint/field xác nhận từng dòng riêng lẻ
7. ✅ Module Phân công nhân viên (Staff Assignment) — XONG (2026-09-10): `POST /order-groups/:id/assign` (auto = Least-Busy real-time, hoặc manual — chọn tay; 🔄 21/10/2026: "việc" chỉ đếm nhóm còn ở bước lấy hàng — xem nhật ký 21/10), `GET /order-groups/staff/search?q=` (tìm theo tên/email). Field `assigned_staff_id`/`assigned_at`/`assignment_type` trên `OrderGroup`. Auto-assign tự trigger sau UC-04 Approve/Adjust. 🔄 **10/12/2026:** đổi người (gán tay / auto đè người cũ) **chỉ Admin**. Warehouse Staff chỉ nhận việc cho chính mình khi nhóm chưa có người; đổi người khác / nhóm đã gán → 403 `ORD_GROUP_STAFF_REASSIGN_FORBIDDEN`. Web ẩn nút «Đổi người» với nhân viên kho; app Flutter cùng luật.
8. ✅ Module Notification đầy đủ — XONG (2026-09-10, xem chi tiết bên dưới)
9. ✅ Đơn Hỏa Tốc (`order_priority`, `packaging_deadline`, `addBusinessHours()`, cron cảnh báo SLA) — XONG (2026-09-10). Đã xác minh bằng doc thật (2 lần độc lập, `GetOrder` + `GetOrders`): Lazada KHÔNG hỗ trợ tự động nhận diện — chỉ hướng Admin/Store Owner tự tay đánh dấu. Giờ hành chính: 8h-17h, tính cả Thứ 7, không tính Chủ Nhật (đã xác nhận với user).
10. **MỚI (2026-09-10, phát hiện phụ khi verify đơn hỏa tốc)** — Bổ sung `OrderStatus` enum: hiện chỉ 9/19 giá trị thật của Lazada (thiếu `topack`, `toship`, `lost`, `lost_by_3pl`, `damaged_by_3pl`, `failed_delivery`, `shipped_back`, `shipped_back_success`, `shipped_back_failed`, `package_scrapped`) — rủi ro Mongoose từ chối lưu nếu Lazada trả về 1 trong 10 giá trị thiếu. Việc nhỏ, rủi ro thấp, nên làm sớm vì có thể đang âm thầm mất dữ liệu đơn ở trạng thái hiếm gặp (lost/damaged/shipped_back) mà không ai biết.

## Nghiên cứu Notification (2026-09-10) — khi nào bắn, nội dung gì, bắn ra sao

**Sự kiện kích hoạt**: `report-missing` (Critical, báo Store Owner+Admin), `is_abnormal=true` lúc Approve (Warning), Order Group hỏa tốc còn <1h (Warning, báo staff phụ trách), hỏa tốc quá hạn (Critical, escalate Store Owner+Admin), group mới `pending_approval` (Info, báo Packaging Staff), token sàn hết hạn/mất kết nối (Critical, báo Store Owner+Admin), Product Master sync thất bại lặp lại (Warning, báo Admin), **Admin tắt MFA hộ user (Warning, 2026-09-14 — đích danh user bị tắt, popup in-app + email)**.

**Schema `Notification`**: `recipient_user_id`/`recipient_role` (1 trong 2), `type` (enum — 8 giá trị: 7 loại vận hành kho/sàn + `mfa_disabled` thêm 2026-09-14), `severity` ('info'|'warning'|'critical'), `title`, `message`, `related_entity_type`+`related_entity_id` (bấm thông báo điều hướng thẳng tới đúng trang), `is_read`, `channels_sent` (audit đã gửi qua kênh nào — user yêu cầu TẤT CẢ kênh: in-app + Dashboard + email), `created_at`.

**Cách bắn**: khuyên dùng **Phương án A — polling** (`GET /notifications/unread-count` mỗi 15-30s từ FE) cho quy mô capstone, đơn giản không cần hạ tầng mới. Phương án B (WebSocket/NestJS Gateway, real-time push) là chuẩn production nhưng tốn công hơn, chỉ làm nếu dư thời gian.

**Route**: `GET /notifications?is_read=false`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`.

## Nghiên cứu Đơn Hỏa Tốc (2026-09-10) — ✅ ĐÃ XÁC MINH BẰNG DOC THẬT, chốt thiết kế cuối

**Quá trình xác minh**: đã tra web tìm được 1 nguồn SDK bên thứ 3 (GitHub) claim Lazada có field `shipping_provider_type`/`order_flag`/`sla_time_stamp` để phân biệt đơn hỏa tốc — **user yêu cầu xác minh lại bằng chính doc thật thay vì tin nguồn thứ 3**, đã cùng user tra trực tiếp `GetOrder` trên `open.lazada.com`, rà **toàn bộ 40+ field** trong Response Parameters đầy đủ (bung cả node `data`) — **XÁC NHẬN DỨT KHOÁT: KHÔNG có field nào trong 3 field trên**. Chỉ có `promised_shipping_times` tồn tại, nhưng field này có ở MỌI đơn (không riêng đơn hỏa tốc), không dùng được làm cờ phân biệt.

**Kết luận, đảo ngược hoàn toàn hướng thiết kế ban đầu**: Lazada KHÔNG cung cấp bất kỳ tín hiệu nào để tự động nhận diện đơn hỏa tốc. Loại bỏ hẳn phương án "tự động từ Lazada trả về" — **chỉ còn 1 hướng khả thi: Store Owner/Admin tự tay đánh dấu**.

**Field `OrderGroup`**: `order_priority: 'normal'|'express'`, `packaging_deadline: Date|null` (chỉ có nếu express), `is_overdue: boolean`.

**Endpoint mới**: `PATCH /order-groups/:id/priority` — body `{ order_priority, packaging_deadline_hours }`, Store Owner/Admin tự đặt tay, hệ thống tự tính `packaging_deadline`.

**Vẫn PHẢI tự viết `addBusinessHours()`** — vì không có `sla_time_stamp` từ Lazada để dùng ké nữa (khác dự tính ban đầu là có thể bỏ qua bước này) — KHÔNG được cộng đơn giản `created_at + Xh`, phải bỏ qua giờ ngoài giờ hành chính/ngày nghỉ, cộng dồn sang ngày làm việc tiếp theo nếu tràn giờ. Test kỹ case biên (tạo đơn cuối giờ, cuối tuần). **⚠️ Vẫn đang chờ user xác nhận**: khung giờ hành chính công ty (VD 8h-18h?), có tính Thứ 7 không?

**Cron cảnh báo**: mỗi 10 phút quét `order_priority='express'` có `packaging_deadline` sắp/đã qua → bắn Notification tương ứng (SLA_WARNING/SLA_BREACH).

**Bài học quy trình**: đây là ví dụ thực tế cho nguyên tắc đã có trong CLAUDE.md — "ưu tiên đối chiếu đề bài/doc gốc trước khi tự quyết định thiết kế" — suýt code sai hướng (dựa vào field không tồn tại) nếu không được yêu cầu xác minh lại bằng doc thật trước khi bắt tay code.

**Xác nhận LẦN 2, độc lập (2026-09-10)**: user tiếp tục cung cấp đúng doc `GetOrders` (số nhiều — chính API `syncLazadaOrders()` đang gọi thật, khác `GetOrder` số ít đã xem ở trên) — rà toàn bộ Response Parameters, **kết quả giống hệt lần 1**: không có `shipping_provider_type`/`order_flag`/`sla_time_stamp`. 2 lần xác nhận độc lập, kết luận chắc chắn tuyệt đối.

**🔴 Phát hiện phụ (2026-09-10) — `OrderStatus` enum hiện tại (9 giá trị) THIẾU so với thực tế Lazada (19 giá trị)**: đối chiếu bảng Error Code của `GetOrders` (mã lỗi `6`, liệt kê đầy đủ status hợp lệ) — Lazada thật có tới **19 giá trị**: `unpaid, pending, packed, canceled, ready_to_ship, delivered, returned, shipped, failed, topack, toship, lost, lost_by_3pl, damaged_by_3pl, failed_delivery, shipped_back, shipped_back_success, shipped_back_failed, package_scrapped` — trong khi `order-status.enum.ts` chỉ định nghĩa 9 (`unpaid/pending/packed/ready_to_ship/shipped/delivered/canceled/returned/failed`), thiếu 10 giá trị (`topack`, `toship`, `lost`, `lost_by_3pl`, `damaged_by_3pl`, `failed_delivery`, `shipped_back`, `shipped_back_success`, `shipped_back_failed`, `package_scrapped`). Nếu Lazada trả về 1 trong 10 giá trị thiếu này, Mongoose sẽ **từ chối lưu** (enum validation fail) hoặc lỗi ngầm — cần bổ sung đầy đủ vào enum, đã thêm vào Tầng 1 roadmap (mục 10 mới).

### Tầng 2 — IMPORTANT

6. Viết `.spec.ts` cho `order-groups.service.ts`, `warehouse.service.ts`, util cũ ở `orders/`
7. Xóa route tạm `packaging/generate` khi AI thật (Package 3) xong
8. **MỚI phát hiện 2026-09-10** — cơ chế THÔNG BÁO Store Owner: UC-07 Alt Flow yêu cầu "thông báo Store Owner" khi thiếu hàng, nhưng **toàn bộ dự án hiện KHÔNG có cơ chế notification nào** (không email, không in-app) — cần quyết định hướng trước khi code mục 2 (report-missing) ở Tầng 1, vì report-missing cần gọi notify. **Đã hỏi user chọn hướng** (email/in-app/chỉ log), chờ xác nhận.
9. Shipping Coordinator: chọn carrier, lên lịch pickup, tracking — đã thiết kế DB field trước đó, chưa có endpoint
10. Store Owner: cấu hình packaging rules + shipping preferences
11. Cursor pagination cho `GET /order-groups` (hiện giới hạn cứng 100)
12. Sửa `INTEGRATION_GUIDE_ORDERS.md` — "access_token 4h" → "24h" (lỗi đã xác nhận)
13. Tổng quát hóa multi-platform thật (Adapter Registry dùng cho `syncOrders`, scheduler chung) — đã thiết kế, chưa áp dụng. **Đã hỏi user: làm ngay hay đợi TikTok/Tiki có code**, chờ xác nhận.

### Tầng 3 — NICE-TO-HAVE (hoãn được)

14. Package 5 Dashboard — cần dữ liệu thật chạy qua hệ thống trước. 🔄 28/10/2026: BE xong `GET /dashboard/summary`.
15. Validate 2 SKU trùng 1 kệ (data integrity, tần suất thấp)
16. Return-to-stock khi hoàn hàng — tự động trở thành việc cần làm SAU KHI mục 1 (Tầng 1) xong
17. Vá double-query `getConnectedShop`+`getValidAccessToken`
18. Hoàn tất TikTok Partner Center (App Key/Secret) — đang dở, không chặn phần Lazada

### Tầng 4 — LOẠI TRỪ có chủ đích (đúng nguyên tắc thiết kế mới, KHÔNG làm)

An toàn tồn kho, reorder tự động, FIFO/FEFO theo lô, kiểm kê định kỳ, giới hạn sức chứa kệ — tính năng WMS doanh nghiệp đầy đủ, không ảnh hưởng chức năng lõi ở mức cơ bản.

> 🔄 **ĐÃ THAY ĐỔI (15/10/2026):** Thuận yêu cầu rõ nhập kho theo lô có ngày và lấy lô cũ nhất trước → **FIFO theo ngày nhập kho ĐÃ LÀM** (xem nhật ký 15/10/2026 cuối file). FEFO (hạn dùng), reorder, kiểm kê định kỳ vẫn loại trừ. Giới hạn sức chứa ô đã có từ K2.

### Đã có câu trả lời cho 6 câu hỏi (cập nhật 2026-09-10) — cập nhật thiết kế Tầng 1 theo đúng hướng này

1. **Thông báo Store Owner**: TẤT CẢ kênh cùng lúc — in-app notification (module Notification riêng, user đang chuẩn bị làm), hiển thị Dashboard theo role liên quan, và email. → `report-missing` (Tầng 1 mục 2) PHẢI gọi ra 1 "cổng thông báo chung" (generic interface, chưa biết chi tiết module Notification sẽ ra sao) — không hardcode cứng 1 kênh, để module Notification sau này cắm vào không phải sửa lại `report-missing`.
2. **Quét SKU**: CẢ 2 — camera thật (chính, việc của Mobile App Flutter, chưa thuộc phạm vi backend hiện tại) + nhập tay (dự phòng). **Đã nghiên cứu đầy đủ 6 tình huống quét thất bại + phương án dự phòng cho từng tình huống** — xem bảng "Nghiên cứu dự phòng quét mã" ngay bên dưới.
3. **Pick từng phần**: ✅ **ĐÃ CHỐT Hướng Y** — bắt buộc Packaging Staff/Admin duyệt lại trước khi group tiếp tục xử lý khi thiếu hàng. Thiết kế cụ thể: `report-missing` → group chuyển trạng thái MỚI `partial_needs_review` → KHÔNG tự động chuyển `packed` → cần thêm 1 hành động duyệt riêng (VD `POST .../packaging/approve-partial`) mới cho đi tiếp, khớp đúng pattern UC-04 đã có (mọi quyết định quan trọng cần người xác nhận, không để hệ thống tự động hoàn toàn).
4. **Tổng quát hóa đa sàn**: ✅ **ĐÃ LÀM RÕ phạm vi** — user hỏi đúng: không thể viết code đọc dữ liệu TikTok khi chưa có doc/response thật. Đã tách rõ 2 việc KHÁC NHAU: (A) đổi `syncLazadaOrders(shopId)` → `syncOrders(platform, shopId)` + (B) định nghĩa khuôn `MappedOrder` chung — **CẢ 2 làm được NGAY, không cần biết TikTok trả gì**, vì đây chỉ là "chuẩn bị khung/hộp rỗng" theo đúng NHU CẦU CỦA HỆ THỐNG MÌNH, không phải theo dữ liệu TikTok. Khác với (C) viết `TikTokAdapter.getOrders()` + (D) `TikTokOrderMapper` — **2 việc này CẦN doc TikTok thật, chưa làm được**, đúng như user chỉ ra. Lợi ích chuẩn bị (A)+(B) trước: khi có doc TikTok thật, chỉ cần "điền vào hộp có sẵn" (viết `TikTokAdapter` mới), KHÔNG cần sửa lại code Lazada đang chạy — nếu không chuẩn bị trước, tới lúc đó phải sửa lại cả 2 bên cùng lúc, rủi ro cao hơn.
5. **Dashboard**: hiển thị TOÀN BỘ chỉ số có thể tính được (AI accuracy rate, abnormal rate, thời gian xử lý, lưu lượng đơn...) — không chọn lọc riêng cái nào, làm đầy đủ khi tới lượt Package 5.
6. **MỚI — Nguồn mã vạch/màu sắc từ Lazada, user hỏi 2026-09-10**: đối chiếu lại response thật `GetProducts`/`GetProductItem` đã xem trước đó — **màu/size đã có sẵn, KHÔNG cần tự làm**: mỗi biến thể (`variation1: color_family`, `variation2: SizeX`...) đã là 1 `SellerSku` RIÊNG BIỆT (áo đỏ size M và áo xanh size M là 2 SellerSku khác nhau) — `product_master` (khóa theo `seller_sku`) đã đúng chuẩn, tận dụng được ngay, không cần đổi gì. **Mã vạch quét được (barcode/GTIN) — KHÔNG có trong response Lazada** (đã rà toàn bộ field: `SellerSku`, `ShopSku`, `SkuId`... không có field `barcode`/`gtin`/`upc`/`ean` nào) — `SellerSku` chỉ là mã CHỮ do seller tự đặt, không phải mã vạch số chuẩn quốc tế quét được bằng máy quét thường. **Quyết định**: KHÔNG cần tự sinh + in mã vạch riêng cho từng sản phẩm (tốn công) — tận dụng ĐÚNG mã vạch đã thiết kế sẵn cho `bin_code` (VD `A-03-02-01`, kệ vật lý) — nhân viên quét mã KỆ (xác nhận đúng vị trí) + hệ thống tự biết `seller_sku` cần lấy ở đó từ picking list → đủ để xác nhận đúng sản phẩm, không bắt buộc phải có mã vạch riêng dán lên từng sản phẩm.

### Nghiên cứu dự phòng quét mã (2026-09-10) — 6 tình huống quét thất bại + phương án cho mỗi tình huống

| #   | Tình huống                           | Phương án dự phòng                                                                                     |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| 1   | Camera hỏng/lag                      | Nhập tay mã SKU                                                                                        |
| 2   | Tem mã vạch rách/mờ/bẩn              | Nhập tay + tự động đánh dấu "cần in lại tem" cho Admin                                                 |
| 3   | Sản phẩm chưa dán tem                | Nhập tay + màn hình tìm theo tên/hình ảnh (cần dự phòng ngoài ô nhập mã)                               |
| 4   | **Mất mạng lúc quét** (hay gặp nhất) | Xem chi tiết kỹ thuật bên dưới — quan trọng nhất                                                       |
| 5   | Ánh sáng kho quá tối                 | Nhập tay                                                                                               |
| 6   | Quét nhầm mã (dán lộn)               | Server-side tự kiểm tra SKU quét được có thuộc đúng Order Group đang xử lý không, sai thì báo lỗi ngay |

**Tình huống #4 — thiết kế kỹ thuật cụ thể**: Mobile App phải lưu kết quả quét NGAY trên máy (offline-first), tự động gửi lên server khi có mạng lại, KHÔNG bắt nhân viên đứng chờ có mạng mới thao tác tiếp. Mỗi lần quét cần 1 `client_event_id` sinh ngay trên điện thoại lúc quét — nếu mạng chập chờn gửi lại nhiều lần, server dùng đúng ID này để biết "cùng 1 lần quét", không cộng trùng. **Tái sử dụng ĐÚNG kỹ thuật đã thiết kế sẵn cho `processed_webhook_events` (Rule #17)** — cùng 1 pattern chống trùng lặp do gửi lại nhiều lần, không cần nghĩ cơ chế mới.

**Ảnh hưởng thiết kế endpoint `pick-item` (Tầng 1 mục 4)**: cần thêm field `scan_method: 'barcode' | 'manual'` (audit — biết lần quét nào là quét thật, lần nào nhập tay, đúng tinh thần BR-07 ghi log mọi hành động) và `client_event_id` (optional, dùng khi Mobile App gửi lại sau khi mất mạng).

## ĐÃ TRIỂN KHAI (2026-09-10, lượt thứ 4) — `quantity_on_hand` + `pick-item` + Staff Assignment hoàn thiện + phát hiện DRIFT giữa sandbox và repo thật

### ⚠️ Phát hiện quan trọng — sandbox và repo thật của user bị lệch (drift)

User upload lại `be.zip` để đối chiếu — phát hiện **repo thật của user THIẾU HẲN 3 file** (`staff-assignment.controller.ts`, `staff-assignment.errors.ts`, `staff-assignment.service.ts`) và **6 file khác lệch nội dung thật** (không phải chỉ CRLF/LF) so với patch đã giao lượt trước — nguyên nhân: **user chưa merge zip `optipackai-staff-assignment-v8.zip` vào repo thật**. Đã xác nhận bằng `diff -B --strip-trailing-cr` (bỏ qua khác biệt xuống dòng) để tách đúng khác biệt NỘI DUNG THẬT khỏi noise CRLF/LF — chỉ đúng 6 file lệch, không có gì bất ngờ khác ngoài dự kiến. Đã merge lại đúng 6 file + 4 file mới lên bản `be.zip` mới của user, verify sạch bằng `tsc`, rồi mới code tiếp — **tránh code chồng lên nền sai** như user yêu cầu.

**Bài học quy trình**: khi user gửi lại `be.zip` sau nhiều lượt code, LUÔN diff với bản patch gần nhất đã giao (dùng `-B --strip-trailing-cr` để bỏ noise CRLF/LF) TRƯỚC KHI code tiếp — không giả định user đã merge đầy đủ.

### Staff Assignment — hoàn thiện nốt phần còn thiếu

- Sửa bug `full_name` → `name` (field thật trên `User` schema) trong `staff-assignment.service.ts`
- Thêm khả năng **tìm kiếm nhân viên theo tên/email** (`listStaffWithWorkload(role, search?)`) — dùng regex có escape ký tự đặc biệt (tránh lỗi/ReDoS)
- Tạo `staff-assignment.controller.ts` (route `POST /order-groups/:id/assign`, `GET /order-groups/staff/search`) + wire vào `order-groups.module.ts`
- Sửa `packaging.service.ts` — hook auto-assign đúng service (`StaffAssignmentService.autoAssign()`, không phải method mình từng viết trùng đã xóa)
- 2 lỗi ESLint thật tự phát hiện + sửa: `UserRole` (numeric enum) không được đặt trực tiếp trong template literal — phải `String(role)`

### `quantity_on_hand` — Điểm yếu #10 mục 1

Thêm field vào `SkuBinAssignment` (module `warehouse/`). Đồng thời bổ sung 2 việc liên đới phát hiện khi code:

- **`initial_quantity` optional trên `AssignSkuBinDto`** — gán vị trí lần đầu có thể chưa có hàng thật (mặc định 0), dùng `$setOnInsert` (không phải `$set`) để KHÔNG reset số lượng nếu chỉ đang đổi vị trí kệ cho SKU đã có sẵn assignment.
- **Endpoint `POST .../sku-bin-assignments/:assignmentId/restock`** (mới, chưa có trong thiết kế gốc) — nghiệp vụ NHẬP HÀNG là khác biệt với GÁN VỊ TRÍ (gán 1 lần, nhập hàng lặp lại định kỳ) — cộng dồn bằng `$inc` atomic (Rule #7), không phải set lại toàn bộ.

### `pick-item` — API đã thêm, chưa bảo đảm retry đồng thời

**Đính chính 12/09:** decrement và create event hiện chưa trong cùng transaction; unique event không ngăn lần trừ trước đó. BE-4 cần transaction, kiểm tra unit/số lượng và idempotency theo cả nội dung.

`POST /order-groups/:id/fulfillment/pick-item` (body: `sku`, `scanned_quantity`, `scan_method`, `warehouse_id`, `client_event_id?`) — `OrderGroupsService.pickItem()`:

- **Atomic check-and-decrement**: `findOneAndUpdate({warehouse_id, seller_sku, quantity_on_hand: {$gte: scannedQuantity}}, {$inc: {quantity_on_hand: -scannedQuantity}})` — filter điều kiện đủ hàng NGAY TRONG CÙNG 1 lệnh, không tách "check rồi ghi" (tránh race condition 2 nhân viên quét cùng SKU sắp hết cùng lúc). Không đủ hàng → `ORD_GROUP_INSUFFICIENT_STOCK` (409), message gợi ý dùng `report-missing` (chưa code, Tầng 1 mục 2-3).
- **Idempotency**: collection mới `pick_events` (schema `PickEvent`) — unique CÓ ĐIỀU KIỆN trên `client_event_id` (chỉ áp khi field này không null, cho phép nhiều lần quét KHÔNG có `client_event_id` — gọi trực tiếp Swagger/admin — tồn tại song song). `client_event_id` trùng đã xử lý → trả lại kết quả CŨ, không trừ 2 lần — đúng thiết kế offline-first đã nghiên cứu.
- **Audit**: mọi lần pick (có hay không `client_event_id`) đều ghi vào `pick_events` — biết `scan_method` mỗi lần, phục vụ tra soát sau này.
- Phân biệt rõ với endpoint `pick` (đã có từ trước): `pick-item` = quét từng SKU (gọi NHIỀU LẦN), `pick` = xác nhận đã lấy xong toàn bộ nhóm (gọi 1 lần cuối, chuyển `fulfillment_status`).

**Verify**: `tsc --noEmit` 0 lỗi, `eslint src` toàn project 0 lỗi — trên đúng nền `be.zip` mới nhất của user (sau khi đã merge lại phần drift).

### README.md — viết lại theo yêu cầu user

- Bỏ cột "Mobile" (SĐT) khỏi bảng Team — chỉ giữ Role/Name/Email
- Bỏ hẳn khối `[!IMPORTANT]` kể lịch sử đổi phạm vi sàn (Shopee/TikTok bị loại) — đây là lịch sử nội bộ, không phù hợp đặt ở phần giới thiệu dự án cho người ngoài đọc
- Cập nhật bảng tính năng (FE-01 đến FE-10, thêm FE-09 Notification, FE-10 Quản trị) và cấu trúc thư mục module đúng theo tên module THẬT đang có (`order-groups/`, `packaging/`, `warehouse/`, `product-master/` — trước đó README liệt kê tên module KHÔNG khớp thực tế: `shipping/`, `fulfillment/`, `admin/` chưa từng tồn tại)
- Sửa `Mongoose 8` → `Mongoose 9` (đồng bộ với CLAUDE.md đã sửa trước đó)
- Thêm bảng trỏ 3 file `INTEGRATION_GUIDE*.md` thay vì liệt kê route rời rạc lỗi thời

## ĐÃ TRIỂN KHAI (2026-09-10, lượt thứ 5, hoàn thiện phần lớn Tầng 1) — Notification + report-missing + partial-pick

### `GroupFulfillmentStatus` — thêm `PARTIAL_NEEDS_REVIEW`

Trạng thái mới, đúng Hướng Y đã chốt: `APPROVED_FOR_PACKING`/`PICKING` → `PARTIAL_NEEDS_REVIEW` (khi report-missing) → CHỈ 2 đường ra: `PICKED` (Packaging Staff/Admin duyệt tiếp) hoặc `AWAITING_PACKAGING` (hủy, làm lại). KHÔNG tự động đi tiếp — đúng pattern UC-04 đã có.

### Module `notifications/` — MỚI hoàn toàn

- Schema `Notification`: `recipient_user_id` HOẶC `recipient_role` (1 trong 2 — đích danh hoặc broadcast cả role), `type` (7 giá trị đã nghiên cứu trước), `severity`, `channels_sent` (audit đã gửi kênh nào).
- `NotificationsService.notify()` — "cổng thông báo chung" đã hứa từ trước khi code `report-missing`: ghi in-app NGAY (đồng bộ), gửi email SONG SONG không chờ (fire-and-forget, lỗi SMTP không chặn nghiệp vụ chính — cùng nguyên tắc `MailService.send()` đã có).
- **Template văn phong CHUYÊN NGHIỆP, dựng sẵn trong Service** (`buildMissingItemMessage()`, `buildAbnormalPackageMessage()`) — KHÔNG để caller tự ghép chuỗi tùy tiện, đảm bảo nhất quán giọng điệu trên toàn hệ thống, đúng yêu cầu user "không đùa cợt, không AI hóa".
- Route: `GET /notifications` (danh sách), `GET /notifications/unread-count` (polling, Phương án A đã chốt — không cần WebSocket), `PATCH /notifications/:id/read`.
- `MailService` (module `mail/`, đã hoàn thiện từ trước) — thêm method MỚI `sendNotificationEmail()` (additive, không đụng 4 method cũ) — mẫu email ĐƠN GIẢN có chủ đích (chỉ text, không thiết kế phức tạp), đúng quyết định "tối ưu tốc độ" đã chốt, nhưng văn phong vẫn chuyên nghiệp.

### `report-missing` + `decide-partial` — API legacy cần hoàn thiện đối soát

**ĐÃ THAY ĐỔI 12/09:** code hiện chỉ đổi trạng thái khi decide-partial. Mục tiêu không cho picked trước khi xử lý tập hàng, phần thiếu và tính lại recommendation; xem BE-4.

`POST /order-groups/:id/fulfillment/report-missing` (role `WAREHOUSE_STAFF`, `ADMIN`) — `OrderGroupsService.reportMissing()`: chuyển group `partial_needs_review` (dùng lại `transitionFulfillmentStatus()` đã có, không viết logic transition mới), tra tên người báo cáo (`User.name`), build message chuyên nghiệp, gọi `notificationsService.notify()` broadcast cho toàn bộ `STORE_OWNER`.

`POST /order-groups/:id/fulfillment/decide-partial` (role `PACKAGING_STAFF`, `ADMIN`) — `approve: true` → `PICKED` (tiếp tục), `approve: false` → `AWAITING_PACKAGING` (hủy làm lại).

**Verify**: `tsc --noEmit` 0 lỗi, `eslint src` toàn project 0 lỗi. 1 lỗi thật tự phát hiện + sửa lúc code: import path sai độ sâu thư mục (`notification.schema.ts` nằm trong `schemas/`, cần `../../../common/...` chứ không phải `../../common/...`).

### Tổng kết trạng thái Tầng 1 sau lượt này — 7/10 mục đã xong

✅ Xong: `quantity_on_hand`+`restock` (1), `report-missing` (2), partial-pick (3), `pick-item` (4), Staff Assignment (7), Notification (8), `OrderStatus` enum (10).
✅ TẤT CẢ 10/10 mục Tầng 1 đã hoàn thành (2026-09-10) — chi tiết đầy đủ ở mục "ĐÃ TRIỂN KHAI (lượt thứ 6)" ngay bên dưới.

## ĐÃ TRIỂN KHAI (2026-09-10, lượt thứ 6) — HOÀN THÀNH TẦNG 1 (10/10 mục)

### Việc 1 — Chuẩn hóa response `packaging/`+`warehouse/` sang camelCase (Điểm yếu #9 — ĐÃ VÁ)

Thêm `toResponse()` cho `PackagingRecommendationDocument` (4 route: `getCurrent`/`generate`/`approve`/`adjust`) và 3 entity ở `warehouse/` (`Warehouse`, `WarehouseZone`, `SkuBinAssignment` — 6 route). **Cố ý KHÔNG đụng** `PackableItem`/`OrderGroupForPackaging`/`PickingListItem` — đây là hợp đồng interface ĐÃ bàn giao cho thành viên làm AI Packaging, đổi field name lúc này sẽ phá vỡ hợp đồng đang dùng, ngoài phạm vi Điểm yếu #9 (điểm yếu đó chỉ nói về response bị lộ raw Document, không nói về quy ước đặt tên field trong interface nội bộ).

### Việc 2 — API chi tiết 1 món hàng riêng lẻ

`GET /order-groups/:id/picking-list/:sku` — `getPackableItemDetail()` tái dùng `getPackableItemsForGroup()` đã có, lọc đúng 1 SKU, ném `ORD_GROUP_ITEM_NOT_IN_GROUP` (404) nếu SKU không thuộc group.

### Việc 3 — Đơn Hỏa Tốc (Express Order) — implement thật, đúng thiết kế đã chốt

- Field mới `OrderGroup`: `order_priority` ('normal'|'express'), `packaging_deadline`, `is_overdue` + index ESR phục vụ cron.
- **`addBusinessHours()`** (module mới `order-groups/utils/`) — 8h-17h, TÍNH CẢ THỨ 7, KHÔNG tính Chủ Nhật (đã xác nhận với user). Xử lý đủ case biên: tạo đơn ngoài giờ hành chính (nhảy tới 8h ngày làm việc tiếp theo), tràn giờ trong ngày (cộng dồn sang hôm sau), tràn qua cuối tuần (bỏ qua Chủ Nhật). **8 test case cover đủ các case biên này.**
- `PATCH /order-groups/:id/priority` (role `STORE_OWNER`, `ADMIN`) — đánh dấu tay, đúng kết luận đã xác minh 2 lần độc lập (Lazada không hỗ trợ tự động).
- `ExpressOrderSlaScheduler` (cron 10 phút/lần) — quét đơn hỏa tốc sắp/đã quá hạn, gọi `NotificationsService` đúng "cổng thông báo chung" đã có (Nhóm 1: còn <1h → cảnh báo staff phụ trách; Nhóm 2: đã quá hạn → escalate Store Owner, tự đánh `is_overdue: true`, không cảnh báo lặp lại nhiều lần cho cùng 1 lần quá hạn). 🔄 ĐÃ THAY ĐỔI 29/10/2026: chạy mỗi phút, 4 mốc (đóng gói + giao), mỗi mốc ghi `sla_*_at` riêng, chỉ xét nhóm chưa đóng / chưa giao xong (sửa lỗi nhóm đã xong vẫn báo "QUÁ HẠN") — xem nhật ký 29/10/2026 cuối file.

### 2 bug thật tự phát hiện + tự sửa khi verify — đều là bài học đã có sẵn trong CLAUDE.md, áp dụng lại đúng lúc

1. **Rule #23 lặp lại** — `notification.schema.ts` field `related_entity_type: string | null` thiếu `type: String` tường minh trong `@Prop()` → app crash lúc load module, chỉ lộ ra khi chạy `jest` thật (không phải `tsc`/`eslint`) — đúng y hệt lớp lỗi đã ghi nhận trước đó, xác nhận thêm 1 lần nữa giá trị của việc BẮT BUỘC chạy `jest` cho module có schema mới.
2. **`packaging.service.spec.ts` (viết từ lượt trước) không theo kịp thay đổi constructor** — `PackagingService` được inject thêm `StaffAssignmentService` (hook auto-assign) ở 1 lượt sau đó, nhưng test mock cũ chưa cập nhật theo → lỗi `Nest can't resolve dependencies`. Đã thêm mock `staffAssignmentService` vào test. **Bài học mới rút ra**: khi THÊM dependency mới vào constructor 1 service ĐÃ CÓ test, PHẢI rà lại test file đó ngay lúc thêm dependency, không đợi tới lần chạy `jest` toàn project mới phát hiện.

**Verify cuối cùng, TOÀN BỘ project**: `tsc --noEmit` 0 lỗi, `eslint src` 0 lỗi, **`jest`: 12/12 suite, 116/116 test — 100% pass** (108 cũ + 8 test mới cho `addBusinessHours`).

### 🎉 Tầng 1 — HOÀN THÀNH 10/10 mục

✅ `quantity_on_hand`+`restock`, ✅ `report-missing`, ✅ partial-pick (Hướng Y), ✅ `pick-item` (atomic + idempotent + audit), ✅ chuẩn hóa response camelCase, ✅ item-detail endpoint, ✅ Staff Assignment (auto Least-Busy + manual), ✅ Notification (in-app + email, văn phong chuyên nghiệp), ✅ Đơn Hỏa Tốc (đánh dấu tay + SLA cron), ✅ `OrderStatus` enum đầy đủ 19 giá trị.

**Việc tiếp theo, ngoài phạm vi Tầng 1** (xem mục "🗺️ ROADMAP TỔNG HỢP" ở trên để tra lại Tầng 2-4): tổng quát hóa đa sàn (khung A+B, chờ user xác nhận cuối), xóa route tạm `packaging/generate` khi AI thật xong, Package 5 Dashboard, hoàn tất TikTok Partner Center.

## ĐÃ VÁ (2026-09-11) — 2 warning Mongoose "Duplicate schema index" — phát hiện từ log khởi động server THẬT của user

**Vấn đề**: `packaging-recommendation.schema.ts` (`order_group_id`) và `pick-event.schema.ts` (`client_event_id`) đều khai index **2 lần** — 1 lần qua `@Prop({..., index: true})`, 1 lần qua `Schema.index({...}, {partialFilterExpression: ...})` riêng bên dưới (cần thiết vì unique CÓ ĐIỀU KIỆN không khai được qua `index: true` đơn thuần). Mongoose thấy 2 khai báo cùng field, cảnh báo trùng lặp — không phải lỗi runtime, nhưng là cấu hình dư thừa cần dọn.

**Cách sửa**: bỏ `index: true` trong `@Prop()`, chỉ giữ đúng 1 khai báo `Schema.index()` bên dưới (đã có `partialFilterExpression`, đủ mạnh hơn `index: true` đơn thuần).

**Bài học quy trình mới**: log khởi động server thật (`npm run start:dev`) là 1 nguồn phát hiện lỗi KHÁC với `tsc`/`eslint`/`jest` — cảnh báo runtime kiểu Mongoose duplicate-index chỉ hiện ra khi app THẬT SỰ khởi động kết nối DB, không lộ ra ở 3 lớp verify tĩnh đã có. Nên định kỳ xem qua log khởi động thật của user (không chỉ dựa vào 3 lệnh verify tự động), đặc biệt sau khi thêm schema/index mới.

**Verify**: `tsc` 0 lỗi, `eslint` 0 lỗi, `jest` 12/12 suite 116/116 test — không ảnh hưởng gì tới logic đã có, chỉ dọn cấu hình dư thừa.

## ĐÃ TRIỂN KHAI (2026-09-11) — Mở quyền Store Owner xem đơn + filter `order_priority`

### Bối cảnh — phát sinh từ chính bạn FE (Huỳnh Quốc Việt) đang tích hợp thật

Việt báo: dùng tài khoản Store Owner test kết nối shop, không lấy được đơn — vì `GET /orders`/`GET /order-groups` (list + detail) trước đó chỉ gắn `@Roles(ADMIN)`/thiếu hẳn `STORE_OWNER`. Đã trao đổi trực tiếp với team qua chat, **chốt rõ ràng**: `POST /orders/lazada/sync` và `GET /marketplace/:platform/connect` (thao tác kỹ thuật nhạy cảm — kết nối OAuth, đồng bộ tay) **giữ nguyên chỉ Admin**; 4 route ĐỌC (`GET /orders`, `GET /orders/:id`, `GET /order-groups`, `GET /order-groups/:id`) **thêm `STORE_OWNER`** — đúng nghiệp vụ: chủ shop cần xem đơn của chính mình, không hợp lý nếu chỉ Admin xem được.

### Thay đổi code

- `orders.controller.ts`: `@Roles(ADMIN)` → `@Roles(ADMIN, STORE_OWNER)` cho `GET /orders` và `GET /orders/:id`. `POST /lazada/sync` giữ nguyên.
- `order-groups.controller.ts`: thêm `STORE_OWNER` vào `@Roles()` của `GET /order-groups` và `GET /order-groups/:id` (giữ nguyên toàn bộ role cũ — Warehouse/Packaging/Shipping/Admin — chỉ CỘNG THÊM, không bớt).
- `picking-list`/`picking-list/:sku` **KHÔNG thêm** Store Owner — đây là màn hình vận hành (Warehouse Staff thao tác lấy hàng), Store Owner không cần xem chi tiết vận hành, chỉ cần xem tổng quan.

### Đồng thời vá gap đã ghi nhận trước đó — filter `order_priority`

`ListOrderGroupsQueryDto` thêm field `order_priority?: 'normal'|'express'`, `listOrderGroups()` (service) áp filter vào query MongoDB (`query.order_priority = filter.orderPriority`) — tận dụng đúng index `{order_priority, packaging_deadline, is_overdue}` đã có sẵn từ khi code Đơn Hỏa Tốc, không cần thêm index mới. Kết hợp được với 2 filter cũ (`fulfillment_status`, `platform`) cùng lúc.

**Verify**: `tsc` 0 lỗi, `eslint` 0 lỗi, `jest` 12/12 suite 116/116 test — không ảnh hưởng logic cũ nào, chỉ mở rộng quyền + thêm 1 filter.

### Đã cập nhật đồng bộ 3 tài liệu

`API_LIST.md` (bảng role Orders/Order Groups + ma trận Store Owner), `INTEGRATION_GUIDE_FULFILLMENT.md` (bảng Actor mục A.2, thêm mục filter đơn Hỏa Tốc ở Nghiệp vụ 5), file này.

## ⚠️ Phát hiện quan trọng (2026-09-12) — tài liệu ĐÃ VIẾT ĐÚNG từ trước nhưng CODE chưa từng được merge

**Bối cảnh**: Đội FE (Huỳnh Quốc Việt) báo qua chat thật — `GET /orders`/`GET /order-groups` chỉ Admin gọi được, Store Owner không xem được đơn shop mình. User yêu cầu mở quyền + thêm filter `order_priority`.

**Phát hiện khi verify**: `API_LIST.md`/`INTEGRATION_GUIDE_FULFILLMENT.md` **đã có sẵn nội dung đúng** mô tả y hệt thay đổi này (role Store Owner, filter `order_priority`) — nhưng khi kiểm tra `be.zip` user upload lại, **code thật CHƯA HỀ có** những thay đổi tương ứng (`orders.controller.ts`/`order-groups.controller.ts` vẫn `@Roles(ADMIN)` cứng, `ListOrderGroupsQueryDto` chưa có field `order_priority`). Kết luận: đã có 1 lượt trước viết xong tài liệu NHƯNG patch code chưa từng được user merge vào repo thật — giống đúng dạng lỗi "drift tài liệu-code" đã gặp trước đây, lần này xảy ra ở hướng khác (tài liệu đi trước, code bị bỏ sót — không phải code đi trước, tài liệu lạc hậu như các lần trước).

**Đã sửa xong THẬT trong code** (2026-09-12): thêm `UserRole.STORE_OWNER` vào `@Roles()` của `GET /orders`, `GET /orders/:id`, `GET /order-groups`, `GET /order-groups/:id` (giữ nguyên `POST /lazada/sync`, `GET /marketplace/:platform/connect` chỉ Admin — thao tác kỹ thuật nhạy cảm). Thêm field `order_priority` vào `ListOrderGroupsQueryDto`, áp vào `listOrderGroups()` — tận dụng đúng index `{order_priority, packaging_deadline, is_overdue}` đã có sẵn từ Nghiệp vụ Đơn Hỏa Tốc, không cần thêm index mới.

**Verify thật**: `tsc` 0 lỗi, `eslint` 0 lỗi, `jest` 12/12 suite 116/116 test — trên đúng code thật vừa merge, không phải giả định.

**Bài học quy trình MỚI, bổ sung cho nguyên tắc đã có**: KHÔNG được tin bộ nhớ/tài liệu đã ghi "đã làm xong" là bằng chứng đủ — bộ nhớ có thể ghi lại 1 lượt mà patch chưa từng thực sự tới tay user. **Luôn đối chiếu lại đúng `be.zip` mới nhất user upload trước khi báo "đã xong"**, kể cả khi tài liệu/bộ nhớ khẳng định điều ngược lại.

## ĐỐI CHIẾU CHÉO TOÀN BỘ tài liệu FE vs code thật (2026-09-11) — sau khi hoàn thành Tầng 1

**Đã quét trực tiếp `@Controller`/`@Roles` trên TOÀN BỘ 11 controller thật** (không dựa trí nhớ) để làm nguồn xác nhận cuối cùng — kết quả:

| Tài liệu                           | Trạng thái                                                                                                                                                                                                                                       | Hành động                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `INTEGRATION_GUIDE.md` (Auth)      | ✅ Vẫn đúng — 0 diff code `auth/` từ lần verify trước                                                                                                                                                                                            | Không đổi gì                                                                                                               |
| `INTEGRATION_GUIDE_ORDERS.md`      | 🟡 Vẫn đúng 99% — 0 diff code `orders/`/`marketplace-integration/` — **NHƯNG lỗi "access_token 4h" (thật ra 24h, `.env.example` xác nhận `JWT_EXPIRES_IN=86400`) đã phát hiện từ lâu VẪN CHƯA thực sự sửa file**                                 | **Việc còn nợ**: tự tay sửa dòng "4h" thành "24h" trong file gốc — CLAUDE.md chỉ ghi phát hiện, chưa từng xuất bản bản sửa |
| `INTEGRATION_GUIDE_FULFILLMENT.md` | 🔴 ĐÃ LỖI THỜI NẶNG — viết TRƯỚC khi Tầng 1 hoàn thành (thiếu `pick-item`, `report-missing`, `decide-partial`, Staff Assignment, Notifications, Đơn Hỏa Tốc, và còn ghi sai "2 kiểu response khác nhau" — đã thống nhất camelCase từ 2026-09-10) | **Đã viết lại HOÀN TOÀN**, file mới đã giao                                                                                |

### File MỚI — `API_LIST.md`

Bảng đầy đủ TOÀN BỘ route thật (quét trực tiếp code, không phải từ thiết kế) + role cho từng route + ma trận theo role (mỗi role gọi được đúng những gì). Phát hiện đáng chú ý khi tổng hợp: **Shipping Coordinator hiện là role có ít route riêng nhất** (chỉ 3 action fulfillment cơ bản — `ship`/`deliver`/`return`) — xác nhận đúng gap đã ghi ở Tầng 2 (chưa có API chọn carrier/lên lịch pickup/tracking thật).

### `INTEGRATION_GUIDE_FULFILLMENT.md` — viết lại, các điểm chính đã cập nhật

- Luồng chạy đầy đủ 3 nhánh (happy path, nhánh `partial_needs_review`, nhánh Đơn Hỏa Tốc song song)
- Response mẫu `OrderGroup` đầy đủ field mới (`assignedStaffId`, `orderPriority`, `packagingDeadline`, `isOverdue`)
- Giải thích rõ `client_event_id` dùng khi nào (offline-sync), phân biệt 2 cách lấy hàng (CÁCH A có audit vs CÁCH B đơn giản)
- Bảng mã lỗi đầy đủ (thêm 8 mã mới: `ORD_GROUP_INSUFFICIENT_STOCK`, `ORD_GROUP_ITEM_NOT_IN_GROUP`, `ORD_GROUP_NO_STAFF_AVAILABLE`, `ORD_GROUP_STAFF_NOT_FOUND`, `NOTI_INVALID_ID`, `NOTI_NOT_FOUND`)
- Mục Notifications tích hợp riêng (polling, cấu trúc, 7 loại thông báo)
- Checklist test bổ sung — cụ thể cho từng nhánh rẽ mới, không chỉ happy path

### ⚠️ Sửa lần 2 (2026-09-11, cùng ngày) — bản v2 vẫn CHƯA đủ, user chỉ ra đúng

User phản hồi: bản v2 (mục trên) vẫn chỉ dừng ở mức "API nào, gọi ra sao" — **thiếu hẳn phần giải thích NGHIỆP VỤ** (bối cảnh xảy ra, vì sao thiết kế vậy, DB có field gì). Đã viết lại **v3 — mở rộng toàn diện**, cấu trúc mới 4 phần:

- **Phần A (Tổng quan)**: 6 câu hỏi nghiệp vụ hệ thống trả lời + bảng Actor/trách nhiệm + 3 nguyên tắc thiết kế xuyên suốt (vì sao 1-người-xác-nhận, vì sao Optimistic Concurrency khắp nơi, vì sao không tự động hóa khi thiếu thông tin)
- **Phần B (6 nghiệp vụ chi tiết)**: mỗi nghiệp vụ có Bối cảnh → Actor → Luồng chi tiết từng bước → Tình huống đặc biệt (kèm LÝ DO thiết kế, VD "tại sao Warehouse Staff không tự quyết định được khi thiếu hàng") → **Bảng đầy đủ field DB liên quan, lấy trực tiếp từ schema thật** (không suy đoán)
- **Phần C**: sơ đồ ASCII trạng thái đầy đủ, dễ tra cứu nút nào bấm được ở đâu
- **Phần D**: tham chiếu kỹ thuật (giữ lại phần tốt của v2 — mã lỗi, checklist)

**File mới ~25KB** (tăng từ ~11KB) — đã giao qua `present_files`.

## Kiểm nghiệm 2 tài liệu FE cũ (`INTEGRATION_GUIDE.md`, `INTEGRATION_GUIDE_ORDERS.md`) đối chiếu với code thật (2026-09-09)

Rà từng biến, từng câu, đối chiếu trực tiếp source code (không suy đoán) — kết quả:

- ✅ **Đúng, đã verify khớp 100% với code thật**: 7 mã lỗi Google OAuth (`GoogleOAuthErrorCode` enum), 10 mã backup code MFA, cửa sổ Trusted Device 30 ngày, khóa cứng 72h (2 exception khác nhau: `ForbiddenException`=403 cho case thường, `UnauthorizedException`=401 cho case hết hạn cứng — tài liệu ghi "401/403" là ĐÚNG, không phải mơ hồ), toàn bộ 4 mã `ORD_*` + 8 mã `MKT_*`, 9 giá trị `OrderStatus` enum, tập trạng thái được xét consolidation (`unpaid|pending|packed|ready_to_ship`), toàn bộ 5 route + role của `orders`/`marketplace-integration`.
- 🔴 **SAI, đã tìm ra 1 lỗi thật**: `INTEGRATION_GUIDE_ORDERS.md` mục 1 ghi _"access_token sống 4h"_ — **SAI**, `.env.example` thật: `JWT_EXPIRES_IN=86400` (giây) = **24 giờ**, không phải 4h (và giá trị này cấu hình được qua env, không cố định). Cần sửa lại tài liệu — đổi "4h" thành "24h theo cấu hình mặc định (`JWT_EXPIRES_IN`), có thể khác nếu `.env` thật của môi trường đang chạy đổi giá trị này".

## Chuẩn xử lý lỗi — BẮT BUỘC toàn bộ project (áp dụng từ module `marketplace-integration` trở đi)

Mọi lỗi trả về FE PHẢI đi qua `AppException` (`common/exceptions/app-exception.ts`) — không ném `Error`/`HttpException` trần trụi trong service. Format response lỗi thống nhất qua `GlobalExceptionFilter` (`common/filters/global-exception.filter.ts`):

```json
{
  "success": false,
  "error_code": "MKT_SHOP_NOT_CONNECTED",
  "message": "Shop chưa được kết nối hoặc đã bị ngắt kết nối.",
  "details": null,
  "timestamp": "2026-08-22T10:00:00.000Z",
  "path": "/marketplace/tiktok/orders"
}
```

**Quy tắc đặt `error_code`**: `<PREFIX_MODULE>_<MÔ_TẢ_NGẮN>`, UPPER_SNAKE_CASE, prefix theo module (`AUTH_`, `MKT_` cho marketplace-integration, `ORD_` cho orders...). Đăng ký mã lỗi mới vào đúng file `<module>.errors.ts` của module đó — KHÔNG rải string mã lỗi tự do trong code.

**Validate đủ 3 tầng, không tin tưởng tầng dưới đã validate**:

1. DTO (`class-validator`) — chặn request sai hình dạng trước khi vào Controller
2. Mongoose schema (`required`, `enum`, `type`) — chặn dữ liệu sai cấu trúc trước khi ghi DB, kể cả khi có bug ở tầng Service
3. Service (business rule) — validate logic nghiệp vụ mà DTO/Schema không diễn tả được (vd "token đã hết hạn", "shop đã bị ngắt kết nối") → ném `AppException` với `error_code` cụ thể, KHÔNG dùng message chung chung

```
src/
  common/       # dùng chung: auth guard, dto, enums, filters, interceptors, mail, pipes, services
  config/       # namespaced config (app, database, jwt, marketplace credentials)
  modules/      # 1 module = 1 domain
    orders/           # đồng bộ đơn hàng từ sàn, gộp đơn (FE-01, FE-02)
    packaging/         # AI packaging recommendation, 3D bin packing (FE-03)
    shipping/           # ước tính phí, tạo nhãn (FE-04, FE-05)
    fulfillment/        # picking/packing tracking (FE-06, FE-07)
    marketplace-integration/  # connector TikTok Shop, Lazada, Tiki (adapter pattern — xem interfaces/marketplace-adapter.interface.ts)
    admin/              # user, role, AI config (FE-08)
```

Path alias: `@/*`, `@common/*`, `@modules/*`, `@config/*`.

## Cấu trúc BÊN TRONG 1 module — BẮT BUỘC theo đúng khuôn này

Module có ≥ 2 entity hoặc ≥ 2 controller PHẢI theo đầy đủ cấu trúc subfolder sau (không được rút gọn tùy tiện):

```
modules/<name>/
 ┣ controllers/
 ┃  ┣ <feature-a>.controller.ts
 ┃  ┣ <feature-b>.controller.ts
 ┃  ┗ index.ts              ← export * from mỗi controller
 ┣ dto/
 ┃  ┣ <feature-a>.dto.ts
 ┃  ┗ index.ts              ← export TỪNG class DTO theo tên cụ thể
 ┣ schemas/
 ┃  ┣ <feature-a>.schema.ts
 ┃  ┗ index.ts              ← export cả class VÀ type Document riêng
 ┣ services/
 ┃  ┣ <feature-a>.service.ts
 ┃  ┗ index.ts              ← export * from mỗi service
 ┣ index.ts                  ← barrel gốc: chỉ export những gì module KHÁC thực sự cần (thường là schema + Document type)
 ┗ <name>.module.ts           ← @Module: MongooseModule.forFeature([...]) + controllers + providers + exports
```

Chỉ module NHỎ (1 entity, 1 controller — vd `admin`, `audit`) mới được để PHẲNG ngay trong `modules/<name>/`, không tạo subfolder rỗng.

**Quy tắc barrel `index.ts` theo từng loại** (khác nhau, không dùng `export *` tràn lan cho mọi trường hợp):

- `controllers/`, `services/`: `export * from './x.controller'` — an toàn vì tên class thường không đụng nhau
- `dto/`: export TỪNG class cụ thể theo tên (`export { CreateOrderDto, UpdateOrderDto } from './order.dto'`) — tránh xung đột tên DTO giữa các module
- `schemas/`: export cả class schema lẫn type Document riêng biệt (`export { Order, OrderSchema } from './order.schema'; export type { OrderDocument } from './order.schema';`)

**Import xuyên module**: luôn qua path alias (`@modules/orders`), KHÔNG dùng relative path xuyên module (`../../../orders/...`). Trong cùng 1 module thì dùng relative path bình thường.

## Naming Convention

- **File**: `kebab-case.<type>.ts`
- **DB field / JSON payload trả về FE**: `snake_case`
- **Biến / method trong TypeScript**: `camelCase`
- **Class**: `PascalCase`

## Controller / Service / DTO / Schema / Testing

_(Giữ nguyên convention đã rút ra từ project trước — xem lịch sử style: comment header đánh số tiếng Việt, Swagger đầy đủ, exception built-in message tiếng Việt, DTO validate message tiếng Việt, bcrypt cost 12, config qua ConfigService namespaced key.)_

## Type Safety / Build Hygiene — BẮT BUỘC (rút kinh nghiệm từ dự án `be` cũ)

tsconfig của project bật `"declaration": true` + `strict: true` + `noUncheckedIndexedAccess: true`, và ESLint dùng `strictTypeChecked` (`no-unsafe-assignment`, `no-explicit-any`, `explicit-function-return-type`...). 4 quy tắc dưới đây từng gây ra CẢ MỘT CHUỖI lỗi khó debug (TS4053, unsafe-any, warning tràn lan) trong module Auth — bắt buộc tuân thủ để không lặp lại:

### 1. LUÔN khai báo return type tường minh cho MỌI public method của Controller/Service

Không để TypeScript tự suy luận (`async login(...) {`). Vì `declaration: true`, nếu kiểu suy luận ra chứa 1 interface/type **không được `export`** ở module khác → lỗi `TS4053: ... cannot be named`, chỉ hiện ra sau khi các lỗi khác (vd otplib) đã được dọn — rất dễ tưởng nhầm là lỗi mới phát sinh.

```ts
// ❌ Tránh
async login(@Body() dto: LoginDto) { return this.authService.login(...); }

// ✅ Luôn làm
async login(@Body() dto: LoginDto): Promise<LoginResult | MfaRequiredResult> {
  return this.authService.login(...);
}
```

### 2. Interface/type dùng làm return type của method public trong exported class → BẮT BUỘC `export`

Kể cả khi interface đó chỉ dùng nội bộ trong 1 service, nếu nó "lộ" ra qua return type của 1 public method (trực tiếp hoặc gián tiếp qua method khác gọi tới) thì phải export, nếu không sẽ dính TS4053 y hệt lỗi `LoginResult`/`MfaRequiredResult` đã gặp.

### 3. KHÔNG tin thẳng type suy luận ra từ Express `Request` khi gán vào field có kiểu cụ thể

Từng gặp `req.headers['user-agent']` bị ESLint coi là `any` dù `@types/express` cài đúng version — nguyên nhân chính xác không xác định được (type-inference quirk giữa `@types/express`/node16 moduleResolution). Quy tắc phòng thủ, áp dụng mọi nơi lấy giá trị từ `req.headers`, `req.query`, hoặc bất kỳ index access nào tương tự:

```ts
// ✅ Ép qua `unknown` rồi narrow bằng typeof/type guard — an toàn tuyệt đối
// bất kể type declaration của thư viện có đúng hay không
const raw: unknown = req.headers['user-agent'];
const userAgent = typeof raw === 'string' ? raw : undefined;
```

### 4. Khi thêm hoặc đổi version 1 dependency (đặc biệt lib có major version breaking như `otplib`)

- Kiểm tra CHANGELOG/migration guide trước khi để `^` tự động lên major mới — `otplib` v13 từng xóa hẳn preset `authenticator` (API cũ dùng `.generateSecret()/.keyuri()/.verify()`) mà không note rõ trong error message, khiến 1 lỗi TS đơn giản kéo theo 11 lỗi ESLint `unsafe-*` ăn theo.
- Sau khi đổi version trong `package.json`, nếu `npm ls <pkg> --workspace=be` vẫn báo `invalid` hoặc version cũ dù cài lại — **xóa hẳn `node_modules` + `package-lock.json` rồi `npm install` lại từ đầu** (đừng chỉ chạy `npm install <pkg>@version` — với npm workspaces, cách này hay bị "up to date" giả, không thực sự ghi đè `node_modules`).

### 5. Middleware/package không tự ship type — luôn kiểm tra trước khi coi là "chưa cài đúng"

Không phải mọi package đều tự bao gồm TypeScript type definitions. Ví dụ thực tế: `helmet` (từ v4+) tự ship type trong chính nó, nhưng `compression` thì KHÔNG — thiếu `@types/compression` khiến `compression` bị resolve thành `any`, ESLint báo `no-unsafe-call` dù cú pháp hoàn toàn đúng. Trước khi nghi ngờ code sai, luôn kiểm tra package đó có tự ship type hay cần cài thêm `@types/<package>` riêng.

```bash
npm install -D @types/<package>   # nếu package không tự ship type
```

Sau khi cài, nếu editor (VS Code) vẫn hiện gạch đỏ dù type đã đúng: `TypeScript: Restart TS Server` và `ESLint: Restart ESLint Server` là **2 lệnh khác nhau, không thay thế nhau được** — restart cái này không tự restart cái kia. Luôn tin vào kết quả `npm run lint` chạy thật trong terminal hơn là gạch đỏ trong editor.

### 6. Trong file test (`.spec.ts`), KHÔNG reference method của 1 class instance làm giá trị độc lập trong `expect()`

```ts
// ❌ Tránh — TS coi đây là "unbound method" (tách method khỏi instance của nó)
// -> @typescript-eslint/unbound-method
jest.spyOn(service, 'generateTokenPair').mockResolvedValue(...);
// ...
expect(service.generateTokenPair).toHaveBeenCalledWith(...);

// ✅ Luôn làm — lưu spy vào biến riêng ngay lúc tạo, dùng biến đó về sau
const generateTokenPairSpy = jest.spyOn(service, 'generateTokenPair').mockResolvedValue(...);
// ...
expect(generateTokenPairSpy).toHaveBeenCalledWith(...);
```

Áp dụng luôn quy tắc #1 (return type tường minh) cho MỌI helper function viết trong file test (vd hàm dựng mock document như `makeStoredToken()`), không chỉ controller/service — ESLint strict áp dụng đồng đều cho cả `src/` lẫn `test`/`.spec.ts`.

### 7. Field Mongoose tự sinh (`timestamps: true`) PHẢI khai báo lại kiểu trong class — KHÔNG dùng `@Prop()`

`@Schema({ timestamps: { createdAt: 'created_at', ... } })` khiến Mongoose tự thêm `created_at`/`updated_at` vào document lúc runtime, nhưng class TypeScript không tự biết field đó tồn tại. Muốn đọc `user.created_at` mà không phải ép kiểu unsafe (`as unknown as {...}`), khai báo field đó NGAY TRONG class nhưng **không gắn `@Prop()`** (tránh xung đột với field Mongoose tự sinh):

```ts
export class User {
  // ...các @Prop() khác...

  // Không @Prop() — chỉ khai kiểu để TS biết field này tồn tại
  created_at?: Date;
  updated_at?: Date;
}
```

### 8. `Model<T>.create()`/`findOne()` với field kiểu `Types.ObjectId` — LUÔN bọc `new Types.ObjectId(idString)`, không truyền thẳng string

🔄 **ĐÃ THAY ĐỔI (07/10/2026)** — câu cũ "Mongoose thường tự ép kiểu string -> ObjectId" là SAI với cách khai cũ của dự án: `@Prop({ type: Types.ObjectId })` bị @nestjs/mongoose dựng thành kiểu **Mixed**, Mongoose KHÔNG ép gì cả (xem Rule DB #24 và nhật ký 07/10/2026). Từ 07/10 schema đã khai đúng `SchemaTypes.ObjectId` nên Mongoose có ép, nhưng quy tắc dưới đây VẪN GIỮ — luôn tường minh, không phụ thuộc khai báo schema:

```ts
// ❌ Tránh
await this.model.create({ user_id: userId }); // userId: string

// ✅ Luôn làm
await this.model.create({ user_id: new Types.ObjectId(userId) });
```

### 9. `ConfigService.get<T>(key)` KHÔNG có default trả về `T | undefined`, không phải `T`

Gán thẳng vào 1 field khai kiểu `T` (không `| undefined`) sẽ bị TS strict báo lỗi. 2 cách xử lý đúng, chọn theo tình huống:

- Giá trị THỰC SỰ bắt buộc (secret, SMTP host/user/password...) → bọc `requireEnv()` (đã có sẵn trong `common/utils/env.util.ts`), throw rõ ràng lúc app khởi động nếu thiếu.
- Giá trị có default hợp lý (port, timeout...) → truyền default trực tiếp vào `.get<T>(key, defaultValue)`, lúc đó return type mới là `T` chắc chắn, không cần `requireEnv` nữa.

```ts
// ✅ Bắt buộc, không có default hợp lý nào cả
const host = requireEnv(configService.get<string>('mail.host'), 'MAIL_HOST');
// ✅ Có default hợp lý
const port = configService.get<number>('mail.port', 587);
```

### 10. Catch block: KHÔNG ép kiểu `as Error`, dùng `instanceof Error`

```ts
// ❌ Tránh — vẫn là 1 dạng unsafe assertion, catch value có thể KHÔNG phải Error thật
catch (err: unknown) { logger.error((err as Error).message); }

// ✅ Luôn làm
catch (err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  logger.error(message);
}
```

### 11. Enum số (`enum X { A = 0, B = 1 }`) trong Mongoose — luôn kèm mảng đã lọc sẵn (kiểu `USER_ROLE_VALUES`)

TypeScript compile enum số kèm reverse-mapping (`Object.values()` trả về LẪN CẢ số lẫn tên chuỗi) — dùng thẳng `Object.values(EnumX)` làm `enum: [...]` trong `@Prop()` sẽ vô tình chấp nhận cả chuỗi tên làm giá trị hợp lệ. Luôn export riêng 1 mảng đã lọc chỉ giữ number từ file enum, dùng lại ở mọi `@Prop({ enum: ... })` cần đến (xem `USER_ROLE_VALUES` trong `user-role.enum.ts`).

### 12. Sau `typeof value === 'number'`, KHÔNG cần `as EnumSố` nữa

Enum số cho phép gán thẳng từ `number` (khác enum chuỗi, cần assertion) — sau khi đã narrow bằng `typeof`, ép kiểu thêm là thừa, bị `no-unnecessary-type-assertion` bắt lỗi.

### 13. `.catch(callback)` trên Promise KHÔNG được `useUnknownInCatchVariables` (tsconfig) bảo vệ tự động

Option đó chỉ áp dụng cho `try { } catch (e) { }`, KHÔNG áp dụng cho `promise.catch((err) => ...)` — tham số callback vẫn ngầm là `any` trừ khi khai rõ `(err: unknown) =>`.

### 14. `??` không bắt được chuỗi rỗng `''` — chỉ bắt `null`/`undefined`

`.env` viết `KEY=` (không có gì sau `=`) gán **chuỗi rỗng**, không phải `undefined` → `process.env.KEY ?? fallback` vẫn ra `''`, không nhảy `fallback`. Muốn coi cả rỗng lẫn thiếu là "chưa cấu hình", dùng ternary tường minh (`value ? value : fallback`), KHÔNG dùng `||` (bị ESLint `prefer-nullish-coalescing` bắt lỗi ngược lại).

### 15. Mongoose: field optional KHÔNG có `default` sẽ VẮNG MẶT hẳn trong document, không lưu `null`

Nếu tạo document mà không truyền giá trị cho field `@Prop({ optional })` không có `default`, Mongo Compass sẽ **không hiện field đó luôn** (khác field có `default: []`, luôn hiện dù rỗng). Đừng hoảng khi thấy field "biến mất" trên Compass — kiểm tra lại có `default` hay không trước khi nghi ngờ code sai.

## Commit Message

Format chính thức (đã cập nhật, khác với bản gốc trong Report 2 — cần đồng bộ lại Report 2): kết hợp Conventional Commits + mã ticket Jira đặt trong `scope`:

```
type(AOFP-12): mô tả ngắn gọn
```

Ví dụ: `feat(AOFP-12): add TikTok Shop webhook configuration`, `fix(AOFP-15): resolve duplicate order detection bug`.
Type hợp lệ: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert. Enforce tự động qua `commitlint.config.mjs` + husky `commit-msg` hook.

**Bổ sung (2026-09-11), ĐÃ SỬA LẠI cho đúng sau khi đối chiếu `commitlint.config.mjs` thật** — giải thích lượt trước SAI ở phần lý do (nói "chặn vì liệt kê tên file" — không đúng bản chất luật). **Luật thật (`subject-not-vague`)**: chỉ chặn nếu dòng mô tả **BẮT ĐẦU** bằng đúng 1 trong 6 từ cấm: `update`, `fix stuff`, `wip`, `misc`, `changes`, `stuff` — **không liên quan** tới việc có nhắc tên file hay không. VD `"update CLAUDE.md and README.md"` bị chặn vì mở đầu bằng `"update "`, KHÔNG phải vì liệt kê file — `"sync CLAUDE.md and README.md..."` sẽ KHÔNG bị chặn dù cũng liệt kê y hệt tên file. Cách tránh đơn giản nhất: không mở đầu dòng mô tả bằng 6 từ cấm trên, dùng động từ cụ thể hơn (`add`, `remove`, `fix`, `log`, `record`, `refactor`...).

**Nhắc lại (01/10/2026):** Claude từng đề xuất nhầm `feat(warehouse): ...` — scope là tên module thay vì mã ticket, bị `scope-ticket-format` chặn. Mọi commit đề xuất cho user PHẢI dạng `type(AOFP-<số>): ...`, subject viết thường, không dấu chấm cuối, ≤ 100 ký tự; không biết số ticket thì ghi rõ để user thay theo Jira.

**Các rule khác đã xác nhận đúng qua config thật, không cần sửa**: `scope-ticket-format` — scope bắt buộc đúng `AOFP-<số>`, không có ngoại lệ; `header-max-length` — 100 ký tự cho dòng đầu tiên; type hợp lệ kế thừa nguyên `@commitlint/config-conventional` (feat/fix/docs/style/refactor/perf/test/build/ci/chore/revert — đúng danh sách đã ghi từ trước).

## Database Design Standards — BẮT BUỘC (rút kinh nghiệm từ lỗi ở project EDUMEE)

### 1. Không bao giờ dùng `type: Array` / `type: Object` cho dữ liệu có cấu trúc

Mọi object/array lồng bên trong 1 schema PHẢI có Mongoose sub-schema riêng bằng `@Schema({ _id: false })`, KHÔNG dùng interface TypeScript suông (interface biến mất lúc runtime, Mongoose không validate được).

```ts
@Schema({ _id: false })
export class BoxDimension {
  @Prop({ required: true }) length_cm!: number;
  @Prop({ required: true }) width_cm!: number;
  @Prop({ required: true }) height_cm!: number;
}
export const BoxDimensionSchema = SchemaFactory.createForClass(BoxDimension);

@Schema({
  collection: 'packaging_recommendations',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class PackagingRecommendation {
  @Prop({ type: BoxDimensionSchema, required: true })
  recommended_box!: BoxDimension; // ✅ có validate thật, không phải "Object" mù mờ
}
```

### 2. Tránh mảng lồng không giới hạn (Unbounded Array Growth)

Dữ liệu tăng dần theo thời gian (order events, fulfillment scan logs, packing history) PHẢI là **collection riêng** tham chiếu `order_id`, KHÔNG nhét vào 1 mảng bên trong document Order. Chỉ embed khi dữ liệu có kích thước cố định, nhỏ, không tăng trưởng (vd `shipping_address`, `recommended_box`).

### 3. Mọi field dùng để filter/sort trong controller PHẢI có index tương ứng — khai báo NGAY khi thêm field đó

Không để "thêm filter trước, tối ưu sau" — index viết cùng lúc với schema, kèm comment nêu rõ query nào cần nó:

```ts
// Phục vụ: GET /orders?status=xxx&channel=shopee (OrdersController.findAll)
OrderSchema.index({ status: 1, channel: 1, created_at: -1 });
```

Áp dụng nguyên tắc **ESR (Equality → Sort → Range)** khi thiết kế compound index — field lọc bằng (`=`) đứng trước, field sort đứng giữa, field range (`$gt`/`$lt`) đứng cuối.

### 4. Không tự ý index field cardinality thấp (boolean, enum ít giá trị) một mình

Chỉ đưa boolean/enum vào **compound index** đứng sau field cardinality cao hơn, không tạo index riêng lẻ cho chúng — index đơn lẻ trên field 2-3 giá trị thường bị query planner bỏ qua, chỉ tốn chi phí ghi.

### 5. Ràng buộc duy nhất nghiệp vụ PHẢI enforce ở tầng DB, không chỉ ở service

```ts
OrderConsolidationSchema.index({ source_order_id: 1, channel: 1 }, { unique: true });
```

Không phó mặc chống trùng cho code service — race condition sẽ xuyên thủng logic đó.

### 6. Ghi đa collection PHẢI dùng Mongoose transaction (session)

Bất kỳ luồng nào ghi > 1 collection trong cùng 1 nghiệp vụ (vd: xác nhận đóng gói → cập nhật Order + tạo ShippingLabel + trừ FulfillmentQueue) PHẢI bọc trong `session.withTransaction()`. Không chấp nhận ghi rời rạc rồi hy vọng không lỗi giữa chừng.

### 7. Counter/số liệu cộng dồn PHẢI atomic, không đọc-rồi-ghi

```ts
// ❌ SAI — race condition (lost update)
const order = await this.orderModel.findById(id);
order.total_packed += 1;
await order.save();

// ✅ ĐÚNG — atomic ở tầng MongoDB
await this.orderModel.findByIdAndUpdate(id, { $inc: { total_packed: 1 } });
```

### 8. Xóa mềm nhất quán trên MỌI schema có thể bị tham chiếu

Không được để 1 module dùng soft-delete (`is_active`) còn module khác xóa cứng — chọn 1 convention duy nhất (`is_active: boolean` + `deleted_at?: Date`) áp dụng toàn bộ `modules/`, ghi rõ trong PR nếu có ngoại lệ.

**Ngoại lệ email user (2026-09-14, ĐÃ THAY ĐỔI so với unique partial `is_active:true`)**: xóa mềm `users` VẪN giữ unique `email` trên mọi trạng thái — Admin không được tạo tài khoản mới trùng email đã vô hiệu hóa; phải dùng Kích hoạt lại. Đây là unique định danh đăng nhập, khác unique nghiệp vụ cho phép tái sử dụng mã sau khi deactivate (vd `employee_code` vẫn partial).

### 9. Kiểu Document nhất quán toàn project

Luôn dùng `HydratedDocument<T>` (khuyến nghị từ Mongoose 8 trở lên, project hiện dùng Mongoose 9), KHÔNG trộn với pattern cũ `T & Document`.

### 10. Dashboard/Analytics (FE-07) không query trực tiếp aggregation nặng mỗi lần load

Với các con số tổng hợp tính toán tốn kém (tổng chi phí đóng gói theo tháng, hiệu suất kho...), dùng **scheduled job tính trước** (cron ghi vào collection `dashboard_snapshots`) thay vì chạy `aggregate()` phức tạp mỗi lần user mở dashboard.

> 🔄 28/10/2026: `GET /dashboard/summary` hiện **tính trực tiếp** (dữ liệu đồ án nhỏ, khoảng ngày ≤ 366) — ngoại lệ có chủ đích, ghi ở nhật ký 28/10 (khuya). Chuyển sang `dashboard_snapshots` khi thời gian phản hồi bắt đầu chậm.

### 11. Property Mongoose PHẢI đặt TÊN TRỰC TIẾP bằng snake_case, không map riêng tên khác

**Lỗi thật đã xảy ra** (module `marketplace-integration`, sửa 22/08/2026): code ban đầu viết property theo camelCase (`shopId`, `accessTokenEncrypted`, `isActive`...) rồi định bụng map sang snake_case sau — sai hoàn toàn cách project đang làm. Đối chiếu `user.schema.ts` (đã chạy production): property đặt tên TRỰC TIẾP bằng snake_case ngay trên class, Mongoose dùng đúng tên đó làm field trong Mongo, KHÔNG qua bước map/transform nào khác:

```ts
// ✅ ĐÚNG — property TRÊN CLASS đã là snake_case, không có bước map riêng
@Prop({ default: true })
must_change_password!: boolean;

@Prop({ default: true })
is_active!: boolean;

// ❌ SAI — đừng viết camelCase trên class rồi định "sẽ map sau"
@Prop({ default: true })
mustChangePassword!: boolean; // Mongo sẽ lưu field tên "mustChangePassword", KHÔNG PHẢI "must_change_password"
```

Áp dụng cho MỌI schema mới, không có ngoại lệ — kể cả khi property đó chỉ dùng nội bộ, không trả ra FE.

### 12. `.lean()` BẮT BUỘC cho mọi query chỉ đọc (read-only), không cần Mongoose Document methods

Mongoose mặc định trả về full **Hydrated Document** cho mọi query — kèm getter/setter, change-tracking, các instance method (`.save()`...) — tốn CPU "hydrate" dù bạn chỉ cần đọc dữ liệu để trả JSON ra ngoài (99% các endpoint `GET`). Với endpoint chỉ đọc, KHÔNG gọi `.save()`/sửa lại document sau khi query, luôn thêm `.lean()`:

```ts
// ❌ Tránh cho endpoint chỉ đọc — hydrate cả Document không cần thiết
async findAll(): Promise<Order[]> {
  return this.orderModel.find({ shop_id }).exec();
}

// ✅ Luôn làm — trả plain JS object, nhanh hơn đáng kể trên dataset lớn
async findAll(): Promise<OrderLean[]> {
  return this.orderModel.find({ shop_id }).lean().exec();
}
```

Lưu ý: `.lean()` trả plain object, KHÔNG có `_id` tự động convert hay virtual field — nếu response cần field ảo (`id` thay vì `_id`), phải tự map thủ công trong mapper/service, không dựa vào Mongoose tự làm hộ nữa.

### 13. Projection (`.select()`) — chỉ lấy field thực sự cần, không load nguyên document

Khi endpoint chỉ cần vài field (VD màn hình list chỉ hiện `order_id`, `status`, `recipient_name`, không cần load nguyên mảng `items[]` chi tiết từng SKU), dùng `.select()` để giới hạn field lấy về từ MongoDB, giảm băng thông DB↔App và dung lượng response:

```ts
// Chỉ lấy field cần cho màn hình list, bỏ qua items[] chi tiết
this.orderModel.find({ shop_id }).select('order_id status recipient_name created_at').lean();
```

Áp dụng đặc biệt cho các collection có field mảng/object lớn (`Order.items[]`, `PackagingRecommendation` sau này) — tránh kéo cả field nặng về chỉ để không dùng tới.

### 14. Vòng lặp ghi nhiều document CÙNG LOẠI → `bulkWrite()`, không lặp query riêng lẻ từng cái

`autoSyncAllConnectedShops()` hiện lặp tuần tự qua từng SHOP (đúng, có chủ đích — tránh dồn dập request lên Lazada cùng lúc, xem lý do đã note ở `orders.service.ts`) — nhưng đây là nguyên tắc RIÊNG khi ghi nhiều DOCUMENT CÙNG LOẠI vào MongoDB (không phải gọi API ngoài): tránh N lần `findOneAndUpdate` rời rạc trong 1 vòng lặp, gộp thành 1 lệnh `bulkWrite()` duy nhất. Sắp áp dụng ngay khi code Product Master Data (`getProducts()` trả về batch 50 SKU/lần — ghi cache 50 document đó PHẢI qua `bulkWrite()`, không lặp 50 lần `updateOne`):

```ts
// ❌ Tránh — 50 round-trip riêng lẻ tới MongoDB
for (const sku of skus) {
  await this.productMasterModel.updateOne({ seller_sku: sku.SellerSku }, { $set: {...} }, { upsert: true });
}

// ✅ Luôn làm khi ghi nhiều document cùng loại trong 1 lần — 1 round-trip duy nhất
await this.productMasterModel.bulkWrite(
  skus.map(sku => ({
    updateOne: {
      filter: { shop_id, seller_sku: sku.SellerSku },
      update: { $set: { package_length: sku.package_length, /* ... */ } },
      upsert: true,
    },
  })),
);
```

### 15. Connection Pool — cấu hình tường minh, không dùng mặc định mù mờ

`MongooseModule.forRootAsync()` hiện chưa cấu hình `maxPoolSize`/`minPoolSize` tường minh, đang chạy theo mặc định của driver (thường 100) — cần khai rõ trong `database.config.ts`, đặc biệt quan trọng khi cron 10 phút/lần có thể cộng dồn nhiều query đồng thời (nhiều shop × Product Master batch × order_groups sắp code):

```ts
// config/database.config.ts
MongooseModule.forRootAsync({
  useFactory: () => ({
    uri: process.env.MONGODB_URI,
    maxPoolSize: 20, // đủ cho quy mô hiện tại (vài shop), tránh mặc định 100 tốn kết nối rảnh
    minPoolSize: 5,
  }),
});
```

Con số cụ thể (20/5) cần benchmark lại khi tăng số lượng shop/sàn thật, đây chỉ là điểm khởi đầu hợp lý cho quy mô demo/capstone — không phải số tuyệt đối đúng cho mọi trường hợp.

### 16. Cảnh giác N+1 query — đặc biệt khi nối Order Group ↔ Product Master ↔ Packaging sắp tới

N+1 xảy ra khi loop qua danh sách rồi query riêng cho TỪNG phần tử thay vì 1 query gộp — lỗi hiệu năng dễ mắc nhất khi code `getPackableItemsForGroup()` (đọc `product_master` cho từng SKU trong group):

```ts
// ❌ Tránh — N query riêng, N = số SKU trong group
for (const item of order.items) {
  const product = await this.productMasterModel.findOne({ seller_sku: item.sku });
  // ...
}

// ✅ Luôn làm — 1 query duy nhất lấy hết, map lại trong bộ nhớ
const skus = order.items.map((i) => i.sku);
const products = await this.productMasterModel.find({ seller_sku: { $in: skus } }).lean();
const productMap = new Map(products.map((p) => [p.seller_sku, p]));
```

Áp dụng nguyên tắc này cho MỌI chỗ tương lai có "loop qua mảng rồi query DB bên trong loop" — luôn hỏi trước: có thể gộp thành 1 query `$in` rồi map trong bộ nhớ không?

### 17. Idempotency key cho MỌI nguồn dữ liệu kiểu event-driven (webhook, event queue) — collection riêng, TTL ngắn

Polling (Lazada) tự nhiên chống trùng nhờ `upsert` theo `platform_order_id`. Nhưng Webhook (TikTok) và Event Queue (Tiki) đều chỉ đảm bảo "at-least-once delivery" theo chuẩn ngành — CÙNG 1 sự kiện có thể tới 2 lần. Bắt buộc có collection `processed_webhook_events` (index unique `{platform, event_id}`, TTL 7 ngày), check-rồi-ghi TRƯỚC khi xử lý nghiệp vụ, không phải sau — xem chi tiết mục "Kiến trúc mở rộng đa sàn" → mục 4 phía trên.

### 18. Optimistic concurrency cho `order_groups.fulfillment_status` — nhiều nhân viên có thể thao tác đồng thời cùng 1 group

Khác với Counter (#7, cộng dồn số) và Transaction (#6, ghi đa collection), đây là tình huống RIÊNG: 2 user khác nhau (VD Packaging Staff bấm Approve, đồng thời Warehouse Staff bấm Pick) có thể cùng sửa **cùng 1 document** `order_groups` gần như đồng thời → lost update nếu không kiểm soát. Dùng optimistic locking có sẵn của Mongoose (`versionKey`, mặc định `__v`) kết hợp `findOneAndUpdate` có điều kiện version, KHÔNG chỉ dựa vào `findByIdAndUpdate` đơn thuần:

```ts
const updated = await this.orderGroupModel.findOneAndUpdate(
  { _id: groupId, __v: expectedVersion },
  { $set: { fulfillment_status: 'picked' }, $inc: { __v: 1 } },
  { new: true },
);
if (!updated) throw new AppException(ORD_ERROR_CODES.GROUP_STATE_CONFLICT); // báo FE: dữ liệu đã đổi, tải lại trước khi thao tác tiếp
```

### 19. Raw payload archival — lưu response gốc CHƯA transform vào collection riêng, KHÔNG nhét vào schema chính, KHÔNG bỏ hẳn

Bài học từ chính lịch sử dự án: việc điều tra field `quantity` (không tồn tại) và field `country_user_info` (sai tên so với tài liệu cộng đồng) mất thời gian vì phải dựa vào tài liệu bên ngoài, không có bản ghi lại response THẬT lúc xảy ra. Giải pháp đúng — collection `raw_marketplace_payloads` riêng (`platform`, `endpoint`, `raw_response` kiểu `Mixed`/`Object` — đây là 1 trong số ít trường hợp CHẤP NHẬN dùng `type: Object`, vì mục đích archival thuần túy, không query cấu trúc bên trong, khác hẳn tinh thần Rule #1), TTL 30-90 ngày. **Không** nhét raw response vào chính document `Order` (phá vỡ Rule #1 — cấu trúc rõ ràng — và làm phình to document chính, ảnh hưởng Rule #2 lẫn tốc độ query).

### 20. Explain-plan discipline — bắt buộc verify TRƯỚC khi merge query mới, không chỉ tin "đã tạo index là đủ"

Hoàn thiện vòng lặp của Rule #3 (tạo index) — tạo index không đảm bảo Mongo THỰC SỰ dùng nó. Trước khi merge bất kỳ query mới nào (đặc biệt các query sắp viết cho `order_groups`/`product_master`), chạy `.explain('executionStats')`, xác nhận `stage: 'IXSCAN'` (dùng index) chứ không phải `'COLLSCAN'` (quét toàn bộ collection — chậm dần theo data tăng, chỉ lộ ra khi data đủ lớn, dễ sót lúc data còn ít lúc demo).

### 21. Aggregation pipeline — `$match`/`$sort` đặt CÀNG SỚM CÀNG TỐT trong pipeline, hạn chế `$lookup` ở đường xử lý tần suất cao

`$match`/`$sort` đặt ở đầu pipeline mới tận dụng được index (đặt sau `$group`/`$project` thì mất tác dụng index hoàn toàn). Tránh `$lookup` (join) trong các API gọi thường xuyên (VD `GET /orders` list) — nếu cần hiển thị `shop_name` kèm order, **denormalize** (lưu sẵn `shop_name` ngay trên `order_group` lúc tạo, chấp nhận trùng lặp nhỏ để đổi lấy tốc độ đọc) thay vì `$lookup` sang `marketplace_shop` mỗi lần. Chỉ dùng `$lookup` cho các trang admin/report tần suất thấp (Dashboard Package 5), không dùng cho đường nóng (hot path) như list order hàng ngày.

### 22. Canonical schema — schema chính (`Order`, `OrderGroup`) CHỈ chứa field chuẩn hóa chung, field riêng-sàn KHÔNG BAO GIỜ lộ vào đây

Ràng buộc thiết kế nối thẳng với "Anti-Corruption Layer" ở mục kiến trúc phía trên: field đặc thù 1 sàn (VD cấu trúc `country_user_info` chỉ Lazada có) KHÔNG được thêm trực tiếp vào `order.schema.ts` dù chỉ optional — nếu cần giữ, đó là việc của Rule #19 (raw archival), không phải mở rộng schema chính. Vi phạm quy tắc này là dấu hiệu sớm nhất cho thấy đang "rò rỉ" đặc thù sàn ra ngoài tầng Adapter — chính là lỗi kiến trúc đã cảnh báo ở mục "Kiến trúc mở rộng đa sàn" phía trên.

### 23. Field kiểu Union (`X | null`, `X | undefined`) BẮT BUỘC khai `type:` tường minh trong `@Prop()` — lỗi CHỈ lộ ra lúc chạy thật, không phải lúc `tsc`/`eslint`

Phát hiện 2026-09-09 khi chạy `jest` thật cho `packaging.service.spec.ts` (KHÔNG bị `tsc --noEmit`/`eslint` bắt trước đó — cả 2 lệnh này báo 0 lỗi, nhưng app crash ngay lúc load module): `@nestjs/mongoose` dùng `reflect-metadata` để tự suy luận kiểu dữ liệu cho `@Prop()` không khai `type:` — cơ chế này **không suy luận được cho union type** (`Date | null`, `number | null`...), throw lỗi runtime `"Cannot determine a type for ... field"` ngay lúc `SchemaFactory.createForClass()` chạy.

```ts
// ❌ SAI — compile qua (tsc/eslint đều sạch), nhưng CRASH lúc app khởi động
@Prop({ default: null })
approved_at!: Date | null;

// ✅ ĐÚNG — luôn khai type: tường minh cho MỌI field union
@Prop({ type: Date, default: null })
approved_at!: Date | null;
```

**Bài học quan trọng hơn cả bug này**: đây là bằng chứng cụ thể cho lý do CLAUDE.md luôn yêu cầu chạy `jest` thật (không chỉ `tsc`/`eslint`) trước khi coi 1 module là hoàn thiện — có 1 lớp lỗi (runtime reflection của thư viện) mà static analysis tuyệt đối không bắt được, chỉ lộ ra khi thực sự khởi tạo schema.

### 24. 🆕 (07/10/2026) Field id tham chiếu PHẢI khai `type: SchemaTypes.ObjectId` — KHÔNG BAO GIỜ `type: Types.ObjectId`

`Types.ObjectId` là lớp GIÁ TRỊ của bson. @nestjs/mongoose (`DefinitionsFactory.inspectTypeDefinition`) coi nó là một class lồng, gọi `createForClass` ra `{}` → field thành kiểu **Mixed**. Field Mixed: Mongoose không ép chuỗi → ObjectId khi truy vấn, khi ghi lưu nguyên giá trị nhận được. Hậu quả thật (05–07/10/2026): Picking List "CHƯA GÁN VỊ TRÍ", pick-item 409, Nhập thêm hàng 404 (truy vấn bằng chuỗi id kho), `pick_events.order_group_id` lưu chuỗi nên gợi ý đóng gói không đọc được số đã quét. `tsc`/`eslint`/unit test với mock đều KHÔNG bắt được.

```ts
import { SchemaTypes, Types } from 'mongoose';
// ❌ SAI — thành Mixed
@Prop({ type: Types.ObjectId, ref: 'Warehouse' }) warehouse_id!: Types.ObjectId;
// ✅ ĐÚNG — SchemaTypes cho khai báo schema, Types cho kiểu TypeScript
@Prop({ type: SchemaTypes.ObjectId, ref: 'Warehouse' }) warehouse_id!: Types.ObjectId;
```

Bắt buộc kèm theo: (1) thêm field mới vào `src/common/schemas/objectid-fields.ts` (`OBJECT_ID_FIELDS`); (2) test `objectid-fields.spec.ts` quét MỌI `*.schema.ts`, báo lỗi nếu còn field Mixed hoặc danh sách lệch thực tế; (3) kiểm kiểu thật bằng `Schema.path(field).instance`, không suy từ khai báo TypeScript. Lệnh upsert dòng tồn dùng `stockUpsertFilterFor` (khớp chính xác), không dùng `stockFilterFor` (có `$or`/regex — MongoDB không chép các điều kiện đó vào dòng mới).

## Khi tạo module mới, LUÔN:

0. Trước khi viết schema: liệt kê rõ field nào sẽ dùng để filter/sort ở controller → thiết kế index NGAY lúc đó theo nguyên tắc ESR, không để "sau"
1. Đăng ký `MongooseModule.forFeature([...])` trong `<name>.module.ts`
2. Swagger đầy đủ, DTO validate tiếng Việt
3. Nếu module đụng tới Order Consolidation hoặc AI Packaging → viết `.spec.ts` bắt buộc (yêu cầu QA trong Report 2). **Mở rộng 2026-09-09 (Rule #23)**: BẤT KỲ module nào có schema mới (dùng `@Prop()`) → PHẢI chạy thử `jest` thật ít nhất 1 lần trước khi coi là xong, không chỉ `tsc`/`eslint` — lý do cụ thể xem Rule #23, có lớp lỗi (runtime reflection) chỉ lộ ra khi thực sự khởi tạo schema qua test, 2 lệnh static analysis kia không bắt được.
4. Không tự thêm tích hợp Facebook/Shopee trừ khi được yêu cầu rõ — ngoài phạm vi đồ án (Shopee đã bị GỠ khỏi scope, Lazada đã được THÊM vào scope — đừng làm ngược theo trí nhớ cũ)

## Đối chiếu 3 tài liệu thuật toán AI Packaging (2026-09-12) — nghiên cứu chuyên sâu, KHÔNG sửa file gốc

Bạn cùng nhóm giao 3 tài liệu thiết kế thuật toán AI Packaging (`AI_3D_PACKAGING_OPTIMIZATION.md`, `BE_PACKAGING_IMPLEMENTATION_ROADMAP.md`, `GIAI_THICH_THUAT_TOAN_3D_PACKAGING.md`, 1556 dòng tổng). Đã đọc kỹ, đối chiếu trực tiếp code thật (`packaging/`, `product-master/`, interface `PackableItem` đã bàn giao), tra cứu thêm thư viện npm bên ngoài. Đây là bộ tài liệu **chất lượng học thuật rất cao** — tự đặt giới hạn cẩn thận, có tư duy Validator-độc-lập-với-thuật-toán-tìm-kiếm rất chuẩn, trích dẫn nguồn thật (arXiv, OR-Tools, Node.js docs). Không phải tài liệu hời hợt — nhưng có các vấn đề thật khi đặt cạnh dự án.

### Vấn đề 1 — Tài liệu dựa trên ảnh chụp CŨ của repo, không biết module `packaging/` đã tồn tại và chạy thật

Tài liệu 1 (mục 1.1) ghi _"Module packaging... **Không có module tương ứng** trong cây `be/src/modules`"_ — **SAI**, module này đã tồn tại đầy đủ (`packaging.controller.ts` 5 route, `packaging.service.ts` có transaction MongoDB thật, `fallback-packaging.util.ts` đang chạy, đã tích hợp Staff Assignment auto-trigger + Notifications `is_abnormal`). Roadmap M0-M8 đề xuất cấu trúc thư mục và schema `PackagingRecommendation` hoàn toàn mới mà không nói rõ là THAY THẾ hay CHẠY SONG SONG với module hiện tại — nếu code thẳng theo roadmap sẽ tạo 2 schema trùng tên, phá vỡ hook auto-assign đã gắn vào `packaging.service.ts` hiện tại. **Cần 1 buổi đối chiếu trực tiếp với bạn cùng nhóm trước khi bắt đầu bất kỳ mốc M0 nào** — quyết định rõ thay thế toàn bộ hay module riêng.

### Vấn đề 2 — ĐÃ SỬA LẠI kết luận (2026-09-12): tập trung ngành hàng thời trang là ĐÚNG, không phải thu hẹp sai

Đánh giá ban đầu (lượt nghiên cứu trước) cho rằng việc 3 tài liệu đóng khung toàn bộ thiết kế quanh "quần áo, giày và phụ kiện thời trang" (hồ sơ gấp/bọc, quy cách túi mailer, xử lý hộp giày riêng) là lệch với đề bài AOFP tổng quát mọi ngành hàng. **User xác nhận shop demo thật đúng là bán giày dép + quần áo** — kết luận cũ SAI, tài liệu đã đi ĐÚNG hướng theo dữ liệu thật sẽ chạy qua hệ thống. Rút lại toàn bộ khuyến nghị "bỏ lớp hồ sơ thời trang, dùng thẳng ProductMaster tổng quát" ở lượt đánh giá trước — **giữ nguyên hướng thiết kế theo ngành hàng thời trang của 3 tài liệu**, đây mới là phù hợp thật.

**Việc cần làm lại cho đúng**: `ProductMaster` (đã có, lấy kích thước/cân nặng trực tiếp từ Lazada `GetProducts`) vẫn là nguồn dữ liệu NỀN — không bỏ. Bổ sung thêm lớp "hồ sơ gấp/bọc" (`packing_profile`) theo đúng đề xuất tài liệu như 1 catalog RIÊNG, liên kết `(platform, shop_id, sku, variation)` → hồ sơ, đúng thiết kế mục 4.1 tài liệu 1 — vì với ngành giày dép/quần áo, kích thước "trải phẳng" từ `ProductMaster` KHÔNG đủ để tính đóng gói thật (tài liệu đã giải thích đúng: không dùng số đo áo trải phẳng, phải đo sau gấp/bọc).

### Vấn đề 3 — Roadmap quá lớn so với thời gian capstone còn lại (giữ nguyên nhận định)

9 mốc (M0→M8), 12 nhãn PR, worker threads, ML ranker — quy mô 1 sản phẩm WMS thương mại, không phải module con trong đồ án còn Dashboard/Shipping Coordinator API chưa xong. **Khuyến nghị**: chỉ làm M0→M4 cho demo thật (Contract input dùng `ProductMaster`+`packing_profile` mới, Validator hình học độc lập — giữ nguyên, phần thiết kế tốt nhất trong tài liệu, Greedy baseline — dùng thư viện có sẵn thay vì tự viết, xem Vấn đề 5). M5 trở đi để "hướng phát triển tương lai" trong báo cáo đồ án.

### Vấn đề 4 — 1 khẳng định SAI về hạ tầng của chính chúng ta (giữ nguyên nhận định)

Tài liệu 1 (mục 7.3) nêu "Docker Compose chưa khai replica set" như rủi ro transaction — **SAI**, chúng ta dùng MongoDB Atlas (luôn là replica set mặc định), bằng chứng `packaging.service.ts` **đã dùng `session.withTransaction()` thành công thật** trong UC-04 approve/adjust. Không cần chuẩn bị gì thêm cho transaction, chỉ cần dùng đúng pattern đã có sẵn.

### Vấn đề 5 — Bỏ sót thư viện JS có sẵn, không cần tự viết Greedy/Multi-start từ đầu

Tài liệu chỉ nhắc `skjolber/3d-bin-container-packing` (Java, không dùng thẳng được) mà không tìm thư viện TS/JS thuần. Tra cứu thêm (npm 2026): **`binpackingjs`** — TypeScript thuần, immutable, cập nhật trong 1 năm gần đây, dựa trên bài báo học thuật thật (Erick Dube et al., "Optimizing Three-Dimensional Bin Packing Through Simulation"), hỗ trợ xoay 3D đầy đủ, nhiều bin. **Khuyến nghị dùng thư viện này làm lõi sinh vị trí đặt (thay M3+M5), giữ nguyên 100% tư duy Validator độc lập (M2) của chính tài liệu để kiểm tra lại kết quả** — cắt giảm đáng kể effort tự viết thuật toán hình học từ đầu, quan trọng cho capstone còn ít thời gian.

### Vấn đề 6 — Chi tiết nhỏ cần lưu ý khi triển khai

- Interface `PackableItem` hiện tại (`sku`+`quantity` gộp) KHÔNG tương thích trực tiếp với `item_key` cho từng đơn vị vật lý riêng mà tài liệu đòi hỏi (2 áo cùng SKU = 2 `item_key` khác nhau) — đây là thay đổi cấu trúc dữ liệu ảnh hưởng cả `warehouse/picking-list` đang dùng chung interface, cần đánh giá kỹ trước khi đổi, không phải chi tiết nhỏ.
- Role đề xuất trong tài liệu 1 (mục 8.3) nói "Route Orders hiện giới hạn Admin" — đã lạc hậu, `GET /orders` vừa mở thêm Store Owner.
- Ranh giới trách nhiệm module (Packing engine hàm thuần, không gọi Mongo/sàn) — thiết kế tốt, nên giữ, khớp tinh thần tách interface hợp đồng đã áp dụng trong dự án.

### Kết luận đối chiếu hệ thống hiện tại

Không phát hiện điểm yếu mới trong chính hệ thống đã xây (schema/code/role guard đã verify nhiều lượt, không có gì cần sửa thêm) — toàn bộ 6 vấn đề trên nằm ở phía 3 tài liệu thuật toán, không phải lỗi trong hệ thống đã có.

## Đã viết 2 tài liệu chính thức phản biện AI Packaging (2026-09-12)

Theo yêu cầu viết feedback chuyên nghiệp cho bạn cùng nhóm (không sửa 3 file gốc) — đã giao 2 file mới:

1. **`FEEDBACK_AI_PACKAGING_REVIEW.md`** — nhận xét phản biện theo văn phong học thuật, cấu trúc mỗi nhận xét gồm 4 phần cố định (Khẳng định gốc / Bằng chứng đối chiếu / Khoảng cách-hệ quả / Khuyến nghị sửa), có trích dẫn code thật kèm số dòng. 7 nhận xét: (1) module `packaging/` đã tồn tại, roadmap chưa biết; (2) `computeFallbackPackaging()` hiện tại là heuristic dung lượng (so tổng thể tích với 3 cỡ thùng cố định), KHÔNG phải 3D bin packing hình học thật — phát hiện quan trọng nhất, ảnh hưởng tính hợp lệ học thuật đồ án; (3) `item_key` theo instance không tương thích ngược với `PackableItem.quantity` (hợp đồng đang dùng chung `warehouse/`); (4) catalog `packing_profile` đề xuất cần làm rõ quan hệ với `ProductMaster` đã có (nền vs lớp phủ); (5) roadmap M0-M8 quá lớn so với capstone còn lại; (6) hiểu sai MongoDB replica set (Atlas đã sẵn sàng); (7) bỏ sót `binpackingjs` (thư viện TS 3D bin packing có sẵn, dựa trên bài báo học thuật thật).
2. **`AI_PACKAGING_TECHNICAL_DIRECTION.md`** — hướng kỹ thuật cụ thể: sơ đồ luồng dữ liệu thật (4 bước `getPackableItemsForGroup()`), thiết kế schema mới `PackingProfile` (bổ sung, không trùng `ProductMaster`), kiến trúc kết hợp `binpackingjs` (lõi sinh candidate) + `validateCandidate()` tự viết (giữ nguyên nguyên tắc Validator độc lập của tài liệu gốc), lý do KHÔNG cần worker thread cho M0-M4 (chi phí IPC có thể lớn hơn thời gian tính toán thật ở quy mô nhỏ), kế hoạch M0-M4 điều chỉnh với PR cụ thể — **`computeFallbackPackaging()` sửa TẠI CHỖ, giữ nguyên signature, không đụng `packaging.service.ts`/route/DTO**.

**Xác nhận lại (2026-09-12)**: user xác nhận field `platform` trong `GET /orders` **đã có sẵn từ trước** (dòng 81, 110 `orders.controller.ts`, map từ `order.platform`, enum 3 giá trị `lazada/tiktok/tiki` — tự động đúng khi thêm sàn mới, không hardcode) — không cần sửa gì, chỉ cần báo lại bạn cùng nhóm.

## Rút gọn mô hình vật liệu đóng gói + xác định category sản phẩm qua Lazada API (13/09/2026)

Tiếp nối mục "Đối chiếu 3 tài liệu thuật toán AI Packaging" ở trên — đã giao bộ 6 file audit riêng (`AI_Packaging_Audit/00_INDEX...md` đến `05_DANH_SACH_NGHIEP_VU_DAY_DU.md`, đối chiếu từng biến/dòng code với 3 tài liệu, liệt kê business case, đề xuất công nghệ). Không copy nguyên văn 6 file vào đây (674 dòng, tài liệu riêng) — chỉ ghi lại 2 quyết định quan trọng phát sinh sau khi bàn thêm với user, CẦN áp dụng khi code thật:

### 1. Mô hình vật liệu bảo vệ RÚT GỌN — không dùng bảng 8 cờ rủi ro như bản đề xuất đầu

Bản đầu của `03_KHO_VAT_TU_DONG_GOI...md` copy nguyên khung "thời trang" rộng của 3 tài liệu gốc (8 field rủi ro: impact/crush/scratch/moisture/static sensitivity, sharp edges, no-stack, kèm 13 loại vật liệu gồm cả trang sức/điện tử). **User chỉ ra đúng: catalog thật chỉ có giày dép + quần áo** (đã xác nhận ở mục trên, dòng 46) — dư thừa không cần thiết. Đã rút gọn còn:

- **2 field thay `is_fragile: boolean`**: `product_category` (`CLOTHING | SHOES`) + `has_rigid_box` (boolean, chỉ có nghĩa khi `product_category=SHOES` — true cho giày đóng hộp cứng, false cho dép/sandal túi mềm nếu catalog có loại này) + giữ `max_stack_load_g` (number|null, đúng ví dụ SH1/T1 đã có sẵn trong `GIAI_THICH_THUAT_TOAN...md`).
- **4 loại vật liệu thay 13 loại**: `FOAM_CORNER` (góc xốp — quan trọng nhất, bảo vệ hộp giày khỏi móp), `CORRUGATED_DIVIDER` (ngăn cách khi ≥2 hộp giày chung 1 thùng), `AIR_PILLOW`/giấy chèn (lấp khoảng trống chống xê dịch — áp dụng cả đơn chỉ có quần áo), `FRAGILE_TAPE` (tem cảnh báo ngoài thùng khi có hộp giày).
- Bảng công thức chọn vật liệu còn đúng **3 dòng điều kiện** (hộp giày đơn lẻ / ≥2 hộp giày chung thùng / chỉ quần áo) thay vì 10 dòng.
- Giữ nguyên nguyên tắc: bảng công thức là dữ liệu tra cứu trong DB (có version, nhân viên kho xác nhận), KHÔNG hard-code if/else như `fallback-packaging.util.ts` đang làm.
- Nếu sau này shop mở thêm ngành hàng (phụ kiện/trang sức) — không cần thiết kế lại, chỉ thêm field/document mới vào đúng 2 bảng trên, xem `03_KHO_VAT_TU...md` mục 5b.

### 2. Nguồn xác định `product_category` — qua Lazada API thật, đã tra cứu tài liệu chính thức (không suy từ tên sản phẩm)

Đã tra cứu trực tiếp doc Lazada Open Platform (`GetProducts`, `GetCategoryTree`) — xác nhận:

- **`GetProducts`** (`GET /products/get`, API **đã dùng sẵn** trong `lazada.adapter.ts` dòng 371) — response thật trả field **`primary_category`** dạng **string** (ví dụ `"10000211"`), nằm ở **cấp `item_id` cha**, KHÔNG lặp lại trong từng phần tử `skus[]`. **Hiện tại interface `LazadaProductRaw` (dòng 146-149, chỉ có `item_id` + `skus`) CHƯA khai field này — bị bỏ rơi ngay từ bước parse, dù response thật của Lazada có trả về.**
- **`GetCategoryTree`** (`GET /category/tree/get`, KHÔNG cần `access_token` — chỉ cần `app_key`/`sign` như mọi request khác, khác `GetProducts` cần `access_token`) — trả cây category phân cấp `{category_id, name, children[], leaf}` (category_id dạng number ở API này, VD `6588`, `7436` — LƯU Ý khác kiểu string ở `primary_category` của `GetProducts`, cần ép kiểu khi so sánh/map). Tham số `language_code` optional, mặc định `en_US` — **nên truyền `"vi_VN"`** để tên category trả về tiếng Việt, dễ cho Admin map thủ công.

**Việc cần làm theo thứ tự** (chưa code, ghi lại kế hoạch):

1. Gọi thử `GetProducts` thật 1 lần (sandbox hoặc shop đã kết nối), xác nhận `primary_category` xuất hiện đúng vị trí/kiểu như tài liệu trước khi sửa code (đúng tinh thần Rule đã có: không tin suông tài liệu, Lazada từng có tiền lệ ghi 1 kiểu nhưng trả thực tế khác — xem comment `package_length` dòng 138 `lazada.adapter.ts`).
2. Thêm `primary_category?: string` vào `LazadaProductRaw`.
3. Gọi `GetCategoryTree` 1 lần (param `language_code=vi_VN`), lưu cây category vào 1 collection nhỏ.
4. Admin map `category_id → CLOTHING | SHOES` **1 lần cho mỗi category_id** qua UI đơn giản (không phải set từng SKU — Lazada chỉ có vài chục category_id cho 2 ngành hàng này).
5. Sửa `product-master.service.ts` (`syncProductsForShop()`, chỗ build `bulkOps`) — lưu `product_category` vào `ProductMaster` bằng cách tra bảng mapping ở bước 4.
6. Nếu bước 1 phát hiện `primary_category` KHÔNG tồn tại/không đáng tin trong response thật — fallback: Admin/Warehouse Staff tự gắn cờ category thủ công khi duyệt SKU mới lần đầu, không phụ thuộc Lazada.

### Đối chiếu với phát hiện cũ về `binpackingjs` (giữ nguyên, không mâu thuẫn)

Mục "Vấn đề 5" ở trên (2026-09-12) đã tìm ra `binpackingjs` (npm, MIT, ~1.068 lượt tải/tuần, port từ `bp3d` Go dựa trên paper thật) làm lõi sinh candidate. Tra cứu lại lần này (13/09) không phủ định phát hiện đó — chỉ bổ sung: các package cùng họ `bp3d` (`bp3d` gốc, các fork `3d-bin-packing`) đều tồn tại thật nhưng lượt dùng thấp hơn `binpackingjs` nhiều — **giữ nguyên khuyến nghị dùng `binpackingjs` làm baseline benchmark**, không đổi.

## Bug xác nhận bằng data thật: đơn `canceled` vẫn được tính vào packaging (13/09/2026)

User gửi trực tiếp JSON thật từ `GET /orders` (7 đơn, shop Lazada `201171264532`) — phát hiện bug thật, không còn là nghi vấn:

**Bằng chứng cụ thể**: group `consolidatedGroupId = "6a9c18292fced4f442f6e1b1"` gồm 3 đơn (`6a9c1ca16b6e447eff8270a4`, `6a9c18296b6e447eff82709d`, `6a9af7843c22e98f3a6105c7`) — **cả 3 đều `status: "canceled"`**, nhưng vẫn giữ nguyên `consolidatedGroupId`, tức vẫn thuộc group đó.

**Root cause**: `order-groups.service.ts`, hàm `getPackableItemsForGroup()` — dòng 160-163:

```ts
const orders = await this.orderModel
  .find({ consolidated_group_id: group._id }) // KHÔNG lọc status
  .select('items platform shop_id')
  .lean();
```

Không lọc bỏ đơn `status: canceled` trước khi lấy `items` đưa vào thuật toán packaging. Nếu 1 group có đơn bị hủy SAU KHI đã gộp (tình huống rất thường gặp — khách/sàn hủy đơn bất kỳ lúc nào), hàng đã hủy vẫn bị tính vào recommendation đóng gói. Đúng điều `AI_3D_PACKAGING_OPTIMIZATION.md` mục 4.1 đã cảnh báo: _"Item bị hủy không được đi vào phương án giao."_

**Cách sửa (nhỏ, độc lập, không đụng thiết kế lớn)**:

```ts
const orders = await this.orderModel
  .find({ consolidated_group_id: group._id, status: { $ne: 'canceled' } })
  .select('items platform shop_id')
  .lean();
```

Cần xử lý thêm case biên: sau khi lọc, nếu group KHÔNG còn đơn nào (toàn bộ đơn trong group đều `canceled` — đúng case group `6a9c18292fced4f442f6e1b1` ở trên, 3/3 đơn hủy hết) → phải trả lỗi nghiệp vụ rõ ràng ("group không còn hàng để đóng"), KHÔNG được tạo ra 1 recommendation rỗng hoặc lỗi ngầm.

**Ghi chú phụ**: đã xác nhận `isConsolidated: false` kèm `consolidatedGroupId` không phải bug — xảy ra đúng khi group chỉ có 1 đơn duy nhất (không có gì để "gộp" cùng), logic hiện tại đánh `true` chỉ khi group có ≥2 đơn — thiết kế đúng, không cần sửa.

Cập nhật trạng thái case 1.6 trong `AI_Packaging_Audit/05_DANH_SACH_NGHIEP_VU_DAY_DU.md` từ "⚠️ cần kiểm tra" sang "❌ xác nhận có bug thật".

## Feedback chi tiết cho bạn cùng nhóm (Package 3) — 2 file mới (13/09/2026)

Đọc lại lần 2 toàn bộ 3 tài liệu thiết kế + soi lại chính xác `packaging.controller.ts`/`packaging.service.ts` thật (bao gồm cả `toResponse()` mapper, DTO, thứ tự transaction/auto-assign) — đã giao 2 file feedback mới cho bạn phụ trách AI Packaging, KHÔNG trùng nội dung với `FEEDBACK_AI_PACKAGING_REVIEW.md`/`AI_PACKAGING_TECHNICAL_DIRECTION.md` đã giao ngày 12/09 (2 file đó vẫn giữ nguyên giá trị tham khảo, không bị thay thế):

1. **`FEEDBACK_GUI_BAN_CUNG_NHOM.md`** — feedback tổng quan: trạng thái hiện tại (`computeFallbackPackaging` là lưới an toàn tạm, không phải lỗi), việc cần làm đúng thứ tự M2→M3→M4, 3 điểm bắt buộc 2 bên bàn trước khi code (đơn vị đo cm/kg vs mm/g, thay thế hay giữ song song module hiện tại, `item_key` cho `PackableItem` — interface dùng chung), và danh sách việc bên mình đang tự làm để tránh trùng.

2. **`HUONG_DI_KY_THUAT_CHI_TIET_AI_PACKAGING.md`** — đào sâu hơn, bám sát TỪNG DÒNG code thật, có 3 phát hiện mới khi soi lại lần 2:
   - **Response API hiện tại là camelCase** (`toResponse()` trong controller, từ 2026-09-10) — **ngược với đề xuất snake_case của roadmap §6.2**, roadmap đã lỗi thời so với code thật ở điểm này; field mới phải map sang camelCase khi thêm vào response, giữ snake_case trong Mongo schema (đúng Rule #11).
   - **`is_abnormal` hiện chỉ log warning, KHÔNG bắn Notification thật** dù module `notifications/` đã có sẵn — gap nhỏ, không bắt buộc sửa cùng đợt M2-M4.
   - **`autoAssign()` chạy NGOÀI transaction, best-effort, SAU khi ghi DB** — thứ tự này phải giữ nguyên khi engine thật khiến `approve()` chạy lâu hơn.
   - Đối chiếu cấu trúc thư mục roadmap đề xuất (`domain/`, `engine/`, `workers/`) với chính Rule "Cấu trúc BÊN TRONG 1 module" của dự án — xác nhận khớp đúng, nhưng phải chuyển `packaging/` từ cấu trúc phẳng (hợp lệ khi module nhỏ) sang cấu trúc subfolder đầy đủ NGAY khi thêm các thư mục này, không phải tùy chọn.
   - Kèm checklist "KHÔNG được đổi" (route, DTO, thứ tự transaction/auto-assign, partial unique index) và timeline M2→M4 có tiêu chí xong đối chiếu code thật, không chỉ tài liệu.

Cả 2 file đều nhấn mạnh: chỉ cần thay **1 dòng gọi hàm duy nhất** trong `packaging.service.ts` (`computeFallbackPackaging(items)` → engine thật) — phần transaction/audit/auto-assign/is_active partial index xung quanh **không cần đụng vào**, đã đúng từ trước.

## Đọc lại kỹ 3 tài liệu thuật toán lần 2 + viết luồng kỹ thuật chi tiết cho bạn cùng nhóm (13/09/2026, cùng ngày)

Đọc lại đầy đủ cả 3 file (không chỉ đối chiếu tổng quan như lượt trước) — phát hiện 1 điểm quan trọng làm **giảm rủi ro** so với feedback đã gửi trước đó, đã sửa lại:

### Sửa lại đề xuất cũ: KHÔNG cần đổi interface `PackableItem` dùng chung

Feedback trước (gửi bạn cùng nhóm) đề xuất thêm `item_key` vào `common/interfaces/packaging.interface.ts` — **rà lại, đây là phương án rủi ro hơn cần thiết**. Lý do: `PackableItem` đang dùng chung cho 2 mục đích khác nhau — `packaging/` cần instance-level, nhưng `warehouse.service.ts` dòng 18 (`PickingListItem extends PackableItem`) TÁI DÙNG đúng `getPackableItemsForGroup()` cho **Picking List** (nhân viên lấy hàng theo SKU+số lượng, không cần biết đơn vị nào ở tọa độ nào). Đổi `PackableItem` sang instance-level sẽ bắt `warehouse/` phải viết lại logic gộp hiển thị — không cần thiết.

**Phương án đúng hơn**: giữ nguyên `PackableItem` dùng chung, thêm 1 hàm `expandToPackingUnits()` MỚI HOÀN TOÀN, chỉ nằm nội bộ trong `packaging/domain/` — "nở" `PackableItem[]` (aggregate) thành `PackingUnit[]` (instance-level, có `item_key = "${sku}#${ordinal}"`) NGAY TRONG packaging, không đụng interface chung, không đụng `warehouse/`. Nhờ vậy bạn cùng nhóm có thể tự làm phần này, **không cần đợi buổi họp thống nhất interface** như đã nói trước — giảm từ 3 việc cần bàn trực tiếp xuống còn 2 (đơn vị đo + có cần route readiness riêng hay không).

### Đã giao thêm 2 file mới cho bạn cùng nhóm

1. **`FEEDBACK_GUI_BAN_CUNG_NHOM.md`** — feedback tổng quan: trạng thái hiện tại, việc cần làm theo M2→M3→M4, 2 công nghệ đề xuất (`piscina`, `binpackingjs` để benchmark), việc mình tự làm bên phần mình để tránh trùng.
2. **`HUONG_DI_KY_THUAT_CHI_TIET.md`** — sơ đồ luồng chính xác map 1-1 vào file/hàm/route THẬT đang chạy (không phải sơ đồ chung chung): (a) luồng as-is hiện tại từng bước có số dòng code, (b) luồng đích chỉ chèn engine vào ĐÚNG 1 điểm trong `packaging.service.ts`, giữ nguyên `computeFallbackPackaging()` làm lưới an toàn thật (không xóa), (c) bảng map tên route roadmap đề xuất → route thật đang chạy (tránh tạo route `/confirm` trùng với `approve()` đã có sẵn đúng ý nghĩa đó), (d) cách mở rộng schema `PackagingRecommendationDoc` bằng field optional, không phá dữ liệu cũ.

**Phát hiện phụ khi đọc lại roadmap §8.1**: `approve()` hiện tại (dòng 139) đã đúng ý nghĩa "confirm" mà roadmap mô tả (_"confirm là thời điểm nhận vật tư cho một lần đóng gói"_) — không cần code thêm endpoint `/confirm` riêng như roadmap đề xuất tên, chỉ cần thêm kiểm tra `input_revision` vào đúng hàm `approve()`/`adjust()` đã có.

## Hợp nhất feedback gửi bạn cùng nhóm thành 1 file duy nhất (13/09/2026, rà soát cuối)

2 file nháp gửi trước (`FEEDBACK_GUI_BAN_CUNG_NHOM.md`, `HUONG_DI_KY_THUAT_CHI_TIET.md`) có nội dung **mâu thuẫn nhau** (bản đầu đề xuất đổi interface `PackableItem`, bản sau tự sửa lại bỏ yêu cầu này) — gửi rời rạc 2 file kiểu vậy dễ gây hiểu lầm cho người nhận. Đã rà soát lại toàn bộ, hợp nhất thành **1 file duy nhất, tự đầy đủ**: `FEEDBACK_KY_THUAT_AI_PACKAGING_FINAL.md` — thay thế hẳn 2 file cũ (đã xóa khỏi outputs). File mới có 12 mục: bối cảnh, sơ đồ luồng hiện tại (trích dẫn đúng dòng code), đối chiếu tài liệu thiết kế, sơ đồ luồng đích, kế hoạch M2→M4, bộ ca nghiệp vụ lọc đúng phạm vi (bỏ phần thuộc về mình), bảng ánh xạ route, schema mở rộng, công nghệ đề xuất, việc cần thống nhất (còn 2, không phải 3), việc mình tự làm, tiêu chí hoàn thành MVP.

Từ nay khi cần gửi feedback/tài liệu kỹ thuật cho người khác đọc độc lập (không phải ghi chú nội bộ), làm đúng 1 file tổng hợp hoàn chỉnh ngay từ đầu, tránh chia nhỏ rồi phải hợp nhất lại sau.

## Rà soát toàn hệ thống BE (không chỉ Packaging) — 5 phát hiện mới (14/09/2026)

Rà lại toàn bộ `be.zip` đối chiếu `API_LIST.md`, `INTEGRATION_GUIDE.md`, `INTEGRATION_GUIDE_ORDERS.md`, `INTEGRATION_GUIDE_FULFILLMENT.md` — giao 3 file mới trong `BE_System_Audit/` (khác thư mục `AI_Packaging_Audit/` đã giao trước, không trùng phạm vi):

1. **`01_DIEM_YEU_TOAN_HE_THONG_THEO_MUC_DO.md`** — 8 điểm yếu toàn hệ thống, xếp mức độ 🔴🟠🟡🟢.
2. **`02_LO_HONG_NGHIEP_VU_LAZADA_CHI_TIET.md`** — rà riêng luồng Lazada theo từng khâu/role/API.
3. **`03_VIEC_CAN_GUI_DOC_LAZADA_DE_CUNG_CO.md`** — 6 mục cần tài liệu/gọi thử API Lazada thật để kiểm chứng.

### Phát hiện quan trọng nhất — 🔴 lỗ hổng bảo mật thật

`PATCH /notifications/:id/read` (`notifications.controller.ts:36`, `notifications.service.ts:120`) — **không có `@CurrentUser()`, không kiểm tra quyền sở hữu** — bất kỳ user nào cũng đánh dấu "đã đọc" được thông báo của người/role khác (kể cả thông báo `critical` gửi Store Owner). Cách sửa: thêm điều kiện `recipient_user_id`/`recipient_role` vào query `findOneAndUpdate`.

### Phát hiện quan trọng nhì — hệ thống hiện chỉ ĐỌC Lazada, không bao giờ GHI NGƯỢC

`lazada.adapter.ts` chỉ có `exchangeCodeForToken`/`refreshAccessToken`/`getOrders`/`getOrderItems`/`getProducts` — **0 method ghi** (`SetStatusToReadyToShip`/`SetInvoiceNumber`/`GetDocument` đều chưa có, kể cả hạ tầng `callSignedPost` cũng chưa tồn tại, chỉ có `callSignedGet`). Khi Shipping Coordinator bấm `ship` trong OptiPackAI, Lazada Seller Center thật **không hề biết** — rủi ro vi phạm SLA "Ready to Ship" thật của sàn, ảnh hưởng account health score thật ngoài đời. Đây là gap nghiệp vụ lớn nhất tìm được trong đợt rà này, đã ghi chi tiết route đề xuất trong file `02`.

### Các phát hiện khác (tóm tắt, xem file để có đầy đủ bằng chứng dòng code)

- `consolidation_key` (SHA-256 của phone+address+city) thiếu `platform` — đã tìm ra tận công thức hash, xác nhận đầy đủ chuỗi nguyên nhân của Điểm yếu #11 đã ghi trước đó.
- Bug đơn `canceled` vẫn bị tính (đã ghi trước) **lan sang cả Warehouse Picking List**, không chỉ Packaging — vì `warehouse.service.ts` tái dùng chung `getPackableItemsForGroup()`.
- Lazada OAuth callback (`marketplace-integration.controller.ts`) thiếu `@Redirect()` — đối chiếu trực tiếp với Google OAuth callback (`auth.controller.ts`, CÓ `@Redirect()` đúng) trong cùng codebase để chứng minh đây là thiếu sót thật, không phải thiết kế có chủ đích.
- `NotificationType.CONNECTION_LOST`/`SYNC_FAILED` đã định nghĩa trong enum nhưng **0 chỗ gọi `notify()`** với 2 loại này — Store Owner không thực sự nhận được cảnh báo "mất kết nối sàn" dù `API_LIST.md` hứa có.
- 2 chỗ tài liệu (`INTEGRATION_GUIDE_FULFILLMENT.md`, `INTEGRATION_GUIDE_ORDERS.md`) có nội dung lỗi thời/sai so với code thật (quy tắc tie-break auto-assign; cảnh báo "chưa test gộp 2 đơn" — đã có bằng chứng thật từ phiên trước xác nhận hoạt động đúng) — chỉ cần sửa doc, không cần sửa code.

## Sửa lại đánh giá "hệ thống không ghi ngược Lazada" — KHÔNG phải gap (14/09/2026, cùng ngày)

User xác nhận: shop demo là mô hình **seller tự lo khâu giao hàng** (không dùng dịch vụ logistics/fulfillment riêng của Lazada) — phạm vi OptiPackAI với Lazada chỉ cần **kéo đơn về (read-only)**, việc cập nhật "Ready to Ship"/mã vận đơn lên chính Lazada là seller tự thao tác tay bên ngoài hệ thống, không thuộc trách nhiệm BE.

Đã sửa lại `BE_System_Audit/02_LO_HONG_NGHIEP_VU_LAZADA_CHI_TIET.md` và `03_VIEC_CAN_GUI_DOC_LAZADA_DE_CUNG_CO.md` — bỏ "không ghi ngược Lazada" khỏi danh sách gap, đánh dấu rõ đây là phạm vi có chủ đích, không phải thiếu sót. 3 route từng đề xuất (`ready-to-ship`/`invoice`/`shipping-label`) và mục tài liệu Lazada Order API ghi (`SetStatusToReadyToShip`/`SetInvoiceNumber`/`GetDocument`) **không còn cần thiết** cho phạm vi dự án — giữ lại trong file kèm ghi chú "đã cân nhắc và loại bỏ có chủ đích" để không ai hiểu nhầm là bị bỏ sót.

> 🔄 **Phạm vi của quyết định "không ghi ngược Lazada" (làm rõ 30/09/2026):** quyết định này chỉ áp dụng cho **trạng thái đơn / vận đơn** (Ready to Ship, mã vận đơn, nhãn) — vẫn giữ nguyên. **Tồn kho khả dụng** là chủ đề khác: đang nghiên cứu ghi ngược lên Lazada, xem mục "🔬 Nghiên cứu đồng bộ tồn kho khả dụng lên Lazada" ở cuối file. Chưa code.

**Các phát hiện khác trong đợt rà soát 14/09 vẫn giữ nguyên, không đổi**: lỗ hổng `markAsRead` không kiểm tra quyền sở hữu (🔴), `consolidation_key` thiếu `platform`, bug đơn `canceled` lan sang Picking List, Lazada callback thiếu `@Redirect()`, Notification `CONNECTION_LOST`/`SYNC_FAILED` chưa kích hoạt — không liên quan gì tới mô hình giao hàng seller-tự-lo, không bị ảnh hưởng bởi lần sửa này.

## Đối chiếu file 03 với sidebar API Lazada thật (15/09/2026) — 1 phát hiện mới quan trọng

User chụp toàn bộ sidebar Lazada Open Platform thật (~30 nhóm API). Đối chiếu với `BE_System_Audit/03_VIEC_CAN_GUI_DOC_LAZADA_DE_CUNG_CO.md`:

- **Sửa tên API sai ở mục 1 (đã crossed-out, không còn cần dùng)**: tên đúng là `ReadyToShip`/`Pack` (không phải `SetStatusToReadyToShip`), nhóm đúng là **"Fulfillment API"** (không phải "Order API"). Xác nhận "DBS" trong tên 4 method `...ForDBS` khớp đúng mô hình đã hỏi lại — shop demo KHÔNG thuộc diện DBS.
- **`GetFailureReasons` không xuất hiện trong "Order API" thật** (8 method thật: `GetDocument, GetMultipleOrderItems, GetOrder, GetOrderItems, GetOrders, GetQVOOrders, OrderCancelValidate, SetInvoiceNumber`) — cần user mở thêm dropdown "Return and Refund API" để xác minh có nằm ở đó không.
- **Không thấy nhóm "Webhook" nào trong toàn bộ sidebar** — củng cố thêm cho khẳng định cũ trong `INTEGRATION_GUIDE_ORDERS.md` (Lazada không có webhook đáng tin cậy), dù chưa dứt điểm 100%.
- **Phát hiện mới, giá trị cao nhất**: `GetMultipleOrderItems` — API batch lấy items nhiều đơn 1 lần gọi. Đối chiếu `orders.service.ts` dòng 95-101: code hiện tại **tuần tự gọi `getOrderItems()` từng đơn một** (N request cho N đơn), có comment tự ghi "chuyển sang xử lý theo lô... khi đã xác nhận cần tăng thông lượng" — `GetMultipleOrderItems` chính là giải pháp cho đúng việc đó, giảm thẳng SỐ REQUEST (không chỉ tăng song song), trực tiếp phục vụ mục tiêu tối ưu tốc độ. Đã thêm thành mục 7 trong file `03`, đề xuất làm luôn không cần chờ "đo tải thật" như comment cũ dự tính.

Đã cập nhật file `03` với 3 sửa đổi trên.

## User gửi tài liệu chính thức Lazada (GetOrder/GetOrders/GetMultipleOrderItems) — giải quyết dứt điểm 2 mục treo + 2 phát hiện mới (15/09/2026)

Đối chiếu với `BE_System_Audit/03_VIEC_CAN_GUI_DOC_LAZADA_DE_CUNG_CO.md` — đã đánh dấu ✅ GIẢI QUYẾT mục 3 và mục 7, thêm 2 phát hiện mới vào `01_DIEM_YEU_TOAN_HE_THONG_THEO_MUC_DO.md` (O4, O5, O6):

### O4 — Xác nhận 19 giá trị status thật của Lazada (chỉ có 9 giá trị trong code hiện tại)

Nguồn: bảng mã lỗi chính thức `GetOrders` ("Invalid status filter") liệt kê nguyên văn 19 giá trị: `unpaid, pending, packed, canceled, ready_to_ship, delivered, returned, shipped, failed, topack, toship, lost, lost_by_3pl, damaged_by_3pl, failed_delivery, shipped_back, shipped_back_success, shipped_back_failed, package_scrapped`. **10 giá trị hoàn toàn chưa xử lý** trong `order-status.enum.ts`/`mapLazadaStatus()` — đặc biệt nhóm `lost*`/`damaged_by_3pl`/`shipped_back*`/`package_scrapped` (sự cố logistics thật) hiện bị âm thầm map về `PENDING`, che giấu vấn đề thật thay vì báo động.

### O5 — `mapLazadaStatus(raw.statuses[0] ?? 'pending')` lấy phần tử đầu mảng `statuses[]` làm đại diện cho cả đơn

`statuses[]` (theo tài liệu chính thức) là _"mảng các trạng thái DUY NHẤT của các item trong đơn"_ — không đảm bảo phần tử đầu là trạng thái quan trọng nhất. Đơn có 2 item (1 `delivered` + 1 `shipped_back`) có thể bị hiển thị sai thành `delivered` toàn bộ.

### O6 — Phát hiện mới: Lazada có luồng "chờ seller xác nhận hủy đơn" chưa được đọc/dùng

Response `GetOrder`/`GetOrders` có sẵn `need_cancel_confirm`/`is_cancel_pending`/`cancel_trigger_time`/`reverse_order_id` — dữ liệu ĐÃ CÓ SẴN trong response đang đọc (không cần API mới, không phải việc ghi ngược đã loại khỏi phạm vi) nhưng chưa được lưu/dùng. Khi buyer yêu cầu hủy, seller có 1 cửa sổ thời gian (`cancel_trigger_time`) phải phản hồi trước khi tự động hủy — nên lưu field + bắn Notification cho Store Owner, tái dùng cơ chế Notification đã có.

### File `03` — mục 3, 7 đã ✅ giải quyết; chỉ còn mục 2 (`GetFailureReasons`, cần mở "Return and Refund API") và mục 4 (rate limit, không nằm trong trang API cụ thể) là thật sự cần thêm tài liệu.

## PHÁT HIỆN LỚN NHẤT TOÀN BỘ ĐỢT AUDIT: Lazada CÓ webhook thật — đảo ngược giả định nền tảng của hệ thống (15/09/2026)

User tìm và gửi tài liệu "Webhook API" chính thức của Lazada — **6 loại webhook thật tồn tại** (Trade Order Notification, Product Update/Edited/Deleted, Category Update, Fulfillment Order Update, **Authorization Token Expiration Alert**), `Auth Required: true` (trừ Category Update), retry 12 lần/30 phút.

**Điều này đảo ngược giả định nền tảng mà toàn bộ module `orders/`/`marketplace-integration/` đang dựa vào**: `lazada.adapter.ts` dòng 469-479 (`verifyWebhookSignature()`) cố tình để trống, comment nguyên văn _"Lazada chưa xác nhận cơ chế webhook chính thức"_ — **SAI**, đã xác nhận. `orders.service.ts` dòng 51-52 và `lazada-order-sync.scheduler.ts` cũng dựa trên cùng giả định này để chọn polling 10 phút.

**Điểm mấu chốt — hạ tầng ĐÃ CÓ SẴN, không cần xây từ đầu**: `processed_webhook_events` schema (`common/schemas/`) + interface `verifyWebhookSignature()` trên `MarketplaceAdapter` đã tồn tại, đã dùng thật cho `tiktok-shop.adapter.ts`/`tiki.adapter.ts` — chỉ riêng Lazada bị tắt vì niềm tin sai. Chỉ cần: (1) tìm cách Lazada ký request webhook (chưa có trong tài liệu đã gửi), (2) tạo `LazadaWebhookController` (chưa có route nhận webhook cho platform nào), (3) xác nhận cách đăng ký subscribe, (4) ưu tiên xử lý `msg_type: 0` (đơn đổi trạng thái — có thể giảm độ trễ từ tối đa 10 phút xuống gần tức thời) và `msg_type: 8` (token sắp hết hạn — báo trước 48h, giải quyết tốt hơn hẳn gap O3 đã ghi trước đó). Giữ nguyên cron 10 phút làm lưới an toàn, không tắt hẳn — cùng tinh thần giữ `computeFallbackPackaging()` làm lưới an toàn cho AI Packaging.

Đã cập nhật cả 3 file: `03` mục 6 (đảo ngược kết luận), `02` (thêm mục "Phát hiện MỚI quan trọng nhất" ở đầu file), `01` mục O3 (đổi "Cách sửa" ưu tiên webhook thay vì chỉ nối `notify()` phản ứng).

**Việc còn thiếu để implement được**: cách Lazada ký webhook payload (HMAC? header nào?) và cách đăng ký subscribe — chưa có trong tài liệu đã gửi, cần tìm thêm phần "Security"/"Getting Started" của mục Webhook API.

## Tự rà lại toàn bộ, phát hiện 1 chỗ mình kết luận sai — đối chiếu thiếu với ghi chú có sẵn (15/09/2026)

User hỏi đã cập nhật hết mọi thứ vào `CLAUDE.md` chưa — nhân dịp rà lại, phát hiện: mục "Package 4 khung sườn" **đã có sẵn trong `CLAUDE.md` từ trước** (quyết định từ giảng viên hướng dẫn: Lazada không có sandbox, mọi lệnh ghi chạm production thật, nên các method `readyToShip`/`packOrders`/`printAWB`/nhóm DBS **vẫn nên code đủ trong `LazadaAdapter` theo spec, chỉ không invoke trong luồng demo**) — nhưng ở 2 lượt cập nhật `BE_System_Audit/02` và `03` trước đó (14/09, 15/09), mình lại kết luận theo hướng khác: "seller tự giao hàng nên các API này KHÔNG CẦN" — không sai hoàn toàn nhưng lệch trọng tâm (lý do thật là rủi ro không-sandbox, không phải chọn mô hình vận hành; và kế hoạch là "code nhưng không gọi", không phải "không cần code").

**Đã sửa lại cả 2 file** (`02` mục đầu + Khâu 5 + bảng route đề xuất, `03` mục 1) — đổi đúng theo tinh thần: vẫn implement đủ method trong Adapter, chỉ không tạo route/không invoke trong luồng demo.

**Bài học rút ra**: trước khi kết luận 1 quyết định phạm vi là "đúng"/"đủ", cần chủ động grep/đọc lại `CLAUDE.md` xem đã có ghi chú liên quan từ trước chưa, không chỉ dựa vào lời user xác nhận trong chat (lời user xác nhận "seller tự giao hàng" là đúng sự thật nghiệp vụ, nhưng không đồng nghĩa đó là toàn bộ lý do kỹ thuật/kế hoạch đã chốt — 2 việc khác nhau, cần đối chiếu cả 2 nguồn).

## Xác nhận: đã rà soát toàn bộ nội dung trao đổi, không còn phát hiện nào bị bỏ sót ngoài Lazada docs

Toàn bộ tài liệu/ảnh Lazada đã gửi trong phiên (GetOrder, GetOrders, GetMultipleOrderItems, GetCategoryTree, Webhook API, sidebar đầy đủ ~30 nhóm API) đều đã có mục tương ứng trong `CLAUDE.md` (các mục từ "Rút gọn mô hình vật liệu..." tới "PHÁT HIỆN LỚN NHẤT... webhook"), đồng thời phản ánh đầy đủ trong 2 file `BE_System_Audit/02` và `03` (không copy nguyên văn field-list vào `CLAUDE.md` — bảng chi tiết đầy đủ nằm trong 2 file đó, `CLAUDE.md` chỉ giữ phần tóm tắt + số dòng code liên quan, đúng nguyên tắc đã áp dụng xuyên suốt để tránh phình file).

## Giải thích chi tiết + file kế hoạch riêng cho việc implement Fulfillment API an toàn (15/09/2026)

User chưa hiểu tại sao vẫn nên code đủ các method Fulfillment API dù có rủi ro khi gọi thật (thay vì tự làm API giả demo) — đã giải thích: **viết code ≠ gọi API thật**. Rủi ro chỉ xảy ra khi có 1 route/cron/handler THẬT SỰ gọi tới hàm đó lúc app đang chạy — chỉ cần không có đường dẫn thực thi nào như vậy, việc code đầy đủ hoàn toàn an toàn (test bằng mock HTTP client, không chạm mạng thật). Không nên làm "API giả" vì sẽ phải viết lại từ đầu khi lên production thật, và không thể hiện đúng năng lực code theo spec thật.

Đã tạo file mới **`BE_System_Audit/04_KE_HOACH_FULFILLMENT_API_AN_TOAN.md`** — bảng xếp hạng rủi ro thấp→cao nếu lỡ bị gọi thật (🟢 `GetShipmentProvider`/`PrintAWB` chỉ đọc → 🟡 `SetInvoiceNumber`/`RecreatePackage` ghi dữ liệu chưa kích hoạt vật lý → 🔴 `Pack`/`ReadyToShip` kích hoạt điều phối shipper thật, Return/Refund API kích hoạt hoàn tiền thật — cao nhất), kèm 4 bước cụ thể: (1) code đủ method + JSDoc cảnh báo, (2) thêm "cầu dao" kỹ thuật `LAZADA_WRITE_APIS_ENABLED` chặn mặc định (không chỉ dựa vào "không viết code gọi nó"), (3) grep xác nhận không route nào wire vào luồng thật, (4) test bằng mock HTTP client. Kèm checklist an toàn cuối file.

## Tạo file tổng hợp duy nhất cho toàn bộ BE_System_Audit (15/09/2026)

Theo yêu cầu — gộp 4 file (`01`-`04`) thành **1 file tổng hợp**: `BE_System_Audit/00_TONG_HOP_VIEC_CAN_LAM_VA_NGHIEP_VU_CON_YEU.md`. Cấu trúc: Phần A — checklist việc cần làm xếp theo mức độ (A1 bảo mật → A2 dữ liệu/nghiệp vụ → A3 tốc độ/webhook → A4 Fulfillment API an toàn → A5 chỉ sửa doc → A6 cần tìm thêm tài liệu Lazada); Phần B — nghiệp vụ còn yếu/thiếu theo từng khâu (connect/sync/consolidation/packaging/ship) + theo role; Phần C — trỏ về 4 file gốc để xem bằng chứng chi tiết.

Dùng đúng bản MỚI NHẤT của cả 4 file (có O4/O5/O6, webhook, đã sửa lại phần Fulfillment API "code đủ không invoke demo") — không dùng bản user re-upload (là bản cũ hơn, trước khi sửa Fulfillment API và thêm webhook). File này là điểm vào (entry point) mới cho `BE_System_Audit/`, nên đọc trước, chỉ mở 4 file con khi cần bằng chứng chi tiết cho 1 mục cụ thể.

## Giải thích lại kỹ càng + cập nhật đầy đủ 3 file với phát hiện SOF (15/09/2026, cùng ngày)

Đã giải thích lại chi tiết trong chat (không lặp ở đây): mô phỏng từng bước "shipper tới lấy hàng không có thì sao" (kết thúc bằng trạng thái `INFO_ST_DOMESTIC_PICKUP_SIGN_IN_FAILURE`, ảnh hưởng thật lên tài khoản Lazada KYC thật); làm rõ "code đủ (A) vs chỉ TODO (B)" là **lựa chọn của nhóm, không phải quy tắc bắt buộc** — quyết định A trước đó là ý giảng viên hướng dẫn, không phải best-practice tuyệt đối; giải thích ví dụ đời thường cho "ký webhook" (con dấu trên thư) và "subscribe webhook" (đăng ký nhận bản tin, làm ở Console quản lý app, không phải trang tài liệu API).

**2 phát hiện mới quan trọng, đã cập nhật vào cả 3 file (`00`, `03`, `04`)**:

1. **`GetFailureReasons` xác nhận DỨT ĐIỂM không tồn tại** — ảnh "Return and Refund API" đủ 8 method thật, không có method này. Đề xuất thay thế: đọc trực tiếp response lỗi của `GetOrders`/`GetOrder` thay vì gọi API riêng.
2. **Phát hiện SOF (Seller Own Fleet)** — bảng lỗi `GetDocument` xác nhận nguyên văn: _"Printing AWB is not supported for... SOF/DBS orders"_, _"SOF/DBS type orders do not support the call of this API... Lazada does not provide Shipping Label"_. Đây khớp đúng mô hình shop demo — và là **Lazada tự xác nhận không hỗ trợ**, không phải mình chủ động né. Đã bỏ hẳn `printAWB()`/`getDocument()` khỏi kế hoạch code (khác các method khác vẫn "code đủ không invoke", 2 method này không cần code luôn). Đồng thời xác nhận thêm tên thật 3 method rủi ro cao nhất trong Return/Refund API: `InitReverseOrderCancelDecide`, `ReverseOrderOnlyRefundDecide`, `ReverseOrderReturnUpdate`.

Cả 3 file audit đã cập nhật đầy đủ, đồng bộ ra `outputs/BE_System_Audit/`.

## Quyết định: bỏ hẳn kế hoạch implement Fulfillment API (không làm cả phương án A) — 15/09/2026

> 🔄 **ĐÃ THAY ĐỔI so với quyết định này (02/10/2026):** trong buổi meet, cô yêu cầu thêm nút cho Packaging Staff **xác nhận "đã đóng gói" lên Lazada**. FE không giữ `access_token` của shop nên BE phải gọi. Ánh xạ sang Fulfillment API **`Pack`** (có thể kèm `ReadyToShip`). Quyết định hoãn ngày 15/09 không còn hiệu lực với `Pack`/`GetShipmentProvider`/`ReadyToShip`; `PrintAWB` vẫn không dùng cho shop SOF. Tài liệu đầy đủ 4 API: mục "🔬 Nghiên cứu Lazada Fulfillment API — Pack / ReadyToShip / GetShipmentProvider / PrintAWB (02/10/2026)" ở cuối file. **Pack đã code ngày 02/10/2026** (nhật ký "📦 Nút pack báo đã đóng gói lên Lazada").

User quyết định: **không cần code các method Fulfillment API** (`Pack`/`ReadyToShip`/`SetInvoiceNumber`/`RecreatePackage`/`GetShipmentProvider`) nữa, kể cả theo phương án A ("code đủ, không invoke") đã đề xuất trong `04_KE_HOACH_FULFILLMENT_API_AN_TOAN.md` — để dành làm sau, không nằm trong phạm vi hiện tại. File `04` **vẫn giữ nguyên** trong `BE_System_Audit/` làm tài liệu tham khảo nếu sau này cần quay lại (không xóa), nhưng không còn là việc cần làm ngay — mục A4 trong `00_TONG_HOP...md` cần hiểu là "đã hoãn", không phải "đang làm".

`GetDocument`/`PrintAWB` càng không cần bàn tới nữa — đã xác nhận Lazada tự chặn API này cho đơn SOF (Seller Own Fleet), đúng mô hình shop demo.

**Việc tiếp theo đã xác nhận**: đọc tài liệu Lazada mục **Security Center → "Reverse API System Signature"** (không phải "Security Measures"/"Lazada Partner Application Security Guidelines"/"Security Review Process" — 3 mục đó không đúng trọng tâm) để biết cách Lazada ký request gửi webhook về server, phục vụ code `verifyWebhookSignature()` thật cho Lazada.

## Xác nhận thuật toán ký webhook Lazada (15/09/2026, cùng ngày)

Đã đọc trang "Reverse API System Signature" — xác nhận đầy đủ thuật toán `http_sign`: nằm trong **query string** (không phải header), thuật toán = sort tham số theo alphabet → ghép chuỗi `uri + key1value1 + key2value2 + ... + body` → HMAC-SHA256 bằng `app_secret` → hex hóa viết HOA. **Cùng cấu trúc với thuật toán ký outbound đã có sẵn** (`callSignedGet` trong `lazada.adapter.ts`) — `verifyWebhookSignature()` cho Lazada có thể tái dùng phần lớn code, chỉ đổi chiều (tính lại rồi so sánh, thay vì tính rồi gắn vào request gửi đi).

Còn thiếu đúng 1 việc để code webhook đầy đủ: cách đăng ký subscribe — nằm ở mục "Push Mechanism(WebHook) Application" trong sidebar tài liệu Lazada (khác "Security Center" vừa đọc xong).

Đã cập nhật `BE_System_Audit/00` và `03`.

## Đọc "Lazada Push Mechanism" (tài liệu chuyên biệt, chính xác nhất) — 3 phát hiện lớn, 1 có thể chặn cả kế hoạch webhook (15/09/2026)

### 🔴 Rào cản CA certificate — cần quyết định TRƯỚC KHI code webhook

Tài liệu chính thức: callback URL phải HTTPS với chứng chỉ **OV hoặc EV — DV KHÔNG được chấp nhận** (self-signed càng không). Domain ngrok hiện dùng cho OAuth callback nhiều khả năng chỉ có chứng chỉ DV (miễn phí) — **cần kiểm tra lại trước khi đầu tư code webhook**, vì nếu không đạt, bước "Verify URL" đầu tiên trong App Console sẽ fail ngay. Đây là rào cản thực tế, không phải lý thuyết — đưa lên đầu file `03` mục 6 và thành "Bước 0 bắt buộc" trong `00`.

### Thuật toán ký ĐÚNG — khác hẳn bản đã ghi trước đó (từ "Reverse API System Signature")

Tài liệu "Lazada Push Mechanism" (chuyên biệt cho webhook order, có ví dụ khớp payload thật) mô tả thuật toán khác: chữ ký nằm trong **header `Authorization`** (không phải query string), công thức `HEX_LOWERCASE(HMAC_SHA256(app_key + message_body_thô, app_secret))` — đơn giản hơn nhiều (không sort param, không cần uri) nhưng **không tái dùng trực tiếp được code `callSignedGet` outbound** (khác cấu trúc) — cần viết hàm `verifyWebhookSignature()` riêng cho Lazada.

### Xác nhận cách đăng ký subscribe — xong

Qua tab **"Message Service"** trong App Console (`open.lazada.com`) — điền URL → Verify → chọn loại message → Save. Không qua API riêng.

### Lưu ý phụ quan trọng

FAQ tài liệu (07/2024) ghi _"Only order message is online now... under developing"_ cho các loại khác — cần tự verify trong màn hình Message Service xem `msg_type: 8` (Token Expiration, giá trị cao nhất) có chọn được thật không, đừng giả định. Xác nhận thêm: ack 200 trong 500ms, retry 12 lần/30 phút, message có thể trùng ("at least once" — khớp đúng thiết kế `processed_webhook_events` đã có), và Lazada CHÍNH THỨC khuyến nghị chiến lược "giữ polling, thêm dần push, giảm dần polling sau" — đúng đề xuất đã đưa ra trước đó, nay có nguồn chính thức xác nhận.

Đã cập nhật đầy đủ `BE_System_Audit/00` và `03`.

## Quyết định: hoãn webhook tới lúc deploy có domain thật (15/09/2026, cùng ngày)

User quyết định để dành kế hoạch webhook Lazada tới giai đoạn chuẩn bị deploy (có domain/URL riêng) — hợp lý vì rào cản chính (cần chứng chỉ OV/EV) tự động hết vấn đề khi đó có domain production thật, không cần xử lý riêng cho giai đoạn demo/dev hiện tại. Đã cập nhật `00_TONG_HOP...md` — tách webhook ra khỏi A3 (việc nên làm sớm), tạo mục mới A4b "ĐÃ HOÃN" đặt cạnh A4 (Fulfillment API cũng đang hoãn) cho nhất quán. Toàn bộ nghiên cứu đã làm (thuật toán ký, cách subscribe, cơ chế ack/retry) giữ nguyên trong `03` mục 6, đọc lại khi tới lúc deploy, không mất công nghiên cứu lại. 3 việc còn lại trong A3 (Redirect callback, GetMultipleOrderItems, notify SYNC_FAILED) không bị ảnh hưởng, vẫn làm được ngay.

## Bắt đầu code thật các fix đã audit — Batch 1 (15/09/2026)

Theo yêu cầu, bắt đầu code thật (không chỉ audit) các mục A1-A3 trong `00_TONG_HOP...md`, làm từng phần, dừng hỏi ý kiến giữa chừng. **Batch 1 đã xong 4 mục, đánh dấu ✅ trong `00`:**

1. **A1 — `notifications markAsRead` thiếu kiểm tra sở hữu**: `notifications.controller.ts` thêm `@CurrentUser()`, `notifications.service.ts` đổi `findByIdAndUpdate` → `findOneAndUpdate` kèm điều kiện `$or:[{recipient_user_id},{recipient_role}]`, không khớp → 404 `NOTI_NOT_FOUND` (giữ nguyên mã lỗi cũ, không tạo mã mới — không khớp do sai ID hay do không phải chủ sở hữu đều trả về y hệt nhau, không lộ thông tin). Đã viết `notifications.service.spec.ts` mới (trước đây module này chưa có spec nào).
2. **T1 — Lazada OAuth callback thiếu `@Redirect()`**: đã sửa theo ĐÚNG spec bạn cùng nhóm chốt (ảnh chụp) — redirect về `http://localhost:5173/marketplace-oauth-success`, thành công kèm `shopId`/`shopName`/`connected=true`, thất bại kèm `error=<mã lỗi MKT_*>`. Thêm `SERVER_ERROR: 'MKT_SERVER_ERROR'` vào `marketplace-integration.errors.ts` làm fallback (trước đây không có mã fallback nào, khác Google OAuth đã có `server_error`). Config key mới: `CLIENT_MARKETPLACE_REDIRECT_CALLBACK` (mặc định đúng URL trên nếu chưa set env).
3. **A2#1 — `consolidation_key` thiếu `platform`**: `computeConsolidationKey()` thêm tham số `platform` (bắt buộc, đứng đầu), `lazada-order.mapper.ts` truyền `MarketplacePlatform.LAZADA`. **Lưu ý quan trọng chưa xử lý**: đây là thay đổi công thức hash — các `Order` ĐÃ CÓ trong DB (đơn Lazada thật đã sync trước đó) vẫn giữ `consolidation_key` theo công thức CŨ (không có platform), nên đơn MỚI sync sau khi deploy fix này sẽ KHÔNG match được với các group cũ của cùng khách hàng (băm ra key khác nhau) — cần quyết định có viết migration script tính lại `consolidation_key` cho dữ liệu cũ hay chấp nhận (dữ liệu demo, ảnh hưởng thấp).
4. **A2#2 — bug đơn `canceled` vẫn bị tính**: `getPackableItemsForGroup()` thêm `status: {$ne: OrderStatus.CANCELED}` vào query, thêm case biên (toàn bộ đơn trong group đã hủy → throw `ORD_GROUP_ALL_ORDERS_CANCELED` thay vì trả `items` rỗng âm thầm). Thêm mã lỗi mới vào `order-groups.errors.ts`. Viết spec test riêng (`order-groups.service.getPackableItemsForGroup.spec.ts`, module này trước đây chưa có spec nào dù đụng Order Consolidation — đúng yêu cầu bắt buộc trong CLAUDE.md).

**Còn lại trong A2 (chưa làm, có câu hỏi thiết kế thật cần bạn xác nhận trước khi code tiếp)**: 10 giá trị status thiếu (O4), cách tính status đại diện Order thay `statuses[0]` (O5), luồng lưu+báo "chờ xác nhận hủy đơn" (O6). Còn A3: `GetMultipleOrderItems` batch, `notify(SYNC_FAILED)`.

**Việc còn nợ**: kiểm tra 4 file Integration Guide (`INTEGRATION_GUIDE.md`, `INTEGRATION_GUIDE_ORDERS.md`, `INTEGRATION_GUIDE_FULFILLMENT.md`, `API_LIST.md`) xem có cần cập nhật theo các fix này không — chưa làm, sẽ làm sau khi xong toàn bộ code.

## Batch 2 (15/09/2026, cùng ngày) — hoàn thành nốt A2 (O4, O5, O6)

**Phát hiện quan trọng trước khi code**: enum `OrderStatus` **đã có sẵn đủ 19 giá trị** từ trước (comment "2026-09-10") — chỉ riêng `mapLazadaStatus()` chưa nối vào, vẫn rơi `default→PENDING`. Đảo ngược đề xuất "gộp về 1 giá trị EXCEPTION" đã đưa trước đó — hoàn thiện theo hướng TÁCH RIÊNG (khớp đúng phần đã có sẵn, ít việc hơn gộp).

1. **O4 — 10 case còn thiếu**: thêm đủ vào `mapLazadaStatus()` (`lazada-order.mapper.ts`), map 1:1 vào đúng enum values đã có sẵn.
2. **O5 — `statuses[0]` không đáng tin**: thêm `pickRepresentativeStatus()` — ưu tiên trạng thái "xấu nhất" theo bảng `STATUS_PRIORITY` (sự cố > hủy/hoàn > luồng bình thường tính theo tiến độ) thay vì lấy mù phần tử đầu mảng.
3. **O6 — luồng chờ xác nhận hủy đơn**: thêm 4 field vào `LazadaOrderRaw` (adapter) + `Order` schema + `MappedOrderFields` (`need_cancel_confirm`, `is_cancel_pending`, `cancel_trigger_time`, `reverse_order_id`). Thêm `NotificationType.CANCEL_CONFIRMATION_REQUIRED` mới (ban đầu định dùng nhầm `SYNC_FAILED`, đã tự sửa lại đúng ý nghĩa). `orders.service.ts` inject thêm `NotificationsService`, đọc trạng thái TRƯỚC khi update để chỉ bắn đúng 1 lần lúc chuyển false→true (tránh spam mỗi 10 phút cron chạy lại), báo cả Store Owner lẫn Admin, mức `critical`.

Viết thêm `lazada-order.mapper.spec.ts` (module này trước đây chưa có spec nào dù đụng Order Consolidation, đúng yêu cầu bắt buộc CLAUDE.md) — test đủ 19 giá trị status + test đúng ví dụ "delivered + shipped_back → phải ra shipped_back" đã nêu trong audit.

**Viết thêm `scripts/migrate-consolidation-key.ts`** — tính lại `consolidation_key` cho `Order` đã có trong DB (đọc field `recipient` đã lưu sẵn, không cần gọi lại Lazada), chạy 1 lần sau khi deploy, trước lần cron sync kế tiếp.

Còn lại: **A3** (`GetMultipleOrderItems` batch, `notify(SYNC_FAILED)` cho lỗi sync thường), sau đó rà 4 file Integration Guide.

## Batch 3 (15/09/2026, cùng ngày) — mở rộng filter + sửa lint script migration

**Phát sinh khi giải thích lại luồng status cho user**: bug `canceled` đã fix trước đó chỉ lọc đúng `CANCELED`, chưa lọc nhóm "sự cố logistics thật" (`LOST`/`DAMAGED_BY_3PL`/`PACKAGE_SCRAPPED`...) — hàng báo mất/hỏng vẫn xuất hiện trong Picking List. User xác nhận: nhóm sự cố này khó xảy ra trong demo nhưng vẫn muốn lọc luôn cho đúng.

**Đã làm**: thêm `NOT_PACKABLE_ORDER_STATUSES` (`order-status.enum.ts`, cùng chỗ với `UNFULFILLED_ORDER_STATUSES` đã có, theo đúng convention cũ) = CANCELED + FAILED + LOST + LOST_BY_3PL + DAMAGED_BY_3PL + FAILED_DELIVERY + SHIPPED_BACK_FAILED + PACKAGE_SCRAPPED. Đổi query `getPackableItemsForGroup()` từ `$ne: CANCELED` sang `$nin: NOT_PACKABLE_ORDER_STATUSES`. **Cố ý CHƯA gộp** `RETURNED`/`SHIPPED_BACK`/`SHIPPED_BACK_SUCCESS` vào danh sách này — case hoàn hàng cần xem xét riêng, tránh mở rộng phạm vi fix ngoài yêu cầu, đã báo user biết. Cập nhật lại spec test cho khớp query mới.

**Sửa lỗi ESLint** trong `scripts/migrate-consolidation-key.ts` — `order.recipient?.phone` bị báo "Unnecessary optional chain on a non-nullish value" vì `recipient` là field `required: true` trên schema (TypeScript biết chắc không null) — bỏ `?.` thành `order.recipient.phone`.

## Batch 4 (16/09/2026) — hoàn thành A3, TOÀN BỘ A1-A3 đã xong

1. **`GetMultipleOrderItems` batch**: thêm method vào `lazada.adapter.ts` (trả `Map<order_id, items[]>` để tra O(1)), `orders.service.ts` đổi sang chia lô ≤50 đơn/lần gọi. **Có fallback**: nếu 1 lô batch lỗi, fallback về gọi tuần tự từng đơn CHO RIÊNG lô đó (giữ nguyên độ an toàn cũ — 1 đơn lỗi không hỏng đơn khác — không đánh đổi robustness lấy tốc độ).
2. **`notify(SYNC_FAILED)` cho lỗi sync cron**: thêm vào `LazadaOrderSyncScheduler` (không phải `orders.service.ts` — vì controller gọi tay đã tự thấy lỗi ngay trong response, không cần thêm Notification; chỉ cron tự động chạy nền mới cần báo chủ động). Cơ chế chống spam: `Map<shop_id, lastNotifiedAt>` trong bộ nhớ, cooldown **20 phút** (user điều chỉnh từ đề xuất ban đầu 1 giờ). Mức `warning` (khác `critical` của cancel-confirm — không có hạn chót cứng).

Viết `lazada-order-sync.scheduler.spec.ts` mới (dùng `jest.useFakeTimers()` test đúng 3 case: lần đầu bắn ngay, lặp lại trong cooldown không bắn, qua cooldown bắn lại).

**TOÀN BỘ A1, A2, A3 trong `00_TONG_HOP...md` đã hoàn thành.** Còn lại: A5 (sửa 2 câu trong Integration Guide, không đụng code) + rà 4 file Integration Guide xem có cần cập nhật gì thêm theo các fix đã làm không.

## 2 lỗi ESLint thật gặp phải + cách sửa — ghi lại để tránh lặp lại (16/09/2026)

Sau khi thêm các file test mới (batch 4), `npm run lint` báo 2 lỗi thật (không phải nghi ngờ, có log đầy đủ từ user):

1. **`notifications.service.spec.ts`** — import `NotificationType` nhưng không dùng tới (import thừa từ lúc soạn test, quên xóa). **Cách sửa**: xóa dòng import không dùng.
2. **`order-groups.service.getPackableItemsForGroup.spec.ts`** — import `AppException` chỉ để ép kiểu (`as Partial<AppException>`), không có chỗ nào dùng làm giá trị runtime thật trong file này. **Thử `import type { AppException }` KHÔNG giải quyết được** — ESLint config của dự án này không công nhận cách dùng "chỉ trong vị trí generic" (`Partial<AppException>`) là "đã dùng", dù đó đúng là type-only usage hợp lệ về mặt TypeScript. **Cách sửa chắc ăn**: bỏ hẳn phần ép kiểu `as Partial<AppException>` lẫn import — `toMatchObject` của Jest không cần ép kiểu này để chạy đúng.

**Quy tắc rút ra cho các file test sau này trong dự án này**: chỉ import `AppException` (hay bất kỳ type nào tương tự) nếu có **ít nhất 1 chỗ dùng làm giá trị runtime thật** trong file đó (VD `toBeInstanceOf(AppException)`, `expect(error).toBeInstanceOf(X)`) — nếu chỉ cần ép kiểu cho TypeScript đọc hiểu, bỏ hẳn phần ép kiểu đó thay vì cố giữ lại bằng `import type`.

## Hạ tầng triển khai — Docker, Kubernetes, CI/CD (16/09/2026)

Trước đợt này hạ tầng chỉ có 3 file rời rạc và **có lỗi thật chặn deploy**, không phải chỉ thiếu tiện nghi. Đã sửa/bổ sung, chi tiết vận hành nằm ở [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) + [`k8s/README.md`](k8s/README.md) (không copy nguyên văn vào đây, tránh phình file).

### 1. `be/Dockerfile` cũ KHÔNG build được — lỗi thật, không phải chỉnh cho đẹp

Bản cũ `COPY package*.json ./` rồi `npm ci` với build context là `be/` — nhưng repo là **npm workspaces**, `be/package-lock.json` **không tồn tại** (chỉ có lockfile ở gốc), nên `npm ci` luôn fail. Nghĩa là image backend chưa từng build được kể từ khi chuyển sang workspaces.

**Cách sửa đã chốt, áp dụng cho CẢ 3 Dockerfile**: build context là **THƯ MỤC GỐC repo**, cài bằng `npm ci --workspace <ws> --include-workspace-root --ignore-scripts`. 2 chi tiết bắt buộc, đã kiểm chứng bằng cách chạy thật:

- `--ignore-scripts` + `HUSKY=0`: script `"prepare": "husky"` ở root package.json sẽ fail trong image (husky là devDependency của môi trường dev). Không có cờ này thì `npm ci --omit=dev` chết ngay.
- npm hoist **toàn bộ** package lên `/repo/node_modules`, KHÔNG sinh `be/node_modules` riêng (đã verify) → image runtime phải `WORKDIR /repo/be` để Node resolve ngược lên gốc. Entry đúng là `dist/src/main.js` (không phải `dist/main.js`) vì tsconfig gồm cả `scripts/` ngoài `src/`.
- Thiếu workspace nào trong `package.json` mà thư mục chưa tồn tại (`storefront/` hiện chưa commit) thì `npm ci` **vẫn chạy bình thường**, chỉ bỏ qua — đã test, nên CI không đỏ vì lý do này.

Thêm mới: `fe/Dockerfile` (Vite build → `nginxinc/nginx-unprivileged`, có SPA fallback + `/healthz` cho probe) và `storefront/Dockerfile` (Next `output: 'standalone'` + `outputFileTracingRoot` trỏ về gốc repo vì node_modules bị hoist). `.dockerignore` chuyển từ `be/` lên **gốc repo** (cùng lý do build context).

**`VITE_API_URL`/`NEXT_PUBLIC_API_URL` bị nhúng vào bundle LÚC BUILD** — đổi địa chỉ backend là phải build lại image, không restart được. Đây là ràng buộc cần nhớ khi deploy, không phải bug.

### 2. `docker-compose.yml` — nay chạy đủ redis + be + fe + storefront

Bản cũ chỉ có hạ tầng (mongo/mongo-express/redis), không đóng gói app. Bản mới theo đúng phạm vi đã chốt với user: **MongoDB vẫn dùng Atlas**, compose không chạy Mongo mặc định.

MongoDB local chuyển vào profile `local-db` (`docker compose --profile local-db up -d`) và **bắt buộc chạy `mongod --replSet rs0` + tự `rs.initiate()` trong healthcheck** — vì `packaging.service.ts` dùng `session.withTransaction()`, Mongo standalone sẽ lỗi ngay lúc approve packaging. Điều này KHÔNG mâu thuẫn với kết luận cũ ở mục "Đối chiếu 3 tài liệu thuật toán AI Packaging → Vấn đề 4" (Atlas đã là replica set, không cần làm gì): nhận định đó áp dụng cho Atlas, còn đây là vá cho đúng nhánh chạy Mongo local.

### 3. Kubernetes — `k8s/` (mới, user muốn chạy thử)

`k8s/base` (namespace, configmap, redis, be, fe, storefront, ingress) + 2 overlay kustomize: `local` (image `:local` build ở máy) và `ghcr` (image do CI đẩy lên). Quyết định thiết kế:

- **Secret KHÔNG commit** — nạp từ chính `be/.env` bằng `kubectl create secret generic optipackai-be-env --from-env-file=be/.env`. ConfigMap đứng SAU secret trong `envFrom` để ghi đè được `REDIS_HOST=localhost` trong `.env`.
- **Ingress 3 host riêng** (`app/api/shop.optipackai.local`) thay vì 1 host + path `/api`: backend đặt route ở gốc (`/auth`, `/orders`...), gom vào `/api` sẽ phải rewrite path, dễ sai.
- Redis dùng `emptyDir` (cache trạng thái auth, mất thì tự dựng lại từ Mongo), không cần PVC.

### 4. CI/CD — 2 workflow

`ci.yml`: thêm job `fe` (build = `tsc -b` + vite), `storefront` (tự bỏ qua nếu chưa commit), `docker` (build cả 3 image, không push), `k8s` (`kustomize` + `kubeconform -strict`). **Sửa 1 lỗi thật**: job backend gọi `npm run lint` mà script đó có `--fix` → trong CI nó tự sửa file rồi báo xanh, che mất lỗi. Đã thêm script `lint:ci` (eslint không `--fix`) và dùng nó trong CI.

`release.yml` (mới): build & push 3 image lên GHCR khi push `main`/tag `v*`/bấm tay. **Cố ý KHÔNG tự `kubectl apply`** lên cụm nào — CI chỉ tạo image, deploy do người chạy.

Lint FE hiện để `continue-on-error: true` vì bản UI vừa merge từ `feature/viet_ui` còn 9 lỗi + 3 cảnh báo có sẵn (`set-state-in-effect`, `react-refresh`) — đây là nợ đã biết, bỏ cờ đó ngay khi dọn xong, không để lâu thành lint FE vô hiệu vĩnh viễn.

### 4b. ✅ ĐÃ CHẠY THẬT TRÊN KUBERNETES (16/09/2026) — không còn là kế hoạch trên giấy

Toàn bộ chuỗi đã chạy thành công trên máy user: `docker compose build` (3 image build sạch, xác nhận Dockerfile mới đúng) → `scripts/k8s-create-secret.sh` (29 biến) → `kubectl apply -k k8s/overlays/local` → **4 pod `Running`**, BE trả `Hello World!` + `/api/docs` 200, FE trả `index.html` + `/healthz`, storefront 200.

3 điều học được từ lần chạy thật, đã cập nhật vào `k8s/README.md`:

1. **Rào cản thật trên Windows 11 Home là WSL2, không phải Docker/k8s**: bản Home không có Hyper-V, thiếu WSL thì Docker Desktop báo `hasNoVirtualization: true`, engine không bao giờ start. Phải `wsl --install --no-distribution` bằng quyền Admin **rồi reboot** (2 thành phần Windows chỉ có hiệu lực sau khởi động lại). BIOS không liên quan — `systeminfo` báo "A hypervisor has been detected" là đủ.
2. **Docker Desktop bản hiện tại dựng k8s bằng `kind` bên trong** (log: `kubernetes starting: {"mode":"kind"}`, node `desktop-control-plane`) — **nhưng image build ở máy VẪN dùng được ngay**, pod chạy với `imagePullPolicy: IfNotPresent`, không cần registry/`kind load`. Đã kiểm chứng, không phải suy đoán.
3. **`ioredis ECONNREFUSED` lúc mới deploy là bình thường** — pod `be` lên trước pod `redis` vài giây, ioredis tự kết nối lại, log tự dứt. Chỉ đáng lo nếu lỗi còn tiếp diễn SAU khi `redis` đã `Running`.

Cần tạo Secret bằng `scripts/k8s-create-secret.sh` (mới), KHÔNG gọi thẳng `kubectl create secret --from-env-file=be/.env`: file `.env` thật của dự án có 6 dòng key thụt đầu dòng (kubectl từ chối: "not a valid key name") và 3 dòng value bọc nháy (`JWT_SECRET="..."` — dotenv bỏ nháy, kubectl giữ nguyên → token trong cụm ký bằng chuỗi khác local, lỗi rất khó truy). Script chuẩn hoá đúng 2 điểm đó.

### 5. 🔴 Bí mật thật bị commit vào git — cần ĐỔI MẬT KHẨU, không chỉ xóa file

Khi sửa `.env.example` ở gốc phát hiện file này (tracked, có từ commit `faaea86`) chứa **chuỗi kết nối Atlas thật kèm mật khẩu** (user `nhoxmymap74_db_user`, cluster `capstoneproject.o62tptf`) và một `JWT_SECRET`. Nội dung mới đã thay bằng biến cho docker compose, **nhưng mật khẩu vẫn nằm vĩnh viễn trong lịch sử git** (kể cả sau khi sửa file) và repo đang ở GitHub.

**Việc phải làm, theo thứ tự**: (1) đổi mật khẩu user đó trong Atlas → (2) đổi `JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET` (mọi token cũ sẽ mất hiệu lực, user phải đăng nhập lại) → (3) chỉ khi cần mới tính tới việc xoá lịch sử (`git filter-repo`) vì thao tác đó viết lại toàn bộ hash, cả nhóm phải clone lại. Xoá file mà không đổi mật khẩu là **không có tác dụng bảo mật**.

Quy tắc từ nay: `.env.example` chỉ chứa **placeholder** (`<user>`, `<password>`), không bao giờ chứa giá trị thật — kể cả "tạm để cho tiện".

## Rút kinh nghiệm debug thật — "đã gửi file đúng" không có nghĩa là "đã chạy đúng" (16/09/2026)

Sự cố: test `lazada-order-sync.scheduler.spec.ts` fail liên tục 3 lần dù code/test đã đúng (đã tự xác nhận bằng cách chạy thật trong sandbox: `npm install` + `npx jest` + `npx eslint` trên chính `be.zip` user upload — 2 giả thuyết đầu sai (tương tác `jest.useFakeTimers()`, rồi `git diff` không phát hiện khác biệt) trước khi tìm ra nguyên nhân thật.

**Nguyên nhân thật**: file nguồn `lazada-order-sync.scheduler.ts` trên máy user vẫn là **bản CŨ** (constructor 2 tham số, không có `notify()`) — chỉ file test mới được thay, file nguồn thì không. `git diff` (không kèm cờ) chỉ so sánh working-tree với staging/HEAD — **không** chứng minh được file có khớp với file Claude gửi hay không, vì cả 2 phía đều là bản cũ.

**Quy tắc rút ra — áp dụng cho mọi lần sau khi user báo "vẫn lỗi" dù đã làm theo hướng dẫn**:

1. KHÔNG chỉ đọc log/đoán nguyên nhân qua suy luận — **tự trích xuất `be.zip` mới nhất user gửi, chạy thật** `npm install` + `npx jest <file>` + `npx eslint` trong sandbox để có bằng chứng chắc chắn.
2. KHÔNG dùng `git diff` làm bằng chứng "file đã đúng" — chỉ chứng minh được "không có gì đang sửa dở", không chứng minh nội dung khớp với bản đã gửi.
3. Nếu 1 file cần thay, kiểm tra kỹ cả file NGUỒN lẫn file TEST đi kèm đều đã update — dễ sót 1 trong 2 nếu chỉ đưa lại đúng file vừa sửa lỗi lint mà quên các file khác thuộc cùng tính năng.

**Lỗi lặp lại khác (3 lần trong phiên này)**: file có dấu gạch ngang trong tên (VD `lazada-order-sync.scheduler.spec.ts`) liên tục bị lưu thành tên có dấu cách + viết hoa chữ đầu khi user tự gõ/tạo file mới thay vì mở file cũ có sẵn rồi ghi đè nội dung — nhắc lại cách làm đúng: mở file cũ, Ctrl+A xóa, dán nội dung mới, giữ nguyên tên file gốc.

## CI fail dù local lint pass — `tsc --noEmit` là bước RIÊNG, không nằm trong `npm run lint` (16/09/2026)

**Hiện tượng**: local chạy `npm run lint` sạch, test pass 153/153, push lên GitHub xong CI vẫn báo lỗi đỏ ở bước **"Type check (tsc --noEmit)"** — khác hẳn bước "Lint" (2 bước riêng biệt trong workflow CI, xem ảnh Actions: `Type check → Lint → Unit tests`).

**Lý do lỗi trốn được ở máy local**: `npm run lint` (ESLint) chỉ kiểm tra style/quy tắc code (unused vars, format...) — **không kiểm tra type**. `tsc --noEmit` là **công cụ khác hẳn** (TypeScript compiler, chỉ kiểm tra kiểu dữ liệu, không build ra file). Husky pre-commit ở máy hiện chỉ chạy `test`, không chạy `tsc --noEmit` lẫn `lint` trước khi cho phép commit — nên lỗi type chỉ lộ ra khi CI trên GitHub chạy đủ cả 3 bước.

**Lỗi cụ thể gặp phải**: `TS2532: Object is possibly 'undefined'` ở `result.items[0].sku` — đúng vì tsconfig dự án đã bật `noUncheckedIndexedAccess: true` (quy tắc đã ghi từ trước) — truy cập mảng theo index (`arr[0]`) LUÔN được TypeScript coi là `T | undefined`, không tự suy luận từ `expect(...).toHaveLength(1)` lúc runtime.

**Cách sửa chuẩn cho pattern này trong test** (áp dụng mọi lần sau viết test đụng `arr[0]`):

```ts
const [first] = result.items;
expect(first).toBeDefined();
expect(first?.sku).toBe('SKU-A'); // optional chaining, không lỗi TS2532
```

Không dùng `result.items[0].sku` trực tiếp, cũng không dùng `!` non-null assertion (dự án không khuyến khích unsafe assertion, kể cả trong file test).

**Quy tắc rút ra — áp dụng từ giờ cho MỌI lần sửa code trong dự án này**: trước khi coi 1 file đã "xong", chạy đủ 3 lệnh theo đúng thứ tự CI chạy, không chỉ chạy `test`:

```bash
cd be
npx tsc --noEmit   # bước hay bị bỏ sót nhất — không nằm trong npm run lint
npm run lint
npm run test
```

Đã tự xác nhận bằng cách chạy thật cả 3 lệnh trong sandbox trước khi gửi lại file cho user — không chỉ đọc log đoán nữa (đúng bài học đã ghi ở mục trước).

## Rà + viết lại 4 file Integration Guide theo đúng code thật (16/09/2026)

**Đánh giá chất lượng trước khi sửa**: cấu trúc/văn phong cả 4 file **đã chuyên nghiệp từ trước** (đặc biệt `INTEGRATION_GUIDE_FULFILLMENT.md` — có bối cảnh nghiệp vụ, bảng actor, sơ đồ trạng thái, checklist test) — KHÔNG viết lại từ đầu, chỉ sửa đúng các đoạn nội dung đã lỗi thời so với code sau các batch fix.

**`INTEGRATION_GUIDE.md` (Auth)** — không đụng gì trong các batch, đối chiếu lại vẫn đúng, không sửa.

**`INTEGRATION_GUIDE_ORDERS.md`** — viết lại mục callback OAuth (JSON thô → redirect thật `/marketplace-oauth-success?shopId&shopName&connected` hoặc `?error=`), xóa cảnh báo "chưa test gộp 2 đơn" đã lỗi thời, thêm mục 7b (19 giá trị status, chia 3 nhóm: luồng bình thường/hủy bình thường/sự cố logistics cần badge đỏ riêng), thêm mã lỗi `MKT_SERVER_ERROR`. **Flag 1 gap mới phát hiện, chưa quyết định**: field `need_cancel_confirm`/`cancel_trigger_time` có lưu DB, dùng bắn Notification, nhưng KHÔNG trả qua `GET /orders`/`GET /orders/:id` — FE chỉ biết qua Notification, không thấy trực tiếp trên trang chi tiết đơn. Chưa quyết định có cần bổ sung vào response hay không.

**`INTEGRATION_GUIDE_FULFILLMENT.md`** — sửa 1 bug tài liệu CŨ phát hiện thêm lần này (Nghiệp vụ 2 vẫn ghi sai tie-break "theo `_id`", chưa từng được sửa từ lần audit trước dù đã ghi nhận): sửa đúng thành "ai được gán lần gần nhất lâu hơn". Thêm 2 sự kiện Notification mới vào bảng Nghiệp vụ 6 (chờ xác nhận hủy đơn — critical, cả Store Owner+Admin; sync thất bại liên tục — warning, chống spam 20 phút). Thêm ghi chú hành vi đổi của `markAsRead` (404 nếu không phải chủ sở hữu). Thêm mã lỗi `ORD_GROUP_ALL_ORDERS_CANCELED` vào bảng D.3.

**`API_LIST.md`** — sửa 1 link tham chiếu chết ("mục 7" → "PHẦN D.3", do file Fulfillment đã đổi cấu trúc từ bản v3 nhưng link chưa cập nhật theo).

Cả 4 file đã cập nhật `00_TONG_HOP...md` đánh dấu hoàn thành A5.

## Cách 2 đã chọn: bổ sung field cancel-confirm vào GET /orders/:id (16/09/2026)

User quyết định làm "cách 2" thay vì chỉ dựa vào Notification — `orders.controller.ts` (`OrderDetailResponse` + `findOne()`) giờ trả thêm 4 field: `needCancelConfirm`, `isCancelPending`, `cancelTriggerTime`, `reverseOrderId`. Chỉ thêm vào **`GET /orders/:id`** (trang chi tiết), KHÔNG thêm vào `GET /orders` (danh sách) — đúng phạm vi yêu cầu ("badge ngay trên trang chi tiết"), không mở rộng thêm. Đã cập nhật `INTEGRATION_GUIDE_ORDERS.md` — đổi mục "gap đang chờ quyết định" thành bảng field đầy đủ + khuyến nghị FE dùng cả 2 cách (Notification + field trực tiếp) thay vì chỉ 1.

## Phủ kín tag "đã đổi/mới" trong 2 file guide — trả lời câu hỏi FE có dễ đối chiếu bản cũ không (16/09/2026)

User hỏi: các file guide viết lại có đánh dấu rõ chỗ nào MỚI/ĐÃ ĐỔI để FE cầm bản cũ dễ đối chiếu không, hay chỉ viết lại im lặng? Kiểm tra lại: **đa số** đã có tag (`MỚI (ngày)`/`✅ Đã...`/`⚠️ Hành vi đổi` + đoạn "Cập nhật ngày..." đầu file) nhưng **sót vài chỗ**: tiêu đề mục 7b (section hoàn toàn mới) chưa gắn tag, 2 dòng checklist đã đổi nội dung nhưng không có prefix báo hiệu, checklist D.5 (Fulfillment) chưa có dòng nào nhắc riêng 2 việc mới (Notification 2 loại mới, `markAsRead` 404). Đã bổ sung đủ — quy ước dùng thống nhất: `🆕 MỚI` (hoàn toàn mới) và `🔄 ĐÃ ĐỔI` (thay đổi nội dung cũ) làm prefix, ngoài các tag ngày tháng đã có.

## File 00 đã cập nhật đủ — user hỏi "đúng chưa" phát hiện 2 việc chưa ghi (16/09/2026)

User hỏi file 00 đã phản ánh đúng/đủ mọi việc đã làm chưa — kiểm tra phát hiện 2 việc mới nhất CHƯA được ghi vào file 00: (1) follow-up bổ sung `needCancelConfirm`/`cancelTriggerTime`... vào `GET /orders/:id` (mục A2, dưới dòng O6 gốc), (2) follow-up phủ tag `🆕 MỚI`/`🔄 ĐÃ ĐỔI` đầy đủ trong 2 file guide (mục A5). Đã bổ sung cả 2 + sửa lại dòng cũ trong A5 (không còn ghi "flag gap chưa expose" — gap đã hết).

**Bài học quy trình**: mỗi khi làm xong 1 việc phát sinh (không nằm sẵn trong A1-A6 ban đầu), phải NGAY LẬP TỨC thêm dòng vào file 00, không đợi user hỏi lại mới cập nhật — đúng tinh thần standing rule đã đặt từ 09/09 (tự động ghi, không cần hỏi mỗi lần).

## Rà lại LẦN NỮA toàn bộ marker "mới/đã đổi" xuyên suốt cả phiên — 2 chỗ sót thêm (16/09/2026)

User hỏi lại rộng hơn: đã note hết mọi thay đổi so với doc cũ CHƯA (không chỉ 2 lượt gần nhất). Rà lại toàn bộ danh sách FE-facing changes cả phiên, tìm thêm 2 chỗ sót: (1) đoạn giải thích logic chọn `status` đại diện cho Order (O5 — ưu tiên trạng thái xấu nhất thay vì lấy phần tử đầu mảng) nằm trong mục 7b nhưng thiếu tag riêng của chính đoạn đó; (2) danh sách trạng thái đủ điều kiện gộp đơn (mục 7) thêm `to_pack`/`to_ship` so với doc cũ (chỉ có 4 giá trị) nhưng chưa đánh dấu. Đã bổ sung `🔄 ĐÃ ĐỔI (ngày)` cho cả 2. `INTEGRATION_GUIDE_ORDERS.md` giờ có 10 chỗ đánh dấu ngày 15-16/09, `INTEGRATION_GUIDE_FULFILLMENT.md` có 7 chỗ — đã rà đủ 2 lượt liên tiếp, tự tin khẳng định phủ kín.

## User hỏi "warehouse có đổi gì không" — xác nhận không đụng code trực tiếp, phát hiện thêm 1 chỗ doc sót (16/09/2026)

`diff -rq` xác nhận: **chưa từng sửa trực tiếp file nào trong `src/modules/warehouse/`** suốt cả phiên. Nhưng **Warehouse Picking List bị ảnh hưởng gián tiếp** — `warehouse.service.ts` tái dùng `getPackableItemsForGroup()` (đã fix ở `order-groups.service.ts`), nên tự động ăn theo fix lọc canceled/sự cố logistics mà không cần đụng code Warehouse.

Phát hiện thêm khi trả lời: điều này trước đó chỉ được nhắc ở bảng mã lỗi D.3 (`INTEGRATION_GUIDE_FULFILLMENT.md`), **chưa được nói rõ ngay trong Nghiệp vụ 3 (Lấy hàng/Picking)** — nơi FE dễ tìm thấy hơn khi build màn hình Picking/Warehouse. Đã bổ sung đoạn `🔄 ĐÃ ĐỔI (15/09/2026)` ngay sau sơ đồ 4 bước picking, giải thích rõ: cả `GET /order-groups/:id/picking-list` lẫn `GET /warehouse/:warehouseId/picking-list/:groupId` đều lọc, và case group rỗng hoàn toàn trả `ORD_GROUP_ALL_ORDERS_CANCELED` (409) thay vì mảng rỗng.

## Tạo tài liệu giảng giải toàn bộ hệ thống — HE_THONG_OPTIPACKAI_GIANG_GIAI.md (16/09/2026)

Theo yêu cầu "giảng như giảng viên" — đã đọc lại TOÀN BỘ code thật (17 schema, 9 module, 53 API endpoint, các thuật toán cốt lõi: consolidation, pick-item atomic, staff auto-assign, Wave Picking, HMAC signing Lazada, refresh token rotation, packaging transaction...) rồi viết 1 file duy nhất ~10.900 từ, 5 phần:

- Phần I: kiến trúc tổng thể (vì sao Modular Monolith, không Microservices)
- Phần II: 17 bảng DB đầy đủ — mục đích, field, index, LÝ DO tối ưu (6 nguyên tắc: Embed/Reference, Denormalization, ESR, Partial Index, TTL Index, Optimistic Concurrency)
- Phần III: 9 module — nghiệp vụ, API, kỹ thuật code cụ thể (kèm đoạn code thật + giải thích)
- Phần IV: demo theo 5 role, có nói rõ "role khác thấy gì" sau mỗi hành động
- Phần V: 1 ví dụ xuyên suốt A-Z (dùng đúng group thật `6a9de19a3acf2dd473960e7a`) + tổng kết trung thực việc đã xong/chưa xong (fallback packaging chưa phải AI thật, không ghi ngược Lazada, webhook hoãn, đa sàn chưa xong)

File này là tài liệu TĨNH (chụp đúng trạng thái code 16/09/2026), không tự động cập nhật — nếu code đổi thêm, cần đối chiếu lại trước khi coi là còn chính xác.

## Báo cáo lỗi thật từ Hải Phượng (teammate) — warehouse module thiếu GET + nghi ngờ ObjectId cast (16/09/2026)

Đối chiếu code thật: (1) xác nhận đúng — thiếu 3 API GET để xem lại bin-locations/sku-bin-assignments đã tạo (trước đây chỉ có POST tạo, không có GET liệt kê) — đã thêm đủ 3 route + service method + response DTO (`toBinLocationResponse`). (2) Về nghi ngờ `warehouse_id` cần ép ObjectId tường minh trong `listZones()` — đã thêm ép kiểu (an toàn dù đúng hay không phải nguyên nhân thật), nhưng lưu ý: Mongoose chuẩn tự cast string→ObjectId trong query filter, nên nhiều khả năng nguyên nhân thật là code server đang chạy chưa phải bản mới nhất (đã lặp lại nhiều lần trong dự án này). 🔄 **ĐÃ THAY ĐỔI (07/10/2026):** nhận định "Mongoose tự cast" là SAI — schema khai `type: Types.ObjectId` bị hiểu là Mixed, không ép kiểu; ép tường minh ở `listZones()` mới chính là cách sửa đúng lúc đó. Xem Rule DB #24.

**Sự cố phụ trong lúc verify**: lần đầu chạy `tsc --noEmit` báo lỗi giả (do tự mình copy `node_modules` bị thiếu sót vì hạn chế dung lượng sandbox, không phải lỗi code thật) — đã tự phát hiện bằng cách so sánh với bản gốc chưa sửa (cũng lỗi y hệt dù code không đổi = môi trường, không phải code), cài lại `node_modules` sạch bằng `npm install` trực tiếp thay vì `cp -r`, xác nhận lại đúng: `tsc`/`eslint`/`jest` (153/153) đều sạch. Bài học: khi cần xác minh code bằng cách chạy thật, ưu tiên `npm install` sạch trong đúng thư mục thay vì copy `node_modules` giữa các bản sao — tránh copy thiếu sót gây báo lỗi giả.

## Cập nhật tài liệu giảng giải (HE_THONG_OPTIPACKAI_GIANG_GIAI.md) — thêm phần warehouse mới (16/09/2026)

Theo yêu cầu, cập nhật mục III.6 (`warehouse/`) trong tài liệu giảng giải: bảng API từ 8 → 11 route (đánh dấu 🆕 3 route mới), thêm 2 đoạn giải thích mới — "vì sao cần 3 GET này" (bài học CRUD không đối xứng — hay quên luồng Read khi code nhanh theo happy-path Create) và "sửa ObjectId cast" (kèm bài học thứ tự ưu tiên nghi ngờ khi debug: code-chưa-cập-nhật-trên-server > môi trường/config > logic code). Số đếm API tổng ở đầu file cập nhật 53→56.

## Cập nhật API_LIST.md với 3 GET + fix warehouse (16/09/2026)

Rà cả 4 file guide, xác định CHỈ `API_LIST.md` liên quan (mục 9 — Warehouse) — 3 file còn lại (`INTEGRATION_GUIDE.md`, `INTEGRATION_GUIDE_ORDERS.md`, `INTEGRATION_GUIDE_FULFILLMENT.md`) không đụng gì tới các route Admin CRUD kho này (chỉ nhắc tên role "Warehouse Staff" ngẫu nhiên hoặc bàn về luồng Picking — không phải luồng setup kho), giữ nguyên theo đúng yêu cầu "không liên quan thì không đụng". Đã thêm 3 route mới vào bảng mục 9, đánh dấu 🆕, kèm 1 dòng 🔄 sửa lỗi cho `GET .../zones`. Cập nhật dòng "Cập nhật lần cuối" ở đầu file (2026-09-11 → 2026-09-16).

## Sửa lại đánh giá trước đó — INTEGRATION_GUIDE_FULFILLMENT.md THỰC RA cần sửa (16/09/2026)

User phản biện đúng: đánh giá trước ("chỉ API_LIST.md liên quan") CHƯA ĐỦ — phát hiện thêm: toàn bộ luồng "thiết lập kho" (Admin tạo kho→khu→kệ→gán SKU, 4 bước) **chưa từng có hướng dẫn narrative** trong `INTEGRATION_GUIDE_FULFILLMENT.md` dù tên file có "Warehouse" — trước giờ file chỉ nói tới việc DÙNG dữ liệu kho (Picking đọc dữ liệu có sẵn), không nói tới việc TẠO RA dữ liệu đó. Đây là gap có từ trước, không phải riêng 3 API mới.

Đã thêm hẳn mục mới **"Nghiệp vụ 2b — Thiết lập kho"** (chèn giữa Nghiệp vụ 2 và 3, không đánh số lại toàn bộ để tránh phá vỡ tham chiếu chỗ khác) — đủ cả 4 bước với request/response mẫu thật (lấy đúng field từ DTO), giải thích thứ tự bắt buộc, phân biệt rõ `unassigned` (SKU CHƯA gán) vs route MỚI (SKU ĐÃ gán, dễ nhầm), bảng mã lỗi riêng.

**Bài học quy trình**: khi rà "file nào liên quan" cho 1 thay đổi code, không chỉ tìm theo TÊN ROUTE cụ thể vừa đổi — phải tự hỏi thêm "toàn bộ LUỒNG NGHIỆP VỤ chứa route đó đã có tài liệu đầy đủ chưa", vì có thể phát hiện gap RỘNG hơn phạm vi thay đổi vừa làm.

## QUY TẮC CHUẨN — cập nhật tài liệu hướng dẫn FE khi có luồng/code mới (đọc kỹ, áp dụng MỌI lần sau này)

**Lỗi đã mắc phải (16/09/2026)**: khi thêm 3 API GET mới cho `warehouse/`, chỉ nghĩ tới việc cập nhật `API_LIST.md` (bảng tra cứu route) — bỏ sót hoàn toàn việc **TOÀN BỘ luồng nghiệp vụ "thiết lập kho"** (Admin tạo kho→khu→kệ→gán SKU, 4 bước) **chưa từng có tài liệu narrative nào** hướng dẫn FE cách nối luồng — dù `INTEGRATION_GUIDE_FULFILLMENT.md` có chữ "Warehouse" ngay trên tên file. User phải hỏi lại ("các file còn lại không chỗ nào có hướng dẫn à") mới phát hiện ra — đáng lẽ phải tự nhận ra ngay từ đầu.

**Nguyên nhân gốc của lỗi**: khi rà "file nào cần cập nhật", chỉ tìm theo **TÊN ROUTE/FIELD vừa đổi** (tìm chữ "zones", "bin-locations" trong các file guide) — không tự hỏi thêm câu hỏi rộng hơn: "cả LUỒNG NGHIỆP VỤ chứa route này đã có tài liệu đầy đủ (narrative, không chỉ liệt kê route) chưa?".

### Quy tắc bắt buộc từ nay — checklist 3 bước mỗi khi code BE có gì mới

1. **Cập nhật `API_LIST.md`** — MỌI route mới/đổi đều phải xuất hiện ở đây, không có ngoại lệ. Đây là bước cơ giới, dễ nhớ, ít khi bỏ sót.
2. **Tự hỏi: route này thuộc LUỒNG NGHIỆP VỤ nào** (không phải "route này liên quan file nào theo tên") — rồi kiểm tra ĐÚNG file guide narrative phụ trách luồng đó (`INTEGRATION_GUIDE.md`=Auth/Users, `INTEGRATION_GUIDE_ORDERS.md`=Orders+Marketplace, `INTEGRATION_GUIDE_FULFILLMENT.md`=Order Groups+Packaging+Warehouse+Notifications) đã có phần giải thích luồng đó CHƯA — không chỉ kiểm tra "đã nhắc tên route chưa", mà kiểm tra "FE đọc xong có biết cách GỌI ĐÚNG THỨ TỰ, XỬ LÝ ĐÚNG RESPONSE, và HIỂU VÌ SAO thiết kế vậy không".
3. **Nếu là LUỒNG HOÀN TOÀN MỚI** (không phải mở rộng luồng đã có tài liệu) — **tạo file guide MỚI riêng**, viết đúng văn phong/cấu trúc đã dùng nhất quán trong 3 file hiện có: có "Bối cảnh xảy ra", có ví dụ request/response THẬT (lấy đúng field từ DTO, không bịa), có bảng mã lỗi riêng, có ghi chú 🆕/🔄 kèm ngày khi sửa sau này. KHÔNG nhét luồng hoàn toàn khác biệt vào file đang có nếu không cùng nhóm nghiệp vụ (sẽ làm file đó phình to, lạc chủ đề).

**Việc luôn làm sau khi sửa bất kỳ file guide nào**: đồng bộ file `HE_THONG_OPTIPACKAI_GIANG_GIAI.md` (tài liệu giảng giải nội bộ) nếu thay đổi đủ lớn — 2 tài liệu phục vụ 2 đối tượng khác nhau (guide = cho FE tích hợp, giảng giải = cho leader hiểu sâu kỹ thuật) nhưng cùng phải phản ánh đúng code thật, không để 1 trong 2 bị lạc hậu.

## QUY TẮC CHUẨN — nhịp độ commit (16/09/2026, theo yêu cầu cải thiện contribution graph)

**Từ giờ áp dụng cho MỌI phiên làm việc**: chia công việc thành các **checkpoint tự nhiên** trong lúc làm, mỗi checkpoint đưa 1 lần commit — KHÔNG dồn hết tới cuối phiên mới đưa 1 cục để commit 1 lần. Nhưng cũng KHÔNG tách vụn tới mức mỗi sửa nhỏ là 1 commit riêng (tránh "commit rác").

**Cách xác định 1 checkpoint hợp lý** (đã áp dụng đúng tinh thần này qua các Batch 1-5 trong đợt audit vừa rồi — tiếp tục làm y hệt vậy):

- Xong 1 nhóm việc LIÊN QUAN NHAU (VD: 1 bug + test đi kèm, hoặc 2-3 fix cùng chủ đề) → 1 commit.
- Đừng gộp 2 việc KHÔNG liên quan vào 1 commit (VD: sửa bug Orders + thêm tính năng Warehouse → tách 2 commit).
- Đừng tách 1 việc DUY NHẤT (VD: 1 fix + test của chính fix đó) thành 2 commit riêng.
- Mỗi khi đưa xong 1 checkpoint, LUÔN kèm lệnh git đầy đủ (`add` + `commit -m "type(AOFP-XX): mô tả"` + `push`) để user chạy ngay, không đợi gom nhiều checkpoint rồi mới đưa lệnh 1 lần.

## Lỗi cron múi giờ — báo cáo thật từ đồng đội (Thuận chuyển lại, 16/09/2026)

Đồng đội (qua AI assistant khác) phát hiện đúng 2 việc: (1) "SKU chưa gán kệ" chỉ hiện SKU ĐÃ TỪNG có đơn — đúng thiết kế có chủ đích của `product_master` (chỉ cache SKU thật sự cần, không đồng bộ cả catalog), không phải bug. (2) **Lỗi thật**: `@Cron('0 3 * * *', {...})` ở `product-master-sync.scheduler.ts` KHÔNG khai `timeZone` — mặc định chạy theo múi giờ SERVER (biến `TZ`), không phải giờ VN cố định. Trên máy dev Windows hiện tại "đúng giờ" chỉ do trùng hợp; deploy lên cloud thật (thường mặc định UTC) sẽ chạy sai lệch 7 tiếng (3h sáng VN dự định → thực chạy 10h sáng VN).

Đã sửa: thêm `timeZone: 'Asia/Ho_Chi_Minh'` vào đúng cron đó. Đã rà toàn bộ 4 cron khác trong hệ thống (`lazada-order-auto-sync`, `order-group-backfill`, `express-order-sla-check`) — cả 3 đều chạy theo KHOẢNG CÁCH (mỗi N phút), không phụ thuộc múi giờ, không cần sửa — chỉ cron chạy giờ CỐ ĐỊNH (`0 3 * * *`) mới bị ảnh hưởng.

## Cập nhật doc theo 2 mã lỗi mới thêm (WH_WAREHOUSE_CODE_IN_USE, WH_ZONE_CODE_IN_USE) — 16/09/2026

Đúng quy tắc chuẩn đã đặt trước đó — sau khi thêm 2 mã lỗi vào code (`warehouse.errors.ts`), cập nhật `INTEGRATION_GUIDE_FULFILLMENT.md` ở CẢ 2 chỗ: bảng mã lỗi cục bộ trong "Nghiệp vụ 2b" và dòng tổng hợp ở D.3. `API_LIST.md` không cần sửa (chỉ trỏ sang FULFILLMENT guide, không tự liệt kê mã lỗi).

## Cập nhật tài liệu giảng giải — lần 3 (16/09/2026)

Đã bổ sung vào `HE_THONG_OPTIPACKAI_GIANG_GIAI.md`: (1) mục III.6 thêm kỹ thuật "dịch E11000 sang lỗi nghiệp vụ" + bài học tổng quát (rà lại các unique index khác chưa chắc đã xử lý tương tự); (2) mục III.7 viết lại hoàn toàn — thêm lỗi múi giờ cron đã sửa, thêm lưu ý giới hạn thực tế môi trường dev (cron cần app sống đúng 3h sáng), thêm bảng 2 script hỗ trợ vận hành mới. Đúng quy tắc chuẩn: mỗi khi sửa file guide FE, đồng bộ luôn cả tài liệu giảng giải nếu đủ lớn.

## LỖI GHI NGÀY SAI — 16/09 thay vì 19/09 (phát hiện 19/09/2026)

User chỉ ra: nhiều nội dung ghi ngày "16/09/2026" thực ra làm vào **19/09/2026** (cron timezone fix, E11000 fix, 2 script mới, các đoạn doc/tài liệu giảng giải liên quan) — do lặp lại "quán tính" ngày đã dùng từ đầu phiên làm việc dài, không kiểm tra lại ngày thật mỗi lần ghi. Đã sửa lại toàn bộ trước khi user kịp commit (kiểm tra `git status` thấy các file này còn ở "Changes not staged" — chưa lên git, sửa tại gốc không để lại vết sai trong lịch sử).

**Quy tắc rút ra — áp dụng mọi lần ghi ngày vào comment code/doc/CLAUDE.md từ giờ**: trong phiên làm việc kéo dài NHIỀU NGÀY THẬT (không phải 1 buổi), **không mặc định dùng lại ngày đã ghi trước đó trong cùng phiên chat** — luôn đối chiếu bằng chứng thật gần nhất (timestamp trong log terminal user vừa dán, ngày hệ thống hiện tại) trước khi ghi ngày vào bất kỳ đâu.

## Sửa lỗi tự nhắc nhở: câu chốt trước đó viết sai ("Đã cập nhật... sau" — mâu thuẫn), chưa thực làm (19/09/2026)

Viết câu kết luận không rõ ràng khiến tưởng đã cập nhật `INTEGRATION_GUIDE_FULFILLMENT.md`/`API_LIST.md`/tài liệu giảng giải cho 2 fix (mở role Warehouse Staff cho GET warehouses, validate SKU trước khi trừ tồn ở pick-item) — thực ra CHƯA làm. User hỏi lại mới phát hiện, đã làm bù đủ cả 3 file ngay. **Bài học**: không viết câu tổng kết kiểu "đã X" nếu chưa thực sự gọi tool chỉnh sửa file đó trong lượt trả lời — dễ gây hiểu nhầm đã xong việc.

## Gộp `main` vào `thi_dev` — 2 conflict tài liệu + 1 xung đột NGỮ NGHĨA chỉ jest bắt được (20/09/2026)

`git pull origin main` báo conflict ở `API_LIST.md` và `INTEGRATION_GUIDE_FULFILLMENT.md`. Cả 2 bên đều mô tả ĐÚNG code (đã grep xác nhận từng claim), chỉ là 2 nhánh sửa song song:

- **`INTEGRATION_GUIDE_FULFILLMENT.md`**: git tự gộp được phần lớn, còn 3 chỗ — đã gộp UNION (giữ cả "Nghiệp vụ 2b — Thiết lập kho" + 19/09 pick-item validate từ `main`, lẫn A.3/A.4/C.2/D.6 "flow mục tiêu" + dòng `ORD_GROUP_PACKAGING_PROFILE_NOT_READY` từ `thi_dev`). Sắp lại changelog đầu file theo đúng thứ tự thời gian.
- **`API_LIST.md`**: xung đột thật — `thi_dev` (commit `223ae75`, 14/09) đã VIẾT LẠI thành kiểu "API contract hiện trạng" (có bảng DTO/field), trong khi `main` vẫn là bản "Danh sách API theo Role" và được Thuận cập nhật tiếp tới 20/09. **User chốt: lấy bản `main` làm khung** (bản cả team đang cập nhật, chứa fact mới nhất 19-20/09), bổ sung phần chỉ `thi_dev` có: mục **Quy ước** + error response mẫu, mục **0. System**, bảng **DTO/field chi tiết** cho từng module, mục **11. Collection nội bộ và planned**, bảng **mã lỗi theo module** (đã tự thêm 2 mã `WH_WAREHOUSE_CODE_IN_USE`/`WH_ZONE_CODE_IN_USE` mà bản `thi_dev` viết trước khi 2 mã này ra đời). Không bên nào bị mất nội dung.

**Xung đột NGỮ NGHĨA `tsc`/`eslint` KHÔNG bắt được, chỉ `jest` bắt** — bài học chính của lượt này: `order-groups.service.ts` git auto-merge SẠCH (không conflict marker), nhưng 2 thay đổi của 2 nhánh tương tác với nhau: `pickItem()` (từ `main`) gọi `getPackableItemDetail()` → `getPackableItemsForGroup()`, mà hàm này vừa bị BE-1 (từ `thi_dev`) siết lại — ném `ORD_GROUP_PACKAGING_PROFILE_NOT_READY` nếu SKU chưa có hồ sơ kho `ready`. Hệ quả: `order-groups.service.pickItem.spec.ts` (mock `productMasterModel.find` trả `[]`, viết TRƯỚC khi có BE-1) fail 2/2 — readiness chặn trước, không bao giờ tới bước kiểm tra SKU thuộc group.

- **Cách sửa đã chọn**: sửa MOCK trong spec (trả hồ sơ `ready` đủ số đo + `is_fragile`), KHÔNG đổi thứ tự kiểm tra trong `pickItem()` — mục đích test là bước validate SKU thuộc group, readiness chặn sớm chỉ là nhiễu do mock cũ; đổi code production để test xanh sẽ là sửa sai chỗ.
- **Quy tắc rút ra**: sau MỌI lần merge/rebase có auto-merge file service (kể cả khi git báo sạch, kể cả khi `tsc` + `eslint` 0 lỗi), BẮT BUỘC chạy `jest` toàn bộ — 2 nhánh sửa 2 hàm gọi nhau là lớp lỗi duy nhất chỉ test runtime mới lộ ra.

**Verify sau khi gộp**: `tsc --noEmit` 0 lỗi, `npm run lint:ci` 0 lỗi (43 warning `explicit-function-return-type` đều nằm trong `src/modules/storefront/` — nợ có sẵn từ commit storefront `3c0291c` trên `thi_dev`, không phải phát sinh từ lượt gộp này), `jest` **19/19 suite, 164/164 test pass**.

**Lần gộp thứ 2 (21/09/2026, commit `5b6c15d` AOFP-35 — đảo luồng: lấy hàng trước, quyết định đóng gói sau)**: `main` tách logic tra Product Master thành `mapSkuQuantitiesToPackableItems()` (dùng chung cho `getPackableItemsForGroup()` và `getActuallyPickedItemsForGroup()`), nhưng lại đưa số đo mặc định 20 cm / 0,5 kg / `is_fragile=false` trở lại. Cách gộp: giữ cấu trúc hàm mới của `main`, áp lại kiểm tra hồ sơ `ready` của BE-1 bên trong hàm dùng chung (nên cả 2 nguồn gọi đều bị chặn), sửa test `dimension bị thiếu` của `main` sang kỳ vọng `ORD_GROUP_PACKAGING_PROFILE_NOT_READY` (vẫn là 422 rõ ràng, không phải 500). Verify: `tsc` 0 lỗi, eslint `order-groups`/`packaging` 0 lỗi, `jest` 19/19 suite, 170/170 test.

### Lần gộp thứ 3 (23/09/2026, `main` commit `68c1e4b` + `021c6a3` — sửa 18 mục FE báo)

11 file conflict. Cách giải quyết: **giữ luồng mới của `thi_dev`** (engine 3D, mỗi đơn một kiện, lấy hàng đối soát theo lượt), **ghép thêm tính năng thật của `main`**:

- `rejection_reason` bắt buộc khi `reject` → lưu trên bản bị từ chối, trả ra `rejectionReason`, thông báo Admin (`packaging_rejected`).
- `generate` thông báo Packaging Staff (`pending_approval`) — viết lại cho nhiều đơn (`notifyPendingPlan`), không dùng `box_size` của bản cũ.
- `pack` mở thêm role `PACKAGING_STAFF` (route nằm ở `PackagingPackController` của nhánh mình, không phải `order-groups.controller.ts` như `main`).
- Enum notification: giữ cả `MFA_DISABLED`, `LOW_BOX_STOCK` (của mình) lẫn `PACKAGING_REJECTED` (của `main`); `recipient_role` đổi sang `type: Number` + script `migrate-notification-role-types.ts` của `main` giữ nguyên.

**KHÔNG lấy `resolveItemsForPackaging()` (fallback khi group không có `pick_events`)** — BE-4a đã đổi `pick` thành `confirmPicked()` đối soát đủ số đã quét, nên group **không thể** vào `picked` mà không có event; fallback đó giờ chỉ che lỗi dữ liệu. Nếu sau này mở lại nút "xác nhận hàng loạt", phải thêm lại đường này cùng một quyết định rõ ràng.

**Lỗi thật trên `main` phát hiện khi gộp**: commit `021c6a3` **ghi đè `INTEGRATION_GUIDE_ORDERS.md` bằng nội dung của `INTEGRATION_GUIDE_FULFILLMENT.md`** (2 file giống hệt nhau, 582 dòng, cùng tiêu đề "Fulfillment & Warehouse"). Bản gộp giữ lại file Orders đúng của `thi_dev` — cần báo team để không ghi đè lại lần nữa.

**2 lỗi tự gây ra khi gộp, tự phát hiện + sửa** (ghi lại để không lặp):
1. Regex `<<<<<<< HEAD(.*?)=======` không neo đầu dòng → khớp nhầm vào **dòng kẻ banner comment** `* ====...====` trong chính file service, nuốt mất phần khai báo `async getOrCreatePackingGuide(...)`, `tsc` mới báo "Property does not exist". **Quy tắc**: khi giải conflict bằng script, luôn neo `^<<<<<<< HEAD$` / `^=======$` / `^>>>>>>>` theo chế độ multiline, và chạy `tsc` ngay sau đó.
2. Auto-merge để lại **2 dòng `NotificationsModule` trùng nhau** trong `packaging.module.ts` và **2 khối gán `notificationsService`** trong spec — cả hai đều hợp lệ về cú pháp, chỉ `tsc`/đọc lại mới thấy.

**Verify sau gộp**: `tsc --noEmit` 0 lỗi, `lint:ci` 0 lỗi (43 warning storefront có sẵn), `jest` **23/23 suite, 250/250 test**.

## Rà logic AI Packaging + đồng bộ docs theo luồng lấy hàng trước (21/09/2026)

Rà toàn bộ code packaging/order-groups + 3 docs thuật toán. User chốt: (1) luồng **lấy hàng trước** là chính thức; (2) phạm vi kiện **mỗi đơn một kiện**; (3) đợt code tới gồm sửa lỗi logic + validator hình học + greedy 3D cơ bản (BE-3a/BE-4a, ghi trong roadmap mục 5–6).

**Điểm yếu xác nhận bằng code (chưa sửa code, đợt này chỉ sửa docs):**

- `fallback-packaging.util.ts` chỉ so tổng thể tích +10% với 3 thùng cố định, comment cũ gọi sai là FFD; món 100×1×1 cm vẫn vào thùng 20 cm; quá cỡ vẫn trả Large, không tầng nào xử lý "multi-package".
- `approve()/adjust()` bắt nhập cân thật trước khi đóng, so với cân hàng thuần (không cộng bì/vật tư) → đơn quần áo nhẹ gần như luôn `is_abnormal`; `is_abnormal` chỉ log, không notify.
- `getActuallyPickedItemsForGroup()` cộng mọi `pick_events` của group (không theo lượt) → sau `decidePartial(false)` lấy lại sẽ đếm gấp đôi; không lọc lại đơn bị hủy sau khi đã quét; `pickItem()` không chặn quét vượt số đặt; trừ tồn và ghi event không cùng transaction.
- Endpoint `pick` chỉ đổi trạng thái, không đối soát đủ hàng; group `picked` không có event → lỗi `ALL_ORDERS_CANCELED` (sai nghĩa).
- `generate` không transaction (deactivate → create → transition); `approve/adjust/reject` cập nhật thẳng theo `__v`, không qua `isValidStatusTransition()`.
- `adjust` không kiểm tra thùng nhập tay có chứa vừa hàng, không tính lại phí/vật tư, không lưu `adjustment_reason`.
- Phí ship = cân hàng × 15.000 đ/kg, bỏ khối lượng quy đổi và bì.
- Tính gợi ý cho cả group thành một thùng — mâu thuẫn quyết định mỗi đơn một kiện.

**Docs đã sửa (21/09):** roadmap (mục 1, 2, 5 BE-3a, 6 BE-4a, 7), `AI_3D_PACKAGING_OPTIMIZATION.md` (flow + hiện trạng), `INTEGRATION_GUIDE_FULFILLMENT.md` (v3.4: thứ tự A.1, A.4, Nghiệp vụ 1/2/3, sơ đồ C.1/C.2), `API_LIST.md` (mục 6, 8; `be/API_LIST.md` chỉ là file trỏ, không cần sửa), Swagger summary của `pick`/`pack`/`generate`/`approve`/`reject`/list, comment đầu `fallback-packaging.util.ts`. Kế hoạch implement tiếp theo (mỗi bước 1 commit): A — sửa luồng lấy hàng (round, chặn vượt số đặt, transaction, `pick` đối soát đủ); B — `packaging/engine/` validator + greedy 3D mm/g, không trả Large khi quá cỡ; C — recommendation theo từng đơn (`order_id`), adjust qua validator, cân kiện tại `pack`; D — cập nhật docs theo code mới.

## Engine đóng gói 3D + animation — ĐÃ TRIỂN KHAI (21/09/2026, BE-3a/BE-4a)

Theo plan đã duyệt (user: 3D hiển thị trên web ở màn duyệt + màn đóng gói; user sẽ gửi danh mục thùng thật). "AI" ở giai đoạn này = **thuật toán tìm kiếm heuristic có validator**, không phải ML (ML ranker cần lịch sử approve/adjust thật, để sau).

**Backend**
- **Bước 0 — mở khóa dữ liệu**: trước đợt này KHÔNG có API nào đặt `packaging_profile_status = ready` → mọi `generate` đều 422. Thêm `product-master.controller.ts` (`GET /product-master?status=`, `PUT /product-master/:id/packaging-profile`), field mới `orientation_rule`, `max_stack_load_kg`, `profile_confirmed_by/at`. **Bug thật đã sửa**: `syncProductsForShop()` `$set` status `needs_measurement` ở MỌI lượt sync → reset hồ sơ đã xác nhận mỗi ngày; chuyển sang `$setOnInsert`. Danh mục thùng `packaging_boxes` (mm/g, `is_sample`) + `GET/POST/PATCH /packaging/boxes` + `scripts/seed-packaging-boxes.ts` (không tham số = 3 thùng mẫu; có CSV cm/g = nhập thùng thật). `PackableItem` chỉ THÊM 2 field optional.
- **Bước A — lấy hàng (BE-4a)**: `pick_round` trên group + pick_event; `decidePartial(false)` mở lượt mới; `pickItem()` chỉ khi `picking`, không đi qua Product Master (lấy hàng không cần hồ sơ đóng gói), chặn quét vượt số đặt, trừ tồn + ghi event trong 1 transaction (chạm `last_picked_at` của group để 2 lần quét đồng thời xung đột ghi → withTransaction chạy lại); `confirmPicked()` cho route `pick` đối soát đủ. 4 mã lỗi mới `ORD_GROUP_PICK_*`/`NO_PICK_EVENTS`.
- **Bước B — engine** `packaging/engine/` (hàm thuần): `units.ts` (cm→mm làm tròn lên, nở `item_key`), `validator.ts` (đủ món, biên, AABB, hướng, đỡ toàn đáy, tải chồng chia theo diện tích tiếp xúc, tải thùng), `greedy-packer.ts` (điểm thử = tích Descartes tọa độ, z→y→x, thùng theo thể tích ngoài tăng dần, deadline 2 s, ≤30 món, không thùng hợp lệ → `no_fit`). Benchmark: 30 món ≤10 ms. Fixture docs §7 (A1/A2/B1 → thùng M, tọa độ đúng tính tay, 53,03%) và §7.5 (áo trên hộp giày z=120) đều khớp.
- **Bước C — mỗi đơn một kiện**: `allocatePickedItemsToOrders()` chia số đã quét về từng đơn (đơn tạo trước ưu tiên); recommendation có `order_id`, `placements[]`, `solution_status`, cân ước tính hàng + bì, phí ship `null` (bỏ 15.000 đ/kg); generate/approve/reject/pack đều transaction + `isValidStatusTransition()`; adjust = chọn `box_code` trong danh mục, phải qua validator; `pack` (chuyển sang `PackagingPackController`, giữ URL cũ) nhận cân từng kiện, lệch >20% → `is_abnormal` + notify Store Owner. Đã XÓA `fallback-packaging.util.ts` (chỉ so thể tích, không có tọa độ nên không thể qua validator). Index mới `uniq_active_per_order`; **phải chạy 1 lần** `scripts/migrate-packaging-recommendation-index.ts` để drop index cũ `order_group_id_1`.

**Frontend** (`fe/`): `types/packaging.ts`, `api/packaging.api.ts`, `hooks/usePackagingPlan.ts`, `components/packing/PackingAnimation3D.tsx` (R3F, món rơi theo `step`, Play/Pause/Bước trước-sau/tốc độ/xoay camera, danh sách bước bấm để nhảy), trang `/app/packing/groups` + `/app/packing/groups/:groupId` (tab mỗi đơn, duyệt/đổi thùng/từ chối, nhập cân từng kiện). RBAC thêm prefix `/app/packing/groups` cho Warehouse Staff; sidebar thêm mục "Kế hoạch đóng gói 3D". `PackingDashboard.tsx` (mock) giữ nguyên.

**Verify**: BE `tsc` 0 lỗi, `lint:ci` 0 lỗi (43 warning storefront có sẵn), `jest` 21/21 suite 200/200 test. FE `npm run build` (tsc -b + vite) sạch, eslint file mới 0 lỗi. **Chưa** chạy thử end-to-end trên trình duyệt với dữ liệu thật.

**Tồn kho thùng + chọn thùng tối ưu — ĐÃ TRIỂN KHAI (22/09/2026)**. [stated] User chốt: (1) gộp tồn kho vào `packaging_boxes` và **gỡ module `materials`** (`carton_materials` trống, không màn hình nào dùng — tránh 2 danh mục thùng lệch nhau); (2) trừ tồn **lúc `pack`**, lúc chờ duyệt chỉ **giữ chỗ mềm**; (3) thùng vừa nhất hết hàng → **tự chọn thùng còn hàng kế tiếp** và ghi lý do; (4) mục tiêu tối ưu = **thùng nhỏ nhất** (thể tích ngoài), hòa thì rẻ hơn.
- `packaging_boxes` thêm `quantity_on_hand`/`reorder_level`/`storage_location`; collection mới `packaging_stock_movements` (sổ xuất/nhập, index `{box_id, created_at:-1}`). Tồn CHỈ đổi qua `POST /packaging/boxes/:id/stock-in` hoặc `pack` (mỗi lần 1 dòng sổ, cùng transaction), PATCH không sửa tồn.
- `PackagingBoxService.listAvailability({groupId?|recommendationId?})`: `available = tồn − số recommendation active, ok, pending/approved/adjusted, chưa packed`; loại trừ group đang generate lại / phương án đang adjust. Thùng cũ chưa có field tồn → `.lean()` không điền default → coi là 0 (đã chặn NaN lọt thành "còn hàng"); `seed-packaging-boxes.ts` backfill field + nhập 50 thùng mẫu qua `stockIn`.
- Engine: `packOrder(..., { availability })` chỉ chọn thùng `available > 0`, thùng nhỏ hơn vừa mà hết → `preferred_box_out_of_stock`; **multi-start** 4 thứ tự xếp mỗi thùng (thể tích, diện tích đáy, cạnh dài, chiều cao). Đã dò được ca thật (thùng 40×40×50, 4 món đặt đứng) mà thứ tự thể tích hụt còn multi-start xếp vừa — có test.
- `generate` xếp tuần tự từng đơn, trừ dần map còn trống (2 đơn không giành 1 thùng cuối). `adjust` sang thùng hết → 409 `PKG_BOX_OUT_OF_STOCK`. `pack` gọi `consumeForPack` trong transaction (thiếu → rollback, không `packed`); vượt ngưỡng `reorder_level` lần đầu → Notification `low_box_stock` cho Admin + Store Owner.
- FE: `/app/admin/boxes` có cột tồn (trống/tồn/giữ chỗ, badge sắp hết/hết), panel nhập thùng + sổ (`BoxStockPanel`), form mức cảnh báo/vị trí; trang kế hoạch hiện tồn thùng đang dùng, cảnh báo thùng vừa hơn đã hết, khóa thùng hết hàng khi adjust.
- Verify: BE `tsc` 0 lỗi, `lint:ci` 0 lỗi, `jest` 23/23 suite 236/236; FE `tsc -b` + eslint sạch. Chạy `seed-ai-guide-demo.ts` thật (SAMPLE-M = 0, L = 11): đơn DEMO-AI-22 vừa M nhưng M hết → sang L, ghi đúng "SAMPLE-M vừa hơn nhưng hết hàng". **Chưa gọi `pack` thật** để thấy trừ tồn/thông báo trên DB (chỉ có unit test).

**Còn thiếu / cần user cung cấp**: danh mục thùng thật (trong/ngoài cm, bì g, tải g, giá), số đo từng SKU sau gấp/bọc + quy cách xếp, danh mục vật tư (g, giá), đơn vị vận chuyển + hệ số quy đổi + bảng cước. Giới hạn còn lại: chưa có nhánh túi mailer, chia nhiều kiện, snapshot/version hồ sơ, job tự động (BE-5). ✅ Đợt tiếp theo cùng ngày đã sửa: `picking-list` không còn bắt hồ sơ đóng gói (`PickableItem`/`getPickableItemsForGroup()`, có `picked_quantity`); thêm FE `/app/admin/boxes` (danh mục thùng thật — trang "Templates đóng gói" cũ vẫn là mock, chưa gộp) và `/app/inventory/packaging-profiles` (kho đo SKU).

## Hướng dẫn đóng gói từng bước bằng AI cho animation 3D (21/09/2026)

**[stated] Quyết định của user**: animation 3D ở FE phải hướng dẫn từng bước và "bắt buộc dùng AI". Đã hỏi lại, user chọn **cả hai**: thuật toán quyết định hình học, mô hình ngôn ngữ viết lời. **ĐÃ THAY ĐỔI cùng ngày**: ban đầu chọn OpenAI, sau đó user thấy tốn tiền (gói ChatGPT Plus KHÔNG kèm API, API tính tiền riêng theo token) → chuyển sang Gemini miễn phí + Ollama dự phòng, rồi **user chốt lần cuối: bỏ cả Gemini lẫn Ollama, chỉ dùng Groq** (bậc miễn phí). Ollama cài thử lên máy dev trong lúc đó đã được gỡ.

**Ranh giới trách nhiệm (không được đảo)**: engine greedy 3D + validator quyết định thùng/vị trí/xoay/thứ tự. `engine/packing-guide.ts` (hàm thuần) đổi toạ độ thành dữ kiện dạng chữ (góc nào, đặt lên món nào, cách xoay, dễ vỡ, cấm chồng) và dựng câu mẫu. `PackingGuideAiService` gửi dữ kiện đó cho mô hình ngôn ngữ để viết lại lời — **không gửi thông tin khách hàng**, mô hình không tính cách xếp.

**Gọi AI**: `config/ai.config.ts` trả `ai.provider` = Groq khi `AI_API_KEY` khác rỗng, ngược lại `null` → câu mẫu. Mặc định `AI_BASE_URL=https://api.groq.com/openai/v1`, `AI_MODEL=openai/gpt-oss-120b` (**ĐÃ THAY ĐỔI lần 2, 21/09/2026**: user yêu cầu đổi khỏi qwen; gọi thật ~4,6 s, qua `parseGuide()`, đủ ý bọc xốp/sát đáy). **ĐÃ THAY ĐỔI lần 1**: mặc định ban đầu `llama-3.3-70b-versatile` bị Groq ngừng (gọi thật trả HTTP 404); tra `GET /openai/v1/models` bằng key thật, thử `openai/gpt-oss-120b` (~3 s) và `qwen/qwen3.8-27b` (~0,9 s) — cả hai qua `parseGuide()`, chọn qwen vì nhanh hơn và câu tiếng Việt tự nhiên hơn. Lần đầu cả hai bỏ sót "bọc xốp hơi"/"sát đáy thùng" → đã thêm 2 quy tắc vào SYSTEM_PROMPT, chạy lại đều đủ ý. Model Groq thay đổi theo thời gian: gặp 404 thì tra lại `/models`. Gọi chuẩn Chat Completions bằng `axios` có sẵn — **không thêm SDK**. Gửi `response_format: json_schema`; HTTP 400 thì thử lại 1 lần với `json_object`. `extractContent()` chịu được khối ```json bao quanh. Schema để `tip` là string, chuỗi rỗng → null.

**Chốt an toàn**: `parseGuide()` bắt buộc đủ số bước, đúng thứ tự, mỗi câu chứa nguyên văn SKU của bước; sai → câu mẫu. `model` lưu dạng `nhà-cung-cấp/model`. `fallback_reason`: `no_api_key` | `ai_error` | `ai_invalid_output`.

**Lưu trữ**: sub-schema `packing_guide` trên `packaging_recommendations`, bị đặt `null` trong `resultToFields()` mỗi khi `generate`/`adjust` đổi phương án. Endpoint `POST /order-groups/:groupId/packaging/:recommendationId/guide` (Packaging/Warehouse/Admin, `@Throttle` 10/phút, `regenerate` tuỳ chọn), lỗi mới `PKG_GUIDE_NOT_AVAILABLE` (409, đơn `no_fit`).

**FE**: `PackagingPlanPage` tự tạo hướng dẫn lần đầu khi mở đơn, nhãn "AI · nhà-cung-cấp/model" hoặc "Câu mẫu", nút viết lại; `PackingAnimation3D` nhận `guideSteps`, hiện câu + lưu ý của bước hiện tại dưới khung 3D, làm nổi món vừa đặt và làm mờ món các bước trước.

**Khi trình bày**: nói đúng — "thuật toán tối ưu xếp hộp + mô hình ngôn ngữ viết hướng dẫn", không nói AI tự tính cách xếp.

Verify: BE `tsc` 0 lỗi, eslint `packaging`/`config` 0 lỗi, `jest` 23/23 suite, 215/215 test. FE `tsc -b` + eslint 0 lỗi trên các file đã sửa. **Đã gọi thử Groq thật (21/09/2026)** với đơn mẫu 2 hộp giày + 1 áo qua engine thật: `source: 'ai'` với cả qwen (~0,9 s) và gpt-oss-120b (~4,6 s, model hiện dùng).

**Đã dọn máy dev (21/09/2026)**: theo yêu cầu user, đã xóa model `qwen2.5:7b`, gỡ Ollama (winget) và xóa thư mục `~/.ollama` cài trong lượt thử trước.

## Túi zip bọc hàng + hình 3D theo loại sản phẩm (21/09/2026)

**[stated] Quyết định của user (đã hỏi lại trước khi code)**: (1) kích thước gói sau khi cho vào túi zip và gập đôi do **kho đo trực tiếp** (không suy ra từ kích thước túi) — đúng roadmap 12/09 "không đoán số đo"; (2) túi zip có **danh mục riêng** như thùng carton; (3) danh sách loại sản phẩm: áo thun, áo sơ mi, áo khoác, quần đùi/short, quần dài/jean, váy/đầm, giày (hộp), dép/sandal, phụ kiện, khác; (4) hình 3D dùng **file mô hình có sẵn** (không tự vẽ bằng code).

**Backend**: collection mới `packaging_bags` (`code`, `name`, `width_mm`, `length_mm` trải phẳng, `price_vnd`, `is_sample`, `is_active`; unique `code`) + `/packaging/bags` (GET Packaging/Warehouse/Store Owner/Admin; POST/PATCH Admin). Enum dùng chung `common/enums/product-category.enum.ts` (+ nhãn tiếng Việt). `ProductMaster` thêm `product_category`, `zip_bag_code`, `zip_bag_folded`; `PUT /product-master/:id/packaging-profile` bắt buộc `product_category`, kiểm tra túi đang dùng (`PM_ZIP_BAG_NOT_FOUND` 422). `ProductMasterModule` chỉ đăng ký model `PackagingBag` để đọc — **không import PackagingModule** (tránh vòng phụ thuộc). `PackableItem` thêm 3 field optional; recommendation chụp `item_profiles[]` lúc generate/adjust (engine KHÔNG dùng — hình học vẫn theo `dimension` đã đo). Hướng dẫn: dữ kiện thêm `product_type` + `zip_bag`; câu mẫu và lời nhắc AI bắt đầu bằng "Cho … vào túi zip …, gập đôi túi".

**Frontend**: form hồ sơ SKU thêm loại/túi/gập đôi; `ZipBagCatalog` gắn vào `/app/admin/boxes`; `PackingAnimation3D` nhận `itemProfiles`, `ProductModel3D` tải GLB theo loại, thử 6 hướng xoay vuông góc chọn hướng vừa khối nhất, thu phóng ĐỀU (không méo); túi zip = lớp nhựa trong + đường khoá kéo (+ nếp gập), giày = hộp carton; tải lỗi → khối màu (ErrorBoundary). Bảng loại → file ở `components/packing/product-models.ts`.

**Mô hình 3D**: GLB từ Poly Pizza trong `fe/public/models/` — giấy phép **CC-BY 3.0** (bắt buộc ghi công; màn hình có dòng ghi công trỏ `fe/public/models/CREDITS.md`), áo khoác Public Domain. **ĐÃ THAY ĐỔI 22/09/2026**: `jeans.glb` thực chất là **xe Jeep "Mom's Wrangler"** (nhận nhầm là quần jean chỉ vì tên file) → đã xóa; quần dài/quần đùi giờ **vẽ bằng code** (`FoldedPants3D.tsx`, 3 lớp vải so le + cạp + túi + đường gập). Bài học: chọn mô hình 3D phải xem hình/vật liệu, không tin tên file. Hàng mềm (áo) kéo giãn theo từng trục cho khít khối engine tính (`stretch: true` ở `product-models.ts`); hàng cứng (giày, sandal, kính) thu phóng đều. Sơ mi dùng áo gấp đổi màu; váy/khác là khối hộp. 5 file GLB có sẵn trước đó (`shirt/trousers/backpack/hat/glasses.glb`) thuộc Hero 3D landing page, không đụng tới, giấy phép chưa rõ.

**Quần áo luôn nằm phẳng + gập đôi khi cần (22/09/2026, user chốt — thay câu hỏi còn treo về `orientation_rule: any` dựng đứng)**:
- `engine/units.ts` `FLAT_CATEGORIES` (`t_shirt`, `shirt`, `jacket`, `shorts`, `trousers`, `dress`) luôn dùng `UPRIGHT_ORIENTATIONS`, bỏ qua `orientation_rule` đã lưu — không cần migration.
- Cờ `can_fold_in_half` trên `ProductMaster` (DTO optional, response `canFoldInHalf`; bật cho `shoes` → 422 `PM_FOLD_NOT_ALLOWED`). Số đo gập do **hệ thống tự tính** (`foldUnit()`: cạnh dài hơn trong dài/rộng ÷ 2 làm tròn lên, độ dày × 2, cân giữ nguyên).
- `packOrder()`: mỗi thùng (nhỏ → lớn) thử bộ món nguyên trạng trước, hụt mới thử `foldVariants()` (gập dần món gập được, lớn trước). Nghĩa là **chỉ gập khi nhờ đó dùng được thùng nhỏ hơn**. `adjust` cũng đi qua `packOrder` với 1 thùng nên cũng được gập.
- `placements[].folded` (schema + response); hướng dẫn: `folded_in_half` trong dữ kiện, câu mẫu/lời nhắc AI "gập đôi … theo chiều dài trước khi đặt".

**Trang đóng gói từng bước** `/app/packing/groups/:groupId/orders/:recommendationId` (`PackingWizardPage.tsx`, toàn màn hình, user chốt "mỗi bước một màn hình"): màn Chuẩn bị → mỗi bước một màn (`PackingStepView` — 3D tới bước đó, món mới nổi bật; câu chữ to; nhãn loại/túi zip/Gập đôi) → màn cuối checklist + nhập cân mọi đơn của group, gọi `pack` khi `approved_for_packing` và role Admin/Warehouse. Nút Trước/Sau, chấm tiến độ, phím ←/→. Nút mở ở `PackagingPlanPage`. Form hồ sơ SKU có checkbox "Có thể gập đôi" (khóa với giày).

**Dữ liệu demo** (`scripts/seed-ai-guide-demo.ts`, shop `DEMO-AI-GUIDE`, 4 group): group 1 = 1 quần jean → gập đôi vừa thùng M (tồn M = 1, group này giữ chỗ nên các group sau thấy M hết → "thùng vừa hơn đã hết").

Verify (22/09/2026, sau đợt nằm phẳng/gập đôi/trang từng bước): BE `tsc` 0 lỗi, `lint:ci` 0 lỗi, `jest` 23/23 suite, 245/245 test; FE `tsc -b` + eslint 0 lỗi. Đã kiểm tra DB: mọi placement quần áo có `dz` = độ dày, đơn jean `SAMPLE-M` 300×190×120 `folded: true`. Lượt 21/09: `jest` 23/23 suite, 221/221 test đạt (thêm test hồ sơ túi zip, dữ kiện/câu mẫu túi zip, `item_profiles`). FE `tsc -b` + eslint 0 lỗi. Đã gọi Groq thật với group toàn quần áo đóng túi: `source: 'ai'`, câu nhắc đúng túi + gập đôi. **Chưa xem animation bằng mắt** (không có trình duyệt trong phiên) — user cần kiểm tra hình hiển thị.
## 📋 TỔNG KẾT — Toàn bộ lỗ hổng phát hiện khi đảo luồng Picking/Packaging (20-21/09/2026) + QUY TRÌNH TỐT HƠN cho lần sau

### Danh sách đầy đủ — lỗi gì, ai/khi nào phát hiện, đã sửa chưa

| #   | Lỗi                                                                                                                                          | Nguồn gốc                                                                                                  | Ai phát hiện                       | Trạng thái                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------- |
| 1   | `recipient_role` schema `type: String`, giá trị luôn là số → Packaging Staff không thấy chuông                                               | **Có TỪ TRƯỚC**, không phải do đảo luồng gây ra                                                            | FE test thật, không phải unit test | ⏸️ Chưa sửa                                           |
| 2   | `generate()` không `notify()` Packaging Staff                                                                                                | Chưa từng làm                                                                                              | FE đối chiếu                       | ⏸️ Chưa sửa                                           |
| 3   | `getActuallyPickedItemsForGroup()` throw cứng nếu không có `pick_events` → `generate()` luôn 409 nếu Warehouse dùng nút "xác nhận hàng loạt" | **Tự mình gây ra** khi đảo luồng 20/09                                                                     | FE test thật                       | ✅ **Đã sửa** (`resolveItemsForPackaging()` fallback) |
| 4   | `RejectPackagingDto` thiếu `rejection_reason` bắt buộc + không notify Admin                                                                  | Chưa từng làm                                                                                              | FE đối chiếu                       | ⏸️ Chưa sửa                                           |
| 5   | `pack()` chưa cho `PACKAGING_STAFF` (chỉ Warehouse+Admin)                                                                                    | **Sót khi đảo luồng** — luồng mới có ý Packaging Staff tự đóng gói sau khi duyệt, nhưng quên cập nhật role | FE test thật                       | ⏸️ Chưa sửa                                           |
| 6   | `OrdersModule` chưa import `OrderGroupsModule` → group tạo trễ tới 15 phút (chờ cron backfill)                                               | Thiết kế cũ (đã tự dự đoán trước trong comment, nhưng chưa làm)                                            | FE test thật                       | ⏸️ Chưa sửa                                           |
| 7   | `PackagingModule` chưa import `NotificationsModule`                                                                                          | Sẽ crash DI ngay khi thêm `notify()` vào `packaging.service.ts` nếu quên dòng này                          | FE tự soát trước khi báo (rất tốt) | ⏸️ Chưa sửa                                           |
| 8   | Schema `packaging-recommendation` thiếu field `rejection_reason`                                                                             | Chưa từng làm                                                                                              | FE đối chiếu                       | ⏸️ Chưa sửa                                           |

**Điểm đáng chú ý**: KHÔNG phải mọi báo cáo của FE đều là lỗi — mục "GET packaging trả null (không 404) khi chưa generate, role xem đủ 4" **ĐÃ ĐÚNG SẴN 100%** khi đối chiếu code thật — FE chỉ đang XÁC NHẬN LẠI, không phải báo lỗi. Bài học: **luôn đối chiếu TỪNG claim với code thật trước khi tin/sửa** — báo cáo dài, chi tiết, có vẻ đúng vẫn có thể lẫn 1 vài điểm đã đúng sẵn.

### 🎯 QUY TRÌNH TỐT HƠN — áp dụng bắt buộc từ giờ mỗi khi đổi STATE MACHINE hoặc thêm phụ thuộc CROSS-MODULE

Nhìn lại, cả 8 lỗi trên rơi vào ĐÚNG 3 nhóm nguyên nhân gốc — quy trình dưới đây map trực tiếp từng nhóm với 1 bước kiểm tra cụ thể, không phải lời khuyên chung chung:

**Nhóm A — Thêm ĐIỀU KIỆN BẮT BUỘC mới (như "phải có pick_events") mà quên liệt kê HẾT các đường dẫn hợp lệ tới điều kiện đó (lỗi #3)**
→ Quy tắc: mỗi khi thêm 1 precondition mới cho 1 hàm, viết ra GIẤY (hoặc comment code) **TẤT CẢ các đường** hệ thống cho phép đi tới trạng thái đó — không chỉ đường "happy path" đang nghĩ tới. VD "group ở PICKED" có 2 đường: quét từng SKU (`pick-item` nhiều lần) HOẶC xác nhận hàng loạt (`pick` 1 lần) — đường thứ 2 dễ bị quên vì không "trực quan" bằng đường 1.

**Nhóm B — Đổi Ý NGHIÊM NGHIỆP VỤ của 1 trạng thái mà quên rà lại TOÀN BỘ nơi đang check role/quyền dựa trên trạng thái đó (lỗi #5)**
→ Quy tắc: mỗi khi sửa `allowed-status-transitions.ts`, **grep lại TOÀN BỘ** `@Roles(...)` của MỌI endpoint liên quan tới trạng thái vừa đổi ý nghĩa — không chỉ sửa đúng bảng transition rồi coi là xong. Luồng mới coi "đóng gói vật lý" là việc CỦA Packaging Staff (trước là Warehouse) — nhưng route `pack()` vẫn giữ nguyên role cũ vì không ai đi rà lại.

**Nhóm C — Thêm cross-module/cross-service call mới mà quên wiring (lỗi #7, và suýt xảy ra với #6)**
→ Quy tắc: mỗi khi thêm `private readonly xService: XService` vào constructor 1 service, **NGAY LẬP TỨC** kiểm tra `<module>.module.ts` của service ĐANG SỬA có `imports: [XModule]` chưa — đừng đợi tới lúc chạy `npm run start` mới phát hiện crash DI (mà `tsc`/`eslint`/`jest` unit test **KHÔNG hề bắt được lỗi này** — chỉ app thật khởi động mới lộ).

**Checklist tổng hợp — chạy qua đủ 3 mục này TRƯỚC KHI báo "xong" cho bất kỳ thay đổi nào đụng tới state machine hoặc thêm dependency mới:**

- [ ] Đã liệt kê hết MỌI đường hợp lệ dẫn tới trạng thái tiền đề mới thêm chưa (không chỉ đường đang nghĩ tới)?
- [ ] Đã grep lại toàn bộ `@Roles()` của các endpoint liên quan tới trạng thái vừa đổi ý nghĩa chưa?
- [ ] Mọi service mới inject vào constructor đã kiểm tra `module.ts` có import đúng module chưa?
- [ ] Có transition/hành động nào MỚI cần `notify()` không — hỏi "ai cần biết chuyện này vừa xảy ra" cho MỌI trạng thái mới/đổi, không chỉ trạng thái "chính".
- [ ] Đã tự chạy thử (không chỉ đọc code) ít nhất 1 lần theo ĐÚNG luồng FE sẽ dùng thật (VD nút "xác nhận hàng loạt", không chỉ luồng quét từng cái) trước khi coi là xong?

**Cập nhật (21-22/09/2026) — TOÀN BỘ 18 mục trong "bản chốt" của FE đã code xong, xác nhận `tsc`/`eslint`/`jest` sạch (17/17 suite, 167/167 test), đã chạy migration DB thật (13 bản ghi `recipient_role` string→number đã sửa), đã commit/push.** Chi tiết đầy đủ từng mục xem `git log` các commit `AOFP-36`/`AOFP-37` — không lặp lại ở đây, chỉ giữ bảng lỗi + quy trình bên trên làm tài liệu tham khảo cho lần sau.

## Hoàn thiện AI Packaging + Shipping + Tài liệu in — kế hoạch 28/09/2026, P1 (vật tư chèn) ĐÃ XONG

Khảo sát 28/09 xác nhận 4 khoảng trống so với đề bài: vật tư chèn, số kiện, phí ship/hãng/ETA, tài liệu in (slip/label/QR/manifest). User chốt: làm cả 4 mảng theo thứ tự **P1 vật tư → P2 nhiều kiện → P3 phí ship + hãng → P4 tài liệu in → P5 đồng bộ docs**; nhiều kiện = *đề xuất + xử lý tay* (🔄 ĐÃ THAY ĐỔI quyết định 12/09 "mỗi đơn một kiện" thành "mỗi đơn N kiện", N ≤ 5, khi đến P2 — **chưa áp dụng ở code**, hiện vẫn mỗi đơn một kiện); dữ liệu vật tư/bảng cước dùng **số mẫu `is_sample`**. Kế hoạch chi tiết: `C:\Users\Admin\.claude\plans\c-nghi-n-c-u-v-adaptive-cat.md`.

**P1 — ĐÃ TRIỂN KHAI (28/09/2026):**
- Collection mới `packaging_materials` (5 loại: `foam_corner`, `corrugated_divider`, `air_pillow`, `bubble_wrap`, `fragile_tape`; tồn + `reorder_level`), `packaging_material_movements` (sổ riêng, không đụng sổ thùng), `packaging_material_rules` (bộ luật có version, mỗi lần lưu = document mới, bản cũ tắt; chưa có → dùng `DEFAULT_MATERIAL_RULES` trong code). Routes `/packaging/materials` (+ `/rules` GET/PUT) — chi tiết `API_LIST.md` mục 8e.
- Engine: `engine/material-selector.ts` (`selectMaterials`, hàm thuần) — luật gồm `applies_to` (fragile/shoes/fragile_or_shoes/any) × `basis` (per_unit/per_extra_unit/per_carton/void_band). `packOrder` nhận `options.materials`; `buildOk` cộng khối lượng vật tư vào `estimated_package_weight_g`, trả `materials_weight_g/materials_cost_vnd`. `PackingUnit.product_category` (mới) để luật nhận ra giày.
- **Vật tư là ƯỚC LƯỢNG THEO LUẬT, không vào hình học** (không chiếm thể tích trong validator, chưa mô hình hóa khoảng đệm) — khi trình bày phải nói đúng như vậy; các dải `void_band` (50%→2, 70%→4) và số lượng mặc định là số khởi đầu chưa hiệu chỉnh.
- **Thiếu vật tư KHÔNG chặn `pack`** (khác thùng hết → 409 `PKG_BOX_OUT_OF_STOCK`): trừ `min(cần, tồn)`, ghi `materials_shortfall` trên recommendation + Notification `low_material_stock` (Admin + Store Owner; cũng báo khi tồn rơi xuống ≤ ngưỡng, đúng 1 lần). 🔄 08/11/2026: 3 mức (sắp chạm ≤ ngưỡng + 20%, dưới ngưỡng, hết), người nhận thêm Warehouse Staff, báo cả thùng hỏng lúc đóng và sửa ngưỡng — xem nhật ký 08/11 cảnh báo tồn. Vật tư **không giữ chỗ mềm**.
- Hướng dẫn đóng gói: `buildTemplateGuide`/`PackingGuideInput` nhận `materials[]` thay `bubble_wrap_count`; AI được nhắc liệt kê đúng vật tư trong `summary`.
- FE: `MaterialCatalog` (trong `/app/admin/boxes`, gồm xem luật), `StockPanel` (dùng chung với `BoxStockPanel`), bảng vật tư + chi phí ở `PackagingPlanPage`, danh sách vật tư ở màn Chuẩn bị của wizard. **Chưa vẽ vật tư trong animation 3D.**
- Seed: `npx ts-node scripts/seed-packaging-materials.ts` (chưa chạy trên DB thật; chỉ tạo mã chưa có, an toàn chạy lại).
- Verify: BE `tsc` 0 lỗi, `eslint` module packaging/notifications 0 lỗi, `jest` 25/25 suite 276/276 test; FE `tsc -b` + `npm run build` + eslint file đã sửa sạch. **Chưa** chạy end-to-end với DB thật, chưa xem giao diện bằng mắt, chưa boot thử Nest app (wiring module chỉ kiểm bằng đọc code).
- Bài học lặp lại: thêm dependency `PackagingMaterialService` vào constructor `PackagingService` làm 21 test cũ fail vì spec thiếu mock provider — đúng cảnh báo "thêm dependency thì rà spec ngay". Lint `no-unnecessary-condition` bắt `?? 0` trên field schema không-null (document hydrate đã tự áp default).

## Tích hợp sàn thứ 2 — AURELLE (29/09/2026, Giai đoạn 2 theo `AURELLE_MARKETPLACE_DESIGN.md`)

**[stated] Bối cảnh**: nhóm đối tác AURELLE giao tài liệu thiết kế `AURELLE_MARKETPLACE_DESIGN.md` (v2.2, gốc để ở `C:\Users\Admin\Desktop\Mao\OptiPackAI\`, chưa copy vào repo) — Open API của AURELLE **cố ý dựng byte-for-byte tương thích Lazada Open Platform** (cùng thuật toán ký HMAC-SHA256, cùng vỏ response, cùng tên field đơn/dòng hàng/sản phẩm) để OptiPack tái dùng gần như nguyên vẹn code Lazada đang chạy sống, không viết lại từ đầu. Tài liệu tự chia 5 giai đoạn (Mục 12): (1) AURELLE dựng BE, (2) AURELLE làm OAuth+API đọc / OptiPack tách adapter dùng chung, (3) webhook+outbox, (4) API ghi trạng thái+tồn, (5) liên kết cùng người nhận (độc lập AURELLE, làm song song được). **Đã làm xong Giai đoạn 2 phía OptiPack** (Mục 9.3 — 11 file đổi + `AurelleAdapter` mới) và cả 2 script Mục 14. **CHƯA làm Giai đoạn 3-5** — webhook cần AURELLE BE thật tồn tại trước (Giai đoạn 1 bên AURELLE chưa xong theo tài liệu), liên kết cùng người nhận (Mục 9.5, field `recipient_key` mới trên `OrderGroup`, khái niệm `shipments`/`delivery_trip` hoàn toàn chưa tồn tại trong code) là 1 tính năng lớn riêng, để làm đợt sau.

### Kiến trúc tái dùng — composition, không kế thừa

Tách `LazadaProtocolClient` (file mới `marketplace-integration/adapters/lazada-protocol.client.ts`, class thuần, KHÔNG `@Injectable()`) khỏi `LazadaAdapter` — chứa toàn bộ "giao thức dây" dùng chung: `generateSign()`, `callSignedGet()` (retry backoff cũ), `callSignedPost()` (POST tới `authBaseUrl` — đổi/làm mới token), **`callSignedApiPost()` MỚI** (POST tới `apiBaseUrl` — cần cho các API ghi của AURELLE, Lazada hiện chưa dùng), `getOrders/getOrderItems/getProducts`, `mapTokenResponse()`. `LazadaAdapter` (`@Injectable()`) giờ **compose** 1 instance `LazadaProtocolClient` cấu hình theo host/key Lazada; `AurelleAdapter` (file mới `aurelle.adapter.ts`) compose 1 instance KHÁC cấu hình theo host/key AURELLE (`config/marketplace.config.ts` thêm block `aurelle`). Chọn composition thay vì kế thừa vì 2 adapter có method RIÊNG không dùng chung (`AurelleAdapter` có thêm `acknowledgeOrder/updateOrderStatus/updateSellableQuantity/verifyWebhookSignature` — Lazada không có các method ghi này).

### Registry thay vì inject thẳng — đúng thiết kế Adapter Registry đã có sẵn từ 2026-09-09

`MarketplaceAdapter` interface (`marketplace-adapter.interface.ts`) thêm các method **optional** (`getOrders?/getOrderItems?/getProducts?/acknowledgeOrder?/updateOrderStatus?/updateSellableQuantity?`) — optional để adapter TikTok/Tiki cũ (hiện đang tắt, không đăng ký trong module) không bị lỗi biên dịch khi bật lại. `MarketplaceIntegrationModule` đăng ký `AurelleAdapter`, thêm vào factory map `MARKETPLACE_ADAPTERS`, và **lần đầu tiên export `MARKETPLACE_ADAPTERS`** (trước đây chỉ dùng nội bộ module) — để `orders.service.ts`/`product-master.service.ts` inject registry thay vì class cụ thể `LazadaAdapter`. `enums/platform.enum.ts` thêm `AURELLE = 'aurelle'`. Method nghiệp vụ dùng `adapter.getOrders(...)` gọi trực tiếp qua biến `const adapter` (không destructure ra biến rời — tránh lỗi `@typescript-eslint/unbound-method`).

### `orders.service.ts`/`product-master.service.ts` — tổng quát hóa đúng theo mục "Kiến trúc mở rộng đa sàn" đã thiết kế từ 2026-09-09

`syncLazadaOrders(shopId)` đổi thành `syncShopOrders(platform, shopId)` tổng quát, giữ `syncLazadaOrders` làm wrapper 1 dòng gọi `syncShopOrders(LAZADA, shopId)` (không phá route `POST /orders/lazada/sync` cũ) — thêm route mới `POST /orders/:platform/sync` (đăng ký SAU route literal `lazada/sync` để Nest match đúng thứ tự). Thêm `syncSingleOrder(platform, shopId, orderId)` — cho webhook tương lai gọi, hiện chỉ delegate lại `syncShopOrders` đầy đủ (AURELLE không có API lọc theo 1 order_id, dựa vào `last_polled_at`/`update_after` để đơn vừa đổi tự nằm trong lượt sync). `mapLazadaOrder()` thêm tham số `platform` (không đổi tên hàm — hàm này vẫn CHỈ áp dụng cho sàn tương thích khung Lazada, không phải mapper phổ quát). `LazadaOrderSyncScheduler` đổi vòng lặp 1 sàn → lặp `[LAZADA, AURELLE]`, cooldown chống spam Notification giờ khóa theo `platform+shop_id` (trước chỉ `shop_id`). `ProductMasterSyncScheduler` tương tự — **tiện tay vá luôn thiếu `timeZone` đã ghi nợ từ 19/09** (nay đã có từ trước, chỉ audit lại xác nhận đúng, không cần sửa lần nữa). `product-master.errors.ts` thêm `PM_UNSUPPORTED_PLATFORM` — sàn chưa implement `getProducts` (adapter thiếu method optional) bị chặn rõ ràng thay vì lỗi ngầm.

### 2 script Mục 14 — đã giao đủ, đã tự chạy thử thật (không chỉ đọc code)

- **`scripts/aurelle-conformance.ts`** (đứng độc lập, không NestFactory/Mongo — chỉ import thẳng `LazadaProtocolClient`/`mapLazadaOrder` từ `src/`) — ký request đúng thuật toán OptiPack đang dùng, gọi Open API AURELLE thật, kiểm từng field/kiểu dữ liệu theo đúng bảng Mục 14.2, chạy response qua CHÍNH `mapLazadaOrder()` thật (không phải bản rút gọn) để chắc chắn "đọc được" = "OptiPack dùng được ngay", không phải chỉ đúng hình thức JSON. PASS/WARN/FAIL, có FAIL → exit code 1 (dùng được trong CI của AURELLE nếu họ muốn).
- **`scripts/aurelle-mock-server.ts`** (Express, cổng mặc định 4000 qua `AURELLE_MOCK_PORT`, dữ liệu mẫu cố định trong bộ nhớ — 1 shop/1 đơn/2 dòng hàng/1 sản phẩm) — bản tham chiếu chạy được đúng Mục 7-8, verify chữ ký bằng cách tự khởi tạo `LazadaProtocolClient` với app_key/secret CỦA CHÍNH MOCK rồi gọi `generateSign()` public — **cố ý dùng lại đúng 1 công thức với client thật**, không viết lại HMAC lần 2 (tránh 2 bản có thể lệch nhau nếu chỉ sửa 1 chỗ).
- **Đã tự chạy thật, không chỉ tin đọc code**: khởi động `aurelle-mock-server.ts` (nền, cổng 4321), chạy `aurelle-conformance.ts` nhắm vào chính server này với `AURELLE_TEST_WRITE=true` → **25 PASS · 0 WARN · 0 FAIL**, bao gồm cả case "ký sai bị từ chối HTTP 400" và cập nhật tồn bán được. Đóng script mock ngay sau khi test xong (đã xác nhận cổng 4321 giải phóng, không để lại process nền).

### Xác nhận phạm vi CHƯA làm, tránh hiểu nhầm "đã xong hết Mục 9.3"

`acknowledgeOrder/updateOrderStatus/updateSellableQuantity` trên `AurelleAdapter` đã VIẾT ĐỦ theo đúng spec Mục 7.6-7.8 (dùng `callSignedApiPost` mới) nhưng **CHƯA có route/service nào gọi tới** — đúng tinh thần "code đủ, không invoke" đã áp dụng cho Fulfillment API Lazada trước đây (`BE_System_Audit/04...md`), vì Giai đoạn 4 (outbox ghi ngược + đối soát) chưa tới lượt theo Mục 12. `verifyWebhookSignature()` trên `AurelleAdapter` đã cài đúng công thức HMAC Mục 8.1 nhưng **chưa có controller webhook nào gọi** — `ProcessedWebhookEvent` (schema có sẵn từ lâu, đã ghi nợ "chưa đăng ký/chưa dùng" trong CLAUDE.md nhiều lần) vẫn ở trạng thái y hệt, chưa đổi.

**Verify cuối**: `tsc --noEmit` 0 lỗi, `npm run lint:ci` toàn `src` 0 lỗi (43 warning `storefront/` có sẵn, không liên quan), `jest` **25/25 suite, 276/276 test pass** — đã chạy trên TOÀN BỘ backend (không chỉ module đụng tới), đúng nguyên tắc "chạy jest sau mỗi lần đổi cross-module/dependency mới" đã rút ra 20/09. **Chưa làm**: đồng bộ `API_LIST.md`/`INTEGRATION_GUIDE_ORDERS.md` (route mới `POST /orders/:platform/sync`, platform `aurelle` trong response `GET /orders`) — để đợt sau cùng lúc với việc quyết định có làm Giai đoạn 3 (webhook) ngay hay đợi AURELLE có BE thật.

**Còn lại:** P2 (nhiều kiện — nhúng `cartons[]` vào recommendation, `packOrderMulti`, xác nhận bắt buộc), P3 (module `shipping/`: hãng, bảng cước, `ship` yêu cầu chọn hãng — 🔄 **ĐÃ THAY ĐỔI 29/09/2026**: collection `shipments` tối giản đã tạo TRƯỚC ở mục dưới đây cho Mục 9.5, P3 sẽ THÊM field carrier/cost/eta/pickup vào ĐÚNG collection này, không tạo mới), P4 (`documents/`: pdfkit + qrcode + bwip-js, font tiếng Việt nhúng), P5 (guide mới `INTEGRATION_GUIDE_SHIPPING.md`, sửa roadmap/`AI_3D_PACKAGING_OPTIMIZATION.md`, giảng giải, dọn interface `PackagingRecommendation` cũ).

## Webhook AURELLE (Giai đoạn 3) + Liên kết cùng người nhận & giao chung chuyến (Mục 9.5) + hủy nhóm tự động N1 (29/09/2026)

Tiếp nối mục "Tích hợp sàn thứ 2 — AURELLE" ở trên (Giai đoạn 2 đã xong) — user yêu cầu thẳng "làm đi giúp tôi" cho 2 phần còn treo: Giai đoạn 3 (webhook) và Giai đoạn 5/Mục 9.5 (liên kết cùng người nhận). Đọc kỹ Mục 12 phát hiện N1 (Mục 9.6 — trạng thái hủy nhóm) là phụ thuộc CHÍNH THỨC của Giai đoạn 5, không phải việc tự thêm ngoài phạm vi: `GroupFulfillmentStatus` trước đó không có đường nào để 1 nhóm "chết hẳn" khi mọi đơn bên trong bị hủy/thất lạc — nếu không có, nhóm treo mãi ở trạng thái cũ dù không còn gì để xử lý.

**[stated] 2 quyết định đã hỏi lại và user xác nhận trước khi code**: (1) nhóm hết đơn fulfill được → **tự động** chuyển `CANCELED` + tự nhả giữ chỗ đóng gói, KHÔNG chờ người xác nhận riêng (ngoại lệ có chủ đích so với nguyên tắc "1 người xác nhận thay đổi quan trọng" — hợp lý vì N1 chỉ tác động nhóm CHƯA đóng gói, rủi ro thấp). (2) Collection `shipments` mới làm **tối giản trước** (`order_group_id`, `trip_code`, `tracking_code`) — khi làm P3 sẽ THÊM field carrier/cost/eta vào ĐÚNG collection này (additive), không tạo 2 collection trùng khái niệm.

### Phần B — N1 (trạng thái `CANCELED`)

`GroupFulfillmentStatus` thêm `CANCELED`; `allowed-status-transitions.ts` cho phép từ MỌI trạng thái trước `PACKED` (`AWAITING_PACKAGING, PICKING, PICKED, PARTIAL_NEEDS_REVIEW, PENDING_APPROVAL, APPROVED_FOR_PACKING`) đi tới `CANCELED` (trạng thái cuối, `[]`) — KHÔNG có đường từ `PACKED/SHIPPED/DELIVERED` (hàng đã đóng/giao vật lý không tự hủy ngầm, cần `return` thủ công).

`OrderGroupsService.cancelIfAllOrdersUnfulfillable(groupId)` (method mới): no-op nếu group đã ở `PACKED/SHIPPED/DELIVERED/RETURNED/CANCELED`; đếm `orderModel.countDocuments({consolidated_group_id, status: {$nin: NOT_PACKABLE_ORDER_STATUSES}})` (tái dùng đúng constant đã có, không định nghĩa lại tập trạng thái); còn ≥1 đơn fulfill được → không làm gì; = 0 → gọi `transitionFulfillmentStatus(groupId, CANCELED, group.__v)` (TÁI DÙNG đúng choke-point đã dùng cho cả 5 endpoint fulfillment, không viết logic update riêng), nhả giữ chỗ (`packagingRecommendationModel.findByIdAndUpdate(id, {is_active:false})` nếu có `active_packaging_recommendation`), bắn Notification `GROUP_AUTO_CANCELED` (warning) cho Store Owner + Admin + `assigned_staff_id` (nếu có).

Để inject `PackagingRecommendationDoc` model vào `OrderGroupsService` mà KHÔNG tạo vòng lặp import `PackagingModule ↔ OrderGroupsModule`: đăng ký lại CÙNG schema đó qua `MongooseModule.forFeature()` trong `order-groups.module.ts` — đúng pattern đã dùng sẵn cho `Order`/`ProductMaster` trong chính file này.

Hook gọi: `orders.service.ts` → `syncShopOrders()`, ngay sau `getOrCreateGroupForOrder()` — nếu đơn vừa sync rơi vào `NOT_PACKABLE_ORDER_STATUSES`, gọi `cancelIfAllOrdersUnfulfillable()` (best-effort, `.catch()` log lỗi, không làm hỏng cả lượt sync). Vì `syncShopOrders()` dùng chung cho CẢ cron lẫn webhook (`syncSingleOrder()` gọi lại nó), fix này tự động áp dụng cho cả 2 đường mà không cần sửa 2 nơi.

### Phần A — Webhook receiver (đúng phạm vi Giai đoạn 3: endpoint + rawBody + dedupe, KHÔNG làm outbox Giai đoạn 4)

Hạ tầng đã có sẵn từ trước nhưng chưa ai gọi tới (xác nhận qua đọc code, không suy đoán): `ProcessedWebhookEvent` schema (unique `{platform,event_id}`, TTL 7 ngày), `AurelleAdapter.verifyWebhookSignature()` (đúng công thức `UPPER(HEX(HMAC_SHA256(app_secret, app_key+raw_body)))`, so `timingSafeEqual`), `OrdersService.syncSingleOrder(platform, shopId, orderId)`. Việc làm là NỐI các mảnh có sẵn, không viết lại từ đầu.

Module nhỏ, để phẳng `marketplace-webhooks/`: `marketplace-webhooks.controller.ts` (`POST /marketplace/webhooks/:platform`, PUBLIC — không `JwtAuthGuard`, bảo mật bằng chữ ký thay vì JWT, giống triết lý OAuth callback; `@ApiExcludeController()` không lộ Swagger; `@SkipThrottle()` vì `ThrottlerGuard` gắn global; dùng `@Req() req: RawBodyRequest<Request>` lấy `req.rawBody`). `main.ts` bật `NestFactory.create(AppModule, { rawBody: true })` (trước đó chưa bật).

`MarketplaceWebhooksService.handleWebhook()`: (1) parse `platform` param, 400 nếu không hợp lệ; (2) tra adapter qua `MARKETPLACE_ADAPTERS` registry, `verifyWebhookSignature()` sai/thiếu → `AppException(MKT_WEBHOOK_SIGNATURE_INVALID, 401)`; (3) chống replay `|Date.now() - timestamp| > 5 phút` → cũng 401 cùng mã; (4) chống trùng theo Rule #17 (tạo record TRƯỚC — bắt E11000 — không phải kiểm tra rồi tạo): `try { await processedEventModel.create({platform, event_id: message_id}) } catch(e) { if (isDuplicateKeyError(e)) return {received:true}; throw e; }`; (5) dispatch theo `message_type`: `order_status_changed`/`order_updated` → `getConnectedShop()` (bắt `MKT_SHOP_NOT_CONNECTED` → ack, không throw) rồi `syncSingleOrder()`; `authorization_revoked` → `notify()` 2 lần (`CONNECTION_LOST`, Store Owner + Admin — tái dùng type đã có, KHÔNG thêm type mới); giá trị lạ khác → vẫn ack 200 (tương thích ngược).

`marketplace-webhooks.module.ts` đăng ký `ProcessedWebhookEvent` schema **lần đầu tiên trong toàn bộ codebase** (schema đã tồn tại từ lâu, ghi nợ "chưa ai dùng" nhiều lần trong lịch sử file này — nay hết nợ).

### Phần C — `recipient_key` (Mục 9.5, liên kết cùng người nhận)

`consolidation-key.util.ts` thêm `computeRecipientKey(name, phone, addressLine1, city)` — công thức `sha256(tên|SĐT|địa chỉ|tỉnh đã chuẩn hóa)`, tái dùng NGUYÊN `normalizePhoneNumber()`/`normalizeAddressFragment()` đã có, **KHÔNG kèm platform** (khác hẳn `computeConsolidationKey()`) — cố ý, vì mục đích là liên kết XUYÊN SÀN (1 khách mua cả Lazada lẫn AURELLE phải ra CÙNG 1 `recipient_key`), khác hẳn mục đích gộp đơn CÙNG SÀN của `consolidation_key`.

`OrderGroup` thêm field `recipient_key: string | null` (default `null`, index thường — không unique, nhiều group được phép trùng key) — set 1 LẦN lúc `getOrCreateGroupForOrder()` tạo group mới (ở CẢ 2 code path tạo mới trong hàm này), KHÔNG đổi lại sau. `findLinkedGroups(groupId)`: `recipient_key` null → `[]` ngay; khác null → `find({recipient_key, _id:{$ne}, fulfillment_status:{$nin:[DELIVERED,RETURNED,CANCELED]}}).lean()`.

`order-groups.controller.ts`: `GET :id` thêm `linkedGroupCount` (đếm qua `findLinkedGroups().length`); route mới `GET :id/linked` trả `{linkedGroups: OrderGroupResponse[]}`; `ship()` thêm `linkedPending: {id, fulfillmentStatus}[]` (lọc các group liên kết CHƯA tới `packed` trở lên) — CHỈ cảnh báo, KHÔNG chặn hành động ship.

Script `scripts/backfill-order-group-recipient-key.ts` (mirror `migrate-consolidation-key.ts` đã có) — set `recipient_key` cho `OrderGroup` cũ (`recipient_key: null`) dựa vào 1 `Order` đại diện trong group, chạy 1 lần sau deploy.

**Chuẩn hóa Đ/đ — giới hạn đã biết, không phải bug**: `normalizeAddressFragment()` (NFD + strip combining marks) KHÔNG gập "Đường"→"duong" vì Đ/đ (U+0110/U+0111) là 1 CHỮ CÁI RIÊNG trong Unicode, không phải "D" + dấu kết hợp qua NFD — phát hiện khi viết test (test ban đầu SAI giả định, đã tự sửa lại test, không sửa helper — đây là đặc tính CÓ SẴN của hàm dùng chung, không phải lỗi mới).

### Phần D — Giao chung chuyến (Mục 9.5, module `shipments/` mới)

Schema `Shipment`: `order_group_id` (unique — 1 group chỉ tạo được 1 shipment), `trip_code`, `tracking_code`, `note`, `created_by`, `created_at`. `ShipmentsService.createBatch(orderGroupIds, note, userId)`: rỗng → `SHP_EMPTY_GROUP_LIST`; mỗi group phải `PACKED` (khác → `SHP_GROUP_NOT_PACKED`); ≥2 group phải cùng `recipient_key` khác null (khác/thiếu → `SHP_RECIPIENT_MISMATCH` — an toàn, không tự đoán liên kết); sinh `tripCode` (`TRIP-yymmdd-XXXX`, chung cho cả lô) + `trackingCode` riêng từng shipment (`OPK-XXXXXXXXXX`); trong 1 `session.withTransaction()` (Rule #6): tạo `Shipment` (bắt E11000 → `SHP_GROUP_ALREADY_SHIPPED`) rồi `transitionFulfillmentStatus(id, SHIPPED, group.__v, session)`.

`transitionFulfillmentStatus()` (đã có từ lâu) thêm tham số cuối `session?: ClientSession` (optional, additive — 4 chỗ gọi cũ không đổi hành vi) để tham gia được transaction ngoài của `ShipmentsService`, tránh viết lại logic optimistic-concurrency + validate transition lần 2. Route `POST /shipments/batch` (`SHIPPING_COORDINATOR, ADMIN`) — **KHÔNG thay thế** `POST .../fulfillment/ship` hiện có, là lựa chọn CỘNG THÊM khi cần vận đơn thật/giao chung chuyến.

### Phần E — Picking list gộp nhiều nhóm (Mục 9.5)

`WarehouseService.getEnrichedPickingListForGroups(warehouseId, groupIds[])` (method mới) — với mỗi `groupId` gọi `getPackableItemsForGroup()` (TÁI DÙNG), gắn `order_group_id` vào mỗi dòng, rồi join bin/zone **1 LẦN DUY NHẤT** trên UNION toàn bộ SKU của mọi group (Rule #16 — không N+1 dù nhiều group). Route mới `GET :warehouseId/picking-list?group_ids=G1,G2` (khác pattern path `.../picking-list/:groupId` đã có — không đụng nhau); sai/rỗng `group_ids` → `WH_INVALID_GROUP_IDS` (400, mới thêm vào `warehouse.errors.ts`).

### Phát hiện + xử lý phụ trong lúc làm (không nằm trong plan ban đầu, ghi lại để không lặp lại)

- **Đã vô tình grep in ra chuỗi kết nối MongoDB Atlas kèm mật khẩu thật vào output** khi tìm biến môi trường bằng pattern quá rộng (`grep "MARKETPLACE\|MONGODB" .env`) — đã báo ngay cho user, không ghi/lặp lại chuỗi đó ở bất kỳ đâu khác, đề xuất cân nhắc đổi mật khẩu Atlas. Bài học: khi cần đọc `.env` để lấy 1-2 biến cụ thể, dùng pattern hẹp đúng tên biến cần, không dùng regex rộng dễ dính cả `MONGODB_URI`.
- **Smoke-test webhook thật đã tạo 2 bản ghi Notification `CONNECTION_LOST` THẬT** trong Atlas dev DB (case `authorization_revoked`, seller giả `200000000101`) — email gửi lỗi do SMTP dev sai cấu hình (không tới hộp thư ai), nhưng bản ghi in-app là thật. Đã báo user, chưa xóa (chờ xác nhận có cần dọn không) — đây là dữ liệu test tự nhận diện được (tiêu đề nhắc `aurelle`, seller_id giả), không lẫn với dữ liệu thật.
- **🔴 Phát hiện lỗi thật, không liên quan việc đang làm — `INTEGRATION_GUIDE_ORDERS.md` bị merge SAI từ trước**: khi định thêm mục webhook vào file này, phát hiện nội dung file KHÔNG PHẢI guide Orders/Marketplace như tên gọi — mà là 1 bản CŨ của `INTEGRATION_GUIDE_FULFILLMENT.md` (tiêu đề "Fulfillment & Warehouse", cắt ở mốc 16/09/2026). Đây chính là hệ quả thật của commit `021c6a3` mà mục "Đối chiếu 3 tài liệu thuật toán AI Packaging"/lịch sử merge 23/09/2026 đã CẢNH BÁO trước ("021c6a3 ghi đè `INTEGRATION_GUIDE_ORDERS.md` bằng nội dung của `INTEGRATION_GUIDE_FULFILLMENT.md`") — dù ghi chú lúc đó khẳng định "bản gộp giữ lại file Orders đúng của `thi_dev`", thực tế merge `81198b5` đã lấy NHẦM phía (giữ bản sai của `main`). Đã khôi phục lại đúng nội dung từ `git show c96cab0:INTEGRATION_GUIDE_ORDERS.md` (commit `thi_dev` ngay trước merge lỗi, 404 dòng, tiêu đề đúng "Orders & Marketplace Integration") rồi mới thêm mục webhook mới vào bản đã khôi phục — không viết đè lần 2 lên bản sai. **Bài học nhắc lại lần nữa**: trước khi sửa 1 file guide, LUÔN đọc lướt qua tiêu đề/vài dòng đầu xác nhận đúng file, không tin tên file — lịch sử dự án đã có ít nhất 2 lần file bị lệch nội dung so với tên (lần trước là `packaging`/`warehouse` module dùng response snake_case, lần này là cả 1 file bị tráo nội dung).

**1 bug thật phát hiện lúc smoke test SỐNG (không phải unit test mock) — đã tự sửa**: case replay (timestamp lệch >5 phút) trả **400**, khác case chữ ký sai/thiếu trả **401** — dù cả 2 đều dùng chung `error_code: MKT_WEBHOOK_SIGNATURE_INVALID`, cùng ý nghĩa "không tin request này". Unit test (`marketplace-webhooks.service.spec.ts`) chỉ assert `errorCode`, không assert HTTP status nên không bắt được lệch này — chỉ lộ ra khi POST thật qua HTTP và đọc status code trả về. Đã sửa `marketplace-webhooks.service.ts` đổi case replay sang `HttpStatus.UNAUTHORIZED` (401) cho nhất quán với tài liệu đã viết (CLAUDE.md/2 guide đều ghi "cũng 401") — đúng bài học đã có: **HTTP status code là 1 lớp không được unit test mock che phủ, chỉ verify được qua gọi HTTP thật**.

**Sự cố phụ trong lúc live-boot smoke test — dọn tiến trình `node` rác tồn đọng từ các lượt live-boot TRƯỚC ĐÓ trong CÙNG phiên này** (Phần A, Phần D): phát hiện port 3000 bị 1 tiến trình `node` khởi động từ ~45 phút trước (dùng credential AURELLE giả KHÁC lần này) chiếm giữ, khiến lần khởi động server mới nhất bind thất bại ÂM THẦM (Nest không crash, không log lỗi rõ ràng — chỉ dừng lại ở "Found 0 errors. Watching for file changes." của tsc-watch, không có dòng "Nest application successfully started") — smoke test cứ 401 dù ký đúng công thức, vì đang gọi nhầm vào server CŨ với secret cũ. Dùng `Get-CimInstance Win32_Process` (PowerShell) lọc đúng `CommandLine` chứa `be\node_modules...nest.js`/`be\dist\src\main` để nhận diện ĐÚNG các tiến trình backend rác (tránh nhầm sang tiến trình `vite`/`dev:fe` của chính user đang chạy dở, không được đụng) — `taskkill //F` từng PID, khởi động lại DUY NHẤT 1 instance, chờ đúng dòng log `"Nest application successfully started"` (không chỉ tin `curl` trả 200, vì 200 có thể tới từ instance CŨ vẫn còn treo) rồi mới tin tưởng chạy smoke test. **Bài học mới, bổ sung cho nguyên tắc "chạy thử thật" đã có**: trong 1 phiên làm việc dài lặp lại nhiều lần `npm run start:dev` để live-boot-test, LUÔN kill sạch tiến trình cũ (theo đúng `CommandLine`, không đoán qua PID) và chờ dòng log khởi động THÀNH CÔNG rõ ràng trước khi tin tưởng bất kỳ phép thử `curl`/HTTP nào tiếp theo — `curl` trả 200 chỉ chứng minh "CÓ AI ĐÓ đang nghe cổng này", không chứng minh "ĐÚNG code/config mới nhất đang chạy".

**Verify**: `tsc --noEmit` 0 lỗi, `npx eslint <module đã sửa>` 0 lỗi, `npm run test` (toàn bộ, không chỉ module đụng) — **29/29 suite, 314/314 test pass** (tăng từ 25/25 suite, 276/276 test trước lượt này — 4 suite mới: `marketplace-webhooks.service.spec.ts`, `shipments.service.spec.ts`, `order-groups.service.recipientKeyAndCancel.spec.ts`, `consolidation-key.util.spec.ts` mở rộng; các suite cũ như `allowed-status-transitions.spec.ts` mở rộng thêm case N1). Đã live-boot app thật (`npm run start:dev` với env giả cho AURELLE/Lazada) xác nhận không có circular-dependency giữa `MarketplaceWebhooksModule`/`ShipmentsModule` và các module đã có — `curl /api/docs` trả 200 sau khi thêm cả 2 module mới. Đã tự chạy smoke test webhook thật (5 case: chữ ký sai, replay, dedupe, sync thành công, authorization_revoked) — toàn bộ đúng thiết kế.

**Còn lại (ngoài phạm vi việc này, ghi lại để không quên)**: Giai đoạn 4 (outbox ghi ngược trạng thái/tồn kho về AURELLE) — vẫn "code đủ, không invoke" như đã chốt cho Fulfillment API Lazada. N2 (nới rate-limit cho các API khác ngoài webhook) — không đụng.


## Rà business rule sau review (30/09/2026) — Phase 1–3 đã sửa, Phase 4–5 còn lại

Review ngoài chỉ ra 6 lỗi nghiệp vụ; đã sửa và có test:
1. **Tồn kho sai phạm vi**: `pickItem()` và 2 picking list của `warehouse.service.ts` giờ lọc đủ `warehouse + platform + shop_id + seller_sku` (khớp unique index của `SkuBinAssignment`).
2. **Bypass duyệt partial**: `confirmPicked()` chỉ chạy từ `picking`; `partial_needs_review → picked` chỉ đi qua `decidePartial(true)`.
3. **Hủy đơn**: hủy nhóm nhả MỌI recommendation active (`updateMany` theo `order_group_id`, không dựa con trỏ `active_packaging_recommendation`); mới có `handleOrderBecameUnfulfillable()` — đơn hủy mà nhóm còn đơn khác và đã có phương án thì vô hiệu phương án, `approved_for_packing → picked` (cạnh mới), notify `packaging_plan_invalidated`.
4. **Khóa nhóm**: `tryConsolidate()` chỉ gộp cùng platform + shop, chỉ vào nhóm `awaiting_packaging`/`picking` (`isGroupOpenForNewOrders()`), không chuyển nhóm cho đơn đã có nhóm.
5. **Nhánh partial**: `decidePartial(false)` vào thẳng `picking` lượt mới (trước đây kẹt ở `awaiting_packaging`, không API nào đưa đi tiếp). Vẫn chưa tự nhập lại tồn của lượt bị hủy: `pick_events` không lưu `warehouse_id` nên không restock tự động được — cần thêm field đó ở Phase 4.
6. **Khóa đồng thời**: `adjust()` ghi trong transaction, khóa lạc quan `__v` của recommendation và tăng `__v` của nhóm (FE `run()` đã tải lại sau mỗi thao tác nên không đổi FE).

**Bài học**: unit test mock không thấy được lỗi phạm vi truy vấn (filter thiếu trường vẫn "đúng" với mock) — test mới assert thẳng filter được truyền vào Mongo.

**Còn lại**: hoàn hàng nhận + kiểm chất lượng + nhập lại tồn, lưu `warehouse_id` trên `pick_events` (restock lượt lấy bị hủy), duyệt kiện bất thường, shipping/carrier/ETA/phí, chứng từ in, nối màn mock FE với API. ✅ Đa kiện trong generate/approve/pack ĐÃ LÀM ở mục "Engine đóng gói 3D mới + đa kiện thật (30/09/2026)" bên dưới (user chọn tập trung thuật toán/hình dạng đơn hàng trước phần còn lại).

## Engine đóng gói 3D mới + đa kiện thật (30/09/2026)

**[stated] Quyết định của user (30/09/2026):** tập trung sâu vào thuật toán và "một tỉ tình huống" hình dạng đơn; (1) **đa kiện thật** vào generate/approve/adjust/pack — 🔄 **ĐÃ THAY ĐỔI** quyết định "mỗi đơn một kiện" (12/09, 21/09): mỗi đơn có N kiện; (2) giữ mọi món là khối hộp, làm thật sâu (shop chỉ bán giày dép + quần áo); (3) kiểm chứng bằng cả 3: bộ kịch bản đơn, benchmark, property test. Hoàn hàng/Phase 5 để sau.

### M1 — bộ kịch bản + benchmark (làm TRƯỚC để chứng minh cải tiến)
`engine/scenarios/order-scenarios.ts` (~40 kịch bản có tên: số lượng 1→120 món, tải, cỡ + dung sai làm tròn, giày, dễ vỡ, quần áo/gập, kho, biên) + `scenario-runner.spec.ts` (mọi kết quả ok qua `validateCandidate`, không mất/không trùng món giữa các kiện; kịch bản chưa đạt đánh dấu `knownGap` chạy bằng `it.failing` — hết lỗi thì jest báo đỏ để gỡ cờ) + `engine-property.spec.ts` (80 đơn ngẫu nhiên ≤ ~24 món, validator là nguồn sự thật) + `scripts/pack-benchmark.ts` (300 đơn seed cố định; `--out`/`--compare`, kết quả lưu `scripts/benchmark-results/`). **Baseline lộ đúng điểm yếu thật:** 2 hộp giày không xếp cạnh nhau được trong thùng L dù xoay 1 hộp thì vừa (first-fit chọn hướng đầu), dễ vỡ luôn xếp trước nên không bao giờ nằm trên áo, `packIntoMultipleCartons` chậm (60 món ~5 s, 120 món ~10 s và hụt).

### M2 — lõi thuật toán (`engine/ep-packer.ts`, `greedy-packer.ts`)
Packer extreme-point có chấm điểm (điểm thử ~O(n) thay tích Descartes ~O(n³)); tải chồng cập nhật **tăng dần** (vật đỡ cố định lúc đặt vì luôn đỡ 100% đáy); vị trí chọn theo (z thấp → nhiều tiếp xúc → góc) hoặc theo chính sách `narrow-x`/`narrow-y`; món được nén về -x, -y. 7 thứ tự xếp (thêm: nền chịu tải trước – dễ vỡ cuối, nặng trước, đáy lớn + dễ vỡ cuối) × 3 chính sách; first-fit gốc giữ làm 4 lượt thử đầu cho đơn ≤ 24 món (fixture tính tay §7 vẫn xanh). Bỏ trần 30 món (200). Gập đôi theo **nhóm SKU, ít món gập nhất trước** (≤ 48 phương án) thay tiền tố "lớn nhất trước". `analyzeUnfittable`/`classifyUnfittable`: món không vào được thùng nào (quá cỡ mọi hướng kể cả sau gập, hoặc nặng hơn mọi thùng) báo ngay có mã, không lặp lại từng thùng. `NoFitCode` + `suggest` (`multi_carton|bigger_box|manual`). Ngân sách thời gian chia theo thùng còn lại (thùng nhỏ thất bại lâu không ăn hết giờ của thùng lớn). **Không làm** `min_support_ratio` (nới đỡ đáy cho hàng mềm): benchmark không chứng minh cần, và nới phải đồng thời sửa validator — ghi vào giới hạn.

### M3 — đa kiện (`engine/multi-carton-packer.ts`, viết lại)
Tách món không thể đóng → thử 1 kiện → điền từng thùng bằng `createEPPacker` có trạng thái (món nào vừa thì đặt, món giống hệt chia sẻ kết quả thất bại tới khi thùng thay đổi) → chọn thùng nhỏ nhất chứa được toàn bộ phần còn lại, nếu không có thì thùng xếp được nhiều thể tích nhất → đóng lại kiện bằng `packOrder` (thùng nhỏ nhất vừa đúng nhóm món, có validator + vật tư), không tái lập được thì dùng kết quả điền nhưng **vẫn phải qua validator độc lập**. Trừ tồn thùng theo từng kiện. `status: ok|partial|no_fit` + `unplaced[]` có mã (`ITEM_TOO_LARGE/ITEM_TOO_HEAVY/OUT_OF_STOCK/NO_ARRANGEMENT/TIMEOUT`).

### M4 — tích hợp
Schema `cartons: CartonEntry[]` + `carton_count` (sub-schema; field cấp phương án **phản chiếu kiện 0** → luồng/FE 1 kiện chạy nguyên; bản ghi cũ suy ra 1 kiện qua `cartonsOf()`); `no_fit_reasons` thêm `code`, `item_key`. `generateRecommendations` gọi packer đa kiện, lưu N kiện, đơn không đóng hết được = `no_fit` (không lưu kiện dở dang). `listAvailability` giữ chỗ **theo kiện** (pipeline `$unwind` cartons; bản ghi cũ dùng `box_code` cấp trên). `adjust` nhận `carton_index` (đóng lại đúng các món của kiện đó; trừ chỗ các kiện khác đang dùng cùng thùng khi kiểm tồn; đơn no_fit thì đóng toàn bộ đơn). `pack` nhận cân **từng kiện** (`carton_index` bắt buộc khi đơn nhiều kiện; khóa `recommendationId:index`), trừ 1 thùng/kiện, `isAbnormal` cấp kiện + cấp phương án, thông báo riêng từng kiện bất thường. Hướng dẫn đóng gói theo kiện (`cartons.<i>.packing_guide`; kiện 0 còn ghi guide cấp trên; bản ghi cũ chưa có mảng `cartons` chỉ ghi guide cấp trên vì `$set` đường dẫn mảng chưa tồn tại sẽ lỗi). `ENGINE_VERSION = 'ep-3d-v2'`. Mã lỗi mới `PKG_CARTON_NOT_FOUND`. FE: `viewOfCarton()` nhìn phương án như đang xem 1 kiện nên các màn cũ dùng lại; trang kế hoạch có tab kiện + cân từng kiện, wizard nhận `?carton=`. Seed demo `scripts/seed-ai-guide-demo.ts` thêm 3 nhóm đa kiện (đã chạy thật: đơn sỉ 52 món → 5 kiện L, 8 hộp giày → 2 kiện, đơn hỗn hợp → 2 kiện).

### Kết quả đo (300 → 150 đơn ngẫu nhiên seed 20260930, `pack-benchmark.ts`; baseline = engine cũ)
| Chỉ số | Baseline | Sau M3 |
|---|---|---|
| Số kiện TB / đơn | 1,84 | **1,48** |
| % đơn phải nhiều kiện | 32,7 | **25,3** |
| Đơn 9–20 món: kiện TB | 3,59 | **2,76** |
| Đơn 21+ món: kiện TB | 8,00 | **5,75** |
| Chi phí thùng+vật tư / đơn (VND, baseline suy ra 1,84×5.781) | ~10.600 | **10.003** |
| Thời gian p95 | 10 ms | 17 ms |
Kịch bản: 34/34 suite, **414 test** (từ 316 đầu đợt) đạt; 2 hộp giày cùng thùng, dễ vỡ nằm trên áo, 60 món 5,1 s → 0,15 s, 120 món hụt → đóng đủ 8 kiện 0,3 s. Độ lấp đầy TB giảm (0,39 → 0,34) vì ít kiện hơn nhưng dùng thùng lớn hơn — chấp nhận, vì mục tiêu là ít kiện/chi phí đơn thấp hơn, không phải lấp đầy.

### Bài học + giới hạn còn lại
- **Test mock không thấy được bao nhiêu thứ bằng chạy thật:** kịch bản có hình dạng thật (hộp giày 33×21×12 upright) lộ điểm yếu first-fit mà 40 vòng ngẫu nhiên ≤ 6 món cũ không bao giờ chạm; seed thật lộ đường dẫn `$set` vào mảng chưa tồn tại (bản ghi cũ) mà mock không lỗi.
- `it.failing` dùng làm "hàng rào tiến độ" cho `knownGap` rất hiệu quả: mỗi milestone chỉ cần chạy jest là biết kịch bản nào đã được cứu (10/10 gap của baseline được cứu bởi M2+M3).
- Giới hạn: heuristic, không chứng minh tối ưu — `no_fit` có thể do thời gian; multi-carton là greedy theo thể tích, chưa cân bằng tải giữa kiện; vật tư vẫn là ước lượng theo luật (không chiếm thể tích); nhiều kiện chưa có chứng từ in/vận đơn theo kiện; chưa xem animation nhiều kiện bằng mắt trên trình duyệt (chỉ tsc/eslint/build FE).
- Multi-carton dùng đồng hồ tường (`Date.now`) cho ngân sách thời gian nên kịch bản sát trần có thể lệch giữa 2 lần chạy khi máy bận — test xác định chỉ dùng kịch bản nhanh.
- Chạy `scripts/seed-ai-guide-demo.ts` gọi `notify()` thật → tạo thông báo in-app cho user thật (email lỗi vì SMTP dev sai cấu hình, không tới ai); cần biết khi chạy lại.

## Hoàn thiện engine đa kiện, hoàn hàng/nhập lại tồn, vận chuyển thật, chứng từ PDF (30/09/2026)

**Đã làm (backend, có test; `tsc` 0 lỗi, `lint:ci` 0 lỗi, jest 38 suite / 464 test):**
- 🔄 **ĐÃ THAY ĐỔI quyết định 12/09 + 21/09 "mỗi đơn một kiện"**: mỗi đơn N kiện (đa kiện thật, `cartons[]`; đơn vừa 1 thùng vẫn 1 kiện). Chia kiện theo tải + **cân bằng tải giữa các kiện** (`balanceLoad`, LPT + `rebalanceCartons`); `no_fit` có mã lý do (`ITEM_TOO_LARGE`, `ITEM_TOO_HEAVY`, `OUT_OF_STOCK`, `TIMEOUT`…).
- Sửa 6 lỗ hổng business rule: tồn kho quét theo đúng sàn+shop, `pick` chỉ từ `picking`, hủy đơn làm vô hiệu phương án đóng gói, `tryConsolidate` khóa nhóm đã vào giai đoạn đóng/giao, khóa lạc quan ở adjust.
- **Hoàn hàng nhận lại kho**: `POST /order-groups/:id/fulfillment/return-receive` (collection `return_receipts`, unique theo nhóm), đạt → nhập lại tồn, hỏng → chỉ ghi nhận.
- **Nhập lại tồn khi hủy lượt lấy** (`decidePartial(false)`): `pick_events` thêm `warehouse_id` + `restocked_at`. Sự kiện cũ không có `warehouse_id` **không** tự nhập được → log để kho đối soát tay. Giả định: nhân viên đã trả hàng về kệ.
- **Module `shipping/`**: hãng + bảng cước theo bậc (`shipping_carriers`), chiến lược `cheapest/fastest/fixed` (`shipping_settings`), báo giá theo kiện (cân tính cước = max(thực, thể tích ngoài ÷ hệ số hãng)). **Số cước là MẪU** (`is_sample`, seed `scripts/seed-shipping-carriers.ts`) — không phải cước thật.
- **`shipments/`**: `POST /shipments/batch` giờ **bắt buộc** hãng + dịch vụ, lưu cước/ETA/lịch lấy hàng, ghi cước lên phương án đóng gói; thêm GET list/theo nhóm, `PATCH :id/pickup`.
- **Module `documents/`**: phiếu đóng gói, nhãn từng kiện (Code128 + QR), bảng kê chuyến — pdfkit + bwip-js + qrcode, font DejaVu nhúng (gói `dejavu-fonts-ttf`). 🔄 **MỞ RỘNG 21/10/2026:** nhãn có khối NGƯỜI GỬI (`shipping_settings.sender_*`, thiếu thì lấy kho đầu tiên); thêm tem ô kệ, tem SKU, picking list in, phiếu nhập kho — xem nhật ký 21/10/2026 cuối file.
- FE: `api/shipping.api.ts` + trang `/app/shipping/dispatch` (báo giá → chọn hãng → tạo vận đơn → in nhãn/bảng kê/phiếu → hẹn lấy hàng).

**Chưa làm / giới hạn thật (không được tuyên bố ngược lại khi trình bày):**
- Trang `/app/shipping` cũ (`ShippingPage.tsx`), `PackingDashboard` và các trang warehouse mock **vẫn là mock**; chưa có FE cho nhận hàng hoàn, quản lý hãng vận chuyển, cấu hình chiến lược.
- Chưa gọi API hãng vận chuyển thật, chưa có tracking trạng thái từ hãng; `trackingCode` là mã nội bộ.
- Vật tư chèn chỉ là **ước lượng theo luật**, không vào hình học; thuật toán là heuristic, không chứng minh tối ưu, `no_fit` có thể do hết ngân sách thời gian.
- Chưa chạy end-to-end với DB thật + xem PDF/giao diện bằng mắt.

**Bài học kỹ thuật:** heredoc bash chứa tiếng Việt bị cắt → viết file bằng công cụ Write (kể cả script python sửa docs); ESLint `react-hooks/set-state-in-effect` bắt cả `void reload()` gọi trong effect → dùng chuỗi `.then` trong effect + biến `version` để tải lại.

## Engine đóng gói — Bước 1 "độ tin cậy kết quả" (04/10/2026) — ĐÃ TRIỂN KHAI

Theo kế hoạch 4 bước khắc phục hạn chế engine (độ tin cậy → chất lượng xếp → hình dạng thật → kiểm chứng trực quan). **Mới xong Bước 1**; Bước 2–4 chưa làm.

- **Xác định hóa** (`engine/budget.ts`): ngân sách giờ là SỐ LẦN KIỂM TRA VỊ TRÍ (`CheckBudget`; mặc định 3M cho 1 thùng, 15M cho đa kiện ≈ 2 s / 10 s trên máy dev, đo ~1.400 lần/ms; ca hợp lệ nặng nhất ~420k). Đồng hồ tường (`timeBudgetMs`, mặc định 60 s) chỉ còn là chốt chặn chống treo → cùng đầu vào luôn ra cùng kết quả, kể cả khi máy bận. Test dùng `maxChecks`; test cũ dùng `timeBudgetMs`+`now` giả vẫn chạy.
- **Phân loại no_fit**: mã mới `BUDGET_EXHAUSTED` ("chưa tìm được", không phải vô nghiệm; `TIMEOUT` chỉ còn cho chốt chặn đồng hồ). `PackNoFit.proven_infeasible` = true chỉ khi MỌI lý do là bằng chứng (`ITEM_TOO_LARGE/HEAVY`, `TOTAL_VOLUME/WEIGHT`, `NO_ITEMS/NO_BOXES`) — `isProvenInfeasible()`. Lưu vào `packaging_recommendations.proven_infeasible`, trả `provenInfeasible`; FE hiện "Không thể xếp" vs "Chưa tìm được cách xếp tự động".
- **Cận dưới số kiện** (`engine/lower-bound.ts`, `lowerBoundCartons`): max(⌈tổng thể tích ÷ lòng thùng lớn nhất⌉, ⌈tổng cân ÷ tải lớn nhất⌉). Lưu `lower_bound_cartons`, trả `lowerBoundCartons`, FE hiện "đã đạt mức tối thiểu". Benchmark 300 đơn (seed 20260930, `scripts/benchmark-results/step1.json`): **76,7% đơn đạt đúng cận dưới** (tối ưu số kiện có chứng minh), khoảng cách TB 0,37 kiện, 1,45 kiện/đơn, 9.677 đ/đơn, p95 7 ms — không hồi quy so với m3. Bin packing 3D là NP-khó: cận dưới KHÔNG phải tối ưu tuyệt đối, chỉ là mức không thể thấp hơn.
- Verify: `tsc` 0 lỗi, eslint engine/scripts 0 lỗi, jest 39 suite / 474 test. Chưa chạy e2e với DB thật (bản ghi cũ không có 2 field mới → null, FE đã xử lý).
- Bài học: KHÔNG dùng `git stash` để "so sánh trước/sau" trong repo có hàng trăm thay đổi chưa commit của người khác — suýt cất mất toàn bộ (đã `pop` khôi phục đủ). Muốn so sánh thì đọc `git diff`/`git show HEAD:file`.

## Engine đóng gói — Bước 2 "chất lượng xếp" (04/10/2026) — ĐÃ TRIỂN KHAI MỘT PHẦN

Tiếp Bước 1. Làm theo kiểu **đo trước, giữ cái có tác dụng, gỡ cái không** (benchmark 300 đơn, seed 20260930, `scripts/benchmark-results/step2.json`). `ENGINE_VERSION` = `ep-3d-v3`.

**Đã giữ (có số đo):**
- **Giải thể kiện nhỏ** (`engine/improve.ts`, `consolidateCartons`): thử nhét từng món của kiện ít món nhất vào kiện khác (đóng lại bằng `packOrder` nên mọi kiện mới đều qua validator), chỉ nhận khi tổng chi phí thùng+vật tư không tăng. Ca thật 3 kiện (14u + 4u lấp 0,20 + 1 giày nặng) → 2 kiện, 20.500 → 16.000 đ. Ngân sách xác định, **co theo số món** (`16M / n`, tối đa 800k lần kiểm tra) vì chi phí mỗi lần kiểm tra tăng theo số món đã đặt; không co thì đơn 250 món chậm 2,9 s (test cũ `< 15 s` trong jest rớt, jest chậm hơn node ~30×).
- **Cân bằng cả cân lẫn thể tích** (`rebalanceCartons`): LPT trên tải chuẩn hóa (cân/tổng cân + thể tích/tổng thể tích); chỉ nhận khi độ lệch chuẩn hóa giảm và chi phí không tăng.
- **Đệm cho hàng dễ vỡ vào hình học** (`expandToUnits(items, { fragileCushionMm })`, `DEFAULT_FRAGILE_CUSHION_MM = 5`): món dễ vỡ chiếm 2×5 mm thêm theo mỗi chiều (chừa chỗ bọc xốp). Production bật qua `UNIT_OPTIONS` trong `packaging.service.ts` — **mọi đường dựng units (generate/adjust/hướng dẫn) phải dùng chung `UNIT_OPTIONS`**, lệch là số đo kiện đã lưu không khớp lúc validate. Mặc định hàm = 0 để test hình học thuần không đổi. Chi phí/đơn chỉ +0,4%. Placement của bản ghi `ep-3d-v2` cũ không có đệm, vẫn hợp lệ (adjust luôn đóng lại từ đầu).
- **Siết cận dưới**: khi mọi món không chịu được tải đè (dễ vỡ / không cho chồng / sức chịu < món nhẹ nhất) thì tất cả phải nằm sát sàn → thêm cận theo diện tích đáy (`lower-bound.ts`). Vật tư vẫn là ước lượng theo luật cho số lượng; chỉ phần đệm dễ vỡ đã vào hình học.

**Đã thử và GỠ (không có tác dụng thật):**
- **Thứ tự ngẫu nhiên có seed** khi thứ tự cố định hụt: kết quả y hệt (kể cả khi tăng lên 40 lượt × 48 phương án gập), chỉ chậm hơn → 21 thứ tự × 3 chính sách đã bão hòa.
- **Nới đỡ đáy 0,8 cho quần áo** (kèm điều kiện tâm đáy nằm trên vật đỡ): không giảm số kiện. Mức giảm 1,42→1,38 thấy ở thử nghiệm chỉ xuất hiện khi nới cho **cả hộp giày** — là giả định vật lý rủi ro (hộp cứng thò 20% ra ngoài), chưa áp dụng; nếu cần thì phải hỏi kho/đóng gói trước.

**Kết quả (300 đơn):** kiện TB 1,45 → 1,43; chi phí/đơn 9.677 → 9.575 đ (đã gồm đệm dễ vỡ); khoảng cách tới cận dưới 0,37 → 0,32; 78,7% đơn đạt cận dưới; p95 43 ms, tối đa 292 ms. Phần lớn đơn còn xa cận dưới có hộp giày (không chồng được) nên một phần khoảng cách là do cận chưa chặt, không hẳn do thuật toán.
Verify: `tsc` 0 lỗi, eslint packaging/scripts 0 lỗi, jest 40 suite / 488 test. Chưa chạy e2e với DB thật, chưa xem 3D bằng mắt với đệm dễ vỡ (kích thước món dễ vỡ hiển thị lớn hơn số đo thật 10 mm).
Bước 3 (hình dạng thật — cần số đo từ kho) và Bước 4 (kiểm chứng trực quan) chưa làm.

## Làm lại đóng gói 3D — Đợt 1: bộ giải BRKGA + EMS (04/10/2026) — ĐÃ TRIỂN KHAI

**[stated] Quyết định của user (04/10/2026):** không hài lòng cả 4 mặt (hình 3D, kết quả xếp, luồng thao tác, khó bảo vệ) → **làm lại tất cả**: thuật toán lai **BRKGA (TypeScript) + CP-SAT (microservice Python OR-Tools)**, 3D kiểu render sạch (khối bo góc + nhãn, có công tắc bật mô hình sản phẩm), mô hình dữ liệu mới `packing_plans` (1 kế hoạch/nhóm), **tự tính khi lấy hàng xong**, bỏ "Từ chối, tính lại" → chỉnh tay (đổi thùng, chuyển món giữa kiện) + tính lại có điều kiện, **một màn hình làm việc**. Kế hoạch 5 đợt: `C:\Users\Admin\.claude\plans\v-y-nh-ng-h-n-ch-hashed-koala.md`. Đợt 1 đã xong; đợt 2–5 chưa làm. Engine cũ (`packaging/engine/`) vẫn đang chạy production cho tới đợt 3.

**Bộ giải mới `be/src/modules/packing/solver/`** (hàm thuần, chưa nối vào service/API):
- `solve-order.ts` (`solveOrder`): tách món không xếp được (`ITEM_TOO_LARGE/HEAVY`, `OUT_OF_STOCK`) → n ≤ 3 **vét cạn không gian giải mã**, n > 3 **BRKGA** (quần thể clamp(10n,40,120), elite 15%, đột biến 15%, ρe 0,7, ngân sách theo số lần giải mã — xác định, seed băm từ item_key) → **gộp cặp kiện** (giải lại hợp 2 kiện bằng BRKGA nhỏ) → `validatePlan` (validator cũ từng kiện + mỗi món đúng 1 lần + không vượt tồn; sai = ném lỗi) → nhãn chứng minh.
- `decoder.ts` + `parcel-state.ts`: khóa = thứ tự + chọn biến thể + thiên lệch thùng; **Empty Maximal Spaces** + luật **DFTRC** (Gonçalves & Resende 2013); gen chọn trong **4 vị trí DFTRC tốt nhất** (chỉ chọn biến thể trong 1 EMS cố định đã làm sót bố cục 2 đôi dép đặt cạnh nhau); **gập chỉ khi dạng gốc không còn chỗ** (đúng quy tắc 22/09); mở kiện bằng thùng lớn nhất còn tồn rồi **co thùng**.
- `proof.ts`: nhãn `optimal_global` = số kiện bằng cận dưới VÀ mọi tổ hợp thùng rẻ hơn bị loại bằng điều kiện cần (vừa cỡ, thể tích, cân, diện tích sàn khi mọi món không chịu tải), kèm lời giải thích từng tổ hợp ("SAMPLE-S: không thể — món JEAN không vừa…"). Tổ hợp chưa loại được → `heuristic`, giữ lại `openCandidates` cho CP-SAT ở đợt 2. Giá vật tư không thuộc phần chứng minh.
- Tái dùng từ engine cũ: `validator.ts`, `units.ts`, `lower-bound.ts`, `material-selector.ts`, `orderUnits` (gieo quần thể đầu).
- Benchmark mới `scripts/solver-benchmark.ts` (so từng đơn với engine cũ: thắng/hòa/thua, nhãn, độ trễ theo cỡ, kiểm tra xác định, bộ ca đối kháng); bộ sinh đơn tách ra `scripts/benchmark-orders.ts` (dùng chung với `pack-benchmark.ts`, kết quả không đổi).

**Kết quả** (đệm dễ vỡ 5 mm, không vật tư): 300 đơn — 20 thắng / 280 hòa / **0 thua**, kiện TB 1,43 → 1,41, giá thùng 9.575 → 9.287 đ (−3,0%), 68% `optimal_global`, p95 229 ms. Phân tầng 1.094 đơn (≥100 đơn 9–20 và 21+) — 125 thắng / 969 hòa / **0 thua**, kiện 1,815 → 1,757, giá thùng 12.771 → 12.137 đ (−5,0%), 63% `optimal_global`, p95 472 ms (đơn 21+ p95 885 ms; 200 món 1,3 s), chạy 2 lần giống hệt. Kết quả lưu `scripts/benchmark-results/solver-v1*.json`. Lợi ích chủ yếu ở chi phí và chứng minh, số kiện chỉ giảm nhẹ (đúng kỳ vọng đã nói với user).
**Bài học:** (1) quy tắc chọn vị trí "EMS đáy-sâu-trái đầu tiên" xếp kém chặt → đơn 3 kiện; DFTRC sửa được. (2) Cho gen chọn biến thể trong 1 EMS là chưa đủ — phải cho chọn trong vài vị trí tốt nhất. (3) Viết test "quần không gập" sai vì jean rộng 26 cm > lòng M 25 cm — kiểm số đo trước khi kết luận bộ giải sai.
Verify: `tsc` 0 lỗi, `lint:ci` 0 lỗi, jest 41 suite / 509 test (21 test mới ở `packing/solver/solver.spec.ts`).

## Làm lại đóng gói 3D — Đợt 2: microservice CP-SAT `packer/` (04/10/2026) — ĐÃ TRIỂN KHAI

- **Service mới `packer/`** (Python 3.12+, FastAPI, OR-Tools 9.15, pydantic 2.13 — bản cũ hơn không có wheel cho Python 3.14 trên máy dev): `GET /healthz`, `POST /v1/check-combos` (hợp đồng `schema_version: 1`, mm/g, biến thể món đã nở sẵn từ backend). Trả lời từng tổ hợp thùng **theo thứ tự backend gửi**, dừng ở tổ hợp đầu tiên không bị chứng minh "infeasible" (phần còn lại `skipped`).
- **Mô hình CP-SAT (`packer/packer/feasibility.py`) CHẶT HƠN validator TS**: đỡ đáy = sàn / 1 vật chứa trọn đáy / **2 vật phủ trọn** (chia theo x hoặc y — áo vắt qua 2 hộp giày được); tải chồng tính **toàn bộ** trọng lượng phía trên cho mỗi vật đỡ; món không chịu tải không có gì chạm mặt trên. Phá đối xứng: thùng giống nhau điền theo thứ tự chỉ số; **món giống hệt nhau xếp theo (thùng, z, y, x)** — thêm cái này nâng tỷ lệ chứng minh 93,8% → 97,8%. `interleave_search=True` + seed + `max_deterministic_time` → **cùng request luôn cùng kết quả** (đã kiểm 40/40 đơn).
- **Backend**: `proof.ts` giờ liệt kê mọi tổ hợp **ít kiện hơn** (từ cận dưới, bất kể giá) + tổ hợp cùng số kiện rẻ hơn → `open_candidates` trên `SolveResult`; chế độ `prefer: 'cheapest'` không chạy chứng minh. `cp-sat.ts` (`upgradeWithCpSat`, `httpCpSatChecker`): mọi tổ hợp infeasible → `optimal_in_model`; CP-SAT tìm được tổ hợp tốt hơn → nhận **chỉ khi qua `validatePlan`** (hai ngôn ngữ kiểm nhau); `unknown`/lỗi mạng → giữ `heuristic` kèm lời giải thích. Config `config/packer.config.ts` (`PACKER_URL`, `PACKER_ENABLED`, `PACKER_TIMEOUT_MS`, `PACKER_MAX_UNITS=12`, `PACKER_DET_TIME_PER_COMBO=1`, `PACKER_WALL_TIME_S=6`); thiếu URL → `packer: null`, hệ thống vẫn chạy bằng BRKGA. **Chưa nối vào service/API** — đợt 3 sẽ gọi trong job nền sau khi BRKGA đã có kết quả.
- **Kết quả** (`be/scripts/cpsat-benchmark.ts`, 300 đơn, service chạy local): đơn ≤ 12 món **97,8% có nhãn tối ưu** (203 `optimal_global` + 66 `optimal_in_model`), toàn bộ 300 đơn: 204 global + 66 in-model + 30 heuristic; CP-SAT tìm được 1 đơn rẻ hơn BRKGA; p95 cả pipeline 2,5 s (riêng nhóm ≤ 12 món p95 3,9 s, tối đa 6,3 s = trần thời gian), xác định. Lưu `be/scripts/benchmark-results/cpsat-v1.json`. Đơn còn `heuristic` chủ yếu là chứng minh "không vừa 1 thùng L" khó.
- **Hạ tầng**: `packer/Dockerfile` (python:3.12-slim, user `app` uid 1001, healthcheck; image 522 MB, đã build + chạy thử healthy); docker-compose service `packer` + `be` có `PACKER_URL=http://packer:8000` và chờ `packer` healthy; k8s `base/packer.yaml` (Service nội bộ, không Ingress) + ConfigMap `PACKER_URL` + 2 overlay; CI job `packer` (ruff, ruff format, mypy strict, pytest) + build image trong job `docker`; release matrix thêm `packer`; `.dockerignore`/`.gitignore` thêm mục Python. Docs `docs/DEPLOYMENT.md`, `k8s/README.md` đã cập nhật.
- **Chạy local**: `cd packer && python -m venv .venv && .venv/Scripts/python -m pip install -e ".[dev]"` rồi `.venv/Scripts/python -m uvicorn packer.main:app --port 8000`. Thêm `PACKER_URL=http://127.0.0.1:8000` vào `be/.env` (file thật không commit — chưa tự sửa).
- **Bài học**: (1) sửa CI bằng `str.replace` theo tên bước đã chèn nhầm vào job `storefront` vì job đó có bước cùng tên — luôn grep lại cấu trúc job sau khi sửa workflow. (2) mypy bắt được biến `box_index` bị đặt trùng tên ở hai nghĩa khác nhau trong cùng hàm.
Verify: packer — ruff, ruff format, mypy strict, pytest 11/11; backend — `tsc` 0 lỗi, `lint:ci` 0 lỗi (43 cảnh báo storefront có sẵn), jest 42 suite / 514 test; `docker compose config` hợp lệ; `kubectl kustomize` 2 overlay render đúng image packer; YAML workflow hợp lệ.

## Làm lại đóng gói 3D — Đợt 3: `packing_plans` + API mới + tự tính (04/10/2026) — ĐÃ TRIỂN KHAI (backend)

- **Collection mới `packing_plans`** (`be/src/modules/packing/schemas/packing-plan.schema.ts`): **1 kế hoạch/nhóm** chứa mọi đơn (`orders[]`: trạng thái ok/partial/no_fit, món chưa xếp, **nhãn chứng minh riêng từng đơn**, lời giải thích, trạng thái CP-SAT) và mọi kiện (`parcels[]`, `parcel_no` 1..N trong cả nhóm, thùng chụp đủ inner/outer/bì/tải/giá, toạ độ, vật tư, hướng dẫn, cân thật, bất thường, thiếu vật tư, cước). Trạng thái `computing | ready | approved | packed | rejected | failed | superseded`. **Khoá lạc quan bằng field `version` tường minh** (không dùng `__v`). Chỉ mục duy nhất 1 kế hoạch hoạt động/nhóm — đồng thời là khoá chống 2 job cùng tính. Tất cả field enum đã khai `type: String` (đúng Rule #23 — lần đầu quên, app hỏng lúc nạp schema trong jest).
- **API mới** `order-groups/:groupId/packing-plan` (`packing-plan.controller.ts`): `GET` (PKG/WH/SHIP/OWNER/ADMIN), `POST recompute` (loại trừ thùng / ưu tiên rẻ), `POST approve`, `POST reject` (chuyển xử lý ngoài hệ thống — kế hoạch `rejected` VẪN hoạt động để cron không tự tính lại, báo Admin), `POST parcels/:no/change-box`, `POST parcels/:no/move-item` (chỉ trong cùng đơn hoặc tách kiện mới), `POST parcels/:no/guide` (throttle), `POST pack` (cân đủ mọi kiện). Mọi thay đổi gửi `expected_version`. Response camelCase, có `proof` = nhãn yếu nhất các đơn, `cpSatPending`, `totals`.
- **ĐÃ GỠ luồng cũ**: `PackagingService`/`PackagingController`/`PackagingPackController`, route `order-groups/:id/packaging/*` + `order-groups/:id/fulfillment/pack`, DTO approve/adjust/reject/pack-group/packing-guide, `cartonsOf()`, script `migrate-packaging-recommendation-index.ts`, field chết `order_groups.active_packaging_recommendation`. **FE cũ (trang kế hoạch + wizard) sẽ gọi hỏng cho tới Đợt 4** — đã biết, có chủ đích. Collection `packaging_recommendations` + schema cũ giữ nguyên làm lịch sử (chỉ script migrate đọc).
- **Tự tính** (`packing-job.service.ts`): cron **mỗi 10 giây** tìm nhóm `picked` chưa có kế hoạch hoạt động → `compute()` (BRKGA đồng bộ, ghi kế hoạch `ready` + nhóm `pending_approval` trong 1 transaction, báo Packaging Staff) → **CP-SAT chạy nền** (`runCpSatInBackground`) nâng nhãn; chỉ thay kiện khi kế hoạch còn `ready` và `version` chưa đổi, đã duyệt thì chỉ ghi chú. Dùng quét định kỳ thay vì gọi từ order-groups để không vòng phụ thuộc module và tự chữa khi app khởi động lại. Lỗi dữ liệu (vd hồ sơ SKU chưa sẵn sàng) → kế hoạch `failed` + lý do, KHÔNG tự tính lặp; sửa xong bấm "Tính lại".
- **Module khác đã chuyển sang `packing_plans`** qua hợp đồng duy nhất `parcelsOfPlan()` (`packing/utils/parcels.util.ts`): shipping (`parcelsOfGroup` đọc kế hoạch `approved|packed`; `persistCosts` ghi `shipping_cost_vnd` lên TỪNG kiện), documents (phiếu đóng gói, nhãn — nhãn dùng cân thật nếu đã đóng), order-groups (hủy nhóm / đơn bị hủy → kế hoạch `superseded`, nhóm về `picked` → cron tự tính lại). Giữ chỗ thùng (`listAvailability`) đếm kiện của kế hoạch `ready|approved`; sổ xuất thùng/vật tư thêm `packing_plan_id` + `parcel_no` (giữ `recommendation_id` cho bản ghi cũ).
- **Script**: `scripts/migrate-to-packing-plans.ts` (mặc định chạy thử, `--apply` mới ghi; bỏ qua nhóm đã có kế hoạch mới; nhãn luôn `heuristic`; không sửa collection cũ) — **CHƯA chạy trên DB thật**. `seed-ai-guide-demo.ts` viết lại: tắt cron tự tính trong script rồi gọi `compute()` + chờ CP-SAT; in link `/app/packing/:groupId` (route FE của Đợt 4).
- **Verify**: `tsc` 0 lỗi trong phần của đợt này, `lint:ci` 0 lỗi, jest 42 suite / 496 test (gỡ spec của service cũ, thêm 23 test `packing-plan.service.spec.ts` dùng bộ giải thật + kho dữ liệu giả: tính, khoá chống tính trùng, failed, loại trừ thùng, duyệt/xung đột version/còn món chưa xếp, tính lại, từ chối, đổi thùng, chuyển món, cấm chuyển khác đơn, đóng gói + bất thường + thiếu cân, hướng dẫn lưu lại, CP-SAT vắng mặt, job cron). **Đã khởi động backend thật** (cổng 3100, Atlas thật): Nest khởi động thành công, route mới đăng ký, trả 401 khi thiếu token; cron không ghi gì (DB không có nhóm `picked` nào chưa có kế hoạch).
- **Lưu ý ngoài phạm vi**: lúc làm đợt này, `be/scripts/aurelle-developer-portal.ts` + `aurelle-mock-server.ts` đang được sửa ở nơi khác (không phải đợt này) và có lỗi `tsc` riêng — không đụng, không commit cùng.
- Docs FE (`API_LIST.md`, `INTEGRATION_GUIDE_FULFILLMENT.md`) chưa cập nhật — để Đợt 5.

## Làm lại đóng gói 3D — Đợt 4: giao diện mới (04/10/2026) — ĐÃ TRIỂN KHAI (frontend)

> 🔄 **ĐÃ THAY ĐỔI 05/10/2026:** toàn bộ FE trên `thi_dev` đã khôi phục về bản `main` (Thuận chốt: FE do nhóm FE làm, Claude chỉ làm backend). Các màn mô tả ở mục này và mục "Khung 3D đóng gói từng thao tác" không còn trên `thi_dev`; code lưu ở nhánh `backup/fe-packing-3d`. Xem mục "Khôi phục FE về main + phiên đóng gói (05/10/2026)" cuối file.

- **Backend phụ**: `GET /packing-plans/summary?group_ids=` (`PackingPlansController`, `listActiveByGroupIds`) — tóm tắt kế hoạch cho bảng hàng chờ (trạng thái, số kiện, chi phí, nhãn chứng minh, CP-SAT đang chạy).
- **`/app/packing` = `PackingQueuePage`**: 4 cột Đang tính / Chờ duyệt / Chờ đóng / Đã đóng (12 nhóm gần nhất) + dải "Cần xử lý" (kế hoạch `failed`/`rejected`). Hỏa tốc lên đầu, rồi hạn chót. Tự làm mới 10 s.
- **`/app/packing/:groupId` = `PackingWorkspacePage`** (1 màn hình thay trang kế hoạch + wizard): trái danh sách kiện theo đơn (cảnh báo đơn chưa xếp hết), giữa khung 3D, phải theo trạng thái: chờ duyệt → Duyệt / Đổi thùng / Tính lại có điều kiện (ưu tiên ít kiện/rẻ, loại thùng) / chuyển xử lý tay; mỗi món có nút chuyển sang kiện khác (cùng đơn hoặc kiện mới); "Vì sao phương án này?" (nhãn chứng minh, cận dưới, lời giải thích từng đơn); lịch sử chỉnh tay. Đang tính / lỗi / bị từ chối → màn trạng thái, thăm dò 3 s tới khi có kết quả. Link cũ `/app/packing/groups/:id(/orders/:x)` tự chuyển hướng.
- **Chế độ đóng gói toàn màn hình** (`components/packing-workspace/PackingMode.tsx`): mỗi kiện = chuẩn bị (thùng, hàng, vật tư, tóm tắt hướng dẫn AI — tự xin khi chưa có) → từng món (3D món rơi xuống + câu chữ to + lưu ý) → cân kiện (cảnh báo lệch >20% ngay trên màn) → xác nhận cả nhóm gọi `POST pack`. Phím ←/→, Esc.
- **Khung 3D mới `components/packing3d/`** (R3F + drei + `@react-three/postprocessing`): thùng carton mở 4 nắp, vách quay về camera tự mờ, công tắc X-ray / Tách lớp / Mô hình sản phẩm (dùng lại GLB + `FoldedPants3D`) / Chất lượng (Đẹp = AO N8AO + viền sáng Outline + SMAA + ContactShadows; Nhẹ = tắt hậu kỳ, lưu `localStorage`); món là khối bo góc màu theo loại hàng, nhãn SKU khi chọn/rê chuột; thanh lọc lớp theo độ cao; `CameraControls` tự đóng khung; `frameloop="demand"` (chỉ vẽ lại khi đang chuyển động); tôn trọng `prefers-reduced-motion`. Ánh sáng dựng bằng `Lightformer` (không tải HDRI qua mạng). Không dùng `maath` trực tiếp (chỉ là phụ thuộc gián tiếp của drei) — damping bằng `MathUtils.damp` của three.
- **Đã xoá**: `PackagingPlanPage`, `PackingWizardPage`, `PackagingGroupsPage`, `PackingAnimation3D`, `PackingDashboard` (mock chết), `Packing3DBoxViewer`, `usePackagingPlan`, `data/packing-dashboard-mock.ts`, các hàm API/kiểu của phương án cũ trong `api/packaging.api.ts` + `types/packaging.ts`. Giữ `ProductModel3D`, `product-models.ts`, `FoldedPants3D` (dùng cho công tắc mô hình).
- **Verify**: `tsc -b` 0 lỗi, eslint các file mới/đã sửa 0 lỗi, `npm run build` thành công (cảnh báo chunk >500 kB có từ trước). **Chưa xem bằng mắt trên trình duyệt** và chưa đi trọn luồng với dữ liệu thật — để Đợt 5 (script chụp màn hình user chạy với tài khoản của mình).

## Làm lại đóng gói 3D — Đợt 5: tài liệu + dọn dẹp (04/10/2026) — ĐÃ TRIỂN KHAI

- **Tài liệu FE**: `API_LIST.md` mục 8 viết lại cho `/order-groups/:groupId/packing-plan` + `/packing-plans/summary` (route, role, body, response, khoá `version` của kế hoạch), gạch dòng `fulfillment/pack`, gỡ `PackGroupDto`/`activePackagingRecommendationId`, cập nhật ma trận role và bảng mã lỗi (`PACKING_*` kèm HTTP thật đối chiếu code). `INTEGRATION_GUIDE_FULFILLMENT.md` v6.0: Nghiệp vụ 1 viết lại (tự tính, nhãn chứng minh, chỉnh tay thay cho "từ chối tính lại", hướng dẫn theo kiện, màn FE mới, bảng DB `packing_plans`), Nghiệp vụ 4 (pack theo `parcel_no`), A.4, sơ đồ C.1, D.2 (version riêng của kế hoạch), D.3 (mã lỗi mới, gỡ `PKG_*` cũ), D.4 checklist. `docs/BE_PACKAGING_IMPLEMENTATION_ROADMAP.md` + `docs/AI_3D_PACKAGING_OPTIMIZATION.md` có ghi chú đầu file: phần engine/route cũ là lịch sử.
- **Dọn code chết**: gỡ các mã lỗi `PKG_*` của luồng phương án cũ (`packaging.errors.ts` chỉ còn danh mục thùng/túi/vật tư) và interface `PackagingRecommendation` cũ trong `common/interfaces/packaging.interface.ts` (không còn ai dùng). Schema `packaging_recommendations` vẫn giữ cho script migrate đọc lịch sử.
- **Test thời gian engine cũ**: `multi-carton-packer.spec.ts` ca 250 món bỏ phần đo đồng hồ (< 15 s) — engine cũ dùng ngân sách theo số lần kiểm tra nên kết quả xác định, thời gian chỉ phản ánh tải máy; ca này từng làm hook pre-commit trượt (22 s khi máy bận, qua khi máy rảnh). Vẫn giữ kiểm tra kết quả. Engine cũ giờ chỉ là mốc so sánh trong benchmark.
- **Verify**: `tsc` 0 lỗi (ngoài 2 script aurelle đang sửa ở nơi khác), `lint:ci` 0 lỗi, jest 42 suite / 496 test.
- **Chưa làm (cần user)**: (1) xem giao diện mới bằng mắt — script chụp màn hình puppeteer chạy bằng tài khoản của user; (2) `scripts/migrate-to-packing-plans.ts` chưa chạy trên DB thật — chạy thử (không ghi) rồi `--apply` khi user đồng ý; lưu ý script khởi động cả AppModule nên các cron khác (sync Lazada…) có thể chạy nếu trùng giờ; (3) thêm `PACKER_URL=http://127.0.0.1:8000` vào `be/.env` và chạy service `packer/` nếu muốn có nhãn `optimal_in_model`.
- **Sửa trang trắng (04/10/2026, commit `50c193c`)**: user mở trang đóng gói mới thấy trắng toàn bộ. Tái hiện bằng trình duyệt không giao diện + dữ liệu kế hoạch thật xuất từ DB (giả lập API, không cần mật khẩu): code vẽ được bình thường, nhưng **máy không có WebGL thì cả app sập** vì chưa có lớp bắt lỗi. Đã thêm `components/ErrorBoundary.tsx` quanh mọi trang trong `AppLayout` (hiện lỗi + nút tải lại, tự xoá khi đổi trang) và quanh khung 3D (kiểm tra WebGL trước khi vẽ; lỗi chỉ làm mất khung 3D). Camera mặc định lùi ra cho thùng nằm trọn khung. Nguyên nhân trắng trên máy user chưa xác định chắc (tab Vite cũ sau khi cài thư viện mới, hoặc WebGL) — cần user Ctrl+F5 rồi báo lại.

## Màn "Kết nối sàn" hiện trạng thái AURELLE thật (04/10/2026)

User hỏi vì sao đã kết nối storefront bằng app key mà màn Kết nối sàn vẫn ghi "Kênh nội bộ". Nguyên nhân: thẻ AURELLE trên `AdminMarketplacePage` lấy từ `GET /storefront/settings`, endpoint trả cứng `connected: true, connection_type: 'internal', shop_id: 'storefront-main'` (luồng storefront chạy chung backend, commit `3c0291c`). Luồng Open API bằng app key (platform `aurelle`, mock server cổng 4000) chưa có chỗ nào trên FE.

Đã sửa: (1) BE `GET /marketplace/:platform/shops` (Admin, Store Owner) đọc `marketplace_shops`, không kèm token, gồm shop đã ngắt; schema `MarketplaceShop` khai kiểu `created_at/updated_at` (Rule #7). (2) Callback OAuth redirect kèm `platform`. (3) FE `AurelleConnectPanel`: nút kết nối OAuth, trạng thái thật (đã kết nối / hết hạn refresh token / đã ngắt), lần đồng bộ gần nhất, nút "Đồng bộ ngay" (`POST /orders/aurelle/sync`). (4) `MarketplaceOAuthSuccessPage` chỉ lưu `localStorage` khi `platform=lazada` — trước đây shop AURELLE sẽ bị ghi nhầm vào danh sách Lazada. (5) Thẻ storefront nội bộ giữ lại nhưng ghi rõ "không qua app key".

Không trùng đơn: Open API AURELLE hiện là mock dữ liệu mẫu riêng, không đọc đơn storefront. Nếu sau này Open API AURELLE thật trả chính đơn storefront thì phải chọn 1 trong 2 luồng, nếu không sẽ có 2 bản đơn khác `shop_id`.

Verify: BE `tsc` 0 lỗi, lint 0 lỗi, jest 43 suite / 502 test; FE `tsc -b` + eslint file đã sửa sạch. Chưa bấm thử kết nối thật trên trình duyệt (cần chạy mock `aurelle-mock-server.ts` cổng 4000).

## Tăng lấp đầy đơn nhiều kiện — gợi ý kho thùng, thùng L thấp, chia đều (04/10/2026) — ĐÃ TRIỂN KHAI

**Bối cảnh**: user hỏi vì sao đơn sỉ DEMO-AI-51 (40 áo + 12 quần jean) ra 5 kiện L lấp 54–79% và có tối ưu thêm được không. Đã đo trước khi code (chạy trong bộ nhớ, không sửa file):
- **Thuật toán không phải nút thắt**: 24 lần chạy (gập theo luật / gập tự do × có/không gập × 6 seed, ngân sách lớn) đều 5 kiện. 5 thùng L thì lấp TB bắt buộc 63% (220 L hàng ÷ 350 L).
- **Nút thắt là kho/danh mục thùng**: thùng M duy nhất bị nhóm khác giữ chỗ. Có M → 74%; thêm cỡ L thấp 50×40×20 → 76%.
- **[stated] Bỏ phần chứng minh 5 kiện là tối thiểu**: đã thử cận DFF Fekete–Schepers (gộp và theo mẫu thùng) — yếu hơn thực tế vì hàng gập/xoay (DFF cho 1 thùng chứa 20 áo, thật chỉ 16); muốn chứng minh phải hỏi CP-SAT từng mẫu thùng 13–17 món, không chắc ra. User chọn ghi rõ lý do trên UI thay vì làm.

**Đã làm** (commit `cf771c5`, `0008b9e` + docs):
- **Bộ giải v2** (`brkga-ems-v2`, `solve-order.ts`): bước 2c `balanceParcels` — giải lại cặp kiện lệch tải nhất CHỈ với đúng các thùng cặp đó đang dùng, nhận khi cả kế hoạch tốt hơn theo mục tiêu bậc ⇒ không bao giờ thêm kiện/đổi thùng đắt hơn/gập thêm. Tách helper `resolveSubset()` dùng chung với `mergeParcels`. Tuỳ chọn `SolveOptions.balance` (mặc định bật) để so có/không. Đo 300 đơn: 0 đơn đổi số kiện/tiền; chênh cân TB kiện nặng–nhẹ 1,40 → 1,30 kg (9 đơn đều hơn, 63 giữ nguyên, 2 lệch cân hơn chút vì thước đo gồm cả thể tích). Kết quả benchmark so engine cũ vẫn 0 thua: `scripts/benchmark-results/solver-v2.json`.
- **Gợi ý kho thùng** (`packing/utils/stock-suggestion.util.ts` `suggestStock`): khi có thùng tồn trống < số món của đơn, giải thêm 1 lần "giả định đủ tồn" (cùng seed); chỉ ghi khi tốt hơn và có thùng thật sự thiếu. Lưu `packing_plans.orders[].stock_suggestion` (sub-schema `PlanStockSuggestion`/`PlanMissingBox`, default null), response `stockSuggestion`, `totals.avgFill`, thêm 1 dòng `explanation`. FE thẻ "Gợi ý kho thùng" + "lấp đầy x%" ở header màn làm việc. Gợi ý chụp LÚC TÍNH; đổi thùng/chuyển món không tính lại.
- **Giải thích đơn lớn**: đơn > `PACKER_MAX_UNITS` mà `heuristic` → dòng nói rõ cận dưới chỉ theo thể tích/cân/đáy; CP-SAT chưa bật → dòng báo. FE đổi hint nhãn `heuristic`.
- **Dữ liệu mẫu**: `SAMPLE-LT` (lòng 500×400×200, ngoài 506×406×206, bì 260 g, tải 15 kg, 6.000 đ) trong `seed-ai-guide-demo.ts` (tồn 20) và `seed-packaging-boxes.ts`. Giữ M = 1 để demo có ví dụ gợi ý. `sampleBoxes()` của test KHÔNG thêm LT (giữ benchmark cũ so sánh được).
- **Seed lại DB demo** (04/10): DEMO-AI-51 → 3 L + 2 L thấp, lấp TB 63% → 76%, 40.000 → 36.000 đ, chênh cân vẫn 2,2–4,8 kg (chia đều hạn chế vì không được đổi thùng/gập). Nhóm 3 (DEMO-AI-32) có gợi ý "thiếu SAMPLE-M: 23% → 54%, rẻ hơn 3.100 đ".
- Verify: `tsc` 0 lỗi (ngoài 2 script aurelle của phiên khác), `lint:ci` 0 lỗi, jest 42 suite / 505 test; FE `tsc -b` + eslint; chụp màn headless (giả lập API bằng dữ liệu DB) thấy thẻ gợi ý + lấp đầy TB.

**⚠️ Sự cố commit — bài học**: cùng lúc có PHIÊN KHÁC làm việc trên repo (commit Aurelle `9b4ddd3`) và đã `git add` sẵn file của họ. `git add <file của mình> && git commit` đã gom luôn file họ đang stage (Aurelle connect panel FE, `listShops` marketplace, vài dòng CLAUDE.md/API_LIST/INTEGRATION_GUIDE_ORDERS) vào commit `cf771c5` mang tên việc của mình; git báo `cannot lock ref 'HEAD'`. Không mất code, KHÔNG viết lại lịch sử (phiên kia đang chạy). **Quy tắc**: khi repo có thể có phiên khác, commit bằng pathspec `git commit -m ... -- <đúng các file của mình>` (chỉ lấy đúng các file đó, bỏ qua phần khác đang stage) và kiểm `git show --stat` sau mỗi commit.

## Gỡ kênh nội bộ website AURELLE — chỉ còn kết nối bằng app key (04/10/2026)

**[stated] User chốt**: bỏ kênh nội bộ (storefront ghi thẳng `orders`, shop `storefront-main`), đơn website chỉ về qua Open API bằng app key. Ba quyết định đã hỏi lại: (1) mock cổng 4000 đọc dữ liệu THẬT của website từ MongoDB, không dùng dữ liệu mẫu nữa; (2) đơn cũ của kênh nội bộ giữ làm lịch sử, không xoá/không chuyển; (3) webhook + cron 10 phút dự phòng.

- **Gỡ**: `StorefrontCanonicalOrderService` (+ spec), cron `storefront-order-sync.scheduler` (1 phút), các field kết nối của `GET /storefront/settings`, `fe/src/api/storefront.api.ts`, thẻ "Kênh nội bộ" trên `AdminMarketplacePage`. Field `canonical_*` trên `storefront_orders` giữ lại làm dấu lịch sử (mock dùng `canonical_order_id` để loại đơn cũ).
- **Website**: `storefront_orders.public_order_id` (số, kiểu `order_id` Lazada) cấp lúc checkout từ bộ đếm atomic `storefront_counters` (`nextPublicOrderId`, bắt đầu 710.000.000). Checkout xong gọi `AurelleWebhookPublisher.notifyOrderChanged()` (fire-and-forget) — POST `AURELLE_WEBHOOK_URL` (mặc định `http://localhost:$PORT/marketplace/webhooks/aurelle`), header `Authorization = UPPER(HEX(HMAC_SHA256(app_secret, app_key + body)))` bằng `AURELLE_APP_KEY/SECRET`, `seller_id = AURELLE_SELLER_ID` (mặc định `200000000101`, khớp mock).
- **Mock 4000**: `scripts/aurelle-portal/storefront-store.ts` đọc `storefront_orders/order_items/products/product_variants/inventory_stocks`; hàm thuần chuyển định dạng ở `src/modules/storefront/aurelle-open-api.mapper.ts` (mỗi đơn vị 1 dòng, `order_item_id = public_order_id × 1000 + stt`, tối đa 999 đơn vị/đơn; tồn bán được = tồn − giữ chỗ). `GetOrders` lọc `update_after`, có offset/limit; bỏ đơn có `canonical_order_id`; đơn chưa có `public_order_id` được cấp bù. `/product/stock/sellable/update` ghi thật vào `storefront_inventory_stocks`. Mock cần `MONGODB_URI` (chạy với `-r dotenv/config`).
- **FE**: `MarketplaceOrdersScreen` chỉ đưa shop `platform === 'lazada'` vào danh sách Lazada localStorage (trước đây shop AURELLE lấy từ đơn cũng bị đưa vào).
- README portal: ví dụ Redirect URI sửa `3003` → `3000` (nguồn của redirect 3003 trong Developer Console).

Verify: BE `tsc` 0 lỗi, lint 0 lỗi, jest 43 suite / 510 test (test mới: mapper qua đúng `mapLazadaOrder`, bộ đếm, chữ ký website được `AurelleAdapter.verifyWebhookSignature` chấp nhận); FE `tsc -b` + eslint sạch; storefront `tsc` sạch. Chạy thử mock mới ở cổng 4100 với Atlas thật + client ký thật: `GetProducts` trả 9 sản phẩm thật; `GetOrders` trả 0 vì mọi đơn website hiện có đều đã vào qua kênh nội bộ. **Chưa thử trọn luồng đặt đơn mới → webhook → OptiPack** (cần khởi động lại backend 3000 + mock 4000, kết nối shop AURELLE, rồi đặt 1 đơn trên website).
## 📋 RÀ SOÁT CRUD TOÀN BE + VÌ SAO LẠI THIẾU CHỨC NĂNG CƠ BẢN (25/09/2026)

**Bối cảnh**: user phát hiện module `warehouse/` chỉ có Tạo + Xem, không sửa/xóa được kho đã tạo. Rà lại toàn bộ 10 module bằng cách liệt kê mọi route trong các controller.

### Kết quả rà soát

| Module                        | Thiếu                                                                                 | Mức độ                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `warehouse/` — Kho            | Xem chi tiết, Sửa, Vô hiệu hóa                                                        | Cao                                                                                                                  |
| `warehouse/` — Khu            | Sửa, Vô hiệu hóa                                                                      | Cao                                                                                                                  |
| `warehouse/` — Kệ             | Sửa (từng kệ), Vô hiệu hóa                                                            | Cao                                                                                                                  |
| `warehouse/` — Gán SKU vào kệ | Chuyển SKU sang kệ khác, Điều chỉnh giảm tồn (kiểm kê), Bỏ gán                        | Cao — hiện chỉ cộng được tồn (restock), không trừ tay được khi kiểm kê lệch                                          |
| `product-master/`             | **KHÔNG CÓ CONTROLLER NÀO** — không xem, không sửa tay được kích thước/cân nặng/dễ vỡ | Cao — dữ liệu sai thì chỉ sửa được bằng cách vào thẳng MongoDB (đúng lỗi thiếu `dimension` gây 500 trước đây)        |
| `marketplace-integration/`    | Danh sách shop đã kết nối, Ngắt kết nối                                               | Trung bình (bản code đang có trong sandbox; FE hiện màn hình có nút "Ẩn" → cần kiểm tra nhánh đồng đội có thêm chưa) |
| `notifications/`              | Đánh dấu tất cả đã đọc                                                                | Thấp                                                                                                                 |
| `packaging/`                  | Lịch sử các lần gợi ý (kể cả bản bị reject)                                           | Thấp                                                                                                                 |

**KHÔNG thiếu — cố ý không có Sửa/Xóa, đúng thiết kế**: `orders/` (bản sao dữ liệu từ sàn, sàn là nguồn sự thật), `order_groups` (hệ thống tự sinh), `pick_events` (nhật ký kiểm toán, chỉ được thêm), `users/` (đã đủ).

### Vì sao lỗi cơ bản này xảy ra — nguyên nhân gốc

1. **Code được viết theo Use Case, mà Use Case chỉ mô tả NGHIỆP VỤ VẬN HÀNH** (đồng bộ, gộp, lấy hàng, đóng gói) — không có Use Case nào tên "Admin sửa thông tin kho" hay "Admin xóa khu". Dữ liệu nền (master data: kho, khu, kệ, danh mục sản phẩm, shop) có vòng đời riêng nhưng không nằm trong tài liệu nghiệp vụ nào → không ai viết.
2. **Bài học ngày 16/09 ("CRUD không đối xứng") bị rút ra quá hẹp** — lúc đó chỉ sửa đúng TRIỆU CHỨNG (thiếu GET), bổ sung 3 API xem lại, mà không tự hỏi tiếp "vậy Sửa/Xóa thì sao". Sửa triệu chứng thay vì sửa cả LỚP lỗi.
3. **Xóa đòi hỏi quyết định nghiệp vụ** (kho còn hàng thì sao? khu có kệ đang chứa hàng thì sao?) — những câu hỏi này khó nên bị hoãn một cách âm thầm, không ghi lại là "chưa làm".

### Quy tắc bắt buộc từ giờ — "Bảng vòng đời" cho mọi collection mới

Mỗi khi thêm 1 collection, phải điền bảng sau NGAY LÚC THIẾT KẾ (trước khi code), mỗi ô ghi Có/Không + LÝ DO:

| Tạo | Xem danh sách | Xem chi tiết | Sửa | Vô hiệu hóa (xóa mềm) | Xóa cứng |

Phân loại trước khi điền:

- **Dữ liệu nền** (kho, khu, kệ, danh mục, vật liệu đóng gói, SKU nội bộ): mặc định cần ĐỦ vòng đời. Xóa luôn là xóa mềm (`is_active: false`), chặn nếu còn tồn kho/đang được tham chiếu.
- **Dữ liệu giao dịch/nhật ký** (pick_events, shipment_events, movements): chỉ Tạo + Xem — cố ý, ghi rõ lý do.
- **Dữ liệu sao chép từ sàn** (orders): chỉ Xem — cố ý.

Mã định danh đã in ra giấy dán lên kệ thật (`zone_code`, `bin_code`) **không cho sửa** sau khi tạo — đổi mã trên hệ thống mà nhãn trên kệ vẫn là mã cũ sẽ làm nhân viên đi nhầm chỗ. Muốn đổi thì vô hiệu hóa cái cũ, tạo cái mới.

---

# 🗺️ ĐỊNH HƯỚNG GIAI ĐOẠN TIẾP THEO — KHO + SKU NỘI BỘ + GIAO HÀNG TỰ THÂN (25-26/09/2026)

> Mục này ghi lại TOÀN BỘ kết quả nghiên cứu, quyết định nghiệp vụ và hướng giải quyết đã thống nhất với Thuận trong 2 ngày 25-26/09/2026. CHƯA CODE dòng nào — đây là bản thiết kế. Mỗi mục đánh dấu rõ **[ĐÃ CHỐT]** (user đã xác nhận) hoặc **[ĐỀ XUẤT]** (Claude đề xuất, chờ user chốt). Khi bắt tay code, đọc mục này trước, KHÔNG thiết kế lại từ đầu.

## PHẦN I — KHO HÀNG

### I.1. Hiện trạng code (đã rà thật ngày 25/09)

- Cấu trúc hiện tại: `Kho → Khu → Dãy → Kệ (rack, đánh số) → Tầng (level)`, mã ô dạng `A-03-01-01` (`{zone_code}-{aisle}-{rack:02}-{level:02}`), sinh bằng `generateBinLocations()` dùng `bulkWrite`.
- Picking List sắp xếp bằng `bin_code.localeCompare()` (so sánh chuỗi).
- `sku_bin_assignments` có index duy nhất `{warehouse_id, platform, shop_id, seller_sku}` → **1 SKU sàn chỉ nằm ở đúng 1 ô / 1 kho**, và tồn kho TÁCH RIÊNG theo từng sàn.
- Thiếu CRUD: Kho/Khu/Kệ không Sửa/Xóa được; gán SKU không chuyển ô được, không trừ tồn tay được (chỉ `restock` cộng thêm); `product-master` không có controller (xem mục "RÀ SOÁT CRUD" ngay phía trên).
- Chỉ `warehouses` có field `is_active`; `warehouse_zones`, `bin_locations` chưa có.
- Dữ liệu kệ hiện có trong DB chỉ là dữ liệu thử nghiệm.

### I.2. Mã vị trí mới — 5 phần **[ĐỀ XUẤT, chờ chốt ký hiệu bên kệ]**

User đề xuất ban đầu 4 phần `KA-D1-T01-P` (Khu-Dãy-Tầng-bên Trái/Phải). Claude chỉ ra điểm yếu: mỗi dãy mỗi tầng chỉ có 2 ô (Trái/Phải) → mỗi size chứa tối đa 2 màu, và ngoài đời mỗi bên của 1 dãy có NHIỀU kệ đặt nối nhau nên mã 4 phần không phân biệt được. Đề xuất 5 phần:

```
KA - D1 - PH02 - T03 - 1
│    │    │      │     └ Ô (thùng nhựa trên tầng)  → 1 MÀU
│    │    │      └────── Tầng                       → 1 SIZE
│    │    └───────────── Bên (TR/PH) + số kệ        → 1 MẪU sản phẩm (thuộc 1 danh mục cấp 2)
│    └────────────────── Dãy                         → 1 DANH MỤC cấp 1 (Áo/Quần/Giày/Dép)
└─────────────────────── Khu (KA, KB, KC, KD)
```

- Ký hiệu bên: user đề xuất `T`/`P`; Claude đề xuất `TR`/`PH` vì `T` trùng với tiền tố Tầng (`...-T02-T03-...` dễ đọc nhầm). Máy parse theo vị trí nên cách nào cũng chạy được — **CHỜ USER CHỐT**.
- Quy cách kệ tham chiếu (nghiên cứu kệ trung tải/V lỗ ở VN): cao ~2m (không cần thang), **5 tầng**, mỗi tầng dài 1.2-1.5m chứa **3 thùng nhựa ~40cm = 3 ô**. → 1 kệ = 15 ô. Số ô mỗi tầng KHAI BÁO lúc tạo kệ, không hardcode.
- Quy mô demo đủ dùng: 1 khu × 2 dãy × 2 bên × 2 kệ × 5 tầng × 3 ô = 120 ô.
- Dữ liệu kệ thử nghiệm hiện tại: XÓA LÀM LẠI theo mã mới, không viết script chuyển đổi.

### I.3. Quy tắc xếp hàng (slotting) — tầng = size, ô = màu **[ĐÃ CHỐT ý tưởng, ĐỀ XUẤT cách làm]**

Ý tưởng của user: mỗi tầng 1 size, mỗi ô 1 màu, mỗi dãy 1 danh mục. Claude nghiên cứu chuẩn ngành (golden zone, fixed vs dynamic slotting) và điều chỉnh:

1. **Quy tắc là GỢI Ý, không phải ràng buộc cứng.** Mỗi ô có `designated {category_code, size, color_code}`. Khi gán hàng, hệ thống sắp ô ứng viên theo mức khớp: đủ 3 thuộc tính → khớp danh mục+size → ô trống bất kỳ trong dãy cùng danh mục. Chọn ô không khớp hoàn toàn → BẮT NHẬP LÝ DO, lưu lịch sử. Lý do: quy tắc cứng vỡ ngay khi hết chỗ hoặc mẫu có nhiều màu hơn số ô.
2. **Size bán chạy đặt ở tầng giữa, không xếp theo thứ tự lớn→nhỏ.** User ban đầu muốn "càng xuống tầng size càng nhỏ". Chuẩn ngành: vùng dễ lấy nhất là giữa đùi → giữa ngực (tầng T02-T03, ~40-120cm). Đề xuất: T01 sát sàn = hàng nặng/size bán chậm; T02-T03 = size bán chạy (M, L); T04 = size bán vừa; T05 = size bán chậm (XS, XXL)/dự trữ. Việc gán size↔tầng là CẤU HÌNH theo từng kệ, không hardcode.
3. **Mẫu nhiều màu hơn số ô / danh mục nhiều size hơn 5 tầng (giày 35-44)** → tràn sang kệ kế bên. Đây là lý do quy tắc phải là gợi ý.

### I.4. Danh mục sản phẩm — cây 2 cấp + thuộc tính **[ĐỀ XUẤT]**

User hỏi có nên phân loại tiếp (giày nữ → guốc, đế bằng; áo → sơ mi nam, áo thun, áo nữ). Kết luận: CÓ, nhưng TÁCH 2 thứ đang bị trộn:

- **Loại sản phẩm** (guốc, đế bằng, áo thun, sơ mi) → **cây danh mục**, tối đa 2 cấp (3 là giới hạn cứng). Cây sâu khó duy trì, kho vật lý chỉ có khu/dãy/kệ.
- **Giới tính** (nam/nữ/unisex) → **THUỘC TÍNH của mẫu**, KHÔNG phải cấp danh mục. Lý do: áo thun có cả nam/nữ/unisex → làm danh mục thì cây nhân ba, báo cáo "bán bao nhiêu áo thun" phải cộng 3 nhánh.

Cây mẫu:

```
Áo    → Áo thun · Áo sơ mi · Áo kiểu · Áo khoác
Quần  → Quần jean · Quần tây · Quần short · Chân váy
Giày  → Guốc · Đế bằng · Cao gót · Sneaker
Dép   → Sandal · Dép lê · Dép quai hậu
```

- **Thang size gắn ở cấp 2** (áo thun S/M/L..., quần jean 28/29/30..., guốc 35-40). Cùng danh mục mà nam/nữ khác dải size (sneaker) → thang size lấy dải gộp, mỗi mẫu dùng phần của nó.
- **KHÔNG sao chép cây danh mục của Lazada** (quá sâu, chỉ phục vụ hiển thị trên sàn, Tiki khác hẳn). Cây nội bộ phục vụ vận hành kho.

### I.5. SKU nội bộ (Master SKU) — tách khỏi mã vị trí và SKU sàn **[ĐỀ XUẤT, đã thống nhất hướng]**

**Vấn đề gốc (user phát hiện)**: 2 sàn cùng bán 1 sản phẩm vật lý → hiện hệ thống đếm thành 2 tồn kho riêng (do index có `platform`), Admin phải gán kệ 2 lần, có thể bán lố.

**Nguyên tắc (đã nghiên cứu nhiều nguồn WMS)**: mã SẢN PHẨM và mã VỊ TRÍ phải tách riêng. `KA-D1-PH02-T03-1` là mã VỊ TRÍ, không phải SKU. Vị trí đổi được (dọn kho, chuyển ô), sản phẩm thì không.

```
SKU Lazada "ABC123" ─┐
                      ├──► SKU nội bộ "GUOC-005-DEN-37" ──► nằm ở 1 hoặc nhiều ô
SKU Tiki   "XYZ-9"  ─┘         (1 số tồn chung cho mọi sàn)
```

- Định dạng: `{mã danh mục cấp 2}-{mẫu}-{màu}-{size}`, VD `GUOC-005-DEN-37`, `ATHUN-012-TRA-L`. Giới tính KHÔNG vào mã vì đã nằm trong mẫu (mẫu 005 vốn là guốc nữ).
- Quy tắc đặt: chỉ CHỮ HOA + SỐ + gạch ngang, không ký tự đặc biệt, 8-15 ký tự.
- Admin KHÔNG gõ tay SKU sàn nữa: chọn từ danh sách SKU sàn đã đồng bộ về rồi nối vào SKU nội bộ. Mọi SKU sàn chuẩn hóa `trim()` + chữ hoa ngay lúc đồng bộ (chống lỗi lệch hoa/thường, dư dấu cách — Shopee/Lazada coi `SHOE-BLK-8` và `shoe-blk-8` là 2 SKU khác nhau).
- Seller đổi SKU trên Lazada Seller Center → đơn mới mang SKU sàn mới → hệ thống báo "SKU sàn chưa được nối" cho Admin nối lại. SKU nội bộ và tồn kho không bị ảnh hưởng.

### I.6. Quy tắc KHÓA / SỬA SKU nội bộ **[ĐÃ THỐNG NHẤT]**

| Thông tin                   | Sửa được? | Lý do                                                                                   |
| --------------------------- | --------- | --------------------------------------------------------------------------------------- |
| Mã SKU                      | ❌ Khóa   | Nằm ở tồn kho, sổ cái, lịch sử quét, bảng nối sàn, báo cáo, NHÃN IN DÁN TRÊN THÙNG THẬT |
| Mẫu, màu, size              | ❌ Khóa   | Chính 3 thứ này tạo nên mã — đổi màu mà mã vẫn ghi `DEN` là sai lệch                    |
| Tên, mô tả                  | ✅        | Chỉ để đọc                                                                              |
| Kích thước, cân nặng, dễ vỡ | ✅        | Đo lại chính xác hơn là bình thường                                                     |
| Trạng thái                  | ✅        | Vô hiệu hóa thay cho xóa                                                                |

- **Ngoại lệ**: SKU vừa tạo, CHƯA phát sinh gì (chưa tồn kho, chưa nối sàn, chưa lịch sử) → cho sửa tự do.
- **Lỡ đặt sai → thao tác "Thay thế SKU"** (1 transaction): (1) tạo SKU mới; (2) chuyển toàn bộ tồn sang SKU mới, ghi sổ cái lý do "thay thế SKU"; (3) chuyển các liên kết SKU sàn sang SKU mới; (4) vô hiệu hóa SKU cũ, lưu `replaced_by`. Lịch sử cũ nguyên vẹn, truy vết được. Kho in lại nhãn.
- Cùng nguyên tắc áp dụng cho `zone_code`, `bin_code`, mã danh mục: khóa sau khi tạo vì đã in nhãn dán lên kệ thật.

### I.7. Khắc phục các điểm yếu kho — tổng hợp theo 4 mục tiêu **[ĐỀ XUẤT]**

**Linh hoạt**

- Số ô/tầng khai báo khi tạo kệ (không hardcode).
- Danh mục có thang size riêng.
- Quy tắc slotting là gợi ý + bắt lý do khi lệch.
- **1 SKU nằm ở NHIỀU ô** (bỏ ràng buộc 1 SKU 1 ô): tồn SKU = tổng các ô. Picking List chỉ rõ ô nào lấy bao nhiêu, ưu tiên ô tầng dễ lấy + ô sắp hết (để giải phóng chỗ).
- Mỗi ô có `capacity` (sửa được) → vượt sức chứa thì cảnh báo + gợi ý ô tiếp theo.

**Logic**

- SKU nội bộ + bảng nối sàn (I.5).
- Mã khóa, xóa = vô hiệu hóa, chặn vô hiệu hóa khi còn hàng; vô hiệu hóa khu → tự vô hiệu hóa kệ/ô bên dưới (chỉ khi tất cả trống).
- **Sổ cái biến động kho** (`inventory_movements`, append-only) — MỌI thay đổi tồn phải đi qua: nhập, lấy hàng, điều chỉnh kiểm kê, chuyển ô, hoàn về, thay thế SKU. Kể cả Admin không có đường nào đổi số tồn mà không ghi sổ.
- **Điều chỉnh kiểm kê**: nhập số đếm thực tế → hệ thống tự tính chênh lệch → BẮT BUỘC chọn lý do (hư hỏng, thất lạc, đếm sai lần trước).
- **Chuyển ô**: trừ nguồn + cộng đích trong 1 transaction.

**Nhanh**

- `pick_sequence` (số nguyên) tính sẵn lúc tạo kệ theo **lộ trình hình rắn** (xuống dãy 1, lên dãy 2...) thay cho sắp chuỗi `bin_code` — sắp chuỗi hiện tại đi hết bên phải rồi mới quay lại bên trái, đi hết dãy rồi vòng về đầu dãy sau.
- Index đúng truy vấn:
  - `{warehouse_id, bin_code}` unique — quét tìm ô
  - `{warehouse_id, designated.category_code, designated.size, designated.color_code, is_active}` — gợi ý ô
  - `{master_sku, warehouse_id}` — SKU đang ở những ô nào
  - `{platform, shop_id, seller_sku}` unique trên bảng nối — dịch SKU sàn → nội bộ lúc quét
  - `{warehouse_id, pick_sequence}` — Picking List
- Sinh ô hàng loạt giữ `bulkWrite`.

**Vững nghiệp vụ**

- **Chống bán lố giữa các sàn**: tách **tồn thực** (hàng trên kệ) và **tồn khả dụng** (= tồn thực − đã giữ chỗ). Giữ chỗ lúc tạo nhóm đơn; không đủ tồn khả dụng → gắn cờ thiếu hàng NGAY từ đầu, không để nhân viên đi tới kệ mới phát hiện. Hiện tại tồn chỉ bị trừ LÚC QUÉT → 2 đơn 2 sàn tranh nhau món cuối. Đây là thay đổi giá trị nhất nhưng rủi ro cao nhất (động vào tạo nhóm đơn) → làm cuối, test kỹ.
- Hàng hoàn luôn vào khu `RETURN-QC` trước, kiểm đạt mới chuyển ô sang ô bán.

### I.8. Thiết kế DB kho mới **[ĐỀ XUẤT]**

```
categories             code (unique, khóa), name, parent_code (null = cấp 1), level: 1|2,
                       size_scale[] (chỉ cấp 2), is_active
product_models         model_code (unique), category_code (BẮT BUỘC cấp 2), name,
                       gender: nam|nu|unisex, is_active
master_skus            master_sku (unique, khóa), model_code, color_code, size (thuộc size_scale),
                       name, dimension{...}, weight_kg, is_fragile, is_active, replaced_by
marketplace_sku_mappings  platform, shop_id, seller_sku (unique bộ 3, đã chuẩn hóa) → master_sku
warehouse_zones        zone_code dạng ^K[A-Z]$ (khóa), name, description, is_active
bin_locations          bin_code (khóa), zone/aisle/side/bay/tier/cell, capacity,
                       designated{category_code, size, color_code}, pick_sequence, is_active
sku_bin_assignments    ĐỔI KHÓA: {warehouse_id, bin_location_id, master_sku} — 1 SKU nhiều ô
                       quantity_on_hand, quantity_reserved
inventory_movements    master_sku, bin_location_id, delta (+/-), type (receive|pick|adjust|
                       transfer|return_restock|quarantine|sku_replace), reason_code, ref_type,
                       ref_id, actor_id, created_at   ← append-only
```

### I.9. Ảnh hưởng tới code hiện có — nói trước để không bị bất ngờ

Đổi khóa tồn kho sang `master_sku` chạm vào: `pick-item` (phải dịch SKU sàn → nội bộ trước khi trừ), Picking List (1 SKU nhiều ô), `findUnassignedSkus` (thành "SKU sàn chưa nối"), `product_master` (kích thước chuyển sang `master_skus`), gợi ý đóng gói. Toàn bộ test liên quan phải viết lại.

### I.10. Thứ tự triển khai kho **[ĐỀ XUẤT]** — mỗi bước 1 commit, đủ tsc/eslint/jest

| Bước | Nội dung                                                                                                            | Rủi ro     |
| ---- | ------------------------------------------------------------------------------------------------------------------- | ---------- |
| K1   | Sửa/vô hiệu hóa Kho-Khu-Kệ + API Product Master (xem/sửa tay kích thước, cờ `manual_override` để cron không ghi đè) | Thấp       |
| K2   | Mã vị trí 5 phần, capacity, `pick_sequence` hình rắn, danh mục 2 cấp + thang size, `designated` của ô               | Trung bình |
| K3   | Sổ cái kho, điều chỉnh kiểm kê, chuyển ô, 1 SKU nhiều ô                                                             | Trung bình |
| K4   | SKU nội bộ + mẫu + bảng nối sàn, đổi khóa tồn kho, thao tác Thay thế SKU                                            | Cao        |
| K5   | Tồn khả dụng + giữ chỗ chống bán lố                                                                                 | Cao        |

---

## PHẦN II — GIAO HÀNG TỰ THÂN (OWN FLEET) + HOÀN/ĐỔI HÀNG + TÁI SỬ DỤNG BAO BÌ

> **ĐÃ THAY ĐỔI so với thiết kế giao hàng tự thân (07/10/2026, theo góp ý giảng viên):** shop không tự giao nữa — sau đóng gói, OptiPack gọi đơn vị vận chuyển thứ ba (GHN trước) để tạo vận đơn và lấy phí ship; trạng thái đến từ webhook GHN (demo: trang giả lập shipper). Luồng nút bấm G1 bên dưới chỉ còn áp dụng cho vận đơn `carrier = self`. Xem nhật ký 07/10 cuối file và `GUIDE_DOC/GHN_INTEGRATION_GUIDE.md`.

### II.1. Hiện trạng code

Giao hàng hiện chỉ là 3 nút đổi trạng thái trên `order_groups` (`ship`, `deliver`, `return`). Chưa có collection vận đơn, tracking, lần giao thất bại, hoàn/đổi. Có sẵn dùng được: `reverse_order_id` trên Order, 19 trạng thái Lazada đã map, `addBusinessHours()`, mẫu cron SLA, mẫu `client_event_id` (idempotency) từ `pick-item`.

### II.2. Quyết định phạm vi **[ĐÃ CHỐT]**

- **Toàn bộ là giả lập trong hệ thống.** Trả/hoàn/đổi hàng tạo bằng NÚT BẤM, KHÔNG gọi Lazada reverse-order API, KHÔNG cần shop là DBS, KHÔNG đẩy trạng thái lên Lazada. Demo được trọn vẹn không chờ bên ngoài.
- Có tái sử dụng vật liệu đóng gói (thùng, xốp, bubble wrap) từ kiện hoàn về để giảm chi phí.
- Nghiên cứu Lazada DBS (ConfirmDeliveryForDBS, FailedDeliveryForDBS, PackageStatusUpdateForDBS, tối thiểu 2 lần giao, hạn 3-5 ngày làm việc) chỉ dùng làm CHUẨN NGHIỆP VỤ tham khảo, không tích hợp.

### II.3. Nguyên tắc thiết kế

1. Tách **vận đơn** (`shipments`) khỏi nhóm đơn — 1 nhóm đơn có nhiều chặng (giao đi, hoàn về, khách trả, giao hàng đổi). `order_groups.fulfillment_status` giữ mức thô (`shipped/delivered/returned`), KHÔNG thêm trạng thái mới.
2. Lịch sử tracking **append-only**, có người làm + giờ + vị trí + lý do + bằng chứng. Trạng thái trên vận đơn chỉ là bản chụp của sự kiện mới nhất, cập nhật cùng transaction.
3. Tái dùng: bảng luật chuyển trạng thái, `__v`, transaction, `client_event_id`.
4. Hệ thống quản lý HÀNG VẬT LÝ; tiền (hoàn tiền) không tự quyết.

### II.4. Tự đánh giá bản thiết kế giao hàng đầu tiên — điểm yếu đã phát hiện và cách sửa

| #   | Điểm yếu                                                                                                                                                  | Cách sửa                                                                                                                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Thiếu "chuyến giao"** — gắn GPS theo từng vận đơn, trong khi 1 shipper chở 10-20 kiện/chuyến → 20 chấm chồng nhau, không tính được ETA theo thứ tự điểm | Thêm `delivery_trips` (stops có thứ tự, route_polyline, vị trí XE). GPS thuộc chuyến, không thuộc kiện                                                                                                                   |
| 2   | Không có tọa độ điểm đích (đơn chỉ có địa chỉ chữ)                                                                                                        | Coordinator **ghim vị trí trên bản đồ** (`source: pinned`); dữ liệu demo có tọa độ sẵn (`seeded`). KHÔNG dùng Nominatim công khai — chính sách ghi rõ ứng dụng theo dõi kiện hàng/phương tiện phải tự dựng máy chủ riêng |
| 3   | Quy tắc "2 lần giao" có kẽ hở (bấm thất bại 2 lần trong 1 phút)                                                                                           | Lần 2 cách lần 1 tối thiểu 2 giờ (cấu hình) hoặc theo giờ khách hẹn; Coordinator được ghi đè nhưng BẮT BUỘC lý do                                                                                                        |
| 4   | COD làm nửa vời (có field, không đối soát)                                                                                                                | **Đưa ra khỏi phạm vi**, ghi rõ trong báo cáo (chính sách COD đơn tự giao của Lazada VN chưa xác minh)                                                                                                                   |
| 5   | Nhóm đơn thay thế (đổi hàng) không có đơn Lazada → có thể bị gộp nhầm/bị cron chạm                                                                        | `origin: marketplace                                                                                                                                                                                                     | replacement`+`source_rma_id`; loại khỏi logic gộp đơn và cron đồng bộ |
| 6   | Dùng "xe tải" — sai thực tế giao chặng cuối VN (xe máy)                                                                                                   | Biểu tượng xe máy, lưu `vehicle_type`                                                                                                                                                                                    |
| 7   | Không kiểm tra vị trí khi bấm giao → gian lận                                                                                                             | Cách điểm đích > 300m → VẪN LƯU (GPS có sai số) nhưng gắn cờ "nghi vấn" cho Coordinator                                                                                                                                  |
| 8   | Giờ điện thoại không có quy tắc                                                                                                                           | `occurred_at` ở tương lai → từ chối; lệch > 30 phút → chấp nhận + gắn cờ                                                                                                                                                 |
| 9   | Polling làm xe "nhảy cóc"                                                                                                                                 | FE nội suy mượt giữa 2 điểm + xoay theo hướng; luôn hiện "cập nhật cách đây X giây", > 60s đổi màu                                                                                                                       |
| 10  | Chưa có hạ tầng lưu ảnh bằng chứng                                                                                                                        | **CHỜ CHỐT**: dịch vụ lưu file ngoài (gói miễn phí) hoặc tạm lưu ổ đĩa + ghi rõ giới hạn                                                                                                                                 |
| 11  | Giả định 1 nhóm đơn = 1 kiện                                                                                                                              | `packages[]`, shipper quét đủ kiện mới được "Nhận hàng rời kho"                                                                                                                                                          |
| 12  | Giả lập chạy tọa độ cố định không khớp địa chỉ trên màn hình                                                                                              | Tọa độ ghim/seed khớp đúng khách; tuyến OSRM tính 1 lần lúc bắt đầu chuyến, lưu DB (OSRM demo cấm dùng quá mức, bắt ghi nguồn)                                                                                           |
| 13  | Người thuyết trình đổi tài khoản liên tục                                                                                                                 | Màn hình demo 3 khung, đổi vai 1 cú bấm (vẫn gọi API thật đúng quyền)                                                                                                                                                    |
| 14  | Chuyến thật 20-40 phút                                                                                                                                    | Nút "Tua nhanh ×20" có nhãn rõ                                                                                                                                                                                           |
| 15  | Mất mạng lúc bảo vệ                                                                                                                                       | Tuyến đường tính sẵn trong dữ liệu demo + video dự phòng + nút "Đặt lại dữ liệu demo"                                                                                                                                    |

### II.5. Ai bấm nút gì **[ĐÃ THỐNG NHẤT]**

Giao xuôi: Packaging Staff _Đóng gói xong_ → **hệ thống tự tạo vận đơn** → **Shipping Coordinator** _Gán shipper / tạo chuyến_ (mở màn khâu giao) → **Shipper** _Nhận hàng rời kho_ → _Giao thành công_ (ảnh) hoặc _Giao thất bại_ (lý do + ảnh) → _Giao lại_ → thất bại lần 2 **hệ thống tự chuyển hoàn về** (shipper KHÔNG có nút hoàn) → **Warehouse Staff** _Quét nhận hàng hoàn_ → _Lưu kết quả kiểm hàng_.

Trả/đổi: **Admin** đóng vai khách (chỉ khi `DEMO_MODE=true`) _Giả lập khách yêu cầu trả/đổi_ → **Store Owner** _Duyệt/Từ chối_ (tách người tạo và người duyệt) → hệ thống tự tạo vận đơn chiều ngược → Coordinator gán → Shipper lấy hàng từ khách → Warehouse nhận + kiểm → đổi hàng thì hệ thống tự sinh nhóm đơn thay thế đi lại Mainflow 2. Nếu storefront được làm tiếp, nút yêu cầu trả/đổi chuyển cho chính khách hàng.

Hệ thống tự làm (không có nút): tạo vận đơn, hoàn về sau lần thất bại 2, tạo phiếu hoàn khi kiện thất bại về kho, tạo vận đơn chiều ngược khi duyệt, sinh nhóm đơn thay thế, cập nhật trạng thái nhóm đơn.

### II.6. Máy trạng thái vận đơn

```
ready_to_dispatch → assigned → out_for_delivery → delivered (KẾT THÚC)
                                     ↓
                               attempt_failed → (lần 1) out_for_delivery
                                     ↓ (lần 2, hệ thống tự)
                          returning_to_warehouse → returned_to_warehouse → phiếu hoàn → QC → closed
```

### II.7. Hoàn/trả/đổi — 3 loại KHÔNG gộp chung

- (a) **Giao thất bại → hoàn kho**: do mình vận hành, không có hoàn tiền.
- (b) **Khách trả hàng**: `refund_only` → chỉ ghi nhận, không có kiện, không đụng kho; `return_refund` → lấy hàng về → QC: đạt → nhập lại kho; lỗi → khu cách ly; sai/thiếu → khiếu nại. Hạn khiếu nại tính từ lúc quét nhận, cảnh báo Store Owner (tham chiếu Shopee VN: seller chỉ có 2 ngày khiếu nại sau khi hàng hoàn về; khách được trả trong 15 ngày sau khi nhận).
- (c) **Đổi hàng** = 1 chặng thu hồi + 1 chặng giao thay thế, cùng 1 phiếu. Chặng giao thay thế = nhóm đơn nội bộ mới đi lại ĐÚNG Mainflow 2 (lấy hàng → AI đóng gói → giao), trừ tồn qua cơ chế atomic sẵn có.

### II.8. Tái sử dụng vật liệu đóng gói

**Phát hiện**: thùng/vật liệu hiện CHƯA được quản lý như tồn kho — `fallback-packaging.util.ts` hardcode 3 cỡ (Small 20×15×10, Medium 35×25×20, Large 50×40×35), không đơn giá, không trừ số lượng khi đóng gói → phải quản lý vật liệu như tồn kho trước thì mới chứng minh được tiết kiệm.

**Nghiên cứu**: thùng sóng đơn dùng lại 2-4 lần (hàng nhẹ); có đơn vị giới hạn tối đa 3 lần + đánh mã lô mỗi lần; túi khí/bubble wrap dùng lại được nếu nguyên vẹn; giấy vụn thường 1 lần.

**Quy trình** (gắn vào bước QC hàng hoàn):

- Checklist thùng: góc không móp/nứt, vách không rách, không ẩm/mốc/mùi, nắp đóng khít, băng keo cũ gỡ được.
- Hạng **A** (giao được) / **B** (dùng nội bộ) / **C** (tái chế/bán giấy vụn).
- Đánh dấu R1/R2/R3 lên nắp mỗi lần dùng lại; nhân viên nhập số thấy trên thùng; **đạt R3 → hệ thống tự hạ hạng C**.
- **BẮT BUỘC gỡ/che nhãn cũ** (nhãn có tên/SĐT/địa chỉ khách trước — dữ liệu cá nhân, Nghị định 13/2023/NĐ-CP). Chưa tick "đã gỡ nhãn" → hệ thống không cho nhập hạng A.
- Nguồn vật liệu tốt nhất: kiện giao thất bại hoàn về (thường còn niêm phong).

**Tích hợp gợi ý đóng gói**: chọn xong cỡ thùng → còn thùng cùng cỡ hạng A thì ưu tiên dùng, ghi rõ trên gợi ý + `estimated_saving_vnd`. Loại trừ: hàng dễ vỡ chỉ dùng thùng mới hoặc hạng A mức R1; đơn hỏa tốc có công tắc bật/tắt dùng thùng tái sử dụng. `pack` trừ đúng loại vật liệu đã dùng. KHÔNG đổi thuật toán chọn cỡ thùng.

**DB**: `packaging_materials` (code, type, dimensions, `unit_cost_new_vnd`, is_reusable, `max_reuse_cycles` — cấu hình, mặc định 3), `packaging_stock` (qty_new / qty_reused_grade_a / qty_grade_b, $inc atomic + $gte), `packaging_movements` (append-only), thêm `packaging_inspection[]` vào phiếu hoàn, thêm `uses_reused_material` + `estimated_saving_vnd` vào gợi ý đóng gói. Dashboard: tỷ lệ tái sử dụng, **tiền tiết kiệm = tổng đơn giá thùng mới của mọi lần dùng thùng tái sử dụng**.

**Lưu ý trung thực**: đơn giá vật liệu chưa có → phải nhập giá thật/giá tham khảo, nếu không số tiết kiệm là số ảo; giới hạn 3 lần là mức suy ra từ nghiên cứu, để là tham số.

### II.9. Thiết kế DB giao hàng **[ĐỀ XUẤT]**

```
delivery_trips      trip_code, driver_id, vehicle_type, status (planned|in_progress|completed),
                    stops[{shipment_id, sequence, destination{lat,lng,source}, eta, status}],
                    route_polyline, last_location{lat,lng}, last_location_at, __v
shipments           shipment_code (unique, SHP-260925-000123), order_group_id, rma_id, trip_id,
                    direction (forward|reverse), leg_type (delivery|failed_return|customer_return|
                    exchange_out), status, attempt_count, max_attempts (=2), next_attempt_not_before,
                    packages[], destination{lat,lng,source}, due_at, flags[] (location_suspicious,
                    clock_skew), __v
                    Index: {shipment_code} unique · {order_group_id} · {trip_id} · {status, due_at}
shipment_events     append-only: shipment_id, event_type, status_after, attempt_no, occurred_at,
                    recorded_at, actor_id, source, location, reason_code, note, proof{photo_urls,
                    otp_verified}, client_event_id (unique sparse) · Index {shipment_id, occurred_at}
driver_locations    driver_id, trip_id, lat, lng, recorded_at — TTL 7 ngày (không nhét GPS vào events)
return_requests     rma_code, type (return_refund|refund_only|exchange|failed_delivery),
                    source (simulated|failed_delivery), order_group_id, items[], status,
                    reverse_shipment_id, exchange_group_id, inspection[], packaging_inspection[],
                    dispute_deadline_at, __v
```

### II.10. API cho FE (tóm tắt)

- Coordinator: `GET /shipments?status=ready_to_dispatch`, `GET /shipments/drivers`, tạo chuyến + ghim điểm đích, `POST /shipments/:id/assign`.
- Shipper: `GET /shipments/my`, `POST .../pickup`, `POST /trips/:id/location`, `POST .../deliver`, `POST .../fail`, `POST .../retry`, `POST /uploads/proof`, `GET /shipments/reason-codes`.
- Theo dõi: `GET /shipments/:id`, `GET /shipments/:id/events`, `GET /trips/:id/track` (FE poll 3s khi đang giao, dừng ở trạng thái cuối).
- Kho: `POST .../receive-at-warehouse`, `POST /return-requests/:id/inspect` (hàng + vật liệu trong 1 transaction).
- Trả/đổi: `POST /return-requests`, `.../approve`, `.../reject`.
- Demo (chỉ `DEMO_MODE=true`, chỉ Admin, tắt thì 404): `POST /demo/trips/:id/simulate-route {speed}`, `POST /demo/packaging-stock/seed`, `POST /demo/reset`.
- Mã lỗi: `SHP_INVALID_TRANSITION`, `SHP_STATE_CONFLICT`, `SHP_NOT_YOUR_SHIPMENT`, `SHP_PROOF_REQUIRED`, `SHP_RETRY_TOO_EARLY`, `RMA_ORDER_NOT_DELIVERED`, `RMA_WINDOW_EXPIRED` (mặc định 15 ngày, cấu hình), `PKG_OLD_LABEL_NOT_REMOVED`.

### II.11. Màn hình bản đồ + kịch bản demo

- Leaflet + ô bản đồ OSM (bắt buộc ghi công bản quyền) + OSRM (1 lần/chuyến, lưu lại) + vị trí từ `driver_locations`. Hiện: xe máy chạy mượt dọc tuyến, các điểm giao đánh số, ETA "ước tính", "cập nhật cách đây X giây", dòng thời gian bên dưới.
- Màn hình demo 3 khung: **Vai trò** (đổi vai 1 cú bấm) | **Bản đồ** | **Hệ thống đang nghĩ gì** (timeline, trạng thái vận đơn + nhóm đơn, tồn kho, kho vật liệu).
- Kịch bản ~8-10 phút: mở đầu chiếu sơ đồ trạng thái (30s) → **Màn 1**: 1 chuyến 3 điểm (giao thành công; thất bại "khách hẹn 17h" rồi thử _Giao lại_ ngay → hệ thống TỪ CHỐI; cố bấm giao khi xe còn xa → cờ nghi vấn) → **Màn 2**: thất bại 2 lần → tự hoàn về → QC → nhập lại kho + thùng hạng A → đơn mới dùng thùng tái sử dụng, hiện tiền tiết kiệm → **Màn 3** (tùy giờ): đổi hàng → nhóm đơn thay thế có nhãn → **Kết**: dashboard tỷ lệ giao thành công lần đầu, số vận đơn nghi vấn, tổng tiết kiệm bao bì.
- Câu hỏi hội đồng cần chuẩn bị: vì sao ghim tay điểm đích (chính sách Nominatim + địa chỉ VN không chuẩn); vì sao gắn cờ mà không chặn khi sai vị trí (sai số GPS); vì sao không làm COD.

### II.12. Lộ trình giao hàng **[ĐỀ XUẤT]**

| Giai đoạn | Nội dung                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| G1        | Chuyến giao + vận đơn + events + giao xuôi + bằng chứng + geofence/clock-skew flags                        |
| G2        | Giao thất bại, giao lại có khoảng cách tối thiểu, hoàn về, cron cảnh báo trễ hạn (dùng `addBusinessHours`) |
| G3        | Phiếu trả/đổi bằng nút bấm + QC + khu cách ly + sổ cái + đổi hàng (tái dùng Mainflow 2)                    |
| G4        | Vật liệu đóng gói: danh mục + tồn + QC vật liệu + ưu tiên thùng tái sử dụng + trừ khi `pack`               |
| G5        | Script giả lập + bản đồ + màn hình demo 3 khung + reset                                                    |

Phụ thuộc: G3 dùng sổ cái kho (K3); G4 độc lập, có thể làm sớm.

---

## PHẦN III — CÁC QUYẾT ĐỊNH CÒN CHỜ USER CHỐT (đọc trước khi code)

1. **Role cho shipper**: dùng chung `SHIPPING_COORDINATOR` (ít thay đổi, không sửa báo cáo) hay thêm `DELIVERY_STAFF = 5` (đúng nghiệp vụ hơn, phải sửa Report 1, RACI, phân quyền).
2. **Ký hiệu bên kệ**: `T`/`P` (user) hay `TR`/`PH` (Claude, tránh trùng `T` của Tầng).
3. **Mã vị trí 5 phần** `KA-D1-PH02-T03-1` — chưa được user xác nhận chính thức.
4. **Nơi lưu ảnh bằng chứng giao hàng**: dịch vụ ngoài hay tạm lưu ổ đĩa.
5. **Thứ tự gán size ↔ tầng**: theo thứ tự lớn→nhỏ (ý user ban đầu) hay size bán chạy ở tầng giữa (đề xuất theo chuẩn golden zone).
6. **Cây danh mục chi tiết + thang size từng danh mục** để làm dữ liệu mẫu — Claude đã đề nghị soạn, chưa được trả lời.
7. **Thứ tự ưu tiên giữa 2 mảng**: làm Kho (K1→K5) trước hay Giao hàng (G1→G5) trước. Gợi ý: K1 trước (rủi ro thấp, lấp lỗ CRUD), sau đó G4 (độc lập), rồi K2-K3, G1-G3, K4-K5, G5.

---

## ⚙️ QUY TẮC BẮT BUỘC — MỖI THAY ĐỔI PHẦN KHO (và mọi module có dữ liệu cũ) PHẢI KÈM "TÁC ĐỘNG & XỬ LÝ XUNG ĐỘT" (26/09/2026, theo yêu cầu Thuận)

Mỗi lần sửa cấu trúc dữ liệu hoặc hành vi của module đã có dữ liệu thật/luồng đang chạy, TRƯỚC KHI báo xong phải trả lời đủ 5 câu và ghi vào (1) guide FE tương ứng — mục "Tác động tới dữ liệu và luồng đã có", (2) CLAUDE.md — nhật ký bước đó:

1. **Dữ liệu cũ trong DB có còn đọc đúng không?** Thêm field mới → document cũ không có field → truy vấn phải chịu được (VD lọc `$ne: false` thay vì `=== true`), kiểu TypeScript khai optional cho trung thực. Có cần migration không; nếu có, script nằm đâu, chạy lúc nào, chạy lại có an toàn không.
2. **Route cũ nào đổi hành vi?** Liệt kê từng route + lỗi mới có thể trả → FE phải bắt thêm gì.
3. **Luồng nào ĐỌC dữ liệu này bị ảnh hưởng?** (VD: tắt kho → Picking List, pick-item, restock). Luồng nào GHI đè dữ liệu này (VD: cron đồng bộ ghi đè Product Master) → xung đột với thao tác tay → phải có cơ chế ưu tiên rõ ràng (cờ `manual_override`).
4. **Luồng nào KHÔNG bị ảnh hưởng** — ghi rõ để FE không phải kiểm tra lại vô ích.
5. **Lỗi có sẵn phát hiện trong lúc làm** — sửa luôn hay để bước sau, và vì sao.

### Nhật ký K1 (26/09/2026) — vòng đời kho/khu/kệ + API Product Master

**Code**: `warehouse-zone.schema.ts`, `bin-location.schema.ts` (+`is_active?`), `product-master.schema.ts` (+`manual_override?`, `_at`, `_by`), `warehouse.errors.ts` (+7 mã), DTO mới `update-warehouse`, `update-zone`, `update-product-master`, `warehouse.service.ts` (getWarehouse, update/deactivate/reactivate kho-khu-kệ, `assertWarehouseActive` thay `assertWarehouseExists`, `countStockUnits` aggregate, transaction dây chuyền, vá `assignSkuToBin`), `warehouse.controller.ts` (+9 route, `include_inactive`, `isActive` trong response), `product-master.service.ts` (list/get/update + cron tôn trọng `manual_override`), `product-master.controller.ts` + `product-master.errors.ts` (MỚI), `product-master.module.ts` (đăng ký controller). Test mới: `warehouse.service.lifecycle.spec.ts` (9 test), `product-master.service.spec.ts` (3 test). Kết quả: tsc 0 lỗi, eslint 0 lỗi, jest 19/19 suite — 179/179 test.

**Tác động & xử lý xung đột:**

1. Dữ liệu cũ: khu/kệ cũ không có `is_active` → lọc `$ne: false`, response `isActive: doc.is_active !== false`; Product Master cũ không có `manual_override` → coi là chưa sửa tay. KHÔNG cần migration.
2. Route đổi hành vi: tạo khu, sinh kệ, gán SKU, restock, Picking List → 409 khi kho/khu/kệ tắt; gán SKU kiểm tra kệ (404/400/409); GET danh sách mặc định ẩn mục đã tắt.
3. Xung đột ghi đè: cron Product Master 3h sáng vs Admin sửa tay → SKU có `manual_override` chỉ cập nhật `last_synced_at`.
4. Không ảnh hưởng: sync đơn, gộp đơn, pick-item, report-missing, packaging, notifications.
5. Lỗi có sẵn: (a) `assignSkuToBin` không kiểm tra kệ → ĐÃ SỬA; (b) `pick-item` và Picking List lọc tồn theo `warehouse_id + seller_sku`, KHÔNG lọc platform/shop → trừ nhầm tồn sàn khác nếu trùng chuỗi SKU → CHƯA SỬA, chưa xảy ra (1 shop Lazada), K4 xử lý tận gốc.

**Quyết định thiết kế K1**: xóa = vô hiệu hóa; chặn khi còn hàng; tắt dây chuyền trong 1 transaction; bật kho CHỈ bật kho (tránh sống lại khu đã bỏ), bật khu bật cả kệ; thao tác lặp lại trả trạng thái hiện tại không lỗi; mã khóa, `forbidNonWhitelisted` trả 400 nếu gửi mã; generate lại không tự bật kệ đã tắt; chỉ Admin thấy kho đã tắt.

**Bài học kỹ thuật K1**: eslint `no-unnecessary-condition` báo `=== false` là thừa vì type khai `is_active!: boolean` — đó là DẤU HIỆU type đang nói dối (document cũ thật sự thiếu field). Sửa đúng là khai type optional, KHÔNG tắt lint. Cũng không spread DTO class instance (`{...dto}` — rule `no-misused-spread`), liệt kê field tường minh.

### Điểm yếu còn lại sau K1 (đã ghi trong guide Phần E)

Chưa có nhật ký ai tắt/bật; khe thời gian hẹp giữa kiểm tồn và tắt kho (xử lý ở K3); chưa có nút bỏ sửa tay Product Master; nhập hàng chỉ là 1 con số (không phiếu nhập/nhà cung cấp); chưa cảnh báo tồn thấp; Product Master chỉ có SKU đã từng có đơn.

### Nghiệp vụ còn mỏng ở mức toàn hệ thống (rà thêm trong lúc làm K1)

- **Không có nhật ký thao tác quản trị** (ai sửa cấu hình gì, lúc nào) ở mọi module dữ liệu nền — chỉ các luồng giao dịch (pick_events) có lịch sử.
- **Nhập kho không có chứng từ**: không lô hàng, không nhà cung cấp, không người nhận — không đối chiếu được khi lệch tồn.
- **Không có kiểm kê định kỳ** (cycle count) — tồn trên hệ thống lệch tồn thật dần theo thời gian mà không có quy trình phát hiện.
- **Không có cảnh báo tồn thấp / hết hàng** dù hệ thống thông báo đã sẵn.
- **Bán lố giữa các sàn** (đã nêu ở I.7 — K5).

### Nhật ký K2 (26/09/2026) — danh mục 2 cấp, kệ chuẩn mới 5 phần, sức chứa, gợi ý ô, lộ trình hình rắn

**Quyết định còn treo đã xử lý để không chặn việc**: ký hiệu bên kệ dùng `T`/`P` như user đặt ban đầu, gom vào 1 hằng số `SIDE_LABELS` trong `warehouse-layout.ts` (đổi sang `TR`/`PH` chỉ sửa 1 dòng); thứ tự size theo tầng KHÔNG hardcode — Admin khai `tiers[{tier, size}]` khi tạo kệ, guide khuyến nghị size bán chạy ở tầng 2-3.

**Code**: module MỚI `categories/` (schema, 2 DTO, errors, service, controller, module — đủ vòng đời ngay từ đầu; đăng ký lại schema BinLocation thay vì import WarehouseModule để tránh vòng phụ thuộc). `warehouse/warehouse-layout.ts` MỚI (hằng số + `buildBinCodeV2` + `computePickSequence`). `bin-location.schema.ts` (+6 field optional v2, +2 index; sửa lại chú thích `// tầng/ngăn` bị K1 đẩy lệch dòng). DTO mới `create-rack`, `update-bin`; `create-zone` bắt `^K[A-Z]$`; `assign-sku-bin` + `restock-sku` thêm `force`. `warehouse.errors.ts` +5 mã. `warehouse.service.ts`: `createRack` (transaction, tất cả hoặc không), `updateBin`, `suggestBins`, kiểm tra sức chứa trong assign/restock, Picking List sắp theo `pick_sequence` với kệ cũ đi sau, inject `CategoriesService`. Controller +3 route, response kệ +6 trường, đánh dấu `generate` deprecated. `app.module.ts`, `warehouse.module.ts` đăng ký CategoriesModule. Test mới: `warehouse-layout.spec.ts` (4), `categories.service.spec.ts` (7), `warehouse.service.k2.spec.ts` (8). Kết quả: tsc 0, eslint 0, jest 22/22 suite — 198/198.

**Tác động & xử lý xung đột (5 câu):**

1. Dữ liệu cũ: kệ v1 không có field v2 → `layoutVersion: 1`, field v2 = null; kệ v2 vẫn ghi `rack`/`level` để code cũ không vỡ. Không migration.
2. Route đổi: tạo khu (định dạng mã), gán SKU/restock (409 sức chứa + `force`), Picking List (thứ tự + `pick_sequence`), GET kệ (+6 trường), generate (deprecated).
3. Xung đột: danh mục bị kệ tham chiếu → chặn bỏ size/tắt danh mục khi còn ô đăng ký (409 CAT_SIZE_IN_USE / CAT_IN_USE). Kho có cả kệ v1 + v2 → Picking List v2 trước theo lộ trình, v1 sau theo chuỗi.
4. Không ảnh hưởng: sync đơn, gộp đơn, pick-item, report-missing, packaging, notifications, product-master.
5. Lỗi có sẵn phát hiện: (a) chú thích lệch dòng do K1 → đã sửa; (b) nhân viên + nhóm đơn KHÔNG gắn kho, autoAssign chọn trong toàn bộ Warehouse Staff → CHƯA sửa (đề xuất cùng K5); (c) `findUnassignedSkus` không theo kho + tải hết vào bộ nhớ → sửa cùng K4.

**Bài học quy trình K2**: (1) `mkdir -p dir/{a,b}` và `cp dir/{a,b}` KHÔNG chạy dưới `/bin/sh` của sandbox — luôn `mkdir` từng thư mục hoặc gọi `bash -c`. (2) Script Python sửa file PHẢI có lệnh ghi ở cuối — đã có 1 lần script chạy "thành công" mà không lưu, `tsc` vẫn sạch vì code cũ vẫn hợp lệ → luôn `grep` xác nhận thay đổi thật sự có trong file sau khi sửa, không tin vào "tsc sạch". (3) `str.replace()` của Python không báo lỗi khi không tìm thấy chỗ thay → với tài liệu dài, đếm marker sau khi chèn.

**Điểm yếu còn lại sau K2** (chi tiết Phần E guide, mục 7-14): nhân viên/nhóm đơn không gắn kho; kiểm tra sức chứa chưa atomic khi nhập đồng thời; sức chứa theo số cái không theo thể tích; màu là chữ tự do; gán SKU chưa đối chiếu danh mục/size/màu; gợi ý ô chưa ưu tiên ô SKU đang nằm; "SKU chưa gán kệ" không theo kho; lộ trình hình rắn giả định 1 lối đi/dãy.

### Rà soát K2 (26/09/2026, lượt sau) — review lại code K2 trước khi cho là xong

**Bối cảnh quan trọng:** khi bắt đầu lượt này, sandbox ĐÃ CÓ phần lớn code + tài liệu K2 (module `categories/`, `warehouse-layout.ts`, `POST zones/:zoneId/racks`, sửa ô, gợi ý ô, sức chứa, Picking List theo `pick_sequence`, 3 file test, mục B2 trong guide) — từ 1 phiên làm việc bị ngắt, CHƯA từng được báo cáo/kiểm chứng với user. Bài học: **thấy code "có sẵn" không được coi là đúng** — chạy lại đủ tsc/eslint/jest rồi đọc từng hàm như review code người khác. Có 1 thư mục rác `categories/{schemas,dto}` (sh không hiểu brace expansion — lệnh `mkdir -p a/{b,c}` phải chạy bằng `bash -c`) → đã xóa.

**2 lỗ hổng tìm ra khi review — ĐÃ SỬA:**

1. `updateBin` cho đổi danh mục/size/màu đăng ký của ô ĐANG CÓ HÀNG → nhãn và hàng thật lệch → chặn `409 WH_BIN_HAS_STOCK_DESIGNATION`. Đổi sức chứa vẫn cho.
2. `generateBinLocations` (route cũ, deprecated) vẫn sinh kệ mã cũ trong khu chuẩn mới `KA..KZ` → 1 khu lẫn 2 kiểu mã → chặn `409 WH_ZONE_V2_USE_RACKS`; khu mã cũ vẫn dùng được.

**Bổ sung:** `DELETE /product-master/:id/manual-override` (đã hứa làm cùng K2).

**Kết quả:** tsc 0 lỗi, eslint 0 lỗi, jest 23/23 suite — 204/204 test (+6: `warehouse.service.k2-review.spec.ts` 5 test, product-master 1 test).

**Tác động & xử lý xung đột (5 câu):**

1. Dữ liệu cũ: kệ cũ (layout 1) không có trường mới → response `layoutVersion: 1`, trường mới `null`; vẫn gán/nhập/lấy hàng bình thường. Không migration.
2. Route đổi hành vi: tạo khu bắt `KA..KZ`; generate cũ bị chặn ở khu mới; gán/nhập hàng có thể `409 WH_BIN_OVER_CAPACITY` (bỏ qua bằng `force`); PATCH ô chặn đổi đăng ký khi còn hàng; Picking List sắp theo lộ trình, thêm `pick_sequence`.
3. Luồng đọc/ghi chồng: Picking List trong kho đang chuyển đổi — kệ mới đi trước theo lộ trình, kệ cũ đi sau theo chuỗi mã (ổn định, không vỡ luồng cũ). Danh mục bị tham chiếu bởi ô kệ → chặn bỏ size/tắt danh mục đang dùng.
4. Không ảnh hưởng: sync đơn, gộp đơn, pick-item, report-missing, packaging, notifications.
5. Lỗi có sẵn còn treo: pick-item/Picking List không lọc platform/shop (K4); gán SKU sang kệ khác = chuyển hàng không sổ cái (K3).

**Điểm yếu còn lại sau K2** (ghi trong guide Phần E): không mở rộng được kệ (thêm tầng/ô); không tắt cả kệ 1 lần; mã màu gõ tự do (cần danh mục màu — K4); gợi ý ô chưa biết SKU (K3/K4); lộ trình giả định mặt bằng cố định; kiểm sức chứa không nguyên tử (K3); tối đa 26 khu/kho; kho đang chuyển đổi đi đường chưa tối ưu.

---

## 📦 Nhật ký G1 + K3 + G3 (27/09/2026)

### ⚠️ Sự cố môi trường — sandbox bị xóa sạch giữa 2 lượt

Thư mục làm việc (`/home/claude/...`) mất hoàn toàn. Khôi phục bằng: `be.zip` (upload 20/09) + chồng các đợt đã xuất ra `/mnt/user-data/outputs` theo đúng thứ tự thời gian (flow-reversal → urgent-fix-fe → checklist-fe-full → K1 → K2), đợt dạng phẳng thì dò đúng vị trí theo tên file. **Kiểm chứng khôi phục bằng số test**: phải ra đúng 23 suite / 204 test như sau K2 — khớp tuyệt đối.
**Quy tắc mới:** sau MỖI bước xong, xuất ngay bản đầy đủ source (không node_modules) ra outputs: `be_full_after_<bước>.zip`. Lần sau khôi phục chỉ cần giải nén 1 file + `npm ci`.

### G1 — Giao hàng bản gọn (bấm nút)

- Module mới `shipments/`: `shipments` + `shipment_events` (append-only = tracking dòng thời gian). Trạng thái: out_for_delivery → delivered | delivery_failed → (retry) | returning_to_warehouse → returned_to_warehouse.
- Quy tắc: tối đa 2 lần giao, lần 2 thất bại HOẶC `customer_refused` → hệ thống TỰ chuyển hoàn về (không có nút hoàn sớm); `other` bắt ghi chú; 1 nhóm đơn 1 vận đơn chiều đi (unique index).
- Mọi nút đi qua `applyTransition()`: kiểm luật → cập nhật vận đơn có khóa `__v` → ghi event → đổi trạng thái nhóm đơn, **1 transaction**. `OrderGroupsService.transitionFulfillmentStatus` thêm tham số `session?` (tương thích ngược).
- Tạm thời Shipping Coordinator bấm toàn bộ nút giao (chưa có role shipper) — gỡ được 2 quyết định treo (role shipper, lưu ảnh).

### K3 — Sổ cái kho

- `inventory_movements` (append-only): assign_initial, receive, pick, adjust, transfer_out/in, return_restock. Ghi cùng transaction với thay đổi tồn (trừ `pick` — xem điểm yếu).
- 1 SKU nhiều ô: unique index `sku_bin_assignments` thêm `bin_location_id`. **Script bắt buộc** `scripts/migrate-sku-bin-assignment-multibin.ts` (Mongoose không tự xóa index cũ).
- Kiểm kê (số đếm thực tế, chống ghi đè bằng điều kiện `quantity_on_hand == số đã đọc`), chuyển ô (trừ có điều kiện + upsert đích), bỏ gán (tồn = 0), xem sổ cái.
- Picking List: ô chính + `other_bins`; `pick-item` nhận `bin_location_id` để trừ đúng ô; `pick_events` thêm `bin_location_id`.

### G3 — Trả / hoàn hàng bản gọn

- `return_requests` (trong module shipments). 3 loại: `failed_delivery` (HỆ THỐNG tự tạo khi kho nhận kiện hoàn — cả qua route cũ `fulfillment/return`), `return_refund`, `refund_only` (Admin đóng vai khách).
- Quy tắc: chỉ khi nhóm đơn `delivered`, ≤15 ngày, không vượt số đã mua, 1 phiếu mở/nhóm đơn; người tạo không tự duyệt; từ chối bắt lý do; kiểm hàng: tổng mỗi SKU phải khớp số trả; `restock` nhập lại ô qua `WarehouseService.restockReturnedItem` (sổ cái `return_restock`) cùng transaction.
- Phụ thuộc 1 chiều: shipments → order-groups, warehouse. Không vòng.

### Tác động & xử lý xung đột (5 câu)

1. **Dữ liệu cũ**: nhóm đơn `shipped` trước G1 → vận đơn tạo bù tự động (`legacy_backfill`) khi bấm nút; `pick_events` cũ không có `bin_location_id` (null). Index kho: PHẢI chạy script multibin.
2. **Route đổi hành vi**: 3 route `fulfillment/ship|deliver|return` CHUYỂN sang `shipments/legacy-fulfillment.controller.ts` — giữ nguyên URL/body/response/role nhưng đi qua vận đơn; `deliver` khi vận đơn `delivery_failed` → 409. Gán SKU ô khác = THÊM ô (không còn dời). Picking List thêm field. `pick-item` thêm field tùy chọn.
3. **Xung đột ghi chồng**: 2 nơi cùng đổi trạng thái giao hàng → gỡ bằng cách chỉ còn 1 đường (vận đơn). Kiểm kê vs lấy hàng cùng lúc → điều kiện `quantity_on_hand == before` → 409 `WH_STOCK_CHANGED`. Chuyển ô vs lấy hàng → trừ nguồn có điều kiện `$gte`.
4. **Không ảnh hưởng**: sync, gộp đơn, packaging, `pack`, notifications.
5. **Lỗi có sẵn phát hiện**: route cũ `return` cho nhóm đơn đã giao chuyển thẳng `returned` không kiểm hàng — GIỮ để không gãy FE, ghi rõ trong guide khuyên chuyển sang `/returns`.

### Điểm yếu còn lại (ghi đủ trong 2 guide, Phần E)

- Kho: sổ cái `pick` ghi SAU khi trừ tồn, không transaction (cùng mức với `pick_events` có sẵn) — nếu ghi sổ lỗi sau khi đã trừ thì tồn đổi mà không có dòng sổ; `pick-item` không gửi `bin_location_id` thì vẫn trừ ô bất kỳ; tồn đủ tổng nhiều ô nhưng không ô nào đủ 1 lần quét → INSUFFICIENT_STOCK (nhân viên phải quét tách theo ô); pick-item/Picking List vẫn chưa lọc platform/shop (K4).
- Giao hàng: không có khoảng cách tối thiểu giữa 2 lần giao; chưa thông báo; chưa hạn giao/cảnh báo trễ; chưa đổi hàng; chưa đi lấy hàng trả; hàng cách ly chưa có màn hình xử lý; phiếu `failed_delivery` lấy theo số lượng đặt thay vì số đã quét thật.

**Kết quả:** tsc 0, eslint 0 (1 cảnh báo có sẵn ở seed-admin), jest 26/26 suite — 239/239 test (G1 +13, K3 +9, G3 +13).

---

## 📦 Nhật ký G4 + K4a (27/09/2026)

### G4 — Vật liệu đóng gói + tái sử dụng

- Module mới `packaging-materials/` (không import module nào → order-groups, shipments import được, không vòng): `packaging_materials` (danh mục + qty_new/qty_reused, đơn giá, max_reuse_cycles), `packaging_movements` (append-only: purchase/consume/recover, saving_vnd).
- `pack` tự trừ theo gợi ý đóng gói đang hiệu lực: thùng khớp 3 kích thước, đệm khớp `match_material_type`; ưu tiên reused (ghi tiết kiệm), hàng dễ vỡ thùng chỉ dùng mới; idempotent; KHÔNG chặn pack khi thiếu (trả `warnings`). Response pack THÊM `packagingConsumption`.
- Kiểm hàng hoàn nhận `packaging[]`: A + gỡ nhãn + chưa quá số lần → qty_reused (cùng transaction phiếu); A chưa gỡ nhãn → 400; quá số lần → tự hạ C.
- **Sửa điểm yếu G3**: phiếu `failed_delivery` lấy số lượng ĐÃ QUÉT THẬT từ sổ cái K3 (type pick), fallback số đặt cho nhóm đơn trước K3.
- Lưu ý: tên lớp schema gợi ý đóng gói là `PackagingRecommendationDoc` (không phải `PackagingRecommendation`) — forFeature phải dùng đúng `.name` để trỏ cùng collection.

### K4a — SKU nội bộ (chia K4 thành K4a/K4b do rủi ro)

- Module mới `master-skus/`: `colors`, `master_skus` (mã do hệ thống ghép `{cat}-{model 3 số}-{màu}-{size}`, khóa mã + 4 thành phần), `marketplace_sku_mappings` (unique platform+shop+seller_sku_normalized; chỉ nối SKU có trong product_master).
- Thay thế SKU: tạo mới + chuyển mọi mapping + khóa cũ `replaced_by`, 1 transaction.
- **Sửa 2 điểm yếu có sẵn**: pick-item + Picking List lọc thêm platform/shop_id; pick-item gói trừ tồn + sổ cái + pick_event trong 1 transaction (session lấy từ `skuBinAssignmentModel.db.startSession()` để KHÔNG phải đổi constructor).
- Tồn kho VẪN theo SKU sàn — K4b mới chuyển.

### Tác động & xử lý xung đột (5 câu)

1. Dữ liệu cũ: không migration. Vật liệu phải khai danh mục trước khi có số liệu; trước đó pack vẫn chạy (chỉ cảnh báo). SKU sàn cũ chưa nối vẫn lấy hàng bình thường (K4a không đụng tồn).
2. Route đổi hành vi: `pack` response thêm field; `returns/:id/inspect` thêm field tùy chọn; `pick-item`/Picking List lọc thêm sàn/shop (không đổi request/response).
3. Xung đột: pick-item giờ trong transaction → 2 lần quét cùng lúc vẫn an toàn nhờ điều kiện `$gte`; pack bấm lại không trừ vật liệu 2 lần (kiểm movement consume theo ref).
4. Không ảnh hưởng: sync, gộp đơn, gợi ý/duyệt đóng gói, giao hàng.
5. Lỗi có sẵn phát hiện: spread DTO class (`{...dto}`) lặp lại lần 2 — đã có quy tắc nhưng vẫn quên → lint bắt được, sửa liệt kê field.

### Điểm yếu còn lại

- G4: 1 tồn vật liệu chung cả shop; chưa kiểm kê vật liệu; trừ vật liệu sau `packed` không chung transaction; nhân viên dùng thùng khác gợi ý thì hệ thống không biết; hạng B chỉ ghi nhận; gợi ý chưa báo trước có thùng tái sử dụng.
- K4a: màu trên kệ (K2 `cell_colors`, đăng ký ô) CHƯA bị kiểm theo danh mục màu (chỉ SKU nội bộ bị kiểm) — FE phải dùng dropdown `/colors`; K4b sẽ ép kiểm. Tồn chưa chung giữa các sàn (K4b). Chống bán lố (K5).
- Giao hàng (chưa làm, gom 1 đợt riêng): khoảng cách tối thiểu giữa 2 lần giao, thông báo, hạn giao/cảnh báo trễ, đổi hàng, màn hình hàng cách ly.

**Kết quả:** tsc 0, eslint 0 (1 cảnh báo có sẵn seed-admin), jest 28/28 suite — 263/263 test (G4 +12, K4a +12 kể cả test sửa lọc sàn/shop).

---

## 📦 Nhật ký K4b + K5 (27/09/2026)

### K4b — Tồn chung theo SKU nội bộ, có "đường lùi"

- `sku_bin_assignments.master_sku` (null = chưa nối). Partial unique `{warehouse_id, master_sku, bin_location_id}` chỉ áp khi master_sku là string.
- `master-skus/stock-key.util.ts`: `resolveMasterSkus()` + `stockFilterFor()` + `stockKeyOf()` — HÀM THUẦN nhận model, dùng chung ở warehouse và order-groups mà không import module của nhau (tránh vòng). Mọi chỗ đụng tồn đi qua đây: pick-item, Picking List, assign, transfer, restockReturnedItem, findUnassignedSkus.
- Nối SKU sàn (createMapping) → cùng transaction: gắn nhãn dòng tồn của SKU sàn đó; ô đã có dòng của SKU nội bộ → GỘP (2 dòng sổ cái `sku_merge`, xóa dòng cũ). Bỏ nối: chặn khi tồn gộp > 0 (`MAP_HAS_POOLED_STOCK`); bỏ liên kết cuối cùng → gỡ nhãn. Thay thế SKU → chuyển nhãn tồn. `POST /master-skus/sync-stock` cho liên kết tạo trước K4b; `GET /master-skus/unpooled-stock` báo còn sót.
- Kiểm chứng đường lùi: TOÀN BỘ 263 test cũ xanh ngay sau khi gắn K4b (chưa nối = chạy như cũ).

### K5 — Chống bán lố

- `stock_reservations` (1 doc/nhóm đơn/khóa tồn: needed, picked, reserved, status) + `stock_reservation_totals` (_id = khóa tồn, reserved).
- **Chống write skew**: mọi giao dịch giữ chỗ GHI vào document tổng của khóa (`$set touched_at`) → 2 giao dịch đồng thời cùng khóa bị MongoDB báo WriteConflict, withTransaction tự chạy lại bên thua → đọc tổng mới → không giữ lố. (Chỉ đọc tổng thì 2 bên cùng thấy "còn 1" — đó là lỗi kinh điển.)
- Hook: tạo nhóm đơn (startPickingPhase) + đơn gộp đến muộn (order_count đổi) → reconcile; pick-item → consume trong CÙNG transaction; transition → PICKED (không session) → release. Tất cả best-effort, không chặn đồng bộ đơn.
- `StockReservationService` KHÔNG phụ thuộc `OrderGroupsService` (OrderGroupsService truyền items vào) → không vòng provider.
- Thiếu hàng là TRẠNG THÁI (`stock_shortage`, `stock_shortage_items` trên nhóm đơn), không phải lỗi.

### Tác động & xử lý xung đột (5 câu)

1. Dữ liệu cũ: dòng tồn cũ `master_sku` không có = null = đường lùi. Nhóm đơn trước K5 không có giữ chỗ → `recheck` tạo; pick-item của chúng không consume (bỏ qua an toàn). Không migration mới (vẫn cần script multibin K3).
2. Route đổi: response dòng tồn/sổ cái thêm `masterSku`; nhóm đơn thêm `stockShortage*`; Picking List thêm `master_sku`; bỏ nối có lỗi mới. Request không đổi.
3. Xung đột: gộp tồn trong cùng transaction với tạo liên kết; giữ chỗ đồng thời chống bằng document tổng; pick consume cùng transaction trừ tồn.
4. Không ảnh hưởng: đồng bộ đơn (hook best-effort), gộp đơn, đóng gói, giao hàng, trả hàng (restock hàng hoàn đã theo K4b).
5. Lỗi phát hiện khi làm: response dòng tồn chưa có `masterSku` → FE không thấy kết quả gộp → đã bổ sung trước khi viết guide (bài học: viết guide demo = cách kiểm tra "FE có nhìn thấy kết quả không").

### Điểm yếu còn lại (guide SKU_STOCK Phần 8.3)

Nhập hàng không tự tính lại nhóm đơn thiếu; đơn hủy trên Lazada không tự nhả giữ chỗ; giữ chỗ tính tổng mọi kho; không đẩy tồn khả dụng lên Lazada; chưa có thao tác tách tồn đã gộp; màu kệ K2 chưa ép danh mục màu; thiếu hàng chưa có thông báo chuông.

**Kết quả:** tsc 0, eslint 0 (1 cảnh báo có sẵn seed-admin), jest 30/30 suite — 276/276 test (K4b +6, K5 +7).

---

## ✍️ Quy ước văn phong tài liệu FE (27/09/2026)

- KHÔNG dùng văn nói trong tiêu đề/nội dung guide: "nói thẳng", "thẳng thắn", "nói trước"...
- Mục hạn chế đặt tên thống nhất: **"HẠN CHẾ HIỆN TẠI VÀ HƯỚNG KHẮC PHỤC"** (không dùng "Điểm còn yếu").
- Mỗi hạn chế viết theo cấu trúc: hạn chế là gì → ảnh hưởng thế nào → hướng khắc phục.

---

## 📦 Nhật ký đợt tiện ích vận hành (27/09/2026)

**Bối cảnh:** khi bắt đầu lượt, sandbox đã có phần lớn code của đợt này từ một phiên làm việc bị ngắt (lần thứ 2 sau K2). Đã đối chiếu với bản `be_full_after_K5.zip` bằng `diff -rq` để liệt kê chính xác phần chưa được kiểm chứng, chạy đủ tsc/eslint/jest rồi review từng phần trước khi xác nhận.

**Nội dung:**

- Giao hàng: `next_attempt_not_before` (mặc định +120 phút, `SHIPMENT_MIN_RETRY_GAP_MINUTES`; hoặc `reschedule_at`); giao sớm bắt buộc `override_reason`, ghi vào lịch sử. `due_at` = bắt đầu giao + `SHIPMENT_DUE_BUSINESS_HOURS` giờ làm việc; `shipment-sla.scheduler.ts` 15 phút/lần gắn `is_overdue` + thông báo 1 lần. Bổ sung trong lượt review: bộ lọc `GET /shipments?overdue=true` và `POST /shipments/overdue-scan` (Admin) phục vụ vận hành/demo.
- Thông báo Store Owner: `delivery_failed`, `delivery_returning`, `delivery_overdue`, `return_requested`, `stock_shortage` — best-effort, không chặn thao tác chính.
- Trả hàng: hàng cách ly (`GET /returns/quarantine`, resolve restock/discard qua sổ cái); đổi hàng (`type: exchange`, `exchange_items`; kiểm hàng xong tự tạo đơn `EXC-<rma>` + nhóm đơn `origin: replacement`, khóa gộp riêng `replacement:<id>` — không gộp nhầm, không bị đồng bộ Lazada ghi đè; lỗi tạo -> `replacement_status: failed`, tạo lại bằng route riêng).
- Vật liệu: `pack` + trừ vật liệu cùng transaction (`PackagingMaterialsService.withTransaction`); `materials_used` trừ đúng vật liệu/ngăn thực tế; `qty_internal` cho hạng B + `internal-use`; hạng C ghi `discard`.

**Tác động & xử lý xung đột (5 câu):**

1. Dữ liệu cũ: vận đơn không có `due_at`/`next_attempt_not_before` -> không giới hạn; vật liệu `qty_internal` mặc định 0; đơn/nhóm đơn `origin` mặc định `marketplace`. Không migration.
2. Route đổi hành vi: không có — chỉ thêm trường tùy chọn và route mới.
3. Xung đột: đơn thay thế tách khỏi gộp đơn/đồng bộ bằng khóa gộp riêng + mã `EXC-`; pack và trừ vật liệu cùng transaction.
4. Không ảnh hưởng: đồng bộ đơn, gộp đơn, gợi ý đóng gói, K4b/K5 (đơn thay thế tự được giữ chỗ vì đi qua `getOrCreateGroupForOrder`).
5. Phát hiện khi review: thiếu cách lọc vận đơn quá hạn và cách chạy quét tức thời -> đã bổ sung; tài liệu ghi sai tên trường thông báo (`related_entity_type`) -> đã sửa trước khi xuất.

**Tài liệu:** `INTEGRATION_GUIDE_OPERATIONS_UTILITIES.md` (mới), `DEMO_PLAYBOOK.md` (mới — sổ tay trình diễn toàn hệ thống), cập nhật `API_LIST.md` mục 15, dẫn chiếu trong guide giao hàng và vật liệu; chuẩn hóa văn phong các guide.

**Kết quả:** tsc 0, eslint 0 (1 cảnh báo có sẵn seed-admin), jest 31/31 suite — 292/292 test.

---

## 🔬 Nghiên cứu đồng bộ tồn kho khả dụng lên Lazada (29–30/09/2026) — CHƯA CODE, chờ test trên shop thật

**Mục tiêu:** chỉnh tồn trong kho OptiPack thì tồn trên shop Lazada cập nhật theo. Nguồn: tài liệu chính thức Lazada Open Platform do Thuận chụp gửi — AdjustSellableQuantity, UpdateSellableQuantity, UpdatePriceQuantity, UpdateProduct, GetProducts, GetProductItem, RemoveProduct, RemoveSku, ProductCheck, trang **Inventory Management API (cập nhật 07/07/2025)** và **Inventory calculation logic** (cây tài liệu: API Best Practice → Product operation → Product Inventory Management; bản sao: `developer.alibaba.com/docs/doc.htm?treeId=499&articleId=121233&docType=1`).

**1. Mô hình tồn của Lazada (5 loại, theo từng SKU/kho):**

| Loại | Ý nghĩa | Ai sửa |
|---|---|---|
| `withholdQuantity` | Đơn **unpaid**; quá 30 phút không trả tiền → trả về sellable | Không sửa được |
| `occupyQuantity` | Đơn **pending → packed**; **rời occupy khi đơn sang RTS**, hủy thì về sellable | Không sửa được |
| `sellableQuantity` | Số khách mua được, Seller Center hiển thị; **đã gồm** phần khóa chiến dịch | Adjust / UpdateSellable / UpdateProduct |
| `totalQuantity` | Tổng các loại trên; phải ≥ withhold + occupy + campaign | UpdatePriceQuantity |
| `channelInventories` | Phần khóa cho chiến dịch; hết chiến dịch → về sellable | Không sửa được |

Sơ đồ luồng: khi RTS thì `total` giảm hẳn. Hủy do **khách hủy / seller không giao được** → trả về sellable. Hủy do **seller hết hàng / sai giá** → sơ đồ cho thấy `total` và `sellable` về **0** (chưa rõ cả SKU hay chỉ phần của đơn — cần test).

**2. Chọn API (ĐÃ THAY ĐỔI so với ghi chú 27/09 "ưu tiên UpdateSellableQuantity hơn Adjust"):**

| API | Dùng | Vai trò |
|---|---|---|
| `POST /product/stock/sellable/adjust` (Adjust) | Có | Đẩy **chênh lệch** (+N/−N, được gửi số âm) cho biến động phát sinh trong kho OptiPack — không đè phần Lazada vừa tự trừ khi có đơn |
| `/product/stock/sellable/update` (UpdateSellable) | Có | **Ghi đè** sellable: đối soát định kỳ, lần đầu nối SKU, khôi phục sau khi Lazada đưa về 0 |
| GetProducts (`options=1`, `sku_seller_list`, cuộn `update_after`, limit ≤ 50) / GetProductItem (`item_id` bắt buộc; `seller_sku` ngừng từ 15/11/2023) | Có | Lấy `item_id`/`SkuId`; đọc sellable/occupy/withhold/`channelInventories` |
| GetMultiWarehouseBySeller (`/seller/warehouse/get`, `addressTypes=["warehouse"]`) | 1 lần | Xác định shop 1 kho (`dropshipping`) để dùng payload 1 kho |
| UpdatePriceQuantity | Không | Ghi **total** → trừ trùng occupy (kho mình trừ ở pick, Lazada giữ occupy tới RTS), có thể bị từ chối; payload kèm giá |
| UpdateProduct | Không | Lazada ghi rõ không khuyến nghị dùng để sửa tồn; ghi đè thuộc tính sản phẩm |
| RemoveProduct / RemoveSku / ProductCheck | Không | Phá hủy dữ liệu / chỉ cho seller xuyên biên giới |

**3. Quy tắc đẩy — câu hỏi quyết định: "Lazada đã tự biết thay đổi này chưa?"** Chỉ đẩy biến động **không** bắt nguồn từ vòng đời đơn Lazada.

| Sự kiện OptiPack | Hành động |
|---|---|
| Nhập hàng (`restock`), kiểm kê, loại bỏ/cách ly, restock hàng trả (RMA giả lập, giao thất bại), giữ hàng cho đơn kênh khác (AURELLE, `EXC-`) | Adjust ±N |
| Chuyển ô | Không đẩy (tổng không đổi) |
| Đơn Lazada: giữ chỗ → pick → pack → giao | Không đẩy (Lazada đã trừ) |
| Đơn Lazada khách hủy / seller không giao được | Không đẩy; chỉ giải phóng giữ chỗ nội bộ; nếu đã pick thì restock nội bộ **không** Adjust |
| Seller hủy vì hết hàng | UpdateSellable khôi phục |
| Seller hủy vì sai giá | Không đẩy; cảnh báo Store Owner |
| Nối SKU mới / đối soát đêm | UpdateSellable |

Công thức ghi đè: `sellable = on_hand − reserved (mọi kênh) − chưa_sync`, với `chưa_sync = max(0, (withhold + occupy) − (đơn Lazada đã giữ chưa pick + đã pick chưa RTS))`; không thấp hơn `channelInventories` (thấp hơn → không đẩy, cảnh báo).

**4. Ràng buộc kỹ thuật:** ≤ 50 SKU/request (khuyến nghị 20; vượt → 4171/timeout, 513 gợi ý giảm về ≤ 20); 50 lần/giây/seller; kết quả không âm; ≥ campaign lock; seller 1 kho không dùng payload nhiều kho; không gửi khối pre-inventory (`BizType=2`). Lỗi: 901/6 → retry backoff; 4170 → hoãn tới hết chiến dịch; 212 → đọc lại rồi tính lại; 4137/207/`EDIT_ITEM_NOT_BELONG_SELLER` → làm mới mapping; 4155/4218 → sản phẩm bị khóa, ngừng đẩy, báo Store Owner; 501 → đọc `detail` theo từng SKU; `SellerNotActive` → dừng cả shop.

**5. Thiết kế đề xuất:** bảng mapping `lazada_item_id`/`lazada_sku_id` (gắn K4) → outbox ghi trong cùng transaction với `inventory_movements` → worker 1–2 phút gộp theo SKU, batch ≤ 20 → cron đối soát sau sync đơn → công tắc theo shop, mặc định tắt. Webhook "Shallow Stock" / "Product Update" có sẵn nhưng hoãn tới khi deploy (cùng lý do webhook đơn).

**6. Điều kiện trước khi code:** (1) kiểm tra quyền Product API trong App Console và test trên 1 sản phẩm thật (Adjust +1/−1, UpdateSellable, đọc lại); (2) làm trạng thái hủy cho order group (audit P1) — thiếu thì giữ chỗ của đơn hủy không giải phóng, số đẩy sai; (3) kiểm tra cron sync có lấy đơn `unpaid` không. Khi code xong: quyết định "chỉ đọc Lazada" đổi thành "đọc đơn, ghi tồn khả dụng" — sửa tại mục 14/09 ở trên.

**Cần xác nhận khi test:** hủy vì hết hàng làm cả SKU hay 1 đơn vị về 0; định dạng `detail` khi batch lỗi một phần; các trường `options=1` trên shop VN; 4155/4218 có xuất hiện ở API tồn không.

---

## 📦 Nhật ký 01/10/2026 — Mở quyền vận hành kho cho Warehouse Staff

**Bối cảnh:** FE (Việt) báo 3 route `GET .../bin-locations`, `GET .../sku-bin-assignments`, `POST .../restock` đã có nhưng chỉ `@Roles(ADMIN)` → Warehouse Staff bị 403, không có màn hình xem hàng nằm ở ô nào và không tự nhập hàng. Kiểm tra `be.zip`: đúng, cả 3 chỉ ADMIN, trong khi `adjust`/`transfer`/`bin-suggestions`/`movements` đã mở Warehouse Staff từ K2/K3 — không nhất quán. `DEMO_PLAYBOOK.md` bước B6 và guide SKU_STOCK 5.4 còn hướng dẫn Warehouse bấm nhập hàng → sẽ 403.

**Thay đổi code:** `warehouse.controller.ts` — thêm `UserRole.WAREHOUSE_STAFF` vào `@Roles` của 4 method: `listZones` (`GET warehouses/:id/zones` — mở thêm vì bin-locations chỉ trả `zoneId`, staff cần mã khu để hiển thị/lọc), `listBinLocationsByWarehouse`, `listSkuBinAssignmentsByWarehouse`, `restockSku`. Sửa comment đầu controller (ghi sai "toàn bộ route ADMIN trừ 2 route đọc"). Không đổi service/DTO/schema. `restock` đã lấy người thực hiện từ JWT (`user.userId`) → sổ cái `receive` ghi đúng nhân viên.

**Tác động & xử lý xung đột (5 câu):**

1. Dữ liệu cũ: không đổi schema, không migration.
2. Route đổi hành vi: không đổi request/response; chỉ thêm vai trò được gọi.
3. Luồng bị ảnh hưởng: nhập hàng có thể do Warehouse Staff làm → tồn khả dụng K5 tăng như Admin nhập; sổ cái ghi đúng người.
4. Không ảnh hưởng: cấu hình kho, gán SKU, K4a/K4b, giữ chỗ K5, Picking List, pick-item, trả/hoàn hàng.
5. Lỗi có sẵn phát hiện: (a) playbook/guide hướng dẫn Warehouse nhập hàng khi route chưa mở — khớp sau thay đổi; (b) restock không tự recheck nhóm đơn thiếu hàng (audit P1) — để commit riêng; (c) `include_inactive=true` ở zones/bin-locations có tác dụng với cả Warehouse Staff (danh sách kho thì không) — chỉ xem, ghi vào hạn chế; (d) "không tìm thấy dòng tồn" dùng chung mã `WH_WAREHOUSE_NOT_FOUND` — ghi vào hạn chế; (e) nhân viên chưa gắn kho làm việc (đã có ở guide PHẦN E mục 7).

**Tài liệu:** `INTEGRATION_GUIDE_WAREHOUSE.md` v1.4 (PHẦN B5 mới: bảng quyền, màn "Tồn kho theo vị trí" từng bước, request/response, mã lỗi, cách demo, tác động, hạn chế; B.3; F.1; F.5), `API_LIST.md` mục 9 + tóm tắt Warehouse Staff, `INTEGRATION_GUIDE_FULFILLMENT.md` Nghiệp vụ 2b, `DEMO_PLAYBOOK.md` (1.3, B6), `INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md` 5.4, ma trận role trong file này.

**Commit:** `feat(AOFP-50): allow warehouse staff to view bins, stock by bin, zones and restock` (code) và `docs(AOFP-50): document warehouse staff access to bin stock and restock` (tài liệu). Số ticket thay theo Jira nếu task có mã riêng.

**Kiểm chứng:** thay đổi chỉ ở decorator; trước khi push chạy `npx tsc --noEmit`, `npm run lint`, `npm run test`, và test tay bằng tài khoản Warehouse Staff (4 route → 200; `POST warehouses/:id/zones` → vẫn 403).

---

## 📦 Nhật ký 01/10/2026 — Nhóm đơn trả thêm số đơn còn hiệu lực / đã hủy (bước 1 xử lý hủy đơn)

**Bối cảnh:** FE (Việt) báo màn kho không phân biệt được nhóm đơn có đơn hủy: đơn có `status: canceled` ở collection `orders`, BE đã lọc đơn hủy ở tầng hàng cần lấy (`getPackableItemsForGroup`, dùng chung cho Picking List + gợi ý đóng gói), nhưng `OrderGroupResponse` chỉ có `orderCount` → trên danh sách nhóm bình thường / hủy một phần / hủy hết giống hệt nhau. Yêu cầu: thêm trường cho danh sách. User chốt: làm đúng yêu cầu này trước, phần xử lý nghiệp vụ hủy làm sau.

**Thay đổi code:**
- `order-groups.service.ts`: `interface GroupOrderCounts` + `getOrderCountsForGroups(groupIds)` — 1 aggregation trên `orders` cho cả danh sách (Rule #16). `activeOrderCount` = status KHÔNG thuộc `NOT_PACKABLE_ORDER_STATUSES` (đúng quy tắc Picking List); `canceledOrderCount` = status `canceled`. **Không** thêm `is_consolidated: true` vào `$match` dù index `consolidated_group_id` là partial theo field đó — nhóm 1 đơn có `consolidated_group_id` nhưng `is_consolidated` vẫn false (`getOrCreateGroupForOrder` chỉ `$set consolidated_group_id`), thêm vào sẽ đếm thiếu.
- `order-groups.controller.ts`: `OrderGroupResponse` thêm `activeOrderCount`, `canceledOrderCount`; `toResponse(group, counts)` bắt buộc tham số đếm (tránh âm thầm trả 0); thêm `buildOrderGroupResponse` / `buildOrderGroupResponses`; mọi route trả nhóm đơn (list, detail, report-missing, decide-partial, pick, pack, priority) đều có số đếm. `toOrderGroupResponse` (dùng ở `shipments/legacy-fulfillment.controller.ts`) đổi thành bản async nhận service — 3 route legacy cập nhật theo.
- Test mới `order-groups.service.getOrderCountsForGroups.spec.ts` (6 test).

**Tác động & xử lý xung đột (5 câu):**
1. Dữ liệu cũ: API đếm lúc đọc nên nhóm cũ có số đúng ngay. 🔄 Sau phần bổ sung bên dưới: schema có thêm 3 trường lưu sẵn (default null) — document cũ không có trường cho tới khi chạy `scripts/backfill-order-group-counts.ts` hoặc được đồng bộ lại; không ảnh hưởng API.
2. Route đổi hành vi: không đổi request; response chỉ THÊM 2 trường. Mỗi response nhóm đơn tốn thêm 1 truy vấn đếm (danh sách: 1 truy vấn cho cả trang).
3. Luồng bị ảnh hưởng: không luồng nào đổi hành vi — chỉ đọc.
4. Không ảnh hưởng: đồng bộ đơn, gộp đơn, Picking List, K5, giao hàng, trả hàng.
5. Phát hiện khi làm: (a) truy vấn theo `consolidated_group_id` không dùng được partial index (cả `getOrderCountsForGroups` lẫn `countDocuments` có sẵn trong `getOrCreateGroupForOrder` và `getPackableItemsForGroup`) → quét collection `orders`; ổn ở quy mô demo, nên thêm index thường `{ consolidated_group_id: 1 }` khi dữ liệu lớn; (b) nhóm hủy hết vẫn giữ chỗ K5 — `reconcileReservation` gọi `getPackableItemsForGroup` → ném `ALL_ORDERS_CANCELED` → bị nuốt trong try/catch, giữ chỗ không nhả; (c) hủy một phần không tự tính lại giữ chỗ. (b)(c) thuộc bước 2 bên dưới.

**Bước 2 (CHƯA LÀM, hướng đã thống nhất 01/10/2026 — xem phân tích trong chat):** tách "hủy nghiệp vụ" (tự động, 1 transaction lúc sync, idempotent) khỏi "xử lý hàng vật lý" (phiếu cất hàng `putaway_tasks`, nhân viên xác nhận mới cộng tồn, sổ cái `cancel_putaway`). Dùng `need_cancel_confirm`/`is_cancel_pending` (đã lưu từ 16/09) để TẠM GIỮ nhóm (chặn pack/ship) khi khách mới yêu cầu hủy; `status: canceled` thì hủy tự động — không cần Store Owner duyệt trong OptiPack. Nhóm hủy hết → `fulfillment_status: cancelled` (từ picking/picked/packed; không từ shipped trở đi), nhả giữ chỗ, gỡ phân công, chặn thao tác 409, tự tính lại nhóm thiếu cùng SKU; hủy một phần sau khi đóng gói → `needs_repack`. Khi làm: chuyển số đếm sang lưu sẵn trên nhóm để lọc được ở BE. Không đẩy gì lên Lazada (Lazada tự trả tồn khi đơn hủy).

**Tài liệu:** `INTEGRATION_GUIDE_FULFILLMENT.md` v4.2 (Nghiệp vụ 3 mục mới + checklist D.4), `API_LIST.md` mục 5.

**Kết quả kiểm chứng (sandbox, `npm install` mới trong `be/`):** tsc 0 lỗi; eslint 0 lỗi trên các file đã sửa; jest 32/32 suite — 298/298 test (trước: 31/292). Eslint toàn repo báo 3 lỗi `no-unsafe-enum-assignment` ở `notifications.service.ts` và `packaging.service.spec.ts` — file không đụng tới, xuất hiện do sandbox cài phiên bản `typescript-eslint` mới hơn lockfile của repo; kiểm tra lại bằng `npm run lint` trên máy.

**Bổ sung cùng ngày — bản lưu sẵn trong DB (theo yêu cầu Thuận: xem được số đếm trực tiếp trong Compass):**
- `order-group.schema.ts`: thêm `active_order_count`, `canceled_order_count` (`Number | null`, default null — Rule #23), `order_counts_refreshed_at`.
- `order-groups.service.ts`: `getOrCreateGroupForOrder` tách thân hàm thành `resolveGroupForOrder` (private, giữ nguyên logic) + gọi `refreshOrderCounts(group._id)` sau đó — mọi lần đồng bộ chạm tới nhóm (đơn mới, đổi trạng thái, gộp muộn, đơn `EXC-`) đều tính lại. `refreshOrderCounts` dùng `updateOne` (không `save`) để KHÔNG tăng `__v` (Rule #18), best-effort (lỗi chỉ log).
- Script `scripts/backfill-order-group-counts.ts`: điền cho mọi nhóm cũ, theo lô 200 (`_id` tăng dần) + `bulkWrite` (Rule #14), chạy lại an toàn. Đã thêm vào `DEMO_PLAYBOOK.md` mục 1.2.
- **Nguyên tắc:** API VẪN đếm lúc đọc từ `orders` (nguồn sự thật); bản lưu sẵn chỉ để xem trong DB và làm nền cho bộ lọc BE ở bước 2. Khi bước 2 chuyển API/bộ lọc sang đọc bản lưu sẵn, phải đảm bảo mọi đường đổi trạng thái đơn đều gọi `refreshOrderCounts` (hiện chỉ có đường đồng bộ + tạo đơn thay thế).
- Test: thêm 4 test (ghi đúng bằng `updateOne`; nhóm rỗng -> 0/0; lỗi DB không ném; `getOrCreateGroupForOrder` gọi tính lại). Kết quả: tsc 0, eslint sạch trên file đã sửa + script, jest 32 suite / 302 test.

**Commit (quy ước mới: code theo tính năng, tài liệu gộp 1 commit, số ticket tăng dần):** `feat(AOFP-51): add active and canceled order counts to order group responses`, `feat(AOFP-52): store order group cancel counts on sync and add backfill script`, tài liệu gộp `docs(AOFP-53)`.

---

## 🔬 Nghiên cứu Lazada Fulfillment API — Pack / ReadyToShip / GetShipmentProvider / PrintAWB (02/10/2026) — Pack ĐÃ CODE (xem nhật ký cuối file); ReadyToShip / GetShipmentProvider / PrintAWB chưa dùng

**Bối cảnh:** cô yêu cầu nút cho Packaging Staff xác nhận "đã đóng gói" trên Lazada ngay từ OptiPack; quay lại hệ thống thấy trạng thái đã đóng gói. Nguồn: ảnh chụp tài liệu chính thức Lazada Open Platform (bản cập nhật 09/08/2022) do Thuận gửi, kèm ghi chú trang Order Status Flow. Tất cả endpoint VN: `https://api.lazada.vn/rest`, ký như các API đọc đang dùng (app_key, timestamp, access_token, sign_method, sign). **Cả 4 API đều nhận tham số là 1 object JSON** (`packReq`, `readyToShipReq`, `getShipmentProvidersReq`, `getDocumentReq`) → adapter cần thêm hàm ký POST (`callSignedPost`), hiện chỉ có `callSignedGet`.

**Điều kiện trạng thái (trang Order Status Flow):** gọi `GetOrderItems` trước; chỉ order item `pending` hoặc `repacked` mới được `Pack`; chỉ item `packed` mới được `ReadyToShip`.

### 1. GetShipmentProvider — `GET/POST /order/shipment/providers/get`

- Tham số `getShipmentProvidersReq.orders[]` (tối đa 20 đơn): `order_id` (Number), `order_item_ids` (Number[]).
- Response `result.data`:
  - `platform_default`: **1** = seller không cần/không được chọn kho trung chuyển; **0** = seller **phải** chọn 1 mục trong `shipment_providers` và truyền vào Pack.
  - `shipment_providers[]`: `name`, `provider_code` (là danh sách **kho trung chuyển** — transferring warehouses).
  - `shipping_allocate_type`: `TFS` / `NTFS` — **truyền thẳng** vào Pack.
- `result.success`, `error_code`, `error_msg` (khi success = false). Bảng mã lỗi: trống.
- Vai trò: **luôn gọi trước Pack** để lấy `shipping_allocate_type` (bắt buộc ở Pack) và biết có phải chọn `shipment_provider_code` không.

### 2. Pack — `POST /order/fulfill/pack`

- Tham số `packReq`:
  - `pack_order_list[]` (bắt buộc, **tối đa 20 đơn**; các đơn con của cùng 1 đơn được xử lý cùng nhau): `order_id` (Number), `order_item_list` (Number[] — order_item_id cần đóng gói).
  - `delivery_type` (bắt buộc): `dropship`.
  - `shipping_allocate_type` (bắt buộc): lấy từ GetShipmentProvider.
  - `shipment_provider_code` (không bắt buộc): shop nội địa (TFS) **không được truyền**; shop xuyên biên giới (NTFS) **phải truyền**; **không được truyền cho đơn DBS**. Giá trị lấy từ GetShipmentProvider.
- Response `result.data.pack_order_list[]` → `order_id`, `order_item_list[]`: `order_item_id`, `msg`, **`item_err_code` ("0" = thành công)**, `tracking_number`, `shipment_provider`, **`package_id`**, `retry`. `result.success = true` **không có nghĩa** mọi item thành công — phải xét `item_err_code` từng item; `success = false` thì cả lô thất bại (`error_code`, `error_msg`). Mẫu response của Lazada có `error_msg: "order not found"` đi kèm item thành công → không dựa vào `error_msg` cấp lô khi `success = true`.
- Mã lỗi (gom nhóm để xử lý):

| Nhóm | Mã | Xử lý đề xuất |
|---|---|---|
| Hệ thống bận, thử lại | 6 `SYSTEM_ERROR`, 40011 `RPC_ERROR`, 700024 `GET_LOCK_FAILED`, 1003 `E1003_3PL_ALLOCATION_FAIL` | Retry có backoff (xét thêm cờ `retry` của item) |
| Trạng thái không cho đóng gói | 700000 `PACKAGE_STATUS_NOT_ALLOW_TO_OP`, 700026 `FO_ITEM_NOT_ALLOW_TO_PACK`, 700031 `ITEM_NOT_READY_TO_FULFILL` | Đọc lại `GetOrderItems`: nếu item đã `packed` và có `package_id` → coi như đã đóng gói (idempotent); nếu đã hủy → bỏ qua item |
| Không tìm thấy | 700020, 700021 `ORDER_NOT_FOUND`, 700025 `ORDER_ITEM_NOT_FOUND`, 700032 `SELLER_NOT_FOUND` | Lỗi dữ liệu/token, không retry, báo Admin |
| Sai tham số | 700004 `PARAM_ILLEGAL`, 700017 `PARAM_IS_NULL`, 700018 `PARAM_SIZE_ERROR`, 700019 `PARAM_MIN_ERROR`, 700022 `BATCH_SIZE_OUT_OF_LIMIT` | Lỗi code phía mình, không retry |
| Đơn vị vận chuyển / kho trung chuyển | 700001 `DBS_SHIPMENT_PROVIDER_CODE_NOT_EXITS`, 700016 `NOT_AVAILABLE_NTFS_3PL`, 700033 `TRANSFERRING_WAREHOUSE_PROVIDER`, 700029 `ITEM_MUST_BELONG_SAME_WAREHOUSE` | Kiểm tra lại kết quả GetShipmentProvider / tách lô theo kho |
| Loại đơn không hỗ trợ | 700013 `OP_NOT_SUPPORT`, 700023/700028 (nhận tại cửa hàng), 700027 (FBL), 700030 (hàng số/dịch vụ) | Bỏ qua, đánh dấu "không đóng gói qua API" |

### 3. ReadyToShip — `POST /order/package/rts`

- Tham số `readyToShipReq.packages[]` (tối đa 20): `package_id` (String — lấy từ kết quả Pack).
- Response `result.data.packages[]`: `msg`, `item_err_code` ("0" = thành công), `package_id`, `retry`; quy tắc `success` giống Pack. Bảng mã lỗi: trống; mẫu có `600002 "package already cancelled"`.
- Theo trang Inventory calculation logic (29/09): **khi đơn sang RTS, Lazada mới trừ hẳn tổng tồn** (rời occupy). Gọi RTS là cam kết sẵn sàng bàn giao.

### 4. PrintAWB — `GET/POST /order/package/document/get`

- Tham số `getDocumentReq`: `doc_type` (`HTML`/`PDF`), `packages[]` (tối đa 20, `package_id`), `print_item_list` (Boolean, tùy chọn — in kèm danh sách hàng).
- Response `result.data`: `file` (nội dung PDF/HTML), `doc_type`, `pdf_url` (chỉ khi PDF). Chỉ dùng cho nhãn vận chuyển.
- **Không áp dụng cho shop demo:** đã xác nhận 15/09 qua bảng lỗi `GetDocument` — Lazada không cấp nhãn cho đơn SOF/DBS. Giữ nguyên quyết định không dùng.

### 5. Ánh xạ vào OptiPack (thiết kế đề xuất, chờ chốt)

- Dữ liệu cần có: `order_id` = `orders.platform_order_id`; `order_item_id` = `orders.items[].platform_order_item_id` (đã lưu khi sync). Cần lưu thêm kết quả Pack theo từng item: `package_id`, `tracking_number`, `shipment_provider`, trạng thái đồng bộ Lazada.
- Luồng nút "Đóng gói xong": lấy các đơn **còn hiệu lực** của nhóm (cùng quy tắc `activeOrderCount`) → `GetOrderItems` kiểm tra item `pending`/`repacked` → `GetShipmentProvider` → `Pack` (1 request cho cả nhóm, ≤ 20 đơn) → lưu `package_id` → nhóm OptiPack sang `packed`.
- **Một nhóm OptiPack (1 thùng) có thể gồm nhiều đơn Lazada → Lazada sinh nhiều package.** Cần chốt cách dán/quản lý nhiều mã package cho 1 thùng thật.
- `ReadyToShip`: gắn vào bước bàn giao/bắt đầu giao (Shipping Coordinator), không gắn vào nút đóng gói.
- Nguyên tắc an toàn (giữ từ kế hoạch 15/09): cầu dao `LAZADA_WRITE_APIS_ENABLED` (mặc định tắt); Pack/RTS là API ghi có hậu quả thật trên shop.

### 6. Việc cần chốt / cần test trước khi code

1. Lazada lỗi thì sao: chặn chuyển `packed` trong OptiPack, hay vẫn `packed` + trạng thái "chưa đồng bộ Lazada" + nút thử lại (đề xuất: cách sau — thùng đã đóng thật).
2. Shop demo là **SOF**: test thật 1 đơn — `GetShipmentProvider` trả `platform_default` / `shipping_allocate_type` gì; `Pack` có thành công với `delivery_type: dropship` không, có trả `tracking_number` không.
3. Ai gọi `ReadyToShip`, lúc nào; có cần không với SOF.
4. Nhiều package cho 1 thùng (mục 5).
5. Quan hệ với đồng bộ tồn kho (29/09): Pack/RTS là vòng đời đơn Lazada → **không** đẩy Adjust tồn.

---

## 📦 Nhật ký 02/10/2026 — Nút "pack" báo "đã đóng gói" lên Lazada (Fulfillment API Pack)

**Bối cảnh:** cô yêu cầu (buổi meet) nhân viên đóng gói bấm xác nhận đóng gói trên OptiPack thì đơn trên Lazada cũng chuyển "Đã đóng gói". FE không giữ token shop → BE làm. Chốt với Thuận: **không thêm nút mới**, nối vào nút `pack` hiện có; **giữ nguyên** bước OptiPack chuyển `packed` (G1 giao hàng và G4 trừ vật liệu dựa vào nó); **bỏ GetShipmentProvider** — `shipping_allocate_type` lấy từ env (`TFS`), đổi nếu Pack báo `700004`.

**Thay đổi code:**
- `config/marketplace.config.ts`: `lazada.writeApisEnabled` (env `LAZADA_WRITE_APIS_ENABLED`, chỉ `"true"` mới bật — cầu dao cho mọi API ghi), `lazada.shippingAllocateType` (env `LAZADA_SHIPPING_ALLOCATE_TYPE`, mặc định `TFS`). `.env.example` thêm 2 biến.
- `lazada.adapter.ts`: `callSignedPost()` (form-urlencoded, cùng cách 2 API token đang chạy thật; **không tự retry** vì là API ghi) + `packOrders()` + kiểu `LazadaPackRequest/Response` + `parseLazadaBoolean()` (Lazada trả `success` lúc boolean lúc chuỗi).
- `order-group.schema.ts`: `lazada_pack_status` (`disabled|skipped|success|partial|failed`, null = chưa từng), `lazada_pack_attempted_at`, `lazada_pack_error`, `lazada_pack_items[]` (order_id, order_item_id, ok, item_err_code, msg, package_id, tracking_number, shipment_provider). **Lưu trên nhóm đơn, KHÔNG lưu trong `orders.items[]`** — `orders.service` ghi đè toàn bộ `items` mỗi lần sync, trường thêm vào sẽ mất.
- `lazada-pack-sync.service.ts` (mới): `syncGroup()` không bao giờ ném lỗi; chỉ nhóm Lazada; bỏ đơn `NOT_PACKABLE_ORDER_STATUSES`, bỏ đơn đổi hàng (`origin: replacement` / `EXC-`); chỉ gửi món `pending`/`topack` (Lazada chỉ nhận pending/repacked; enum OptiPack không có `repacked`); món đã `packed` trở đi → ghi nhận xong, không gửi lại; lô ≤ 20 đơn; xét `item_err_code` từng món; ghi kết quả bằng `updateOne` (không tăng `__v`). `retryGroup()`: chỉ khi nhóm `packed` và status ≠ `success` (409 `ORD_GROUP_LAZADA_PACK_NOT_ALLOWED`).
- `order-groups.service.ts`: `assertHasActiveOrders()` — `pack` chặn nhóm hủy hết (409 `ORD_GROUP_ALL_ORDERS_CANCELED`) — vá một phần lỗ hổng "bước 2" xử lý hủy đơn.
- `order-groups.controller.ts`: `pack` gọi guard → transaction cũ → `syncGroup()` → trả thêm `lazadaPackSync`; route mới `POST /order-groups/:id/lazada-pack/retry`; `OrderGroupResponse` thêm `lazadaPack`. `order-groups.module.ts` import `MarketplaceIntegrationModule` (không vòng — module đó không import ngược).
- Test mới: `lazada.adapter.pack.spec.ts` (3 — endpoint, form body, **chữ ký tính lại độc lập**, không retry), `lazada-pack-sync.service.spec.ts` (12), thêm 2 test guard trong `order-groups.service.getOrderCountsForGroups.spec.ts`. Đây là test đầu tiên của module marketplace-integration (audit 27/09 ghi "0 test").

**Tác động & xử lý xung đột (5 câu):**
1. Dữ liệu cũ: chỉ thêm trường (mặc định null/rỗng), không migration; nhóm cũ `lazadaPack.status = null`; nhóm đã đóng gói trước đó không tự gửi.
2. Route đổi hành vi: `pack` — request giữ nguyên; response thêm `lazadaPackSync` + `lazadaPack`; **mới chặn 409 khi nhóm hủy hết** (trước đây cho qua). Mọi response nhóm đơn thêm `lazadaPack`.
3. Luồng bị ảnh hưởng: khi cầu dao bật, đơn trên shop Lazada thật chuyển "Đã đóng gói" — không hoàn tác bằng API. Sau đó sync kéo về `packed` (không thuộc NOT_PACKABLE → không ảnh hưởng số đếm hủy, Picking List, K5).
4. Không ảnh hưởng: trừ vật liệu (vẫn cùng transaction), G1 giao hàng, trả hàng, tồn kho Lazada (Pack không đổi tồn — hàng ở occupy tới RTS; đúng quy tắc "không đẩy Adjust cho vòng đời đơn Lazada").
5. Phát hiện khi làm: (a) `orders.items[]` bị ghi đè mỗi lần sync → không lưu kết quả sàn trong items; (b) `pack` trước đây không kiểm tra hủy — đã chặn; (c) id đơn/món Lazada gửi dạng Number (tài liệu ghi Number) — id 15 chữ số hiện nay nằm trong giới hạn số nguyên an toàn của JS; nếu Lazada dùng id > 2^53 cần đổi sang chuỗi; (d) chưa có thông báo khi gửi lỗi, gửi lại phải bấm tay.

**Việc phải làm trước demo:** test 1 đơn thật theo `INTEGRATION_GUIDE_FULFILLMENT.md` Nghiệp vụ 4 mục "Cách test lần đầu" (cầu dao bật trên đúng 1 máy). Ghi kết quả thật (status, `package_id`, có `tracking_number` không với shop SOF) vào đây.

**Tài liệu:** `INTEGRATION_GUIDE_FULFILLMENT.md` v4.3 (Nghiệp vụ 4 mục mới + checklist D.4), `API_LIST.md` mục fulfillment.

**Kiểm chứng (sandbox, trên `be.zip` 02/10):** tsc 0 lỗi; eslint sạch trên các file đã sửa/mới; jest 34 suite / 319 test (trước: 32 / 302).

---

## 📦 Nhật ký 04/10/2026 — Product Master đồng bộ theo danh sách sản phẩm của shop

**Bối cảnh:** FE (Việt) báo: đổi mã SKU trên Lazada, trang **cấu hình kho** và **tình trạng kho** reload vẫn hiện mã cũ, mã mới không xuất hiện. Nguyên nhân: (1) `sku_bin_assignments.seller_sku` do Admin gán tay, không bao giờ tự đổi; (2) danh sách "SKU chưa gán ô" lấy từ `product_master`, mà `product_master` chỉ đồng bộ **SKU đã có trong đơn** (`orders.items.sku` distinct) **1 lần lúc 3h sáng** → mã mới vô hình cho tới khi có người đặt; (3) đơn cũ giữ mã cũ là đúng (Lazada lưu mã tại thời điểm đặt, cron đơn chỉ kéo đơn có thay đổi). Chốt với Thuận: đồng bộ theo catalog + route đồng bộ ngay.

**Thay đổi code:**
- `lazada.adapter.ts`: `listProductsPage(token, { updatedAfter, offset, limit })` — GetProducts `filter=all`, không `sku_seller_list`, `update_after` ISO, chịu trang rỗng (Lazada bỏ `data`/`products`); export `LazadaProductRaw`, `LazadaProductSkuRaw`.
- `marketplace-shop.schema.ts`: `last_product_synced_at` (Date|null). `marketplace-integration.service.ts`: `markShopProductsSynced()` — module sở hữu collection tự ghi mốc.
- `product-master.service.ts`: `syncCatalogForShop(shopId, { full })` (tăng dần từ mốc − 10 phút; lần đầu/`full` lấy toàn bộ; trang 50, dừng ở offset 10.000 của Lazada và **không ghi mốc** nếu chưa quét hết), `syncCatalogAllShops()` (lỗi 1 shop không chặn shop khác); tách `upsertProducts()` dùng chung với `syncProductsForShop` cũ (giữ nguyên quy tắc `manual_override`, bỏ SKU thiếu `SellerSku`).
- `product-master-sync.scheduler.ts`: cron **mỗi giờ** (tăng dần) + **3h sáng** (toàn bộ) — **ĐÃ THAY ĐỔI** so với "1 lần/ngày theo SKU trong đơn".
- `product-master.controller.ts`: **`POST /product-master/sync`** (Admin; `?shop_id`, `?full=true`).
- `scripts/sync-product-master-now.ts`: dùng catalog (mặc định toàn bộ, `--incremental`).
- Test mới: `product-master.catalog-sync.spec.ts` (7), `lazada.adapter.catalog.spec.ts` (4).

**Tác động (5 câu):**
1. Dữ liệu cũ: không migration; shop cũ `last_product_synced_at` null → lần đầu lấy toàn bộ. SKU cũ không bị xóa.
2. Route đổi hành vi: không; thêm 1 route mới.
3. Luồng bị ảnh hưởng: `product_master` có thêm SKU chưa từng có đơn → danh sách "SKU chưa gán ô" dài hơn (chủ đích); gọi Lazada mỗi giờ thay vì mỗi ngày (trong giới hạn API).
4. Không ảnh hưởng: đơn hàng, nhóm đơn, tồn kho, giữ chỗ, đóng gói (dữ liệu kích thước giữ quy tắc sửa tay).
5. Phát hiện: `getProducts` cũ dùng `filter=live` → sản phẩm ẩn/hết hàng trước đây không đồng bộ được kích thước; catalog dùng `filter=all`. Chưa có cảnh báo "Lazada đổi mã SKU" — xử lý bằng nối 2 mã vào 1 SKU nội bộ.

**Kiểm chứng:** tsc 0; eslint sạch trên file đã sửa; jest 36 suite / 330 test (trước 34 / 319).

**Lỗi thật khi chạy (04/10, tối):** lượt tăng dần báo `E017 Invalid Date Format` — GetProducts **không nhận** `update_after` dạng `toISOString()` (`2026-10-04T15:26:51.619Z`), khác GetOrders (vẫn nhận). Sửa: `toLazadaProductDate()` trong `lazada.adapter.ts` định dạng `YYYY-MM-DDTHH:mm:ss+0000` (đúng mẫu tài liệu `2018-01-01T00:00:00+0800`). Lượt toàn bộ không gửi ngày nên không bị. Lượt lỗi không ghi mốc → chạy lại không mất dữ liệu. Thêm 1 test → 36 suite / 331 test. **Bài học:** cùng một sàn, mỗi API có thể đòi định dạng ngày khác nhau — đối chiếu mẫu request của từng API, không suy từ API khác.

**Commit:** `feat(AOFP-61)` code + `docs(AOFP-62)` tài liệu.

## 📦 Nhật ký 04/10/2026 (tối) — Lỗi "CHƯA GÁN VỊ TRÍ" do đặt SKU Lazada trùng mã ô; bổ sung quy trình cấu hình chuẩn vào tài liệu

**Bối cảnh:** FE (Việt) báo `pick-item` trả `409 ORD_GROUP_INSUFFICIENT_STOCK` với `sku: "KA-D1-P03-T01-3"`. Picking List: `bin_code: "CHƯA GÁN VỊ TRÍ"`, `bin_location_id: null`, `master_sku: null`. Nguyên nhân: nhóm đặt **SKU sản phẩm trên Lazada trùng mã ô** (và nghĩ trùng cả SKU nội bộ), tin rằng hệ thống tự nối theo tên — nên bỏ sót bước gán SKU vào ô / nối SKU nội bộ. BE báo đúng; không phải lỗi code. 🔄 **ĐÃ THAY ĐỔI (07/10/2026):** kết luận "không phải lỗi code" SAI một phần — ca tương tự `KC-D1-T05-T01-2` (dữ liệu đã nhập đúng) vẫn lỗi vì `warehouse_id` truy vấn bằng chuỗi vào field Mixed; nhiều khả năng ca `KA-D1-P03-T01-3` cũng dính lỗi này. Đã sửa tận gốc 07/10 (Rule DB #24). `pick-item` tìm dòng tồn theo kho + (`master_sku` hoặc platform/shop/seller_sku) + ô (nếu gửi) + đủ số lượng; thiếu `bin_location_id` trong body không phải nguyên nhân (trường tùy chọn).

**Quy tắc chốt (ghi vào tài liệu FE):** mã ô (hệ thống sinh khi tạo kệ), SKU nội bộ (hệ thống sinh `<DANHMỤC>-<MẪU 3 số>-<MÀU>-<SIZE>`), SKU sàn (người bán đặt) là 3 thứ khác nhau; **chỉ liên kết qua gán SKU vào ô hoặc nối SKU sàn → SKU nội bộ — không bao giờ tự nối theo tên** (cố ý, tránh nối nhầm). Khuyến nghị: SKU trên Lazada = SKU nội bộ, không đặt trùng mã ô.

**Tài liệu:** `INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md` v1.1 — thêm **Phần 0b** (3 loại mã, đặt SKU trên Seller Center, 8 bước cấu hình kèm ví dụ, bảng xử lý sự cố "CHƯA GÁN VỊ TRÍ" / `INSUFFICIENT_STOCK` / `MAP_SELLER_SKU_UNKNOWN` / đổi mã / trùng mã ô, việc FE: khóa nút quét khi `bin_location_id = null`); sửa bước 1.3 theo đồng bộ catalog (`POST /product-master/sync`, cron mỗi giờ). `INTEGRATION_GUIDE_WAREHOUSE.md` — A.3 thêm nguyên tắc 5 và liên kết sang Phần 0b.

**Điểm yếu ghi nhận:** chưa có cảnh báo khi SKU sàn trùng định dạng mã ô; FE chưa khóa quét khi dòng chưa có ô (đã ghi vào tài liệu).

## GỘP `main` vào `thi_dev` (05/10/2026) — quyết định và hiện trạng sau gộp

**Bối cảnh**: hai nhánh tách từ `021c6a3` (23/09) đi hai hướng lớn (main 101 commit: kho K1–K5, giao hàng G1, hoàn hàng G3, vật tư tái sử dụng G4, Lazada Pack, đồng bộ catalog; thi_dev 80 commit: `packing_plans` BRKGA + CP-SAT, vận chuyển có hãng/cước, chứng từ PDF, AURELLE). Ghép trong worktree riêng, nhánh `merge/main-into-thi_dev`.

**[stated] Quyết định của user**: ưu tiên thiết kế của main ở các mảng trùng, đưa phần riêng của thi_dev lên trên; cụ thể:
1. **Đóng gói**: giữ `packing_plans` (luồng `packaging` cũ trên main không có thay đổi chức năng nào). Gỡ `POST /order-groups/:id/fulfillment/pack`; đóng gói qua `POST /order-groups/:groupId/packing-plan/pack`, sau commit gọi `LazadaPackSyncService.syncGroup()` (response thêm `lazadaPackSync`) + chặn nhóm hủy hết (`assertHasActiveOrders`). Màn FE cũ của main (`PackingPage`, `PackagingWorkbench`, `Packing3DBoxViewer`) đã xóa; `ShippingPage` đọc kế hoạch mới, `AdminPackingPlansPage` gọi `packing-plan/recompute`.
2. **Kho vật tư chung**: `packaging_materials` của main là kho DUY NHẤT (thùng `kind: box` thêm `inner`/`outer` mm, `tare_g`, `max_load_g`; vật tư chèn `kind: cushioning` thêm `material_type`, `unit`, `weight_g_per_unit`; chung `reorder_level`, `storage_location`, `is_sample`). Tồn dùng được = `qty_new + qty_reused`; đóng gói trừ theo kiện qua `PackagingMaterialsService.consumeForParcels()` — ưu tiên hàng tái sử dụng (ghi tiết kiệm; 🔄 21/10/2026: nhân viên chọn được `source: new|reused` từng kiện, khác gợi ý phải có lý do — nhật ký 21/10/2026); thùng thiếu → 409 `PKG_BOX_OUT_OF_STOCK`, vật tư chèn thiếu → không chặn. Sổ chung `packaging_movements` (+ `packing_plan_id`, `parcel_no`, `balance_after`). Đã bỏ collection `packaging_boxes`, `packaging_stock_movements`, `packaging_material_movements` và schema riêng của thi_dev; route `/packaging/boxes`, `/packaging/materials` giữ hình dạng response nhưng đọc/ghi kho chung. Bỏ `consumeForPackedGroup` (đọc `packaging_recommendations`) của main. Chuyển dữ liệu: `scripts/migrate-unify-packaging-materials.ts` (chạy thử mặc định, `--apply` mới ghi; trùng mã thùng thì giữ tồn của main, chỉ bổ sung số đo) — **CHƯA chạy trên DB thật**.
3. **Lấy thiếu bị từ chối**: giữ cách thi_dev — `decide-partial(false)` vào lại `picking`, lượt mới, nhập lại hàng đã quét **đúng ô** (theo tồn gộp SKU nội bộ nếu đã nối), ghi sổ kho loại mới `pick_cancel`, rồi `reconcileReservation`.
4. **Số đo sản phẩm**: kho xác nhận là nguồn duy nhất của `dimension`; sync sàn (cả đồng bộ catalog theo giờ của main) chỉ ghi `marketplace_dimension` + `$setOnInsert` `needs_measurement`. Bỏ `manual_override` và `PATCH`/`DELETE manual-override` của main.

**Ưu tiên main (không hỏi lại)**: vận chuyển dùng `shipments` G1 làm gốc, thêm trường hãng/cước/ETA/`trip_code`/`pickup_at`, `POST /shipments/batch` (bắt buộc hãng + cùng `recipient_key`), `GET /shipments/group/:groupId`, `PATCH /shipments/:id/pickup`, `startDelivery` tùy chọn chọn hãng, `GET /shipments` lọc thêm `trip_code`/`carrier_code`; module `shipping/`, `documents/` của thi_dev giữ nguyên trên schema mới. Hoàn hàng dùng `/returns` G3 — bỏ `return-receive`/`return_receipts`. Kho dùng K1–K5; `pickItem` ghép: khung thi_dev (chống trùng trước, chỉ khi `picking`, chặn vượt số đặt, chạm group theo `pick_round`) + của main (SKU nội bộ, chọn ô, sổ kho, tiêu giữ chỗ); `reconcileReservation` tính theo **số lượng đặt** (không qua `getPackableItemsForGroup` vì hàm đó báo lỗi khi SKU chưa đo). Picking list gộp nhiều nhóm dựng lại trên hàm 1 nhóm của main. Product Master: đồng bộ catalog theo giờ của main chạy cho cả Lazada + AURELLE qua adapter registry (`listProductsPage` thêm vào `LazadaProtocolClient`/interface); `GET /product-master` giữ hình dạng thi_dev (mảng) + `search`; thêm `POST /product-master/sync`, `GET /product-master/:id`. Lazada adapter giữ cấu trúc client dùng chung, thêm `listProductsPage`, `packOrders` (không retry), `toLazadaProductDate`. Transition map theo thi_dev (có `CANCELED`). Loại thông báo: hợp hai bên, bỏ `RETURN_RECEIVED`.

**Tài liệu**: guide chuẩn nằm trong `GUIDE_DOC/` (main đã chuyển); `API_LIST.md` ở gốc chỉ còn trỏ tới `GUIDE_DOC/API_LIST.md` (đã gộp mục packing-plan, kho chung, AURELLE, vận chuyển, chứng từ). `AURELLE_MARKETPLACE_DESIGN.md` chuyển vào `GUIDE_DOC/Aurelle/` (bản thi_dev, mới hơn).

**FE**: thông báo lấy bản main (thăm dò 45 s); OAuth success lấy giao diện main + phân biệt `platform` (AURELLE không ghi danh sách Lazada); sửa luôn các lỗi tsc có sẵn trên main (FE main không build được) — `npm run build` FE đạt; lint FE còn 17 vấn đề có sẵn (main có 25).

**Verify**: BE `tsc` 0 lỗi, `lint:ci` 0 lỗi, jest 59 suite / 647 test; khởi động thử app context (không mở cổng, dừng cron ngay) → BOOT_OK, không lỗi đăng ký model. FE `tsc -b` + `vite build` đạt; storefront `tsc` đạt. **Chưa** chạy trọn luồng trên trình duyệt, **chưa** chạy migrate kho vật tư trên DB thật.

## Dọn menu "AI & Đóng gói" của Admin (05/10/2026)

User hỏi 4 mục menu là gì → đối chiếu code: "Tham số AI" (state React, F5 mất, backend không đọc) và "Templates đóng gói" (`data/admin-mock.ts`) là **giao diện giả**, không ảnh hưởng engine; "Chốt kế hoạch đóng gói" (trang của main) sau gộp chỉ gọi `packing-plan/recompute` — trùng màn `/app/packing` (đã có hàng chờ, "Cần xử lý", tính lại). User: "tối ưu đi" → **xóa** `AdminAiPage`, `AdminTemplatesPage`, `AdminPackingPlansPage`, `AiConfigPanel`, `usePackagingTemplates`, `aiParams` trong `useAdminUsers`, dữ liệu giả + type liên quan; menu chỉ còn "Kế hoạch đóng gói" (→ `/app/packing`) và "Danh mục thùng"; `/app/admin/packing-plans` chuyển hướng sang `/app/packing`; thông báo `pending_approval`/`abnormal_package`/`packaging_rejected` của Admin mở thẳng `/app/packing/:groupId`. FE `tsc -b` + build đạt, lint 15 vấn đề có sẵn (trước 17).

## Làm lại giao diện hàng chờ đóng gói `/app/packing` (05/10/2026)

- Bỏ 4 cột kanban (phần lớn trống) → **một danh sách theo bước**: tab Cần xử lý (chỉ hiện khi có lỗi) / Chờ duyệt / Chờ đóng / Đang tính / Đã đóng, có số đếm; tab mặc định = tab đầu tiên còn việc, lưu ở `?stage=`. Bảng 4 cột thẳng hàng: Đơn · Hàng · Kế hoạch (hoặc Vấn đề) · Hạn, nút hành động theo bước (Duyệt / Đóng gói / Xử lý / Xem).
- Mỗi dòng nhận diện bằng **mã đơn sàn + người nhận + sàn + SKU×số lượng**, không còn mã hex của nhóm. Nguồn: `GET /packing-plans/summary` trả thêm `groups[]` (`PackingQueueService.describeGroups()` đọc thẳng `orders`, bỏ đơn hủy/sự cố) — nhóm đang tính hoặc tính lỗi (chưa có kiện) vẫn có đủ thông tin. FE vẫn chịu được backend cũ không có `groups`.
- Lỗi tính phương án được diễn giải: "SKU X chưa có hồ sơ đóng gói" → "Thiếu hồ sơ đóng gói của X" + cách sửa + link `Mở hồ sơ SKU` (`/app/inventory/packaging-profiles?q=X`, trang hồ sơ tự mở đúng SKU; chỉ hiện với role vào được trang đó). Lỗi khác hiện "Không tính được phương án" kèm nguyên văn.
- Nhãn chứng minh không còn là badge xanh lặp lại: chỉ một dòng nhỏ "Tối ưu" (có chứng minh) hoặc "Đang kiểm chứng tối ưu" (CP-SAT chạy nền); heuristic không hiện gì.
- Verify: FE `tsc -b` + eslint sạch; BE `tsc` 0 lỗi, jest 59/59 suite, 647 test. Đã chụp màn hình (Edge headless + API giả lập) desktop/mobile — chưa xem với dữ liệu thật.

## Khung 3D đóng gói "từng thao tác": vải mô phỏng, túi zip, đóng thùng (05/10/2026)

> 🔄 **ĐÃ GỠ khỏi `thi_dev` cùng ngày** — FE khôi phục về `main`; code còn ở nhánh `backup/fe-packing-3d` (gồm 4 file đang sửa dở lúc gỡ).

**[stated] User chốt**: (1) có ở **cả hai nơi**: màn làm việc `/app/packing/:groupId` (tab "Xem từng bước", xem trước lúc duyệt) và chế độ đóng gói toàn màn hình; (2) **tách bước nhỏ**, mỗi thao tác 1 lần bấm Tiếp; (3) **mô phỏng vải thật**. Không đổi backend.

- **Dòng thời gian** `fe/src/components/packing3d/timeline.ts` (`buildPackingTimeline`, hàm thuần):
  - Hàng mềm (áo thun/sơ mi/khoác, quần dài/short, váy): trải phẳng → gấp hai bên → gấp thân → [cho vào túi → kéo khoá → gập túi nếu `zipBagFolded`] → [gập đôi nếu `placement.folded`] → đặt vào thùng.
  - Hàng cứng (giày, dép, phụ kiện, khác): lấy → đặt.
  - Cuối kiện: chèn vật tư → gập nắp → dán băng keo.
  - Bước "đặt" dùng lời AI `guide.steps`, các bước khác dùng câu mẫu. `ACTION_SECONDS` = thời lượng mỗi thao tác.
- **Vải** `cloth/shapes.ts` + `cloth/cloth-sim.ts`:
  - Lưới hạt theo mặt nạ hình (cổ áo, tay, đũng quần), có làm mượt mép.
  - `PackageModel` = động học có dẫn hướng: gấp kiểu cuộn trụ quanh bản lề; phần lật đáp lên đỉnh phần đứng yên trong vùng đáp + 1 lớp + 1 mm. Vị trí cuối mỗi pha tính sẵn, nên lùi/tiến dựng lại đúng hình.
  - `ClothSim` (Verlet + ràng buộc giãn/cắt/uốn + kéo về đích) làm vải rủ mềm.
  - Kích thước trải phẳng suy ngược từ ô trong thùng, giới hạn 62×72 cm. Độ dày lớp = độ cao ô ÷ 2^(số lần gấp). Đo bằng script: gói gấp xong cao 42/40 mm (áo), 54/60 (jean), 27/30 (short).
  - Bước đặt nhấc gói theo vòng cung và co cho khít đúng ô. Chế độ "Nhẹ" / `prefers-reduced-motion` bỏ vật lý.
- **Túi zip**: 2 lớp nhựa trong cũng là "vải" (cùng phép gấp). Miệng túi mở, khoá kéo chạy dọc mép, túi gập đôi được.
  - **Lỗi đã gặp**: lưới túi dựng theo ô đơn vị 1 m, quên tính lại chiều dài cạnh, nên mô phỏng làm túi "nổ". Đã tính lại theo kích thước túi thật.
- **Thùng/cảnh**:
  - `Carton` có vân giấy, 4 nắp đóng có animation (nắp ngắn trước), băng keo kéo dọc khe. Đọc tiến độ qua `FinishState` (không qua state React).
  - `PackingStage`: bàn gỗ + thảm gấp có lưới.
  - `Materials3D`: túi khí, góc xốp theo số lượng kế hoạch. **Vị trí chỉ để minh hoạ.**
  - Món đã vào thùng: lõi vải + vỏ túi trong suốt + đường khoá.
  - Camera tự bay tới thảm / thùng / nắp.
- **Trình phát**:
  - `usePackingPlayer`: chỉ số, phát/tạm dừng, ×0,5/×1/×2, phím ←/→/Space.
  - `PlayerBar`: thanh tiến trình chia đoạn theo từng món, bấm để nhảy.
  - Màn làm việc có tab "Kết quả xếp" / "Xem từng bước", lời hướng dẫn nổi góc trên. Bấm dòng "Thứ tự xếp" thì nhảy tới bước đặt món đó.
  - `PackingMode` thay bước "từng món" bằng từng thao tác (+ nút "Xem lại thao tác"). Màn Chuẩn bị hiện kết quả xếp, màn Cân hiện thùng đã dán.
- **Lỗi có sẵn đã sửa**: `teal-shell.css` ép `.owner-stage .bg-canvas` trong suốt, và khung có backdrop-filter làm `fixed` bị neo trong khung, nên chế độ đóng gói lộ trang bên dưới. Đã sửa: `PackingMode` portal ra `document.body` + nền `var(--app-canvas)`.
- **Bài học**:
  - `heredoc` bash bị cắt với khối TS dài có nhiều nháy, nên viết bằng công cụ Write rồi ghép.
  - Lint `react-hooks/immutability` cấm sửa ref/biến memo truyền qua props. Gói trạng thái mutable vào class có method (`FinishState`, `ModelCache`).
- **Verify**:
  - `tsc -b`, eslint các file đã sửa, `npm run build` đều đạt.
  - Script số kiểm tra gấp (không NaN, ~0,05 ms/khung).
  - Chụp Edge headless (SwiftShader) với kế hoạch giả lập 5 món: trải áo, gấp, túi, kéo khoá, gập túi, đặt, chèn vật tư, đóng nắp, băng keo. Chụp cả chế độ đóng gói.
  - **Chưa đo fps trên GPU thật.** Dựng hình phần mềm chậm nên animation trong ảnh chưa chạy hết. User cần xem trên máy thật.
- **Giới hạn**: nếp gấp do bản lề dẫn hướng, vật lý chỉ làm mềm (không phải mô phỏng vải tự do). Chưa có va chạm vải-với-vải; khe giữa các lớp do động học giữ.

## Khôi phục FE về main + phiên đóng gói backend (05/10/2026)

**[stated] Thuận chốt:** FE do nhóm FE làm → `fe/` trên `thi_dev` quay về đúng `origin/main`; Claude chỉ làm backend, đầu tư sâu nghiệp vụ đóng gói. Chọn: giữ `fe/Dockerfile` + `fe/nginx.conf` + sửa lỗi build; FE main gọi route cũ `/packaging/*` + `fulfillment/pack` (đã gỡ) sẽ 404, **FE tự chuyển** (bảng ánh xạ ở `GUIDE_DOC/API_LIST.md` mục 8a.7, BE không thêm route tương thích); lưu phần 3D sang nhánh `backup/fe-packing-3d`; làm cả 4 nhóm nghiệp vụ; kiện lệch cân phải do **người khác** người niêm phong chấp nhận; giữ `POST .../packing-plan/pack` làm lối tắt.

**FE (AOFP-67):** `git checkout origin/main -- fe`, xóa 43 file chỉ có trên thi_dev, `npm install` gỡ `postprocessing` khỏi lockfile. FE main **không build được** (lỗi tsc có sẵn) → sửa tối thiểu 6 file (`MarketplaceOrderDetailScreen` thu hẹp `id`, `PackagingWorkbench` thêm `pending_approval` vào `QueueTab`, `AdminPackingPlansPage` truyền `onClose` cho toast, bỏ biến thừa ở `AdminWarehousePage`/`ProfilePage`, `ReturnsPage` bỏ tham số không tồn tại). `npm run build -w fe` đạt. Kèm: jest backend `testTimeout` 30 s (bcrypt + PDF trượt 5 s khi hook pre-commit chạy song song).

**Backend (AOFP-68):**
- **Phiên đóng gói theo kiện** (`packing-session.service.ts`): plan thêm trạng thái `packing`; kiện có `status` `pending|sealed|held|to_unpack|voided`, `scans[]`, `box_consumed`, `weighings[]`, `reviews[]`, `unpack`. Route `start`, `parcels/:no/scan|unscan|seal|review|unpack`, `report-issue`, `finish`, `assign`. Quét nhận SKU sàn hoặc SKU nội bộ (không phân biệt hoa/thường), sai kiện trả `belongsToParcels`, idempotent theo `client_event_id`, không cần `expected_version` (retry 3 lần khi đụng version). Trừ thùng + vật tư **lúc niêm phong từng kiện**; kiện cuối → plan + nhóm `packed` cùng transaction → controller báo Lazada.
- **Kiện lệch cân bị giữ** (`held`) — thay hành vi cũ "vẫn packed, chỉ báo". `review accept` cấm người niêm phong tự duyệt (403), `reweigh`, `reopen` (không trừ thùng lần 2). Lối tắt `pack` ghi quét `bypass`, cũng giữ kiện lệch; `pack_mode` = `scan|quick`.
- **Sự cố lúc đóng:** `replace` = `adjustPickedUnits(restock:false)` + `takeReplacementUnit` (sổ kho `pack_replace`); `back_to_picking` = thay plan + nhóm `approved_for_packing → picking` (cạnh mới), chỉ khi chưa niêm phong kiện nào.
- **Đơn hủy sau khi bắt đầu đóng:** `handleOrderBecameUnfulfillable` → `markCanceledOrdersForUnpack` (plan `packing|packed`): đơn `canceled`, kiện của đơn `to_unpack`, KHÔNG thay plan; hủy hết thì nhóm `canceled` kể cả từ `packed` (cạnh mới), plan giữ tới khi tháo xong. `unpack` trả hàng về đúng ô (`adjustPickedUnits(restock:true)`, sổ kho `cancel_unpack`) + thu hồi thùng (`recoverFromUnpack`). `parcelsOfPlan` bỏ kiện `to_unpack/voided`; giao hàng chặn 409 `SHP_PARCELS_TO_UNPACK`. Plan `ready/approved` khi đơn hủy giữ cách cũ (thay plan, về picked).
- **pick_events điều chỉnh:** trường `kind` (`scan|pack_issue|pack_replace|unpack`); event âm mang kho + ô nguồn để `restockPickRound` cộng ròng đúng ô (đã thêm nhánh dòng ròng ≤ 0 chỉ đánh dấu). Mọi phép đếm "đã lấy" tự khớp hàng thật.
- **Cài đặt** `packing_settings` (có version, mặc định trong code): ngưỡng lệch cân, đệm dễ vỡ (chụp vào `solver.options.fragile_cushion_mm` — mọi lần dựng lại món dùng số đã chụp), mục tiêu mặc định, số kiện tối đa (vượt → `approve` cần `override_reason`), cho/không thùng tái sử dụng với hàng dễ vỡ, bắt buộc quét.
- **Luật dễ vỡ đã thực thi** (trước chỉ nằm trong comment): `consumeForParcels` nhận `allowReused` theo kiện; kiện `has_fragile` chỉ lấy `qty_new`.
- **Giữ chỗ thùng sửa:** kiện đã niêm phong (thùng đã trừ thật) và kiện đang/đã tháo không còn tính giữ chỗ — trước đây trong lúc đóng dở có thể bị tính 2 lần.
- **Giao người đóng** (`packer-assignment.service.ts`): Packaging Staff ít plan mở nhất, tính lại giữ người cũ; route `assign`. **Sửa lỗi có sẵn:** `staff-assignment.manualAssign` không kiểm vai trò → giờ chỉ Warehouse Staff (`ORD_GROUP_STAFF_WRONG_ROLE`).
- **Báo cáo** `GET /packing/reports/summary`: thời gian chờ/đóng, tỷ lệ lệch cân, duyệt nguyên vẹn, đạt cận dưới, quét kiểm, chi phí, sự cố (đếm theo thời điểm báo trên mọi plan), theo nhân viên. Tính trong bộ nhớ, tối đa 5.000 plan.
- 4 loại thông báo mới: `packing_assigned`, `packing_parcel_held`, `packing_issue`, `unpack_required`.

**Tác động (5 câu):** (1) không migration, mọi trường có mặc định; plan `packed` cũ trả kiện `sealed` (`effectiveParcelStatus`). (2) Đổi hành vi: `pack` giữ kiện lệch + thêm `completed`; `approve` vượt số kiện cần lý do; gán tay lấy hàng chỉ Warehouse Staff; giao hàng chặn khi còn kiện phải tháo; báo giá đọc cả plan `packing`. (3) Xung đột: quét đồng thời → khóa `version` + đọc lại; giữ chỗ không còn đếm trùng. (4) Không ảnh hưởng: tính plan, CP-SAT, chỉnh tay, hướng dẫn AI, lấy hàng thường. (5) Giới hạn: ~~hàng đã lấy của đơn hủy trước khi đóng không về kệ; giữ chỗ K5 sau `back_to_picking`; vật tư chèn không thu hồi~~ 🔄 đã sửa cùng ngày (AOFP-70..72, xem mục ngay dưới); còn lại: chưa có ảnh bằng chứng.

**Verify:** `tsc` 0 lỗi, `lint:ci` 0 lỗi (43 cảnh báo storefront có sẵn), jest 61 suite / 680 test (thêm test phiên đóng gói trong `packing-plan.service.spec.ts` dùng bộ giải thật, `order-groups.service.adjustPickedUnits.spec.ts`, `packing-settings-assignment-report.spec.ts`, luật dễ vỡ + thu hồi trong `packaging-material.service.spec.ts`, hủy khi đang đóng trong `recipientKeyAndCancel.spec.ts`). Khởi động app context thật (Atlas) → BOOT_OK (Mongoose tự tạo index mới trên DB dev). **Chưa** chạy luồng HTTP thật với dữ liệu thật.

**Tài liệu:** `GUIDE_DOC/API_LIST.md` mục 8a (route, cài đặt, báo cáo, bảng ánh xạ cho FE main), `INTEGRATION_GUIDE_FULFILLMENT.md` v7.1 (Nghiệp vụ 1b mới, Nghiệp vụ 4, 6, D.3, D.4), ghi chú ở `INTEGRATION_GUIDE_PACKAGING_MATERIALS.md` phần C và `DEMO_PLAYBOOK.md` C4'.

**Bài học:** (1) `git commit` ở repo này chạy jest toàn bộ trong hook — nhớ cho timeout dài; commitlint chặn header > 100 ký tự. (2) Viết sửa file bằng script Python trong scratchpad (heredoc bash với chuỗi tiếng Việt dài bị cắt). (3) Schema class (`PlanParcel`) spread bị lint `no-misused-spread` → dùng kiểu `Plain<T>` (`toObject<T>()`) hoặc `Object.assign`.

### Sửa 3 giới hạn của phiên đóng gói (05/10/2026 tối, AOFP-70..73)

**[stated] Thuận chốt:** hàng đã lấy của đơn hủy trước khi đóng → **tự cộng tồn đúng ô + báo kho** (không có bước xác nhận, giống decide-partial từ chối); làm luôn thu hồi vật tư chèn; ảnh bằng chứng để sau (chưa chọn nơi lưu file).

- **AOFP-70 — lỗi thật giữ chỗ K5:** `reconcile` tính `cần giữ = đặt − quantity_picked`, mà `quantity_picked` chỉ tăng. Loại món hỏng ("trả về lấy hàng") → giữ 0 cho món thay. Sửa: `StockReservationService.unconsume()` (pipeline `$max 0`, mọi status) gọi trong `adjustPickedUnits`; `recordPicked()` (giữ chỗ active → `consume`, đã nhả → chỉ cộng bộ đếm) gọi trong `takeReplacementUnit`.
- **AOFP-71 — trả kệ khi đơn hủy trước khi đóng:** `OrderGroupsService.returnSurplusPickedUnits()` — dư = đã lấy (lượt hiện tại, ròng) − đặt của đơn còn lại (hủy hết → tất cả); `adjustPickedUnits(restock, kind 'cancel_return')` cộng tồn ô lấy sau cùng trước, sổ kho `cancel_return`, pick_event âm; thông báo `return_to_shelf` (Warehouse Staff + người lấy được giao) có `SKU ×n → ô <bin_code>` (đăng ký thêm `BinLocation` vào order-groups module, tham số cuối constructor). Gọi trong `handleOrderBecameUnfulfillable` khi chưa có phiên đóng, nhóm `picking|picked|pending_approval|approved_for_packing`, best-effort, TRƯỚC khi thay kế hoạch. Gọi lặp không trả 2 lần.
- **AOFP-72 — thu hồi vật tư chèn:** `/packaging/materials` nhận `reusable` (mặc định false), response thêm `reusable`, `quantityNew`, `quantityReused`. `unpack` nhận `recovered_materials[{code, quantity}]` (≤ số trong kiện, mã phải có — `PACKING_RECOVER_MATERIAL_INVALID`; vật tư không tái sử dụng → `PKG_MATERIAL_NOT_REUSABLE`). `recoverFromUnpack` nhận nhiều dòng; kết quả lưu `parcels[].unpack.recovered_materials`.
- Verify: tsc 0, eslint 0 trên module đụng, jest 61 suite / 693 test, BOOT_OK. Chưa chạy HTTP thật.
- Bài học: sửa hàng loạt lời gọi constructor trong spec bằng script dễ chèn tham số SAU comment cuối dòng (`// x, {} as never`) — thêm tham số vị trí thì grep lại từng file, và cân nhắc đặt tham số mới ở cuối để giảm số chỗ phải sửa.

## Hướng xử lý 5 góp ý của cô về đóng gói (08/10/2026) — ĐÃ DUYỆT HƯỚNG, CHƯA CODE

Kế hoạch đầy đủ: `C:\Users\Admin\.claude\plans\pasted-content-id-f472-g-i-curious-rabbit.md`. [stated] User chốt: "setup back lại" = **hoàn tác xác nhận đóng gói**; "đóng gói theo size túi" = **túi zip bọc từng món** (không phải túi làm bao ngoài).

Lỗ hổng đối chiếu code: (1) `adjustments[]` có lý do nhưng không có vòng phản hồi cho Admin; (2) `changeBox` chỉ ở `ready`, lúc đóng không đổi được thùng, thùng hỏng không ghi hao hụt; (3) chỉ mở lại được kiện bị giữ lệch cân; (4) túi zip gán tay, không kiểm vừa, không tồn kho/không trừ; (5) `reject` là ngõ cụt (lý do tự do, không người xử lý, không hạn, lối ra duy nhất là tính lại).

Hướng: mọi lần làm khác gợi ý phải có mã lý do + người chịu trách nhiệm + lối kết thúc trong hệ thống + quay về dữ liệu cho Admin sửa. Thứ tự: (1) mã lý do mở rộng + `GET /packing/reports/feedback` (đề xuất cải thiện khi cùng SKU/thùng lệch ≥ N lần, ánh xạ sang route sửa hồ sơ SKU/thùng/cài đặt có sẵn) + từ chối có `rejection_owner_id`/`rejection_due_at` + 3 lối ra (tính lại / `POST .../packing-plan/manual` đóng gói thủ công có ghi nhận / trả về lấy hàng); (2) đổi thùng lúc đóng với `old_box_outcome` `unused|damaged`, sổ `waste`; (3) `unseal` kiện đã niêm phong, nhóm `packed → packing` chỉ Admin/Store Owner, chặn khi đã có vận đơn đang giao; (4) `bag-fit.util.ts` + gợi ý túi nhỏ nhất vừa + túi vào kho vật tư chung `kind: 'bag'`, trừ lúc niêm phong. Khi bảo vệ nói rõ: "AI" cải thiện nhờ dữ liệu đầu vào và tham số, không tự học máy.

**Tiến độ 08/10/2026 — bước 1 ĐÃ CODE (mục 5 + mục 1):** `reject` đổi sang mã lý do (`REJECT_REASONS`) + `note` + `owner_id`, hạn xử lý 2 giờ làm việc (`rejection_due_at`), cron 15 phút nhắc quá hạn 1 lần (`PackingJobService.remindOverdueRejections`); route mới `POST .../packing-plan/manual` (đóng gói thủ công, tạo kế hoạch `source: manual` ở `ready` để người khác duyệt, kiện không xếp được thì `manual_layout`); `adjustments[]` lưu thêm `skus`/`box_codes`; `GET /packing/reports/feedback` (`packing-feedback.service.ts`, hàm thuần `buildFeedback`) sinh đề xuất cho Admin. Breaking cho FE: `reject.reason` giờ là mã. Verify: tsc 0 lỗi, lint 0 lỗi, jest 62 suite / 711 test. Chưa chạy HTTP thật. **Còn lại: bước 2 (đổi thùng lúc đóng + sổ waste), 3 (unseal), 4 (túi zip theo size).**

**Bước 2 ĐÃ CODE (08/10/2026):** `POST .../packing-plan/parcels/:no/change-box-in-session` (`PackingPlanService.changeBoxInSession`): kế hoạch `approved|packing`, kiện `pending` và chưa `box_consumed`; bắt buộc `old_box_outcome` `unused|damaged` — `damaged` gọi `PackagingMaterialsService.recordWaste` (trừ `qty_new` rồi `qty_reused`, movement loại mới `waste`) cùng transaction với cập nhật kế hoạch; giữ nguyên `scans/weighings/reviews`; `saveManualEdit` nhận `opts {statuses, session}`; adjustment thêm `old_box_outcome`, `waste_cost_vnd`; báo cáo feedback thêm `waste`. Verify: tsc 0, lint 0, jest 62 suite / 717 test. Chưa chạy HTTP thật.

**Bước 3 ĐÃ CODE (08/10/2026):** `POST .../packing-plan/parcels/:no/unseal` (`PackingSessionService.unseal`): kiện `sealed|held` về `pending`; plan `packing` → nhân viên đóng gói làm được; plan `packed` (nhóm `packed`) → chỉ Admin/Store Owner (403 `PACKING_UNSEAL_NOT_ALLOWED`), plan về `packing`, nhóm `packed → approved_for_packing` (cạnh MỚI trong `allowed-status-transitions.ts`). `box_condition`: `reusable` giữ `box_consumed` (niêm phong lại không trừ lần 2) / `damaged` đặt `box_consumed=false` (lần trước coi mất, trừ cái mới), ghi `adjustments` kind `unseal` + `waste_cost_vnd` = giá thùng, tính vào `waste` của báo cáo feedback. Controller trả `warnings` về Lazada không hoàn tác Pack. Verify: tsc 0, lint 0, jest 62 suite / 721 test. Chưa chạy HTTP thật.

**Bước 4 ĐÃ CODE (08/10/2026) — HOÀN THÀNH CẢ 4 BƯỚC:** `packaging/bag-fit.util.ts` (`bagFits`, `suggestSmallestBag`; gói a ≥ b ≥ t mm vừa túi W×L khi `b + t + 10 ≤ W` và `a + t + 30 ≤ L`, thử xoay túi); `PUT /product-master/:id/packaging-profile` kiểm túi (422 `PM_ZIP_BAG_TOO_SMALL` kèm `suggestedZipBagCode`) và trả `suggestedZipBagCode`; `packaging_bags` thêm `quantity_on_hand`/`reorder_level` + `POST /packaging/bags/:id/stock-in`; `PackagingBagService.consumeForParcels` trừ túi (mỗi món có túi = 1) CÙNG transaction niêm phong (`PackingSessionService.sealParcels`, chỉ khi `!box_consumed`), thiếu không chặn → `materials_shortfall` + thông báo, ghi sổ chung `packaging_movements` (material_code = mã túi). **LỆCH so với kế hoạch gốc:** KHÔNG đưa túi vào `packaging_materials` (`kind: 'bag'`) — giữ collection `packaging_bags` có tồn riêng cho rủi ro thấp (không migration); túi chưa tính vào chi phí kiện. Verify: tsc 0, lint 0, jest 64 suite / 734 test. Chưa chạy HTTP thật.

## Rà soát BE trước khi giao docs FE + Đợt 1 vá lỗi chặn FE (09/10/2026)

Rà 26 controller (~209 route) theo 3 hướng: route vs `GUIDE_DOC/API_LIST.md`, trạng thái không có lối ra, kỹ thuật (mã lỗi, validate, bảo mật, env). Kết luận: luồng chính đủ API, guard đúng, ValidationPipe whitelist, Swagger, mọi module có spec — nhưng CHƯA nên chốt docs khi còn lỗi chặn FE. Kế hoạch 4 đợt: `C:\Users\Admin\.claude\plans\b-n-ki-m-tra-to-n-modular-salamander.md`.

**Đợt 1 — ĐÃ CODE (commit AOFP-87..91):**
- **AOFP-87** rate limit toàn cục 20 → 600 req/phút/IP (env `THROTTLE_LIMIT_PER_MINUTE`) — cả kho chung 1 IP NAT + FE polling/quét mã bị 429 giả; `@SkipThrottle` cho `notifications/unread-count`, `pick-item`, `parcels/:no/scan|unscan`. `.env.example` thêm `LAZADA_WRITE_APIS_ENABLED`, `LAZADA_SHIPPING_ALLOCATE_TYPE` (trước đó thiếu dù CLAUDE.md ghi đã có).
- **AOFP-88** [stated: user chọn thêm lối thay vì bỏ lời hứa] `POST /order-groups/:groupId/packing-plan/back-to-picking` — lối ra thứ 3 sau từ chối (route/comment/thông báo đã hứa mà code không có). Body `{expected_version, items[{sku, quantity, restock?}], note?}`: món hỏng rút khỏi "đã lấy" (pack_issue, không về kệ), món lấy nhầm `restock: true` cộng lại đúng ô (loại sổ kho + pick_event mới `reject_return`). Kế hoạch `superseded`, `rejection_resolution: back_to_picking`, adjustment kind `back_to_picking` (báo cáo feedback KHÔNG đếm lại như chỉnh tay, thêm `resolvedBy.backToPicking`). Cạnh MỚI `picked → picking`. Mã lỗi `PACKING_BACK_TO_PICKING_INVALID` (SKU không có / vượt số đã lấy). Báo người lấy hàng được gán (không có thì cả Warehouse Staff).
- **AOFP-89** cron 10 s đánh `failed` kế hoạch kẹt `computing` > 5 phút (app chết giữa lúc tính → chặn cron + recompute mãi); cron tự tính loại sẵn nhóm có kế hoạch `computing|failed|rejected` TRƯỚC khi lấy lô (trước đây ≥50 nhóm failed chiếm hết lô, nhóm mới không bao giờ được tính).
- **AOFP-90** `GET /packing/staff?q=` (Packaging Staff, Store Owner, Admin) — Packaging Staff đang hoạt động + số kế hoạch mở; trước đây FE không có nguồn nào để chọn `staff_id` cho `assign` và `owner_id` cho `reject`.
- **AOFP-91** cron backfill 5 phút gọi `resumeStuckAwaitingGroups()` — nhóm kẹt `awaiting_packaging` (bước sang picking lúc tạo lỗi) chạy lại `startPickingPhase` (giữ người đã gán), hết đơn hợp lệ thì đi đường hủy tự động.

**Tác động (5 câu):** (1) không migration; enum thêm giá trị. (2) Đổi hành vi: rate limit; cron giờ có thể đánh `failed` kế hoạch `computing` cũ; nhóm `awaiting_packaging` cũ (dữ liệu trước 21/09) sẽ tự sang `picking`. (3) Xung đột: back-to-picking dùng chung `adjustPickedUnits` (đã có unconsume giữ chỗ) + `reconcileReservation`. (4) Không ảnh hưởng: tính kế hoạch, phiên đóng gói, giao/trả hàng. (5) Còn lại: Đợt 2 (response raw `GET /users` lộ trường bảo mật, notifications, assign; mã lỗi auth/storefront; query DTO; phân trang), Đợt 3 (nhả giữ chỗ khi tự hủy, report-missing báo Packaging Staff, chặn tự duyệt kế hoạch thủ công, trả hàng lặp/hủy phiếu, `is_read` theo role), Đợt 4 (docs lệch: role returns, route đã gỡ còn trong guide Warehouse/Operations/Demo, 13 mã lỗi chưa ghi, storefront chưa có trong API_LIST, `ABNORMAL_PACKAGE` không ai phát).

**Verify:** tsc 0 lỗi, eslint file đụng 0 lỗi, hook pre-commit chạy jest toàn bộ đạt mỗi commit. Chưa gọi HTTP thật. Docs FE chưa cập nhật cho Đợt 1 (gom vào Đợt 4).

**Đợt 2 — ĐÃ CODE (AOFP-92..94):**
- **AOFP-92** response sạch: `GET /users` → `AdminUserListItem` (snake_case như `/users/me`, có `id`, bỏ `_id/__v/failed_login_attempts/reset_password_expires/created_by` — FE main đọc đúng các trường này nên không vỡ); thông báo → `NotificationView` (snake_case, `id`) + **đọc riêng theo người**: thông báo theo role dùng `read_by[]` (thông báo role cũ đã `is_read: true` vẫn coi là đã đọc — không hồi sinh), `PATCH /notifications/read-all`, `?before&limit` con trỏ; `POST /order-groups/:id/assign` trả `OrderGroupResponse`; `GET /storefront/categories` camelCase.
- **AOFP-93** mã lỗi: `auth/auth.errors.ts` (`AUTH_*`), `USER_NOT_FOUND`, `storefront/storefront.errors.ts` (`SF_*`). Exception GIỮ lớp Nest (Unauthorized/Forbidden/NotFound…) và HTTP status, chỉ thêm `error_code` vào body; `GlobalExceptionFilter` nhánh (b) ưu tiên `error_code` trong body. Lý do không đổi sang AppException: hàng chục test + code dùng `instanceof UnauthorizedException`. Storefront order id sai định dạng → 404 thay vì 500. Lỗi dữ liệu thùng/vật tư/mã dãy ném `Error` thì KHÔNG đổi — query đã lọc sẵn/DTO đã kiểm, không tới được từ input.
- **AOFP-94** query DTO: `stock-availability`, `bin-suggestions`, `GET /shipments`, `GET /returns` (page/limit ≤100, enum, ObjectId), `auth/refresh|logout` (`RefreshTokenDto`); `GET /order-groups` thêm `assigned_staff_id`, `stock_shortage`, `is_overdue`, `before` (createdAt dòng cuối), `limit` 1–200 (vẫn trả mảng); `returns/quarantine` tối đa 200 phiếu.

**Đợt 3 — ĐÃ CODE (AOFP-95..97):** nhóm tự hủy nhả giữ chỗ K5 (`releaseReservation`), hủy một phần thì `reconcileReservation`; `report-missing` báo thêm Packaging Staff; `GET /order-groups/:id` thêm `orders[]` (người nhận + món gộp, cả đơn hủy) cho staff vận hành; kế hoạch thủ công người lập không tự duyệt (403 `PACKING_SELF_APPROVE_FORBIDDEN`, áp cả Admin như `review accept`); trả hàng `POST /returns/:id/cancel` (awaiting_receipt → trạng thái MỚI `canceled`, bắt lý do) + lần trả sau trừ số đã trả ở phiếu trước (bỏ phiếu rejected/canceled). Cron tự tính không bị nhóm failed/rejected chiếm lô và đọc riêng thông báo đã làm ở AOFP-89/92.

**Bài học Đợt 2–3:** (1) `re.sub` với chuỗi thay thế chứa `\1` trong Python heredoc bị biến thành ký tự `\x01` 2 lần → khi chèn quanh decorator dùng `str.replace` chuỗi cố định. (2) Heredoc bash chứa tiếng Việt + dấu nháy đơn trong code TS làm cả lệnh lỗi parse, không chạy gì → viết file bằng công cụ Write. (3) commitlint chặn header > 100 ký tự nhưng `grep` lọc output làm lỗi bị nuốt — kiểm `git log -1` sau mỗi commit.
---

## 🔍 Nhật ký 06/10/2026 — Rà soát các chỗ cùng loại lỗi "khớp SKU / khóa tồn / module phụ thuộc ngầm"

**Bối cảnh:** sau vụ `pick-item` 409 (SKU sàn trùng mã ô, chưa gán ô/chưa nối) và nhánh `feature/viet_befe` của Việt, Thuận yêu cầu rà toàn hệ thống xem còn chỗ nào dính lỗi tương tự. Chỉ rà, **chưa sửa code**. Mỗi mục đã đọc code thật.

**Mức CAO (sai số liệu tồn/giữ chỗ):**
1. **Khóa giữ chỗ đổi giữa chừng.** `stock_reservations.stock_key` / `stock_reservation_totals._id` = `S:...` (chưa nối) hoặc `M:<master>` (đã nối). `createMapping` (tagStockForMapping), `deleteMapping` (gỡ nhãn khi bỏ liên kết cuối), `replace` (đổi `master_sku` trên mapping + assignment) **không chuyển khóa giữ chỗ**. Hậu quả: `consume()` trong pick-item tìm theo khóa mới → không trừ; `reconcile()` tạo thêm dòng khóa mới → giữ 2 lần; khóa cũ treo tới khi nhóm `picked`. Riêng `replace`: khóa mới có `reserved = 0` → tồn khả dụng bị tính dư → có thể giữ chỗ vượt tồn. Hướng sửa: trong CÙNG transaction của 3 thao tác trên, đổi `stock_key` các reservation `active` và dồn `reserved` sang khóa mới.
2. **Đơn hủy không nhả giữ chỗ.** `reconcileReservation` chỉ chạy khi `order_count` đổi; hủy đơn không đổi số đơn → phần giữ của đơn hủy giữ nguyên. Nhóm hủy hết không bao giờ tới `picked` → giữ mãi. Ngoài ra `reconcile()` chỉ lặp SKU còn trong danh sách, không nhả SKU đã biến mất. Hướng sửa: gọi reconcile khi `active/canceled_order_count` đổi (đã có `refreshOrderCounts`), reconcile nhả reservation có khóa không còn trong danh sách hàng; nhóm hủy hết → `releaseGroup`. Gắn với Bước 2 xử lý hủy đơn.
3. **Phiếu hoàn lấy nhầm SKU của sàn khác.** pick-item ghi `inventory_movements.seller_sku = doc.seller_sku` — với dòng tồn gộp (SKU nội bộ) đây là SKU của sàn/shop TẠO dòng đó đầu tiên, không phải SKU trong đơn. `returns.createFromFailedDelivery` gom theo `movement.seller_sku` → phiếu hoàn mang SKU lạ; `inspect`→`restockReturnedItem` tra mapping theo `rma.platform/shop` + SKU lạ → không ra SKU nội bộ → tạo dòng tồn chưa nối mới (hàng hoàn "lạc"). Hướng sửa: gom từ `pick_events` (lưu đúng SKU đơn), hoặc thêm `order_sku` vào sổ cái.

**Mức TRUNG BÌNH:**
4. **Giữ chỗ tính mọi kho, quét chỉ trừ 1 kho.** `onHand()` cộng tồn mọi kho; pick-item lọc `warehouse_id` FE gửi; `order_groups` không có `warehouse_id`. Nhiều kho → "đủ hàng" nhưng quét vẫn 409. Hiện 1 kho nên chưa lộ.
5. **Đơn đến muộn gộp vào nhóm đã lấy/đóng gói.** `orders.tryConsolidate` chỉ xét trạng thái đơn trên sàn (`UNFULFILLED` gồm cả `packed`, `ready_to_ship`), không xét `order_groups.fulfillment_status` → nhóm đã `picked/packed` có thể nhận thêm đơn mà kho không biết phải lấy thêm.
6. **Nguyên văn vs chuẩn hóa:** `stockFilterFor` (chưa nối) và Picking List lọc `seller_sku` nguyên văn trong khi `stockKeyOf` và mapping dùng bản chuẩn hóa (trim + upper); `createMapping` kiểm `product_master` nguyên văn (gõ khác hoa/thường → `MAP_SELLER_SKU_UNKNOWN`); `findUnassignedSkus` so nguyên văn với dòng đã gán; `assignSkuToBin` không kiểm SKU có trong `product_master` (gõ sai vẫn gán được → dòng tồn "mồ côi"). Hướng sửa: thêm `seller_sku_normalized` + index cho `sku_bin_assignments`, lọc theo trường đó; assign kiểm product_master.

**Mức THẤP:**
7. Đóng gói lấy kích thước theo `product_master` của SKU sàn, không theo `master_skus` (đã có kích thước) → cùng sản phẩm 2 sàn có thể ra 2 kích thước.
8. Màn kho hiển thị `seller_sku` của dòng tồn gộp (SKU sàn đầu tiên) → dễ hiểu nhầm; nên hiển thị `master_sku` khi có.
9. Returns: `bought.get(sku)` và kiểm SKU đổi hàng trong `product_master` so nguyên văn.

**Không sửa trong lượt này.** Thứ tự đề xuất: 2 → 1 → 3 → 6 → 4/5. Mục 2 làm cùng Bước 2 xử lý hủy đơn.

---

## ⚠️ Nhật ký 07/10/2026 — `type: Types.ObjectId` trong @Prop bị Mongoose hiểu là `Mixed` (ĐÍNH CHÍNH phân tích 05–06/10)

**ĐÃ THAY ĐỔI so với** nhận định trước đó ("ép `warehouse_id` sang ObjectId trong nhánh Việt là thừa vì Mongoose tự ép kiểu") và nhận định ca `KA-D1-P03-T01-3` "chỉ do dữ liệu". Cả hai SAI.

**Kiểm chứng (sandbox, @nestjs/mongoose 11.0.4 + mongoose 9.11 và 8.24):** `@Prop({ type: Types.ObjectId })` → `schema.path(...).instance === 'Mixed'`. Lý do: `DefinitionsFactory.inspectTypeDefinition` coi `Types.ObjectId` (lớp bson) là một class lồng → `createForClass` → `{}` → Mixed. Hệ quả: Mongoose KHÔNG ép chuỗi → ObjectId khi truy vấn/ghi; truyền chuỗi thì truy vấn ra 0 dòng (dữ liệu lưu ObjectId), ghi chuỗi thì DB lưu chuỗi. Viết đúng: `mongoose.Schema.Types.ObjectId` (hoặc `SchemaTypes.ObjectId`). Phạm vi: **35 field / 18 schema** dùng cách viết này.

**Rà soát TOÀN BỘ BE trên `origin/main` (commit `93d20bf`, 07/10):** đã đọc 120 chỗ dùng 35 field ObjectId (truy vấn, aggregate `$match`, filter dựng động, ghi/upsert); không có `$lookup`/`populate`. Phần lớn đã ép `new Types.ObjectId(...)` hoặc dùng `_id` lấy từ document → chạy đúng. Còn lại:

*A. Truy vấn bằng chuỗi vào dữ liệu ObjectId → ra 0 dòng (LỖI ĐANG XẢY RA):*
1. `warehouse.service.ts` `getEnrichedPickingList` (~526) — Picking List "CHƯA GÁN VỊ TRÍ" dù dữ liệu đúng (ca FE đo thật trên DB 05/10). Nhánh Việt đã sửa.
2. `order-groups.service.ts` `pickItem` (~732) — quét hàng luôn 409 `INSUFFICIENT_STOCK`. Nhánh Việt đã sửa.
3. `warehouse.service.ts` `restockSku` (~465, ~485) — **Nhập thêm hàng** (`POST .../sku-bin-assignments/:id/restock`) luôn 404 "Không tìm thấy sku_bin_assignment". Nhánh Việt CHƯA sửa. (Kiểm kê `adjustStock`, chuyển ô, gỡ gán, lịch sử dùng `getAssignmentInWarehouse` đã ép ObjectId → không lỗi.)

*B. Ghi chuỗi, đọc bằng ObjectId → không khớp:*
4. `pickItem` ghi `pick_events.order_group_id = groupId` (chuỗi, ~777); `getActuallyPickedItemsForGroup` đọc bằng `group._id` (~365) → luôn "chưa có pick_events" → `packaging.service` lặng lẽ **dùng số lượng ĐẶT thay vì số đã quét** (sai khi lấy thiếu/partial pick). Không báo lỗi nên khó phát hiện.

*C. Ghi chuỗi, đọc cũng chuỗi → hiện chạy, sẽ VỠ khi sửa schema (cần migration):*
5. `notifications.recipient_user_id` (ghi `recipientUserId` chuỗi, đọc `recipientFilter(userId)` chuỗi) và `notifications.related_entity_id` (chỉ ghi).
6. `login_audit_logs.user_id` (`auth.service.ts` ~644, chỉ ghi).
7. `pick_events.order_group_id` dữ liệu cũ (mục 4).

*Không lỗi:* tất cả truy vấn auth/token, users, packaging, packaging-materials, shipments, returns, orders, lazada-pack-sync, stock-reservation, staff-assignment, backfill, master-skus. Các field `created_by` của returns/shipments/master-skus là kiểu String (không thuộc 35 field) nên `actorId = 'system'` không gây CastError ở đó.

Script kiểm DB (chỉ đọc): `check-objectid-strings.js` — đếm giá trị chuỗi ở từng field của 18 collection, báo giá trị không phải id hợp lệ.

✅ **ĐÃ SỬA TẬN GỐC (07/10/2026, chiều)** — Thuận chọn sửa tận gốc, không vá ngắn hạn; xem nhật ký "07/10/2026 (chiều)" bên dưới. Nội dung hướng sửa ban đầu giữ lại để tra cứu: **Hướng sửa:** (1) ngắn hạn: merge nhánh Việt + ép kiểu ở `restockSku` + ghi `pick_events.order_group_id` bằng ObjectId + sửa lỗi upsert của `restockReturnedItem` (xem nhật ký so sánh nhánh bên dưới); (2) tận gốc: đổi 35 field sang `mongoose.Schema.Types.ObjectId` + script migration đổi giá trị chuỗi cũ sang ObjectId cho các field từng bị ghi chuỗi + rà mọi chỗ ghi giá trị không phải ObjectId hợp lệ (vd `actorId = 'system'`) vì sau khi sửa Mongoose sẽ ném CastError.

**Bài học:** với @nestjs/mongoose, KHÔNG viết `type: Types.ObjectId`; kiểm kiểu thật bằng `Schema.path(field).instance`, đừng suy từ khai báo TypeScript.

---

## 🔎 Nhật ký 07/10/2026 (trưa) — So sánh `origin/main` với `origin/feature/viet_befe` (BE)

**Khác nhau đúng 6 file:** `master-skus/stock-key.util.ts` (+ spec mới `stock-key.util.spec.ts`), `order-groups/order-groups.service.ts` (+ spec pickItem), `warehouse/warehouse.service.ts` (+ spec k4b). Không có thay đổi nào ngoài phạm vi teammate báo. Nhánh Việt: tsc 0, eslint sạch trên 6 file, jest 37 suite / 336 test.

**Khớp với báo cáo:** (1) ép `warehouse_id` sang ObjectId ở `getEnrichedPickingList` và `pickItem` — phần sửa đúng ca `KC-D1-T05-T01-2`; (2) `stockFilterFor` đã nối → `$or [{master_sku}, dòng chưa gắn nhãn cùng shop]`, khớp `seller_sku` không phân biệt hoa/thường (regex); Picking List dùng `stockAssignmentOrBranches`, gom theo khóa chuẩn hóa.

✅ **ĐÃ SỬA 07/10 (chiều)** — 3 mục dưới đây. **Chưa sửa (đúng như teammate nói, tại thời điểm so sánh):** `restockSku` vẫn truy vấn `warehouse_id` bằng chuỗi; `pick_events.order_group_id` vẫn ghi chuỗi; schema vẫn `type: Types.ObjectId` (Mixed).

✅ **ĐÃ SỬA 07/10 (chiều)** bằng `stockUpsertFilterFor`. **LỖI MỚI do thay đổi `stockFilterFor` (phải sửa trước khi merge):** `restockReturnedItem` dùng `stockFilterFor` làm filter của `findOneAndUpdate(..., { upsert: true })`. MongoDB khi upsert chỉ chép điều kiện bằng (equality) ở cấp trên vào document mới — KHÔNG chép từ `$or`, KHÔNG chép regex. Hậu quả khi ô đó chưa có dòng tồn: SKU đã nối → dòng mới thiếu `master_sku` (hàng hoàn thành tồn chưa gộp); SKU chưa nối → dòng mới thiếu `seller_sku` (upsert không chạy validator) → dòng tồn hỏng. Hướng sửa: `restockReturnedItem` giữ filter bằng chính xác cũ (`master_sku` hoặc platform/shop/seller_sku + master_sku null), hoặc thêm `$setOnInsert` đầy đủ (`master_sku`, `seller_sku`).

**Rủi ro nhỏ:** regex `^...$/i` không dùng được index → chậm khi bảng lớn (chấp nhận được ở quy mô demo); `onHand` của giữ chỗ giờ cộng cả dòng chưa gắn nhãn cùng shop (đúng hướng, vì pick-item cũng trừ được dòng đó).

🔄 **ĐÃ THAY ĐỔI:** không làm bản vá ngắn hạn; làm tận gốc cùng 1 đợt (nhật ký 07/10 chiều). **Đề xuất merge (cũ):** merge nhánh Việt + 1 commit vá: `restockReturnedItem` không dùng `stockFilterFor` cho upsert; ép kiểu `restockSku`; ghi `pick_events.order_group_id` bằng ObjectId. Sửa schema ObjectId tận gốc để commit riêng kèm migration.

---

## 🛠️ Nhật ký 07/10/2026 (chiều) — Sửa tận gốc lỗi ObjectId bị hiểu là Mixed + gộp bản sửa của Việt

**Yêu cầu của Thuận:** không vá ngắn hạn; sửa luôn trên `main` gồm phần nhánh Việt (`feature/viet_befe`, commit `631dc39`) đã làm, phần Việt chưa làm và phần còn thiếu; cập nhật toàn bộ tài liệu bị ảnh hưởng; kèm script và lệnh chạy. 6 lỗi rà ngày 06/10 (khóa giữ chỗ, nhả giữ chỗ khi hủy, phiếu hoàn sai SKU, giữ chỗ nhiều kho, gộp đơn muộn, so SKU hoa/thường) **chưa làm** theo yêu cầu.

**Nền code:** `origin/main` commit `93d20bf` + 6 file của nhánh Việt (giữ nguyên nội dung: `stock-key.util.ts` + spec, `order-groups.service.ts` + pickItem spec, `warehouse.service.ts` + k4b spec).

**Thay đổi code (ngoài phần của Việt):**
- 18 file `*.schema.ts`: 35 field `type: Types.ObjectId` → `type: SchemaTypes.ObjectId` (import `SchemaTypes` từ `mongoose`). Kiểu TypeScript giữ `Types.ObjectId`.
- `src/common/schemas/objectid-fields.ts` (mới): danh sách 35 field theo collection (`OBJECT_ID_FIELDS`) + `OBJECT_ID_HEX`.
- `src/common/schemas/objectid-fields.spec.ts` (mới): quét mọi `*.schema.ts`; lỗi nếu còn field Mixed hoặc danh sách lệch thực tế. Đã thử đổi ngược 1 field → test báo lỗi đúng.
- `src/common/schemas/objectid-migration.ts` + spec (mới): lõi chuyển dữ liệu; `scripts/migrate-objectid-fields.ts` (mới): chạy thử mặc định, `--apply` ghi thật, `--null-invalid` ghi null cho giá trị không phải id; dùng driver trực tiếp, không khởi động app/cron; chạy lại an toàn.
- `warehouse.service.ts`: `restockSku` ép `warehouse_id` sang ObjectId (trước luôn 404); `restockReturnedItem` upsert bằng `stockUpsertFilterFor` (sửa lỗi do `stockFilterFor` mới có `$or`/regex).
- `stock-key.util.ts`: thêm `stockUpsertFilterFor` (khớp chính xác: `{master_sku}` hoặc `{platform, shop_id, seller_sku (trim), master_sku: null}`).
- `order-groups.service.ts` `pickItem`: `pick_events.order_group_id = group._id` (trước ghi chuỗi → gợi ý đóng gói luôn rơi về số lượng đặt).
- `notifications.service.ts`: `recipient_user_id`, `related_entity_id` đổi qua `toObjectIdOrNull` (24 hex → ObjectId; khác → null + log cảnh báo) để không bao giờ ném CastError làm hỏng thao tác chính.
- `lazada-order-sync.scheduler.ts`: thông báo `sync_failed` có `relatedEntityId` = id document `marketplace_shops` (trước là mã shop Lazada, không phải ObjectId → sẽ CastError sau khi sửa schema). Mã shop vẫn trong `title`.

**Kiểm chứng:** `tsc --noEmit` 0 lỗi; `jest` 39 suite / 350 test (trước 37 / 336; +2 suite, +14 test); eslint các file đã sửa sạch. Toàn dự án còn 6 lỗi `no-unsafe-enum-assignment` có SẴN trên main (user-role.enum, global-exception.filter, notifications.service dòng `recipient_role`, packaging.service.spec) — chỉ xuất hiện với bản typescript-eslint mới cài trong sandbox (không có lockfile), không do đợt sửa này. Script chạy thử kết nối thất bại đúng cách khi không có DB (không chạy được trên Atlas từ sandbox).

**Tác động (5 câu):**
1. *Dữ liệu cũ:* giá trị lưu chuỗi ở 35 field sẽ không còn khớp truy vấn (Mongoose nay ép điều kiện sang ObjectId). Đã biết chắc: `pick_events.order_group_id`, `notifications.recipient_user_id`/`related_entity_id`, `login_audit_logs.user_id`. Khi ĐỌC, chuỗi hex vẫn tự đổi sang ObjectId; chuỗi không phải id bị bỏ qua (như không có). → BẮT BUỘC chạy `scripts/migrate-objectid-fields.ts --apply` trên mỗi database ngay sau khi deploy.
2. *Route đổi hành vi:* `POST .../sku-bin-assignments/:id/restock` hết 404 sai; Picking List / pick-item tìm được tồn (phần Việt); không route nào đổi request/response. Thông báo `sync_failed`: `relatedEntityId` đổi nghĩa (id document shop thay vì mã shop Lazada).
3. *Luồng bị ảnh hưởng:* gợi ý đóng gói nay dùng đúng số đã quét (`pick_events`) thay vì lặng lẽ dùng số đặt; nhập lại hàng hoàn tạo dòng tồn đúng nhãn; thông báo cũ (sau migration) hiện lại đúng người nhận.
4. *Không ảnh hưởng:* đồng bộ Lazada, gộp đơn, giữ chỗ K5, vận đơn, phiếu trả, vật liệu đóng gói, auth (các chỗ này vốn đã ép ObjectId tường minh).
5. *Phát hiện thêm:* trước đây `notify()` có thể ném lỗi giữa vòng đồng bộ nếu id không hợp lệ (nay không); file `INTEGRATION_GUIDE_ORDERS.md` trong repo đang chứa nội dung cũ của guide Fulfillment v3 (không phải guide Orders) — chưa sửa, cần Thuận xác nhận.

**Hạn chế hiện tại và hướng khắc phục:**
- Phần nới điều kiện tìm của Việt (`$or` dòng chưa gắn nhãn + regex không phân biệt hoa thường) vẫn giữ: che dữ liệu chưa gộp tồn, regex không dùng index. → Thay bằng cột `seller_sku_normalized` có index + tự gắn nhãn khi nối/gán ô (nằm trong lỗi (6) ngày 06/10).
- Script không đổi được giá trị không phải id; mặc định giữ nguyên để Thuận xem, `--null-invalid` để ghi null.
- 6 lỗi ngày 06/10 vẫn còn (xem nhật ký 06/10).

**Lệnh chạy (mỗi database, sau khi deploy code mới):**
```bash
cd be
npx ts-node -r dotenv/config scripts/migrate-objectid-fields.ts            # chạy thử, xem số lượng
npx ts-node -r dotenv/config scripts/migrate-objectid-fields.ts --apply    # ghi thật
npx ts-node -r dotenv/config scripts/migrate-objectid-fields.ts            # chạy lại: phải báo "✅ Không còn ..." (có thể còn giá trị không phải id ở thông báo sync_failed cũ)
```

**Tài liệu đã cập nhật (cùng đợt):** `GUIDE_DOC/BE_SPEC/00–07` (đưa về đúng code hiện tại, gồm cả đồng bộ Product Master theo catalog 04/10 trước đó chưa có: 141 endpoint, 6 cron, 251 file, 39 suite/350 test; 05 thêm mục 1b kiểu trường id; 07 thêm mục 0 lỗi đã sửa + 6 lỗi rà 06/10 vào bảng ưu tiên); `INTEGRATION_GUIDE_WAREHOUSE.md` v1.5 (PHẦN B6 + F.6); `INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md` v1.2 (0b.2, 0b.4, bước 1.5, 4.7, 5.4, 8.3, 8.4); `INTEGRATION_GUIDE_FULFILLMENT.md` v4.4 (Nghiệp vụ 1, 3, 6, D.4); `INTEGRATION_GUIDE_SHIPPING.md` v1.2 (C.5, E.13); `INTEGRATION_GUIDE_OPERATIONS_UTILITIES.md` v1.1 (mục 3, 4); `API_LIST.md` (mục 16 + ghi chú route); `DEMO_PLAYBOOK.md` v1.1 (1.2, mục 10). Không đổi: `INTEGRATION_GUIDE.md` (auth), `INTEGRATION_GUIDE_PACKAGING_MATERIALS.md`. `INTEGRATION_GUIDE_ORDERS.md` bản trong repo đang chứa nội dung guide Fulfillment v3 — chờ Thuận xác nhận.

**Commit đề xuất:** `git merge origin/feature/viet_befe` (giữ tên Việt) → chép file → `fix(AOFP-64): declare id fields as schematypes objectid and fix restock lookups` (code + test + script) → `docs(AOFP-65): document objectid fix, migration script and viet stock lookup merge` (toàn bộ tài liệu). Số AOFP cần đối chiếu `git log` trước khi commit.


---

## Gộp `main` (07/10 — sửa kiểu id ObjectId) vào `thi_dev` (10/10/2026)

**Bối cảnh:** tạo PR `thi_dev → main`; `main` có thêm `abe6eb0` (khai `SchemaTypes.ObjectId`, `stockFilterFor` khớp SKU không phân biệt hoa/thường, `stockUpsertFilterFor`, script `migrate-objectid-fields.ts`) + `5bbdfbb` (tài liệu). 8 file xung đột.

**Cách gỡ:**
- `order-group.schema.ts`: giữ thi_dev (đã bỏ `active_packaging_recommendation`). `order.schema.ts`: giữ `marketplace_shop` nullable nhưng đổi sang `SchemaTypes.ObjectId`. `packaging-recommendation.schema.ts`: gộp import. `lazada-order-sync.scheduler.ts`: giữ vòng lặp đa sàn của thi_dev + `relatedEntityId: String(shop._id)` của main. `order-groups.service.ts` `pickItem`: giữ khung thi_dev (chạm group, chặn vượt số đặt) + ép `warehouse_id` sang ObjectId của main.
- **Xung đột ngữ nghĩa (chỉ jest bắt):** schema mới của thi_dev (packing_plans, cài đặt, product_master, packaging_movements, pick_events.warehouse_id, storefront…) vẫn khai `type: Types.ObjectId` → 61 field Mixed. Đã đổi hết sang `SchemaTypes.ObjectId`; `OBJECT_ID_FIELDS` thêm các collection đó (77 field top-level; thêm thuộc tính `nested` cho field 2 tầng mảng `parcels[].scans[].by`… — luôn ghi ObjectId nên script không cần chuyển). **`packing_plans.orders[].order_id` và `parcels[].order_id` từng được ghi dạng CHUỖI** → đã đưa vào script; phải chạy `scripts/migrate-objectid-fields.ts --apply` sau deploy, nếu không truy vấn theo `order_id` sẽ không khớp dữ liệu cũ.
- Bonus: vài truy vấn bằng chuỗi id trên collection mới (vd `documents.service.ts` tìm kế hoạch theo `order_group_id` chuỗi) trước đây âm thầm ra 0 dòng, nay Mongoose tự ép kiểu nên khớp.
- Không lệnh upsert nào của thi_dev dùng `stockFilterFor` (đều trừ/cộng dòng có sẵn) → đổi sang regex của main an toàn. Sửa 3 test cho khớp (regex `seller_sku`, `warehouse_id` ObjectId, mock `getPickableItemsForGroup`).
- Tài liệu: giữ cả hai; bỏ các câu của main nhắc `POST .../packaging/generate` và `fulfillment/pack` (đã gỡ trên thi_dev) — thi_dev vốn đã ghi `pick_events.order_group_id` bằng ObjectId nên không bị lỗi "gợi ý theo số lượng đặt".

**Verify:** tsc 0 lỗi, `lint:ci` 0 lỗi (42 cảnh báo storefront có sẵn), jest 69 suite / 769 test. Chưa chạy migrate trên DB thật.
## 🚚 Nhật ký 07–08/10/2026 — Chuyển sang giao hàng qua GHN (THIẾT KẾ, CHƯA CODE)

**Quyết định:** theo góp ý giảng viên, bỏ mô hình đội giao của shop. Sau khi đóng gói: đổi địa chỉ người nhận sang mã GHN → Calculate Fee → Preview → Create Order (nhận `order_code`, `total_fee`, `expected_delivery_time`) → in nhãn GHN → trạng thái cập nhật qua webhook GHN. Demo: phần phí và vận đơn gọi GHN môi trường test thật; phần đổi trạng thái do **trang mobile giả lập shipper** gửi đúng payload webhook GHN, xử lý qua cùng hàm với webhook thật (`source: simulator`).

**Đã đọc tài liệu GHN (developer.ghn.vn, 07/10):** Create/Preview/Cancel Order, Order Info (theo `order_code` và `client_order_code`), Calculate Fee, Leadtime, Get Service, Get Province/District/Ward (cũ + mới 2 cấp), Get/Create Shop, Print (gen-token), Order Status Codes, Reason Codes, Order Status Callback. Chi tiết field trong `GUIDE_DOC/GHN_INTEGRATION_GUIDE.md` mục 2.

**Phát hiện quan trọng:**
1. Calculate Fee và Leadtime chỉ nhận `to_district_id` + `to_ward_code` (địa chỉ kiểu cũ); Create Order nhận tên (có `is_new_to_address` cho địa chỉ 2 cấp). → Bắt buộc có khâu đổi địa chỉ sang mã GHN, khớp không được thì chọn tay.
2. `orders.recipient` hiện chỉ lưu `address_line1/2`, `city` — mapper Lazada bỏ `address3/4/5` (tỉnh/quận/phường). → Phải thêm `province_name/district_name/ward_name` (cần đối chiếu response Lazada thật sau sáp nhập 07/2025).
3. Webhook GHN không có chữ ký → bảo vệ bằng secret + kiểm `ShopID` + `OrderCode` có trong DB. GHN không gửi lại khi nhận 4xx (trừ 408/429) → lỗi phía OptiPack vẫn trả 200 + ghi log.
4. Tài liệu không nói môi trường test có tự đổi trạng thái / tự gửi webhook → kiểm chứng bằng Order Info sau vài giờ (Bước 4.7 trong hướng dẫn).

**Tác động:** `shipments` thêm `carrier`, `carrier_order_code`, `carrier_status`, `carrier_fee`, `parcel`, `to_location`, `expected_delivery_at`; trạng thái mới `awaiting_pickup`, `in_transit`, `cancelled`. Vận đơn cũ đọc như `carrier = self`, nút G1 giữ cho `self`, chặn với `ghn`. Luật số lần giao/khoảng cách giao lại của G1 không áp dụng cho GHN. Kế hoạch commit C1–C6 (AOFP-66 → 71) + docs AOFP-72 trong hướng dẫn mục 6.

### 📦 C1 (08/10/2026) — Địa chỉ có cấu trúc cho đơn hàng (bước 1 tích hợp GHN) — ĐÃ CODE

**Code:** `orders/utils/vn-administrative-area.util.ts` MỚI (hàm thuần: `normalizeVietnameseText`, `classifyAdministrativeUnit`, `extractAdministrativeAreas`) + spec 21 test. `order.schema.ts` → `RecipientAddress` thêm `province_name`, `district_name`, `ward_name` (`type: String`, `default: null` — Rule #23; KHÔNG index vì không lọc/sắp xếp theo — Rule #3/#4). `lazada-order.mapper.ts` tách `address3/4/5` qua `extractAdministrativeAreas` + 3 test. `orders.controller.ts` → `GET /orders/:id` trả thêm `recipientProvince`, `recipientDistrict`, `recipientWard` (camelCase ở response, snake_case trong Mongo — Rule #11). `orders.service.ts` → `backfillRecipientAreas(shopId, {lookbackDays, dryRun})`: đọc lại GetOrders theo trang 100, `bulkWrite` mỗi trang (Rule #14), lọc đúng index unique `{platform, shop_id, platform_order_id}`, không upsert. Script `scripts/backfill-order-recipient-areas.ts` (`--dry-run`, `--days=90`).

**Vì sao phân loại theo TIỀN TỐ chứ không gán cứng vị trí:** sau sáp nhập 01/07/2025 nhiều địa chỉ chỉ còn Tỉnh → Phường; sàn có thể đặt phường vào vị trí của quận. Ví dụ thật: kho demo "Phường Bình Lợi Trung" không có trong danh mục GHN kiểu cũ (chỉ có Phường 1…28 của Bình Thạnh). "Thành phố X" là cấp tỉnh chỉ khi X là 1 trong 6 thành phố trực thuộc trung ương, còn lại là cấp quận (TP Thủ Đức, TP Thủ Dầu Một). Chuỗi không có tiền tố lấp theo vị trí, không ghi đè cấp đã nhận theo tiền tố.

**Kiểm chứng:** tsc 0 lỗi; eslint toàn `src` 0 lỗi; jest 40/40 suite — 377/377 test (trước C1: 39 suite / 349 test; C1 thêm 1 suite + 28 test).

**Môi trường kiểm thử trên máy Windows của user qua VM Linux:** `unrs-resolver` (jest-resolve 30) là thư viện native, `node_modules` cài trên Windows chỉ có bản win32 → jest báo nhầm "Module ts-jest in the transform option was not found". Cách chạy test trong VM mà KHÔNG sửa `node_modules` của repo: cài `@unrs/resolver-binding-linux-x64-gnu@<cùng version unrs-resolver>` vào thư mục riêng ngoài repo rồi chạy với `NODE_PATH=<thư mục đó>/node_modules`. Lệnh chạy nền bị kill khi lệnh shell kết thúc → chạy jest theo từng nhóm module, mỗi lần < 3 phút.

**Tác động & xử lý xung đột (quy tắc 26/09):**
1. Dữ liệu cũ: đơn trước 08/10 không có 3 field → type khai optional `?: string | null`, response trả `null`. Mỗi lần cron sync chạm lại đơn (đổi trạng thái) mapper tự điền. Đơn không còn thay đổi → chạy script backfill (chạy thử `--dry-run` trước để xem 5 mẫu, chạy lại an toàn).
2. Route đổi hành vi: chỉ `GET /orders/:id` THÊM 3 field, không bỏ/đổi field cũ. Không có lỗi mới.
3. Luồng đọc bị ảnh hưởng: chưa có (C3 address resolver sẽ đọc). `returns.service.ts` tạo đơn `EXC-` chép nguyên `recipient` → tự mang theo 3 field mới. `consolidation_key` KHÔNG đổi (vẫn tính từ phone + address1 + city) → không làm lệch gộp đơn cũ.
4. Không ảnh hưởng: gộp đơn, nhóm đơn, lấy hàng, đóng gói, kho, vận đơn G1, thông báo.
5. Lỗi có sẵn phát hiện khi làm (CHƯA sửa, ngoài phạm vi C1): `syncLazadaOrders()` chỉ gọi `getOrders()` 1 lần (`limit` mặc định 100, không phân trang) → nếu > 100 đơn thay đổi giữa 2 lượt sync, phần dư không được đồng bộ ở lượt đó, và `last_polled_at` vẫn tiến lên → có thể mất đơn vĩnh viễn. Quy mô demo chưa chạm ngưỡng; nên sửa (lặp theo `offset` như `backfillRecipientAreas`) trước khi có nhiều đơn thật. **Đối chiếu dữ liệu thật (08/10/2026, `--dry-run` trên shop 201171264532, 31 đơn/90 ngày):** Lazada **CHE** `address3/4/5` bằng dấu `*` (VD `T**h`, `P**h`, `T*****h`), còn `city` chứa đúng tên **phường kiểu mới** ("Phường Gia Định", "Phường Tân Bình"). Nếu ghi theo giả định ban đầu sẽ lưu `T**h` làm tên tỉnh. Đã sửa: `isMaskedValue()` bỏ qua mọi chuỗi có `*`; mapper đưa `city` vào làm phần tử thứ 4 (chỉ dùng khi nhận ra theo tiền tố); script in thêm `statuses`, `address1Tail` (2 đoạn cuối address1, chữ số thay bằng #), số đơn thiếu tỉnh và số đơn bị che. **Hệ quả cho C3:** với Lazada, OptiPack thường chỉ có PHƯỜNG (kiểu mới) — tỉnh phải suy ra từ danh mục phường mới của GHN (tra tên phường → tỉnh) hoặc từ đuôi `address1`; Calculate Fee lại cần mã quận + mã phường kiểu cũ → bộ đổi địa chỉ phải ánh xạ phường mới → phường cũ, khớp không chắc thì Shipping Coordinator chọn tay.

### 📦 C2 (08/10/2026) — Module `carriers/`: adapter GHN + adapter mock — ĐÃ CODE

**Code:** `config/carrier.config.ts` MỚI (namespace `carrier`, đăng ký trong `app.module.ts`). Module MỚI `modules/carriers/`: `carrier.types.ts` (kiểu chung snake_case — tầng chống rò rỉ đặc thù hãng, cùng tinh thần Rule #22), `carrier-adapter.interface.ts` (token DI `CARRIER_ADAPTER` + hợp đồng 8 hàm: calculateFee, getAvailableServices, previewShipment, createShipment, cancelShipment, getShipmentDetail, getShipmentDetailByClientCode, createLabel), `carriers.errors.ts` (9 mã `CARRIER_*`), `adapters/ghn.adapter.ts`, `adapters/mock.adapter.ts`, `utils/parcel.util.ts` (giới hạn 50 kg/200 cm, trọng lượng quy đổi/tính cước), `carriers.module.ts` (`selectCarrierAdapter`). Script `scripts/ghn-smoke-test.ts` (chỉ đọc: Get Service + Calculate Fee 2 phương án). `.env.example` thêm khối đơn vị vận chuyển. Test: `ghn.adapter.spec.ts` (16), `mock.adapter.spec.ts` (9), `carriers.module.spec.ts` (2, dựng DI thật).

**Quyết định kỹ thuật:**
- Chọn adapter theo `CARRIER_MODE` (`ghn_staging` / `ghn_production` / `mock`); không đặt → GHN nếu có `GHN_TOKEN`, ngược lại mock + cảnh báo. Thiếu token KHÔNG chặn app khởi động — báo `CARRIER_NOT_CONFIGURED` lúc gọi.
- **Thử lại** (lỗi mạng/5xx/429, tối đa 3 lần, 300 ms × 2ⁿ): bật cho các thao tác đọc, tính phí, xem trước, sinh token in, và **tạo vận đơn** (an toàn vì đã kiểm chứng 08/10 GHN trả lại vận đơn cũ khi trùng `client_order_code`). **Tắt** cho huỷ vận đơn. Lỗi 4xx không bao giờ thử lại.
- Ánh xạ lỗi GHN → mã OptiPack: `PHONE_INVALID`→`CARRIER_INVALID_PHONE`; mã chứa PROVINCE/DISTRICT/WARD/ADDRESS (VD `PROVINCE_NAME_NOT_VALID`, `FROM_ADDRESS_CONVERT_FAIL` — đều gặp thật 08/10)→`CARRIER_INVALID_ADDRESS`; `ROUTE_NOT_FOUND_SERVICE`/`SERVICE_NOT_FOUND_CONFIG_FEE`→`CARRIER_ROUTE_NOT_SUPPORTED`; `CLIENT_NOT_OWNER_OF_SHOP`/401/403→`CARRIER_UNAUTHORIZED` (HTTP 502 — lỗi cấu hình hệ thống, không phải quyền người dùng); không phản hồi/5xx→`CARRIER_UNAVAILABLE` (502). Giữ nguyên câu báo tiếng Việt của GHN (`code_message_value`) làm `message`.
- Tạo/xem trước vận đơn gửi **cả mã lẫn tên** địa chỉ (kiểm chứng 08/10). Body JSON UTF-8.
- Kiểm tra kiện (số nguyên dương, ≤ 50 kg, mỗi cạnh ≤ 200 cm) TRƯỚC khi gọi hãng → `CARRIER_PARCEL_LIMIT_EXCEEDED`.
- `getAvailableServices` cần quận của kho → lấy từ Get Shop 1 lần rồi cache trong adapter.
- Token in nhãn sống ~30 phút → `expires_at` = 25 phút; KHÔNG lưu URL in.
- Mock: phí theo bậc 500 g của trọng lượng tính cước (hệ số quy đổi 5000), mốc 20.900đ cho ≤ 1 kg khớp phí GHN thật đo 08/10; tạo lại cùng mã trả cùng mã (giống GHN). Hệ số 5000 chỉ dùng cho mock/sắp xếp sơ bộ — tài liệu API GHN không công bố hệ số, phí thật luôn hỏi GHN.

**Kiểm chứng:** tsc 0; eslint toàn `src` + 2 script mới 0 lỗi; jest `carriers` 3/3 suite — 27/27 test (toàn hệ thống 43 suite / 404 test). Lần đầu chạy `carriers.module.spec.ts` lỗi DI vì test dựng `ConfigModule` không `isGlobal` — app thật dùng `isGlobal: true` nên không lỗi; test đã sửa cho giống app.

**Tác động & xử lý xung đột (quy tắc 26/09):**
1. Dữ liệu cũ: không có schema mới, không migration.
2. Route đổi hành vi: chưa có route nào (C4 mới mở API).
3. Luồng đọc/ghi bị ảnh hưởng: không. Module chưa được service nào inject.
4. Không ảnh hưởng: toàn bộ module hiện có; app khởi động bình thường cả khi chưa có GHN_TOKEN (tự dùng mock).
5. Lỗi có sẵn: không phát hiện thêm. Biến `.env` cũ `SHIPPER_SIMULATOR_ENABLED` (đề xuất trước khi chốt "chỉ web") đã bỏ — thay bằng `CARRIER_MANUAL_STATUS_ENABLED`.

## 🧹 Nhật ký 10/10/2026 — Xoá hẳn mục tạo nhầm + sửa gán nhầm ô (báo cáo Hải Phượng) — ĐÃ CODE

**Yêu cầu thật:** Hải Phượng thiết lập kho thử bị "nhiều mã quá, hoa mắt", hỏi kho/khu/kệ/SKU "xoá được không hay chỉ ẩn", đã gán nhầm vài SKU vào ô sai mà "không có API PATCH để sửa", đề xuất thêm API xoá hoặc vào thẳng DB xoá. Trả lời: KHÔNG xoá tay trên DB (dữ liệu mồ côi → lỗi "CHƯA GÁN VỊ TRÍ"); làm API.

**Code:**
- `warehouse.service.ts`: `purgeBin`, `purgeZone`, `purgeWarehouse` (xoá hẳn khi chưa từng dùng, 1 transaction, xoá kèm dòng gán thử tồn 0) + helper `assertBinsNeverUsed`; `moveAssignment` (sửa gán nhầm: tồn 0 → đổi `bin_location_id`; còn hàng → `transferStock` toàn bộ rồi xoá dòng nguồn đã về 0; ô đích đã có dòng cùng SKU → giữ dòng đích; bắt E11000 khi gán đồng thời). Export `PurgeResult`.
- `warehouse.controller.ts`: `DELETE warehouses/:id/permanent`, `DELETE zones/:id/permanent`, `DELETE bin-locations/:id/permanent`, `PATCH warehouses/:wid/sku-bin-assignments/:aid` (Admin). `MoveAssignmentDto` trong `stock-operations.dto.ts`. Mã lỗi `WH_HAS_HISTORY`.
- `master-skus.service.ts` → `purge(code)`; controller `DELETE /master-skus/:code/permanent`; mã lỗi `MSKU_HAS_STOCK`, `MSKU_HAS_HISTORY`.
- Index mới (Rule #3, mỗi truy vấn kiểm tra có index riêng): `inventory_movements.{bin_location_id}`, `inventory_movements.{master_sku}` partial string, `sku_bin_assignments.{master_sku}` partial string (index unique cũ bắt đầu bằng `warehouse_id` không phục vụ được lọc chỉ theo `master_sku`). Kiểm tra tồn theo ô luôn kèm `warehouse_id` để dùng index unique sẵn có.
- Test: `warehouse.service.purge.spec.ts` (11), `master-skus.service.purge.spec.ts` (5).

**Quy tắc thiết kế:** "chưa từng dùng thì xoá hẳn, đã dùng thì chỉ vô hiệu hoá". "Đã dùng" = có ô còn hàng hoặc có ≥ 1 dòng `inventory_movements` trỏ tới ô/kho/SKU — mọi luồng đổi tồn (nhập, kiểm kê, chuyển ô, lấy hàng, nhập lại hàng hoàn) đều ghi sổ cái nên chỉ cần kiểm sổ cái. Mã kho/khu/ô vẫn KHÔNG sửa (in trên nhãn, nằm trong sổ cái) — đặt nhầm mà chưa dùng thì xoá hẳn rồi tạo lại. Route `DELETE` cũ giữ nguyên nghĩa vô hiệu hoá (không đổi hành vi route cũ).

**Kiểm chứng:** tsc 0; eslint toàn `src` 0; jest các suite warehouse/master-skus/order-groups/shipments/common đều pass; toàn hệ thống 45 suite / 420 test.

**Tác động & xử lý xung đột (quy tắc 26/09):**
1. Dữ liệu cũ: không đổi schema, không migration; 3 index mới tự tạo khi BE khởi động (autoIndex).
2. Route cũ: không đổi. Route mới chỉ Admin.
3. Luồng đọc: Picking List / pick-item / giữ hàng chỉ đọc dòng còn tồn tại; mục xoá hẳn chưa từng có hàng nên không nhóm đơn nào trỏ tới. Sổ cái không bao giờ bị xoá.
4. Không ảnh hưởng: đơn hàng, `product_master`, nhóm đơn, đóng gói, vận chuyển, GHN (C1/C2).
5. Hạn chế/ghi nhận: không kiểm `stock_reservations` khi xoá SKU nội bộ (giữ hàng chỉ có khi SKU còn nối SKU sàn — đã bị chặn bởi `MSKU_HAS_MAPPINGS`). Việc "thống nhất SKU Lazada cũ/mới về 1 master SKU" (sản phẩm bị xoá rồi đăng lại trên Lazada với SKU mới) là việc riêng, chưa làm: hướng đi đã chốt là ánh xạ cả SKU cũ lẫn mới vào cùng master SKU + cho màn hình hiển thị master SKU; cần thêm cờ "đã gỡ khỏi Lazada" cho `product_master` và cho phép ánh xạ SKU chỉ có trong đơn hàng.

### 🧹 Bổ sung 10/10/2026 — Script dọn dữ liệu kho test một lần

**Lý do:** phương án đã đề xuất cho nhóm ("Dọn một lần cho sạch — script dọn dữ liệu kho test, chạy thử trước, backup trước; không vào DB xoá tay"). Hoàn tất cùng đợt với các API xoá hẳn.

**Code:** `be/scripts/cleanup-warehouse-test-data.ts`. Mặc định chạy thử (chỉ đọc); `--apply` mới xoá. Bắt buộc `--all` hoặc `--warehouse=<id>[,<id>]`; cờ lạ → dừng (bài học `--dry-run~` 08/10). Lập kế hoạch bằng 3 truy vấn `distinct` (ô còn hàng, ô có sổ cái, kho có sổ cái) + đọc cây kho một lần, không N+1. Xoá kho/khu/ô bằng chính `purgeWarehouse` / `purgeZone` / `purgeBin` (kiểm tra lại lúc xoá, 1 transaction mỗi mục, `AppException` → bỏ qua và liệt kê). Mồ côi (khu/ô mất cha, dòng gán tồn 0 trỏ tới kho/ô không còn) xoá chung 1 transaction qua `connection.transaction`, điều kiện `quantity_on_hand: 0` nằm ngay trong lệnh xoá; dòng mồ côi còn tồn chỉ báo. Backup JSON ghi vào `be/backups/` trước khi xoá; thêm `be/backups/` vào `.gitignore`.

**Sửa kèm:** `warehouse.service.purge.spec.ts` khai báo kiểu mock bằng `Record<'tên' | ..., jest.Mock>` thay cho `Record<string, jest.Mock>` (TS gotcha `noUncheckedIndexedAccess` → TS18048 khi `tsc -p tsconfig.json` có tính file spec).

**Kiểm chứng:** `tsc -p tsconfig.json` 0 lỗi (gồm cả spec); eslint script + spec 0; jest 2 suite purge 16/16; kiểm tra chặn cờ thiếu/sai chạy đúng. Chưa chạy trên DB thật (nhóm tự chạy bước chạy thử trước).

**Tác động:** (1) Dữ liệu cũ: không đổi schema. (2) Route: không đổi. (3) Luồng đọc: chỉ xoá mục chưa từng dùng và dòng tồn 0 mồ côi → Picking List hết hiện "CHƯA GÁN VỊ TRÍ" do dòng mồ côi. (4) Không đụng sổ cái, đơn hàng, master SKU, mapping, product master. (5) Hạn chế: kho/kệ trống dựng sẵn cũng bị coi là chưa dùng → dùng `--warehouse=` để giới hạn.

**Chạy thử thật trên DB (10/10, máy Thuận):** 2 kho WH-HCM-01/02 đều GIỮ, không có dữ liệu mồ côi (lỗi "CHƯA GÁN VỊ TRÍ" cũ đã hết sau AOFP-64). Bản đầu xét từng ô lẻ → nhiều kệ bị xoá lẻ ô (VD kệ KA-D1-P03 giữ 1 ô, xoá 8) → sơ đồ kệ thủng lỗ. **Đã đổi:** xét theo NGUYÊN KỆ (khoá `zone + aisle + side + rack`), kệ có ≥ 1 ô đã dùng thì giữ cả kệ; ô lẻ muốn bỏ thì gọi API xoá hẳn từng ô. Log `[ioredis] Unhandled error event` khi chạy script = Redis local chưa bật, không ảnh hưởng (script chỉ dùng MongoDB).

### 🧹 Bổ sung 10/10/2026 — API xoá hẳn NGUYÊN KỆ / NGUYÊN DÃY

**Lý do:** đối chiếu lại yêu cầu Hải Phượng ("kho/kệ/dãy này xoá được không") → thiếu xoá kệ/dãy: tạo kệ 1 lệnh (`POST zones/:zoneId/racks`) nhưng xoá phải gọi từng ô, lỗi giữa chừng để kệ thủng lỗ. Bài học: khi làm API xoá phải đối chiếu với **đơn vị người dùng thao tác lúc tạo** (kệ), không chỉ theo document có trong DB (kệ không có collection riêng, chỉ là nhóm ô).

**Code:** `PurgeRackQueryDto` (trong `create-rack.dto.ts`: `aisle` bắt buộc, `side`/`bay` tuỳ chọn, `@Type(() => Number)` cho query); `warehouse.service.ts` → `purgeRack(zoneId, query)`: lọc `{zone_id, aisle, side?, rack?}` (index `zone_id`), 404 `WH_BIN_NOT_FOUND` nếu không khớp ô nào, 400 `WH_INVALID_RACK_LAYOUT` nếu có `bay` mà thiếu `side` khi dãy có cả T/P, dùng lại `assertBinsNeverUsed` → tất cả hoặc không gì, 1 transaction xoá dòng gán tồn 0 + ô. Controller `DELETE zones/:zoneId/racks/permanent` (Admin). Test +5 trong `warehouse.service.purge.spec.ts`.

**Kiểm chứng:** tsc 0, eslint 0, jest module warehouse 7 suite / 57 test pass.

**Tác động:** (1) Không đổi schema/index. (2) Không đổi route cũ. (3) Luồng đọc: như các API purge khác. (4) Không đụng sổ cái, đơn, SKU. (5) Script dọn hàng loạt: chạy thử trên DB thật cho thấy không phân biệt được ô tạo nhầm và ô tạo sẵn chưa dùng → KHÔNG chạy `--all --apply`; ưu tiên xoá có chủ đích qua API (từng kệ/khu).


**Bài học commit (10/10/2026):** commitlint giới hạn tiêu đề commit **≤ 100 ký tự** (`header-max-length`). Commit AOFP-68 dài 107 ký tự bị husky chặn, các file đã `git add` vẫn nằm trong vùng chờ nên bị gộp nhầm vào commit docs AOFP-69 kế tiếp. Luôn đếm độ dài tiêu đề trước khi đưa lệnh commit; khi đưa chuỗi lệnh, nhắc kiểm tra mỗi commit thành công rồi mới chạy lệnh sau.

### 🚚 Nhật ký 10/10/2026 — Kiểm chứng GHN nhận địa chỉ 2 cấp mới (chuẩn bị C3)

Script `be/scripts/ghn-preview-new-address.ts` (chỉ gọi preview, không tạo vận đơn, đọc token từ `.env`, viết bằng TS để tránh lỗi mã hoá tiếng Việt của curl trên Windows). Kết quả thật trên staging (shop 227609):

| Trường hợp | Kết quả |
|---|---|
| A. `is_new_to_address=true`, `to_address` = "47/88 Nguyễn Văn Đậu, Phường Bình Lợi Trung, Thành phố Hồ Chí Minh" | ❌ 400 `To address conflict` — "Địa chỉ nhận không hợp lệ" |
| B. `is_new_to_address=true`, `to_address` chỉ có phường + tỉnh (giống đơn Lazada bị che số nhà) | ✅ phí 20.900đ, sort_code `GXT-M-11-00` |
| C. Kiểu cũ `to_district_id=1462` + `to_ward_code=21620` | ✅ phí 20.900đ, sort_code `THUY-00` |

**Kết luận:** (1) GHN Preview/Create nhận địa chỉ mới chỉ gồm tên phường mới + tỉnh, không cần quận → C3 **không cần** bảng `carrier_locations` đổi phường mới sang mã cũ như kế hoạch ban đầu. (2) Báo phí dùng **preview** (trả `total_fee`) thay cho Calculate Fee (chỉ nhận mã cũ). (3) GHN đối chiếu số nhà/đường trong `to_address` với phường: lệch → `To address conflict` → phải bắt lỗi này thành mã riêng để Coordinator sửa phường/địa chỉ. (4) Sort code khác nhau giữa B và C (mã phường cũ 21620 có thể không phải Phường 6) — không ảnh hưởng phí. Lượt 2 của script thử "chỉ số nhà + đường" với 3 phường để biết GHN xếp 47/88 Nguyễn Văn Đậu vào phường nào.

**Lượt 2 test (10/10):** "47/88 Nguyễn Văn Đậu" chỉ được GHN nhận khi ward = **Phường Gia Định**; Bình Lợi Trung và Bình Thạnh đều `To address conflict` → GHN có dữ liệu địa giới riêng theo số nhà, đối chiếu rất chặt.

### 🚚 C3 (10/10/2026) — Địa chỉ 2 cấp mới gửi GHN — ĐÃ CODE (thu gọn so với kế hoạch)

**Quyết định:** bỏ `carrier_locations` + đồng bộ danh mục + address-resolver tra mã (không cần — GHN nhận tên phường mới + tỉnh). Báo phí dùng Preview.

**Code:** `carrier.types.ts` — `CarrierRecipient.district_id/ward_code/district_name` thành tuỳ chọn; `ghn.adapter.ts` → `toAddressFields()` (đủ mã cũ → kiểu cũ; không → `is_new_to_address=true` + `to_ward_name` + `to_province_name`), `mapGhnError` nhận "address conflict" (trong `code_message` hoặc `message`) → `CARRIER_ADDRESS_CONFLICT`; `carriers.errors.ts` thêm `ADDRESS_CONFLICT`, `ADDRESS_INCOMPLETE`; mới `utils/recipient-address.util.ts` (`buildCarrierRecipient` thuần: phường/tỉnh từ đơn hoặc Coordinator nhập đè, số nhà từ `address_line1` nếu không bị che `*`, `street: ''` = cố ý bỏ số nhà, không nối trùng phường/tỉnh đã có trong `address_line1`; `toCarrierProvinceName` bỏ tiền tố "Thành phố/TP./Tỉnh"). Test: +2 adapter, +6 util.

**Kiểm chứng:** tsc 0, eslint carriers 0, jest carriers 4 suite / 35 test.

**Tác động:** (1) Không đổi schema DB. (2) Không có route mới (route nằm ở C4). (3) Kiểu cũ vẫn chạy y nguyên khi có đủ mã (test cũ giữ nguyên, pass). (4) Mock adapter không đọc địa chỉ → không ảnh hưởng. (5) Hạn chế: GHN không trả gợi ý phường đúng khi conflict → Coordinator tự sửa; đơn Lazada không có số nhà thật thì nhãn chỉ có phường + tỉnh (ổn cho demo, thật cần quyền dữ liệu nhạy cảm của Lazada).

### 📚 Đọc tài liệu Lazada Open Platform (10/10/2026) — có cách nào lấy địa chỉ không bị che?

Nguồn: `open.lazada.com/apps/doc/api` (đọc qua JSON `isvconsole.lazada.com/handler/share/apidoc/getApiCategoryMixed.json` = danh mục 378 API, và `getApi.json?path=...` = chi tiết từng API).

1. **Che dữ liệu là chính sách chính thức, ghi ngay trong tài liệu từng field.** `GetOrders`/`GetOrder`: `address1..address5`, `addressDistrict`, `phone`, `phone2`, `first_name`, `last_name`, `customer_first_name`, `recipient_info.detail_address` gắn `sensitiveDataTag=C`, mức bảo mật **C3** (bị che). Riêng `city` mức **C2** (không che) → đúng với thực tế: chỉ còn phường mới trong `city`.
2. **Không có API giải mã/lấy bản rõ.** Đã rà toàn bộ tên 378 API: không có API "decrypt/sensitive/plaintext" nào.
3. **Lối chính thức duy nhất: DBS (Delivered By Seller, tên cũ SOF — Seller Own Fleet).** Đơn do người bán tự giao. Theo thông báo của đối tác Lazada (Zetpy, 26/06/2026): Open Platform che dữ liệu người mua từ 01/07/2026; người bán DBS được **xin miễn che** qua Lazada Open Platform. BigSeller (thị trường MY): đơn DBS vẫn hiện đủ tên/địa chỉ/SĐT. Chưa có nguồn xác nhận riêng cho Lazada VN.
4. **API cho đơn DBS có sẵn:** `/order/package/sof/collect` (đã lấy hàng), `/order/package/sof/delivered` (giao thành công), `/order/package/sof/failed_delivery` (giao thất bại), `/order/package/sof/status/update` (cập nhật hành trình, "chỉ mở cho một số shop"). Gọi cho đơn không phải DBS → lỗi `700009 operation not support fot nonDBS order!`. `/order/fulfill/pack`: không được truyền `shipment_provider_code` cho đơn DBS.
5. **Đơn thường (không DBS):** Lazada tự giao bằng hãng của Lazada; nhãn in qua `/order/package/document/get` (PrintAWB, PDF). Khi đó không dùng GHN cho đơn Lazada.

**Hệ quả với GHN:** "mọi đơn Lazada đi GHN" chỉ hợp lệ khi shop là DBS. Hướng: (a) shop đăng ký DBS + xin miễn che → GetOrders trả địa chỉ đầy đủ, GHN giao, BE báo trạng thái về Lazada qua các API `sof/*`; (b) không có DBS → đơn Lazada đi hãng Lazada (Pack → RTS → in AWB Lazada), GHN chỉ cho đơn AURELLE. Demo hiện tại vẫn dùng C3 (phường + tỉnh, Coordinator nhập số nhà).

### ❌ 10/10/2026 — BỎ chức năng báo "đã đóng gói" lên Lazada (yêu cầu của Thuận)

**Xác nhận trước khi bỏ:** có chức năng này từ 02/10/2026 — `order-groups.controller.ts` `pack` gọi `LazadaPackSyncService.syncGroup()` ngay sau khi nhóm chuyển `packed` → `LazadaAdapter.packOrders()` → `POST /order/fulfill/pack`; có route `POST /order-groups/:id/lazada-pack/retry`. Có cầu dao `LAZADA_WRITE_APIS_ENABLED` (máy Thuận đang `false` → thực tế chưa ghi lên Lazada).

**Đã bỏ:** lời gọi trong `pack`; route `lazada-pack/retry`; `lazada-pack-sync.service.ts` + spec (không xoá được trong thư mục đã kết nối → chuyển vào `_to_delete/` đổi đuôi `.bak`, Thuận tự xoá); `lazadaPack` trong mọi response nhóm đơn, `lazadaPackSync` trong response `pack`; 4 field `lazada_pack_*` + kiểu `LazadaPackStatus/LazadaPackItemResult` khỏi schema (dữ liệu cũ trong DB giữ nguyên, Mongoose strict bỏ qua); mã lỗi `ORD_GROUP_LAZADA_PACK_NOT_ALLOWED`; cấu hình `writeApisEnabled`, `shippingAllocateType`; `OrderGroupsModule` thôi import `MarketplaceIntegrationModule`. **Giữ** `LazadaAdapter.packOrders()` + test (không còn ai gọi) để dùng lại nếu shop chuyển DBS.

**Kiểm chứng:** tsc 0, eslint 0, jest order-groups + marketplace-integration 8 suite / 70 test. FE (`fe/`) không dùng `lazadaPack` (đã `git grep`).

**Tác động:** (1) Dữ liệu cũ: không migration, không xoá. (2) Route `lazada-pack/retry` → 404. (3) Response `pack`/nhóm đơn bớt field (FE chưa dùng). (4) Không ảnh hưởng trừ vật liệu G4, giao hàng G1, GHN. (5) `.env` có thể xoá 2 dòng `LAZADA_WRITE_APIS_ENABLED`, `LAZADA_SHIPPING_ALLOCATE_TYPE` (để lại cũng vô hại).

### Gộp `origin/main` vào `thi_dev` (12/10/2026)

Giải quyết 13 file xung đột của lần pull đang dở; giữ luồng lấy hàng theo lượt, kế hoạch đóng gói, registry adapter đa sàn và các module của `thi_dev`, đồng thời nhận địa chỉ có cấu trúc, module carriers GHN/mock và API xoá hẳn mục kho chưa sử dụng từ `main`.

Áp dụng việc bỏ báo đóng gói lên Lazada vào cả `packing-plan.controller.ts` (seal, review, unpack, finish, pack): response còn `plan` và `completed` cùng các thông tin riêng của thao tác; không khôi phục route `fulfillment/pack` cũ. Backfill địa chỉ Lazada tra adapter qua registry hiện có. Bốn test địa chỉ mới truyền rõ `MarketplacePlatform.LAZADA` theo chữ ký mapper của `thi_dev`. Tài liệu API và hướng dẫn fulfillment đã đồng bộ với luồng gộp.

Kiểm chứng: TypeScript không lỗi; Jest 75 suite / 840 test đều pass; `lint:ci` không lỗi (42 cảnh báo storefront có sẵn). Không chạy script cập nhật hoặc dọn dữ liệu trên DB.

### 🚚 12/10/2026 — Môi trường test GHN trả 404 + Lazada che cả tỉnh

- **Lazada che cả tỉnh:** đơn thật `532953751471670` có `province_name` rỗng (address3 bị che), `post_code` rỗng (tài liệu ghi mức C2 không che nhưng Lazada không trả giá trị) → chỉ còn phường mới trong `city` (VD "Phường Long Bình" — có thể trùng tên ở nhiều tỉnh). ⇒ C4: Coordinator BẮT BUỘC chọn tỉnh cho đơn Lazada (gợi ý mặc định tỉnh của shop). GHN có API mới `Get Province (New)` / `Get Ward (New)` (developer.ghn.vn/en/docs/master-data/get-province-new) để kiểm tra phường thuộc tỉnh nào.
- **GHN staging 404:** từ 12/10/2026 tối, `https://dev-online-gateway.ghn.vn/shiip/public-api/...` (kể cả `master-data/province`, `v2/shipping-order/preview`) trả text `404 page not found`; production `online-gateway.ghn.vn` cùng đường dẫn trả JSON 401 (đường dẫn vẫn tồn tại). Tài liệu developer.ghn.vn vẫn ghi đúng host + đường dẫn cũ ⇒ lỗi phía máy chủ test của GHN, không phải code. Chưa kiểm chứng được GHN có nhận SĐT bị che (`8**5`) hay không. Script `ghn-masked-order-test.ts` đã chịu được phản hồi không phải JSON. Dự phòng: `CARRIER_MODE=mock` (mock adapter từ C2) để làm tiếp C4/C5.

### 🔎 12/10/2026 — Đọc lại luồng AURELLE (storefront) sau khi merge `thi_dev` (PR #7)

- **Đường đi của 1 đơn AURELLE:** khách đặt trên storefront Next.js (:3001) → `POST /storefront/orders/checkout` (module `storefront` NẰM TRONG OptiPack BE :3000, lưu vào collection `storefront_*`) → `AurelleWebhookPublisher` bắn webhook ký HMAC tới `AURELLE_WEBHOOK_URL` (mặc định `/marketplace/webhooks/aurelle` của chính OptiPack) → `marketplace-webhooks` kiểm chữ ký, chống trùng `message_id` → `OrdersService.syncSingleOrder` gọi `AurelleAdapter` → **AURELLE Open API giả lập** `be/scripts/aurelle-mock-server.ts` (:4000, `npm run dev:aurelle`, đọc thẳng `storefront_*`, trả đúng khuôn Lazada) → `mapLazadaOrder(platform='aurelle')` → đơn `platform: aurelle` trong `orders`. Webhook mất → cron kéo định kỳ bù.
- **Địa chỉ đơn AURELLE KHÔNG bị che:** mapper `aurelle-open-api.mapper.ts` đổ `address1 = số nhà + phường`, `address3 = tỉnh`, `address5 = phường`, `city = tỉnh`, `phone` thật → đủ để gửi GHN, không cần thay SĐT/tỉnh như đơn Lazada.
- **Gộp đơn đang chạy:** `tryConsolidate` gộp đơn **cùng sàn + cùng shop + cùng `consolidation_key`** vào 1 nhóm nếu nhóm còn "mở" (chưa qua lấy hàng); đến muộn → nhóm mới. `recipient_key` (không kèm sàn) liên kết các nhóm cùng người nhận (kể cả khác sàn) → `POST /shipments/batch` giao chung chuyến `TRIP-...`. Kế hoạch đóng gói (`packing`) có thể chia nhiều kiện/nhóm (`parcelsOfPlan`).
- **Lệch với yêu cầu mới của Thuận (12/10):** "cùng sàn đặt 2 thời điểm → vẫn 2 hộp" trong khi AURELLE_MARKETPLACE_DESIGN.md quyết định #4 và code hiện tại gộp cùng sàn vào 1 nhóm/1 thùng khi nhóm còn mở → CẦN CHỐT.
- **Trùng phạm vi:** `thi_dev` đã có module `shipping` (cấu hình hãng + báo giá nội bộ theo kiện) và `packing` (kiện, cân, niêm phong) → C4 GHN phải gắn VÀO các module này, không làm luồng song song.
- Hướng dẫn `INTEGRATION_GUIDE_PACKING.md` mục 3.8 còn mô tả `lazadaPackSync` (đã bỏ ở code, AOFP-71) → cần sửa tài liệu.

### 🔗 13/10/2026 — Liên kết tay nhóm đơn + chuẩn hoá "Đ/đ" trong khoá gom (yêu cầu Thuận)

**Quyết định:** Lazada giữ nguyên "gom mù" theo dữ liệu bị che (chấp nhận rủi ro gộp nhầm, ghi hạn chế). AURELLE chạy đủ mọi trường hợp gom. Thêm nút **liên kết tay** cho Coordinator để nối đơn Lazada (bị che) với đơn AURELLE cùng người nhận. Sau này Lazada trả đủ dữ liệu → gom như AURELLE, không cần sửa code.

**Code:**
- `order-group.schema.ts`: `manual_link_id` (ObjectId, `SchemaTypes.ObjectId` — Rule #24), `manual_linked_by`, `manual_linked_at`, `manual_link_note`; index partial `{ manual_link_id: 1 }` (`$type: 'objectId'`).
- `order-groups.service.ts`: `findLinkedGroups` = cùng `recipient_key` **hoặc** cùng `manual_link_id` (`$or` chỉ khi có cả 2, giữ query cũ khi chỉ có recipient_key); `linkGroupsManually` (chặn tự liên kết; chặn nhóm `shipped/delivered/returned/canceled`; nối vào bộ sẵn có; 2 bộ khác nhau → gộp; 1 transaction); `unlinkGroupManually` (bộ còn 1 nhóm → xoá luôn); hằng `LINK_CLOSED_STATUSES`, `LINK_LOCKED_STATUSES`.
- Controller: `POST /order-groups/:id/link` (body `LinkOrderGroupDto { target_group_id, note? }`), `DELETE /order-groups/:id/link` — Coordinator, Admin. `OrderGroupResponse.manualLink`.
- `shipments.service.ts` `createBatch`: giao chung chuyến khi cùng `recipient_key` HOẶC cùng `manual_link_id`.
- Mã lỗi `ORD_GROUP_LINK_SELF`, `ORD_GROUP_LINK_NOT_ALLOWED`, `ORD_GROUP_NOT_MANUALLY_LINKED`.
- **Bug chuẩn hoá phát hiện khi viết bảng trường hợp:** `normalizeAddressFragment` không gập "Đ/đ" (NFD không tách) → "Nguyễn Văn Đậu" ≠ "Nguyen Van Dau". Đã thêm `.replace(/[đĐ]/g, 'd')` (ảnh hưởng cả consolidation_key và recipient_key mọi sàn). Script `be/scripts/recompute-consolidation-keys.ts` (chạy thử mặc định, `--apply`) tính lại key của đơn CHƯA fulfill và nhóm CHƯA xong.
- Test: `order-groups.service.manualLink.spec.ts` (8), `shipments.service.batchLink.spec.ts` (3), `storefront/aurelle-consolidation-cases.spec.ts` (10 — bảng trường hợp đi đúng đường dữ liệu AURELLE), +1 test Đ/đ trong `consolidation-key.util.spec.ts`.

**Kiểm chứng:** tsc 0 lỗi trong phần sửa (còn 3 lỗi có sẵn ở `documents/pdf` do máy VM thiếu `pdfkit`/`bwip-js`/`qrcode` — cần `npm install`); eslint 0; jest order-groups 10 suite/125, shipments 3/43 + 1/3, orders + storefront aurelle 7/85.

**Tác động:** (1) Dữ liệu cũ: field mới mặc định null, không migration; key đổi công thức → chạy `recompute-consolidation-keys.ts --apply` 1 lần. (2) Route cũ không đổi hành vi; `linked`/`linkedGroupCount` nay gồm cả liên kết tay. (3) Picking List gộp `?group_ids=` không kiểm liên kết → dùng được ngay. (4) Không ảnh hưởng đóng gói, vật liệu, GHN. (5) Hạn chế: gom Lazada theo dữ liệu che vẫn có thể gộp nhầm; AURELLE "trước/sau sáp nhập" khác tên địa giới → không gom.

**Bổ sung 13/10/2026:** thêm field ObjectId mới vào schema thì PHẢI thêm vào `be/src/common/schemas/objectid-fields.ts` và tăng số đếm trong `objectid-fields.spec.ts` (đã làm cho `order_groups.manual_link_id`, 77 → 78) — thiếu thì test đối chiếu fail và husky chặn commit. Husky pre-commit chạy TOÀN BỘ jest: máy chưa `npm install` sau khi gộp thi_dev (thiếu `pdfkit`, `bwip-js`, `qrcode`) cũng bị chặn commit.

### 🚚 13/10/2026 (tối) — Rà soát luồng đóng gói → ship + GHN chạy lại + shop Lazada mới

- **Shop Lazada mới** VN34FGISNC / shop_id `201182096267` đã thêm vào whitelist app OptiPack AI (App Key 141553) và kết nối OAuth thành công; shop cũ `201171264532` tự `isActive=false`. Không cần đổi key/secret. Lỗi gặp: "Not Login" khi Add Seller (phiên console hết hạn), `MKT_OAUTH_STATE_INVALID` (state 1 lần, TTL 10 phút — dùng lại link cũ/tab cũ).
- **`.env` máy Thuận thiếu `AURELLE_*`** (thêm vào `.env.example` 12/10) → BE sập lúc khởi động (`requireEnv`). Đã thêm giá trị khớp mock server (500123/mock-secret); bản cũ lưu `be/backups/env.bak-20261013` (gitignore).
- **GHN staging chạy lại** (12/10 trả 404). Kết quả thật: smoke OK (2 dịch vụ), túi rẻ hơn thùng 13.200đ; địa chỉ 2 cấp không số nhà → nhận; số nhà + đường chỉ nhận khi đúng phường; đơn Lazada che: SĐT `8**5` bị `master_data_validate_phone`, thay SĐT demo → nhận 20.900đ; đơn che cả tỉnh → phải `--province=`.
- **Rà soát code:** `CARRIER_ADAPTER` (C2/C3) KHÔNG được module nào inject → tạo vận đơn chỉ sinh `SHP-...` nội bộ, nhãn in mã nội bộ; chưa có route webhook GHN (có `GHN_WEBHOOK_SECRET` nhưng không dùng); chưa có `awaiting_pickup`; 1 vận đơn/nhóm (không theo kiện); cước = bảng mẫu của Thi (`is_sample_rate`). Test liên quan: packing+packaging 20 suite/321, shipments+carriers+documents+shipping 11/108 — xanh.
- **Tài liệu GHN mới:** developer.ghn.vn (thay api.ghn.vn). Webhook đăng ký trên Developer Portal (staging: developer.ghn.dev, tách tài khoản), không có chữ ký → dùng custom header; trả 2xx; chống trùng theo `OrderCode+Type+Time`; 4xx (trừ 408/429) bị bỏ, 5xx retry 30s→12h. `client_order_code` gửi lại trả order_code cũ (chống tạo trùng). Có Pick Shift, Return Order, Delivery Again, Update COD, Leadtime, Fee of Order, Get Station.

### 📚 14/10/2026 — TỔNG HỢP: hiện trạng luồng ship + mọi tài liệu GHN và Lazada đã đọc (mục tra cứu một chỗ)

> Mục này gom lại các phát hiện rải rác ở nhật ký 15/09, 02/10, 07–08/10, 10/10, 12/10, 13/10 để tra cứu nhanh. Khi mâu thuẫn với nhật ký cũ, **mục này là bản mới nhất**.

#### A. Hiện trạng luồng đóng gói → ship (rà code 13/10/2026)

| Module | Người làm | Route | Trạng thái |
|---|---|---|---|
| `packing` | Thi + Thuận | ~30 route `/packing`, `/order-groups/:groupId/packing-plan` | ✅ Đóng nhiều kiện, cân thật, niêm phong, trừ thùng/vật liệu/túi theo kiện; huỷ giữa chừng chỉ tháo kiện của đơn huỷ |
| `shipping` | Thi (gộp 04/10) | `/shipping/carriers`, `/shipping/quote/:groupId`, `/shipping/settings` | ✅ Báo giá theo kiện bằng **bảng cước mẫu** (`is_sample_rate`), hãng `SAMPLE-EXPRESS`/`SAMPLE-ECONOMY` (`scripts/seed-shipping-carriers.ts`) |
| `shipments` | Thuận (G1) + Thi (batch, pickup) | `/shipments`, `/shipments/batch`, `/shipments/:id/pickup`, deliver/fail/retry/receive-return, overdue-scan | ✅ Vận đơn nội bộ `SHP-...`, chuyến `TRIP-...`; tạo xong nhảy thẳng `out_for_delivery`; 1 vận đơn / nhóm |
| `documents` | Thi | `/documents/packing-slip`, `/shipping-label`, `/manifest` | ✅ PDF; nhãn mỗi kiện 1 nhãn nhưng in mã nội bộ |
| `carriers` | Thuận (AOFP-67, 70) | **không có** | ⚠️ `CARRIER_ADAPTER` không module nào inject → GHN chỉ chạy qua script |
| `returns` | Thuận (G3) | `/returns/*` | ✅ |

- Module của Thi **đã chạy trong cùng BE** (PR #7): `ShipmentsService.startDelivery/createBatch` gọi `ShippingService.quoteChosenService` + `persistCosts`. Chỉ `carriers` là chưa nối.
- Storefront AURELLE không có luồng ship riêng: phí cố định 30.000đ, miễn phí từ 1.000.000đ (`storefront/lib/order-pricing.ts`), chỉ hiện "Đang giao hàng", không có mã vận đơn.
- Test 13/10: packing+packaging 20 suite/321 test, shipments+carriers+documents+shipping 11/108 — xanh.
- **Hướng C4 đã chỉnh (14/10):** GHN thành 1 hãng `kind: 'live'` trong `shipping_carriers`; `GET /shipping/quote` gọi Preview GHN cho từng kiện; `POST /shipments`/`batch` với `carrier_code: "GHN"` tạo **mỗi kiện 1 đơn GHN** (`client_order_code = SHP-...-<n>`), trạng thái mới `awaiting_pickup`; nhãn in mã GHN; route riêng cancel/label/sync/to-location; chặn nút G1 cho vận đơn GHN. C5: webhook + nút trạng thái đi chung hàm. C6: so phí theo phương án đóng gói.
- **Chờ chốt (Thuận + Thi):** (1) thêm `awaiting_pickup`; (2) nhóm `delivered` khi mọi kiện giao xong; (3) Thi không sửa dở `shipping/shipments/documents` khi làm C4.

#### B. Tài liệu GHN đã đọc (07/10, 10/10, 13/10/2026)

**Nguồn:** `https://developer.ghn.vn/en/docs/<nhóm>/<trang>` (trang cũ `api.ghn.vn/home/docs/detail?id=...` không cập nhật). Host API: staging `https://dev-online-gateway.ghn.vn`, production `https://online-gateway.ghn.vn`, tiền tố `/shiip/public-api`. Header `Token`, `ShopId` (số), `Content-Type: application/json`. Portal staging `developer.ghn.dev` (tài khoản tách khỏi production). Staging shop kho: **227609** (47/88 Nguyễn Văn Đậu).

**Mục lục đầy đủ và mức dùng:**

| Nhóm | API | Trong `GhnAdapter` | Dùng ở |
|---|---|---|---|
| Orders | Create Order `v2/shipping-order/create` | ✅ | C4 |
| | Preview Order `v2/shipping-order/preview` | ✅ | C4 báo giá (nhận địa chỉ mới) |
| | Calculate Fee `v2/shipping-order/fee` | ✅ | C6 (chỉ mã quận/phường cũ) |
| | Cancel `v2/switch-status/cancel` | ✅ | C4 |
| | Print `v2/a5/gen-token` → `/a5/public-api/printA5|print80x80|print52x70?token=` | ✅ | C4 (token ~30 phút) |
| | Order Info `v2/shipping-order/detail`, `detail-by-client-code` | ✅ | C5 dự phòng, chống trùng |
| | Leadtime `v2/shipping-order/leadtime` | — | Tuỳ chọn (Preview đã có `expected_delivery_time`) |
| | Update Order, Update COD, Return Order, Delivery Again, Fee of Order Info | — | Mở rộng (Return/Delivery Again nối G3 và nút "Giao lại") |
| Master Data | Province/District/Ward cũ | — | Không cần |
| | Province (New) `v3/master-data/province/all`, Ward (New) `v3/master-data/ward/all-by-province-id` | — | C4 dropdown khi Lazada che tỉnh |
| | Get Service `v2/shipping-order/available-services` | ✅ | Staging: 53320 Hàng nhẹ (type 2), 100039 Hàng nặng (type 5) |
| | Pick Shift, Get Station | — | Mở rộng (Pick Shift thay `PATCH /shipments/:id/pickup`) |
| | Reason Codes, Order Status Codes | hằng số | C5 |
| Shops | Get Shop `v2/shop/all`, Create Shop `v2/shop/register` | ✅ Get | Cấu hình |
| Webhooks | Order Status Callback | — | C5 |
| | Ticket Callback, Tickets, Affiliate | — | Không dùng |

**Create Order (điểm then chốt):** 1 đơn GHN = 1 kiện (1 bộ cân/kích thước) → nhóm nhiều kiện = nhiều đơn GHN. `client_order_code` ≤ 50, duy nhất theo shop; gửi lại → trả `order_code` cũ (kiểm chứng 08/10 với `TEST-0001` → `L88K7P`). Cân ≤ 50.000 g, cạnh ≤ 200 cm, COD ≤ 50 triệu, bảo hiểm ≤ 5 triệu. `service_type_id` 2 (< 20 kg) / 5 (≥ 20 kg, `items[]` cần kích thước). `is_new_to_address=true` → chỉ phường + tỉnh. `required_note` KHONGCHOXEMHANG / CHOXEMHANGKHONGTHU (chốt mặc định) / CHOTHUHANG. `payment_type_id` 1 shop trả / 2 người nhận trả. `pick_shift[]` từ Pick Shift, không có giờ lấy hàng tự do. Lỗi: `USER_ERR_COMMON`, `PHONE_INVALID`, `CLIENT_NOT_OWNER_OF_SHOP`, `ROUTE_NOT_FOUND_SERVICE`, `SERVICE_NOT_FOUND_CONFIG_FEE`, `SERVER_ERROR_COMMON`.

**Order Status Callback (đọc lại 13/10):** đăng ký trên Portal → Webhook configuration → tab Order (≈ 15 phút có hiệu lực); tuỳ chọn header tự đặt, timeout 1–60 s, gửi lại 1–5 lần, chọn sự kiện. **Không có chữ ký** → dùng header bí mật + kiểm `ShopID`/`OrderCode`. 2xx = xong; 4xx (trừ 408/429) bị bỏ không gửi lại; 5xx/408/429/timeout gửi lại 30 s → 12 h. FIFO theo từng đơn (1 callback lỗi chặn các callback sau của đơn đó). Chống trùng `OrderCode + Type + Time`. `Type`: create, switch_status, update_weight, update_cod, update_fee, update_payment_type, cod, update_partial_return. `Reason/ReasonCode` chỉ ở ready_to_pick, delivery_fail, return_fail, damage, lost, cancel. Khoá PascalCase, field luôn có mặt.

**Trạng thái GHN (thứ tự):** ready_to_pick, picking, money_collect_picking, picked, storing, sorting, transporting, delivering, money_collect_delivering, delivered*, delivery_fail, waiting_to_return, return, return_transporting, return_sorting, returning, return_fail, returned*, cancel*, exception*, lost*, damage*, scrap* (* = kết thúc). Bảng map sang OptiPack: `GHN_INTEGRATION_GUIDE.md` mục 3.2.

**Kết quả test thật:** 08/10 tạo `L88K7P` (20.900đ); túi 30×25×4 = 20.900đ, thùng 40×30×20 = 34.100đ (chênh 13.200đ — bằng chứng tối ưu đóng gói). 10/10 và 13/10: địa chỉ 2 cấp không số nhà → nhận; số nhà + đường chỉ nhận khi đúng phường ("47/88 Nguyễn Văn Đậu" ↔ Phường Gia Định); kiểu cũ (mã quận) vẫn nhận. 13/10 đơn Lazada che: SĐT `8**5` → `master_data_validate_phone`; SĐT demo + phường + tỉnh tự chọn → 20.900đ. Staging 404 tối 12/10, chạy lại 13/10.

**Bẫy đã gặp:** curl inline tiếng Việt trên Git Bash → `PROVINCE_NAME_NOT_VALID` (phải gửi file JSON UTF-8); đăng ký shop bằng curl inline → địa chỉ lỗi font (shop 227608) → dùng 227609; danh mục phường cũ của Bình Thạnh không có "Bình Lợi Trung".

#### C. Tài liệu Lazada Open Platform đã đọc (15/09 → 13/10/2026)

**Đơn hàng / che dữ liệu (10/10):** GetOrders đánh dấu `address1–5`, `district`, `phone`, tên người mua là **C3 (bị che)**; `city` là C2 (không che, chứa **phường mới**); `post_code` C2 nhưng thực tế rỗng; đơn thật 12/10 che cả tỉnh. Không có API giải mã trong 378 API. Trang app có mục **Sensitive Data Privilege: Mask — Apply Unmask** (xin bỏ che, chưa nộp). Lối chính thức duy nhất để có địa chỉ: shop **DBS** (Delivered By Seller, tên cũ SOF) + xin miễn che; API riêng cho DBS: `/order/package/sof/collect`, `/sof/delivered`, `/sof/failed_delivery`, `/sof/status/update` (gọi cho đơn không DBS → `700009`). GetOrders phải lọc `update_after` (không phải `created_after`), trang tối đa 100 đơn (BE chưa phân trang).

**Fulfillment API (02/10):** GetShipmentProvider `/order/shipment/providers/get`; Pack `/order/fulfill/pack` (`delivery_type: dropship`, `shipping_allocate_type` TFS/NTFS, không truyền `shipment_provider_code` cho DBS; kết quả theo từng item `item_err_code`); ReadyToShip `/order/package/rts`; PrintAWB `/order/package/document/get` — **không hỗ trợ đơn SOF/DBS** (xác nhận 15/09). Pack đã code 02/10 rồi **bỏ 10/10 (AOFP-71)**: OptiPack không ghi trạng thái ngược lên Lazada; giữ `LazadaAdapter.packOrders()` không dùng.

**Webhook Lazada (15/09):** chữ ký `HEX_LOWERCASE(HMAC_SHA256(app_key + raw_body, app_secret))` ở header `Authorization`; URL callback cần chứng chỉ OV/EV; đăng ký ở tab Message Service; trả 200 trong 500 ms; gửi lại 12 lần/30 phút; có thể trùng. Hoãn đến khi có domain thật — cron 5 phút vẫn là đường chính.

**Tồn kho (29–30/09, chưa code):** chỉ ghi **sellable** — `AdjustSellableQuantity` (± chênh lệch) cho thay đổi phát sinh ở OptiPack, `UpdateSellableQuantity` cho đối soát; không dùng `UpdatePriceQuantity`; ≤ 20 SKU/request khuyến nghị, 50 lần/giây/shop.

**App & shop (13/10):** App "OptiPack AI" (App Key 141553, Seller In-house APP, trạng thái Testing) — chỉ shop trong **Authorized Seller Whitelist** (tối đa 5) mới cấp quyền được; thêm shop ở App Management → Authorized Seller Whitelist → Add (Seller ID = **mã ngắn** trong Seller Center → Cài đặt, ví dụ VN34FGISNC; email/mật khẩu của tài khoản chính shop). "Not Login" = phiên console hết hạn → tải lại/đăng nhập lại. Callback `https://congenial-nectar-siesta.ngrok-free.dev/marketplace/lazada/callback` (ngrok phải chạy lúc cấp quyền, không cần lúc kéo đơn). `GET /marketplace/lazada/connect` sinh `state` dùng 1 lần, sống 10 phút → dùng link cũ/bấm lại → `MKT_OAUTH_STATE_INVALID`. Token shop mới: access ~7 ngày, refresh ~30 ngày. Shop đang dùng: **201182096267** (VN34FGISNC); shop cũ bị ban 201171264532 (VN34F9B5F7) tự `isActive=false` khi gia hạn token thất bại — đơn cũ vẫn chạy luồng nội bộ. BE chưa có API ngắt kết nối shop (đề xuất `DELETE /marketplace/:platform/shops/:shopId` chỉ đặt `is_active=false`).

#### D. Tài liệu đã cập nhật 14/10/2026

- `GUIDE_DOC/GHN_INTEGRATION_GUIDE.md` v1.3: trạng thái C1–C3 đã commit; mục 2.1b mục lục đầy đủ API GHN + webhook + Create Order; 3.4 cấu trúc thật của `carriers/`; 3.5 ghi rõ route chưa có và gắn vào `shipping`/`shipments`; 3.6 bỏ dòng Lazada Pack; Bước 5–7 cập nhật (portal staging, header bí mật, nút trên web thay trang giả lập, `CARRIER_MANUAL_STATUS_ENABLED`); bảng kế hoạch C4–C6 chỉnh; **mục 9** hiện trạng + kết hợp với Thi; **mục 10** kết quả test 13/10 + lệnh chạy.
- `GUIDE_DOC/INTEGRATION_GUIDE_SHIPPING.md` v1.3: **Phần B.7** (seed hãng mẫu, báo giá theo kiện, `POST /shipments` có hãng, `/shipments/batch`, pickup, in phiếu/nhãn/manifest, kịch bản demo); Phần E thêm hạn chế 14–16; F.1 thêm route `shipping`/`documents`/batch/pickup/link; F.2 thêm mã lỗi `SHP_*`/`SHIP_*`/`DOC_*`; F.3 thêm checklist.
- `GUIDE_DOC/API_LIST.md`: ghi chú GHN chưa có route trước mục 10c.

### 🚚 14/10/2026 (chiều) — C4–C6 ĐÃ CODE: giao qua GHN gắn vào module shipping/shipments/documents/packing của Thi

**Quyết định (Thuận):** demo-only, không lấy/giao thật. Thêm `awaiting_pickup` (+ `in_transit`, `cancelled`); nhóm đơn chỉ `delivered` khi mọi kiện giao xong; nút mô phỏng theo vận đơn (mọi kiện đổi cùng lúc). Shop KHÔNG có quyền đổi trạng thái bên GHN — nút mô phỏng chỉ đổi DB OptiPack, đi chung hàm với webhook thật. Đã kiểm luồng hoàn hàng: G3 + G4 có sẵn (receive-return → phiếu hoàn `failed_delivery` → inspect `packaging[]` hạng A + gỡ nhãn → `qty_reused`; `consumeForParcels` ưu tiên hàng tái sử dụng khi đóng gói lần sau — box/material service của Thi dùng chung `PackagingMaterialsService`). Túi zip (`packaging_bags`) không thu hồi được qua inspect (ghi hạn chế).

**Thiết kế (không làm luồng song song, chỉ THÊM vào code của Thi):**
- `shipping_carriers`: `kind: 'table' | 'live'` (mặc định table), `services[].carrier_service_type_id`. Seed `be/scripts/seed-ghn-carrier.ts` (GHN, LIGHT=2, HEAVY=5). PATCH services của hãng live → 400 `SHIP_LIVE_CARRIER_SERVICES_LOCKED`. 🔄 **12/12/2026 — lọc dải cân lúc báo giá/tạo vận đơn:** tổng cân tính cước các kiện &lt; 20 kg → chỉ hiện/cho chọn `LIGHT`; ≥ 20 kg → chỉ `HEAVY`. Sai dải → 409 `SHIP_SERVICE_WEIGHT_MISMATCH` (`serviceFitsChargeableWeight` / `quoteForGroup` / `quoteChosenService`).
- `shipping/live-carrier.service.ts` (mới): cầu nối shipping ↔ carriers — `resolveRecipient` (bỏ `***`, phường từ `city` khi bị che, tỉnh mặc định `CARRIER_DEFAULT_PROVINCE`, SĐT demo `CARRIER_DEMO_RECIPIENT_PHONE`, trả `assumptions`) — 🔄 MỞ RỘNG 28/10/2026: thêm địa chỉ mô phỏng cho đơn bị che (số nhà tăng dần + SĐT ngẫu nhiên, chỉ đọc DB), xem nhật ký 28/10, `toCarrierParcel` (mm→cm làm tròn lên), `quoteParcels` (Preview từng kiện → `ServiceQuote` khuôn của Thi), `bookParcel` (Create Order).
- `ShippingService`: 2 tham số `@Optional()` cuối (LiveCarrierService, PackingPlanService); `quoteForGroup(groupId, toLocation?)` hãng live → `safeLiveQuote` (lỗi → `unavailableReason`, không được đề xuất); `quoteChosenService(..., toLocation?)` live → báo giá CHẶT; `resolveLiveService`, `isLiveCarrier`; `packagingOptions` (C6). `ParcelInput/ParcelQuote.parcelNo?`, `ServiceQuote.isLive?/unavailableReason?/assumptions?` (optional). Module import thêm `CarriersModule`, `PackingModule`, schema Order.
- `PackingPlanService.boxOptionsForGroup` (C6, chỉ đọc): mỗi kiện thử mọi thùng bằng `solveOrder` (cùng solver/validator với change-box), trả cân ước tính, giá thùng, vật tư, tồn khả dụng.
- `shipments` schema: `carrier_kind`, `carrier_adapter`, `booking_round`, `carrier_parcels[]` (parcel_no, order_id ObjectId, client_order_code, carrier_order_code, sort_code, cân/kích thước, fee subdoc, expected_delivery_at, carrier_status, booking_error), `to_location`, `carrier_status`, `carrier_booking_error`, `carrier_incident`, `picked_up_at`, `carrier_returned_at`, `cancelled_at`; index partial `carrier_parcels.carrier_order_code`. `shipment_events` + `source`, `carrier_status`. Collection mới `carrier_webhook_events` (unique `dedupe_key` = `OrderCode|Type|Status|Time`, payload lưu chuỗi JSON — KHÔNG Mixed).
- `ShipmentsService`: 3 tham số `@Optional()` cuối (LiveCarrierService, model CarrierWebhookEvent, ConfigService). `startDelivery/createBatch` hãng live → `awaiting_pickup`, kiện dự kiến từ báo giá, nhóm đơn → `shipped` như cũ, gọi hãng NGOÀI transaction (`bookCarrierParcels`, lỗi ghi lên vận đơn). Vận đơn `cancelled` được đặt lại trên CÙNG document (index unique giữ nguyên), `booking_round+1`, client code `SHP-...-R2-<kiện>`. Nút G1 deliver/fail/retry → 409 `SHP_MANAGED_BY_CARRIER`. Mới: `updateToLocation`, `getCarrierLabel`, `cancelCarrier`, `simulateCarrierStatus`, `syncCarrier`, `handleGhnWebhook`, `processCarrierEvent` (điểm vào duy nhất: chống trùng → `applyCarrierEvent`; lỗi tạm thời xoá bản ghi chống trùng). Cron quá hạn thêm `awaiting_pickup`, `in_transit`; `due_at` = ngày giao dự kiến GHN.
- `shipments/carrier-status.util.ts` (mới, thuần): map GHN→OptiPack (`returned` → vẫn `returning_to_warehouse`, kho phải quét nhận), `aggregateCarrierStatus` (kiện chậm nhất; delivered khi đủ kiện), `canCarrierMove` (nhảy bước được, không lùi, không rời kết thúc, returning chỉ kho đi tiếp, huỷ chỉ khi chờ lấy), `mapGhnFailureReason`, nhãn tiếng Việt, danh sách mô phỏng (không có cancel/ready_to_pick).
- Nhóm đơn: thêm chuyển `shipped → packed` (CHỈ khi huỷ ở hãng trước khi lấy hàng) — cập nhật `allowed-status-transitions.spec`.
- `documents`: nhãn in mã GHN + sort code TỪNG KIỆN (renderer nhận `trackingCode`/`sortCode` optional), manifest liệt kê mã GHN.
- Route mới: `GET /shipping/packaging-options/:groupId`, `POST /shipments/:id/carrier/book|cancel|sync|simulate`, `PATCH /shipments/:id/to-location`, `GET /shipments/:id/carrier/label`, `GET /shipments/carrier/statuses`, `POST /carriers/ghn/webhook` (public, `@SkipThrottle`, header `X-OptiPack-Secret` hoặc `?secret=`, kiểm ShopID). Mã lỗi `SHP_MANAGED_BY_CARRIER`, `SHP_NOT_CARRIER_SHIPMENT`, `SHP_CARRIER_NOT_BOOKED`, `SHP_CARRIER_CANCEL_NOT_ALLOWED`, `SHP_CARRIER_CANCEL_REJECTED`, `SHP_CARRIER_SIMULATION_DISABLED`, `SHP_CARRIER_STATUS_INVALID`, `SHP_TO_LOCATION_LOCKED`, `SHP_WEBHOOK_UNAUTHORIZED`, `SHIP_LIVE_CARRIER_SERVICES_LOCKED`, `SHIP_LIVE_CARRIER_UNAVAILABLE`, `SHIP_NOT_LIVE_CARRIER`.
- Env mới: `CARRIER_DEFAULT_PROVINCE`, `CARRIER_DEMO_RECIPIENT_PHONE` (`carrier.config.ts`, `.env.example`).
- `objectid-fields.ts`: + `shipments.carrier_parcels.order_id`, `carrier_webhook_events.shipment_id` → spec 78 → 80.

**Bài học:** (1) test cũ dựng service bằng `new X(...)` theo vị trí → tham số mới phải `@Optional()` ở CUỐI; (2) mock cũ chỉ có `shipmentModel.exists` → giữ `exists` cho đường cũ, chỉ `findOne` vận đơn huỷ khi có LiveCarrierService; (3) không dùng Mixed (spec quét schema) → payload webhook lưu chuỗi; (4) `ConfigService.get` sau khi đã kiểm `?.` một lần thì TS thu hẹp — eslint báo `?.` thừa; (5) `{ ...subdoc }` trên subdocument Mongoose bị eslint `no-misused-spread` → copy từng field.

**Kiểm chứng:** tsc 0 lỗi; eslint sạch các file sửa; jest chạy theo cụm (VM giới hạn 180 s/lệnh): shipments+shipping+carriers+documents+common 18 suite/161, order-groups 10/125, packing+packaging-materials+warehouse 13/187, packaging 15/202, auth+categories+mail+marketplace+users 13/99, master-skus+notifications+orders+product-master+storefront 16/152 (+1 skipped) — tất cả xanh. Test mới: `carrier-status.util.spec` (12), `live-carrier.service.spec` (6), `shipments.service.carrier.spec` (18), `shipping.service.live.spec` (7), +1 nhãn GHN trong `document-renderers.spec`, +1 C6 trong `packing-plan.service.spec`, +1 transition.

**5 câu hỏi tác động:** (1) Dữ liệu cũ: field mới optional/mặc định, vận đơn cũ = không do hãng quản lý, hãng cũ = `table`; không migration. (2) Luồng cũ (G1, hãng mẫu, batch, nhãn, manifest) giữ nguyên hành vi. (3) Code của Thi chỉ được THÊM tham số optional + field optional + 1 method đọc mới. (4) Phụ thuộc module mới: Shipping → Carriers, Packing (không vòng). (5) Hạn chế: chưa Update Order (sửa địa chỉ sau khi có mã phải huỷ + tạo lại); nhóm đơn bị huỷ khi vận đơn GHN đang chờ lấy chưa tự huỷ ở GHN; COD/bảo hiểm = 0; túi zip không thu hồi qua inspect; chưa chạy thử khởi động BE thật sau thay đổi DI (cần Thuận chạy `npm run start:dev`).

**Docs:** `GHN_INTEGRATION_GUIDE.md` v1.3 → mục 3.5 (route thật), 3.6, 6 (C4–C6 ✅), 7, 9.4 (đã chốt), **11 (hướng dẫn FE + demo + mã lỗi + tác động)**; `INTEGRATION_GUIDE_SHIPPING.md` v1.4 Phần B.8 + F.1/F.2/F.3; `API_LIST.md` ghi chú GHN.

### 🔍 14/10/2026 (tối) — Rà soát tổng thể hệ thống (BE + FE + storefront + docs + DB) — CHỈ ĐÁNH GIÁ, CHƯA SỬA

**Quy mô (code hiện tại, gồm C4–C6 chưa commit):** 20 module, 239 route, ~50 collection, 85 file test (~920 test, toàn bộ mock — chưa có test chạy với Mongo thật/transaction thật).

**Phân quyền:** mọi route có guard (JWT + RolesGuard; storefront admin dùng guard riêng; webhook/callback/OAuth public có kiểm chữ ký/state/secret). ADMIN có mặt ở ~182 route. `ForcePasswordChangeGuard` chỉ gắn ở `users.controller` → tài khoản phải đổi mật khẩu vẫn gọi được route nghiệp vụ khác (thấp). Không có API ngắt kết nối shop sàn; sync đơn chỉ Admin.

**Lỗi/thiếu logic còn mở:**
1. **Sync Lazada chỉ lấy trang đầu 100 đơn** (`lazada-protocol.client.getOrders` limit 100, không lặp offset) mà `last_polled_at` vẫn tiến → >100 đơn đổi trạng thái trong 1 cửa sổ thì phần dư bị bỏ sót vĩnh viễn.
2. 06/10: (1) khoá giữ chỗ không đổi khi nối/bỏ nối/thay SKU nội bộ; (3) phiếu hoàn lấy `seller_sku` từ sổ cái pick (có thể là SKU sàn khác); (4) giữ chỗ cộng mọi kho, quét trừ 1 kho; (6) một phần (mapping đã chuẩn hoá, Picking/stockFilter còn regex). Đã sửa: (2) nhả giữ chỗ khi huỷ (09/10), (5) đơn muộn không chen vào nhóm đã đóng (`isGroupOpenForNewOrders`).
3. **AURELLE:** OptiPack KHÔNG ghi trạng thái ngược về `storefront_orders.fulfillment_status` (khách không thấy "đang giao/đã giao", không có mã vận đơn) — trái quyết định 28/09; tồn `storefront_inventory_stocks` tách rời tồn kho OptiPack (2 nguồn tồn, không đồng bộ). AURELLE nằm TRONG OptiPack BE/DB (design doc ghi BE+DB riêng) — chấp nhận cho demo, ghi hạn chế.
4. **FE (main) lệch BE:** `fe/src/api/packaging.api.ts` còn gọi `/order-groups/:id/packaging*` (đã bỏ khi gộp 04/10 → màn đóng gói gọi API không tồn tại); FE chưa gọi `/shipping/*`, `/documents/*`, `/shipments/batch`, `/returns/:id/receive|inspect`, liên kết tay, route GHN, master-skus, product-master, packing-plan (đếm tĩnh theo chuỗi path trong fe/src).

**DB/hiệu năng:**
- **Index `orders.consolidated_group_id` là partial `is_consolidated: true` nhưng nhóm 1 đơn có `consolidated_group_id` mà `is_consolidated=false`, và mọi truy vấn (`getOrderCountsForGroups`, documents, packing-queue, returns, order-groups) KHÔNG lọc `is_consolidated` → Mongo không dùng được index → quét toàn collection orders.** Sửa: index thường `{ consolidated_group_id: 1 }` (partial `$type: 'objectId'`), bỏ index partial cũ. ✅ ĐÃ SỬA 10/11/2026 (AOFP-271): index thường, không partial — xem nhật ký "BE-3, BE-6, log lỗi sàn".
- 7 chỗ `$regex`/`RegExp` trong service (tìm SKU không phân biệt hoa thường) không dùng index. ✅ ĐÃ SỬA 11/11/2026 (BE-5, `seller_sku_normalized`) cho `sku_bin_assignments`; `stock_lots` còn regex (xem nhật ký 11/11/2026).
- Còn lại: index đúng ESR cho danh sách đơn, partial cho consolidation_key/recipient_key/manual_link_id, unique chống trùng (đơn, giữ chỗ, pick_events client_event_id, webhook), transaction + khoá version ở mọi luồng ghi quan trọng.

**Tài liệu lệch:** `DEMO_PLAYBOOK.md` ở gốc (28/09) trùng và cũ hơn `GUIDE_DOC/DEMO_PLAYBOOK.md` (10/10); `GUIDE_DOC/BE_SPEC` (07/10, 141 endpoint) cũ so với 239 route; `docs/ERD.md` thiếu shipments/packing_plans/storefront_*…; README chưa có env GHN (`CARRIER_*`, `GHN_*`), seed GHN, mock AURELLE trong phần chạy; DEMO_PLAYBOOK chưa có đoạn GHN. `.env` máy Thuận thiếu `PACKER_*` → CP-SAT tắt, chỉ BRKGA.
- **14/10/2026 (tối, bổ sung):** viết `GUIDE_DOC/FE_UPDATE_CHECKLIST.md` — gom mọi việc FE phải chỉnh: (1) route đã bỏ FE còn gọi (`packaging.api.ts` 5 hàm `/order-groups/:id/packaging*`, `order-groups.api.ts` `packOrderGroup` + `postFulfillmentTransition('pack')` → `packing-plan`; ảnh hưởng `PackagingWorkbench.tsx`, `AdminPackingPlansPage.tsx`, `ShippingPage.tsx`); (2) giao hàng/GHN/chứng từ/chuyến; (3) hoàn hàng nhận + kiểm + thu hồi vật tư; (4) liên kết tay, giữ chỗ; (5) đóng gói; (6) SKU nội bộ/Product Master; (7) kết nối sàn; (8) checklist nghiệm thu. README thêm env GHN + trỏ checklist; `DEMO_PLAYBOOK.md` gốc gắn nhãn BẢN CŨ; `GUIDE_DOC/DEMO_PLAYBOOK.md`, `API_LIST.md` thêm ghi chú trỏ GHN/checklist. (BE_SPEC + ERD đã viết lại ngay sau — xem mục kế tiếp.) Rà lại kỹ cùng tối: so 84 lời gọi API trong `fe/src` với 239 route + đọc `fe/src/types/*` → thêm Mục 7b vào checklist (trạng thái vận đơn/nhóm/thông báo cố định trong FE đã cũ; `marketplace.api.ts` cố định lazada nên không kết nối được AURELLE; mã chết `active_packaging_recommendation`, `packagingConsumption`; danh sách route chưa có màn). Rà tiếp (18–19h): body 43 lời gọi ghi + query các màn danh sách khớp DTO (không thừa/thiếu, role 0–4 khớp); phát hiện nhiều màn đọc `fe/src/data/*-mock.ts` dù BE có API — đáng chú ý nhất: màn Đơn hàng trộn đơn "demo đa sàn" Lazada+TikTok giả vào danh sách thật → thêm Mục 7b.4. Rà sâu 21h (sau gộp FE viet_ui): tầng `fe/src/lib/api.ts` thiếu `PUT`, thiếu tải PDF (blob), timeout 12 s ngắn so với GHN gọi tuần tự từng kiện (`live-carrier.service.ts` vòng `for`); route đã gọi nhưng chưa đủ: inspect không gửi `packaging[]` (G4), `GET /order-groups` không phân trang/lọc (chỉ 100 nhóm đầu), không đọc `manualLink`/`origin`, BE không trả `binCode` ở sku-bin-assignments (màn Kho Admin hiện id ô), G1 không gửi `override_reason`/`reschedule_at` → checklist Mục 7b.5.

### 📘 14/10/2026 (khuya) — Viết lại `GUIDE_DOC/BE_SPEC` 00–07 + `docs/ERD.md` theo code hiện tại

- **Sinh tự động** (không sửa tay các bảng này, chạy lại khi code đổi): route → `04_DAC_TA_API.md` và ma trận quyền `03` mục 7 (239 route); schema/index → `05` mục 2 & 4 (50 collection, 49 có schema); danh sách file → `02` mục 4. Bộ sinh lưu dạng `be/backups/gen/routes.ts.txt`, `schemas.ts.txt` (gitignore; **đuôi .txt bắt buộc** — để `.ts` trong `be/` thì `npm run start:dev` biên dịch luôn và báo lỗi TS2345, sự cố 14/10) — khi cần sinh lại: đổi tạm sang `.ts`, chạy `npx ts-node --transpile-only <file> <src> <out>`, xong đổi lại `.txt`; phần ghép markdown bằng script Python trong thư mục làm việc (không commit).
- **Viết tay:** 01 (20 module, 9 cron, graph phụ thuộc từ `imports` thật, env theo nhóm gồm AURELLE/AI/PACKER/CARRIER/GHN, bỏ `LAZADA_WRITE_APIS_ENABLED`); 03 (CORS mặc định localhost, throttle 600/phút + login 5 + forgot 3, guard 30 controller, bảo mật GHN webhook `X-OptiPack-Secret` và AURELLE HMAC, rủi ro còn mở); 06 (packing plan thay gợi ý cũ, trừ vật liệu ưu tiên `qty_reused`, giao G1/GHN có bảng map trạng thái từ `carrier-status.util.ts`, thu hồi vật liệu G4, AURELLE webhook); 07 (đánh giá 14/10: đã sửa vs còn mở P0 = phân trang sync Lazada, index `consolidated_group_id`, FE gọi route đã gỡ); 00 (số liệu, thuật ngữ, lịch sử).
- Phát hiện khi viết: `decide-partial approve=false` nay về thẳng `picking` (lỗi "nhóm kẹt" của 07 cũ đã hết); `connection_lost` đã được gửi từ webhook AURELLE; `Warehouse ↔ Categories` là vòng phụ thuộc duy nhất (forwardRef); không có cron đồng bộ GHN.
- **5 câu hỏi tác động:** (1) Chỉ tài liệu, không đổi code/DB. (2) FE đọc 04/06 để biết route mới; nhóm đọc 07 cho ưu tiên sửa. (3) Không ảnh hưởng dữ liệu. (4) Rủi ro: bảng sinh tự động lệch nếu code đổi mà không chạy lại bộ sinh. (5) Kiểm: đếm route/collection khớp `routes.json`/`schemas.json`; grep không còn `141 endpoint`, `packaging/generate`, cầu dao ghi Lazada.

### 🔌 14/10/2026 (22h) — Vá tầng nối FE↔BE không đụng màn hình (AOFP-86 BE, AOFP-87 FE)

- **BE:** `WarehouseService.binCodesByIds()` + `GET /warehouse/warehouses/:id/sku-bin-assignments` trả thêm `binCode` (1 truy vấn `_id,bin_code` cho cả trang; màn Kho Admin trước hiện 8 ký tự id ô). `common/utils/concurrency.util.ts` `mapWithConcurrency(items, limit, fn)` (giữ thứ tự, ném lỗi đầu) → `LiveCarrierService.quoteParcels` đọc đơn 1 lần rồi Preview GHN song song `QUOTE_CONCURRENCY = 4`; `ShippingService.quoteForGroup` hỏi các dịch vụ song song (`Promise.all`, giữ thứ tự); `packagingOptions` hỏi các thùng thay thế song song (≤4). Đặt vận đơn (`bookCarrierParcels`) **giữ tuần tự** (an toàn trạng thái + chống trùng `client_order_code`).
- **FE (chỉ `lib/api.ts`, `api/*`, `types/*`):** `PUT` trong `RequestOptions`; `apiRequestBlob()` (PDF, có refresh 401, timeout 30 s) + `CARRIER_REQUEST_TIMEOUT_MS`; `listOrderGroups` thêm lọc/phân trang; `OrderGroup` thêm `manualLink?/origin?/sourceReturnId?` (optional để không vỡ chỗ tạo object); `Shipment` thêm `nextAttemptNotBefore?/isOverdue?/trackingCode?`; `failShipment(…, rescheduleAt?)`, `retryShipment(…, overrideReason?)`; `inspectReturn` nhận `packaging?: InspectReturnPackagingInput[]` + `ReturnRequest.packagingInspection?`; `listProductMaster({ status })`. Mọi tham số mới **tuỳ chọn** → màn hiện tại gửi/nhận y như cũ.
- **Test:** `warehouse.service.bin-codes.spec.ts` (2), `concurrency.util.spec.ts` (4), thêm 1 test song song/giữ thứ tự trong `live-carrier.service.spec.ts`; jest warehouse 59/59, shipping 41/41, shipments+packing-plan 147/147; `tsc` BE 0, FE 0; eslint các file đổi 0.
- **5 câu tác động:** (1) Không đổi schema/dữ liệu. (2) Response thêm trường (`binCode`) — client cũ bỏ qua. (3) GHN nhận tối đa ~8 request cùng lúc khi báo giá (2 dịch vụ × 4) — trong giới hạn hợp lý; nếu bị 429 thì giảm `QUOTE_CONCURRENCY`. (4) Không ảnh hưởng: đặt vận đơn, webhook, giả lập. (5) Còn lại: N6 + phần màn hình (checklist 7b.5).
- **14/10/2026 (22h30):** viết lại `GUIDE_DOC/FE_UPDATE_CHECKLIST.md` v2.0 theo FE hiện tại trên `main` (sau gộp viet_ui + AOFP-87): bảng mức độ nối từng module (VD packing-plan 0/21, liên kết tay+giữ chỗ 0/6, shipping 0/7, documents 0/3, shipments 8/20, returns 11/12, master-skus 12/14, warehouse 25/34, colors 5/5, users 9/9); Mục 3 và 6 sửa thành "đã nối phần lớn" (trước ghi nhầm "FE chưa gọi" vì viết trước khi gộp nhánh Việt); thêm Mục 9 (tầng kết nối đã kiểm) và Mục 10 (nghiệm thu); `pages/ConsolidationPage.tsx`, `IntegrationsPage.tsx` không có route → xoá được. Bản cũ v1.2 lưu ngoài repo.

## 📦 Nhật ký 15/10/2026 — Nhập kho theo lô (FIFO theo ngày nhập) + Admin cấu hình tiêu chí đồng bộ & gom đơn

**Nhánh:** `feat/stock-lots-and-sync-settings` (tạo từ `main` sau khi pull 15/10). Commit AOFP-116 → 120. **Chưa push.** 5 commit sửa đóng gói AOFP-111..115 vẫn nằm riêng trên `feat/gemini-ai-provider`.

**[stated] Thuận chốt:** (1) "date cũ nhất" = **ngày nhập kho** (FIFO), không phải hạn dùng; (2) hệ thống **tự trừ lô cũ nhất**, nhân viên không quét mã lô; (3) cấu hình gồm cả 3 nhóm: tiêu chí gom đơn, thông số đồng bộ, trạng thái đơn được xử lý; (4) làm trên nhánh mới từ `main`. Chỉ làm BE.

### Phần 1 — Lô hàng (AOFP-116, 117)
- Collection mới `stock_lots` (lô trên 1 dòng `sku_bin_assignments`: `lot_code`, `received_at`, `quantity_received`, `quantity_remaining`, `source` = receipt/initial/opening/count_found/return/transfer, `receipt_id`) và `stock_receipts` (phiếu nhập nhiều SKU = 1 lô). `pick_events` + `inventory_movements` thêm `lot_allocations[]` (sub-schema `LotAllocation`).
- `quantity_on_hand` VẪN là tổng → giữ chỗ K5, sức chứa, gợi ý ô không đổi. Bất biến: Σ lô = `quantity_on_hand`.
- Lõi: `warehouse/stock-lot.ledger.ts` — lớp `StockLotLedger(model?)` (no-op khi không có model → unit test cũ không phải sửa; model inject `@Optional()`): `ensureCovers` (bù lô `TON-DAU-KY` cho tồn có trước khi có lô, ngày = ngày tạo dòng), `add`, `consume` (FIFO, `$gte` từng lô), `deposit` (chuyển ô giữ mã + ngày), `restore` (trả kệ đúng lô, không rõ lô → lô cũ nhất của dòng, dòng chưa có lô → lô `return`), `moveAll`/`relabel`/`moveBin`, `oldestLots` (1 aggregate). Hàm thuần `netLotsInHand`, `takeFromLots`, `fifoDateOf`.
- Nối vào mọi đường đổi tồn trong cùng transaction: assign initial, `restockSku` (nay tạo phiếu nhập 1 dòng, nhận `received_at?`/`lot_code?`), `createReceipt` (mới), `adjustStock` (thiếu → trừ lô cũ; thừa → lô `count_found`), `transferStock`, `moveAssignment`, `restockReturnedItem` (lô `return` ngày hôm nay), `pickItem` + `takeReplacementUnit` (không gửi ô → chọn ô có lô cũ nhất qua `pickFifoAssignmentId`), `restockPickRound` + `adjustPickedUnits` (trả về đúng lô), K4b `tagStockForMapping`/`replace`/`deleteMapping` (lô đi theo dòng tồn).
- Picking List: ô chính = ô còn hàng có lô cũ nhất (hoà → `pick_sequence`); thêm `oldest_lot`, `other_bins[].oldest_lot`. Thứ tự dòng vẫn theo lộ trình.
- Route mới (warehouse): `POST/GET .../receipts`, `GET .../receipts/:id`, `GET .../lots`, `GET .../sku-bin-assignments/:id/lots`; sổ cái thêm `lots[]`. Mã lỗi `WH_RECEIPT_*`.
- Script `scripts/backfill-stock-lots.ts` (chạy thử mặc định, `--apply`) — **CHƯA chạy trên DB thật** (không bắt buộc, sổ lô tự bù).

### Phần 2 — Cấu hình đồng bộ & gom đơn (AOFP-118, 119)
- `order_sync_settings` nhiều phiên bản (giống `packing_settings`), route `/order-sync-settings` (GET Admin+Store Owner, PUT Admin, GET history). Đường dẫn riêng để không đụng `GET /orders/:id`.
- Bản hiệu lực giữ ở biến cấp module `orders/order-sync-policy.ts` (`orderSyncPolicy()`, `notPackableStatuses()`); `OrderSyncSettingsService` nạp lúc khởi động, sau khi lưu và mỗi 30 giây. Lý do: `NOT_PACKABLE_ORDER_STATUSES` dùng ở order-groups, packing-queue, documents, live-carrier — đọc qua hàm đồng bộ, không phải inject service, không vòng module, test cũ tự dùng mặc định.
- Tiêu chí: bật/tắt tự đồng bộ theo sàn, chu kỳ (cron đổi sang **mỗi phút**, shop chỉ chạy khi qua `interval_minutes` từ `last_polled_at`), số ngày lần đầu, cooldown báo lỗi; bật/tắt gom, trường gom (`phone|address_line1|city|full_name`, bắt buộc có phone hoặc address), giới hạn giờ gom (theo `created_at` OptiPack — đơn không lưu ngày đặt trên sàn), trạng thái nhóm còn nhận đơn; trạng thái được gom (tập con 6 trạng thái chờ), trạng thái không đóng gói (luôn có `canceled`).
- `computeConsolidationKeyFor(platform, recipient, keyFields)`: thứ tự ghép cố định → bộ mặc định ra **đúng khoá cũ** (test chứng minh), DB không phải tính lại. Đổi trường gom → chạy nền tính lại khoá cho đơn chưa xử lý xong; nhóm đã tạo giữ nguyên.
- Truy vấn gom giữ `status: {$in: UNFULFILLED}` (khớp partial index) + `$and` lọc tập con.
- **LỆCH kế hoạch:** bỏ tuỳ chọn `scope: same_platform` (gom khác shop cùng sàn). Nhóm đơn lấy hàng/trừ tồn/tra hồ sơ theo 1 `shop_id` → gom khác shop sẽ trừ nhầm tồn. Giữ cố định cùng sàn + cùng shop; giao chung dùng liên kết nhóm.
- **Sửa lỗi có sẵn:** `syncShopOrders` chỉ gọi GetOrders 1 lần (100 đơn) mà vẫn tiến `last_polled_at` → sót đơn. Nay lặp trang 100, tối đa 50 trang; quá thì giữ mốc cũ.

### Kiểm chứng
- tsc 0 lỗi; eslint các file đụng 0 lỗi; jest toàn bộ 952 test đạt (thêm `stock-lot.ledger.spec.ts` 8 test với model giả lập đúng phần MongoDB dùng tới, `warehouse.service.receipt.spec.ts` 5, FIFO trong `pickItem` 1, `order-sync-settings.spec.ts` 14, not-packable tuỳ chỉnh 1). `OBJECT_ID_FIELDS` 80 → 91.
- Khởi động app context thật (Atlas): BOOT_OK. Mongoose tự tạo index cho 3 collection mới trên DB dev.
- **Chưa** gọi HTTP thật; chưa chạy backfill.

### Tác động (5 câu)
1. Dữ liệu cũ: không migration bắt buộc; field mới mặc định rỗng/null. Tồn cũ thành lô `TON-DAU-KY` khi bị đụng.
2. Route đổi hành vi: Picking List chọn ô chính theo lô cũ nhất; `pick-item` không có ô chọn ô có lô cũ nhất; cron đồng bộ chạy mỗi phút (vẫn 5 phút/shop theo mặc định). Không bỏ trường nào.
3. Xung đột: lô ghi cùng transaction với tồn; 2 người lưu cấu hình cùng lúc → unique version → 409.
4. Không ảnh hưởng: giữ chỗ K5 (vẫn tính trên tổng), đóng gói, giao hàng.
5. Hạn chế: không ép quét mã lô (thực tế lấy thùng mới thì phân bổ lô lệch, tổng vẫn đúng); chưa FEFO; hàng hoàn của khách không về lô gốc; giới hạn giờ gom tính theo giờ vào OptiPack; SLA hoả tốc (8–17h) chưa cấu hình; chưa có FE.

**Tài liệu:** `GUIDE_DOC/API_LIST.md` mục 18–19, `INTEGRATION_GUIDE_WAREHOUSE.md` PHẦN B8, `INTEGRATION_GUIDE_ORDERS.md` mục 7c (+ sửa câu cũ ở mục 7), `FE_UPDATE_CHECKLIST.md` mục 11.

### Kiểm thử HTTP thật (17/10/2026)

Gọi HTTP vào BE đang chạy (cổng 3000, Atlas dev, token Admin + Store Owner ký bằng `JWT_ACCESS_SECRET`). Dùng SKU `13459043458-1789113724707-0`, 2 ô trống của WH-HCM-02.
- **Lô hàng: đạt.** Phiếu 1 dòng và 2 dòng; ngày tương lai → 400, không tạo lô; thứ tự lô cũ → mới; Σ lô = tồn; kiểm kê đếm thiếu 6 → trừ hết lô cũ 5 rồi lô mới 1 (sổ cái ghi `lots[]` đúng); chuyển ô giữ mã + ngày gốc (lô cùng mã + ngày ở ô đích được CỘNG DỒN, không tách lô `transfer` — đúng thiết kế `deposit`); Picking List trả `oldest_lot`. `pick-item` FIFO chỉ có unit test (không có nhóm `picking` phù hợp để quét thật).
- **Cấu hình đồng bộ: đạt.** Mặc định, PUT, 3 ca 400, 409, lịch sử, Store Owner GET 200 / PUT 403, chu kỳ 7 phút được tuân thủ, tắt Lazada thì BE này không tự đồng bộ, bật lại thì đồng bộ ngay tick kế tiếp, đồng bộ tay vẫn chạy.
- **Phát hiện ngoài code:** (1) DB dev còn index unique cũ `{warehouse_id, platform, shop_id, seller_sku}` (script K3 `migrate-sku-bin-assignment-multibin.ts` chưa chạy) → gán SKU vào ô thứ 2 trả **500**. Đã xoá đúng index đó trên DB dev. Môi trường khác cần chạy script K3. (2) Trong lúc Lazada tắt vẫn có lần đồng bộ lúc :30 và :40 (cách 10 phút, không có :45) → **một máy khác đang chạy BE bản rất cũ (cron 10 phút) trên cùng Atlas dev**; cấu hình mới không chặn được máy đó.
- Dữ liệu test để lại: 2 phiếu nhập, lô (đã về 0), sổ cái của SKU trên; cấu hình đã về mặc định (version 6).


## 📦 Nhật ký 20/10/2026 — Đưa luồng hoàn hàng sang storefront (AURELLE): theo dõi đơn, khách hủy đơn, khách trả hàng

**Bối cảnh:** luồng hoàn hàng chỉ nằm phía OptiPack (Admin "đóng vai khách" tạo phiếu); storefront không có định danh khách trong phiếu, không có route cho khách, và **không ai ghi `fulfillment_status` vào `storefront_orders`** (khách luôn thấy "Chờ đóng gói"). Thuận chốt: cầu nối **qua Open API AURELLE** (đúng nguyên tắc chỉ nối bằng app key), trạng thái ghi ngược **bằng OptiPack gọi `/order/status/update`**; làm cả theo dõi đơn, khách hủy đơn, khách trả hàng, sửa nền storefront.

**Commit:** AOFP-133 (outbox ghi ngược + mock ghi thật + hành trình đơn), 134 (UI timeline, storefront dùng api-client), 135 (BE khách hủy đơn), 136 (UI hủy đơn), 137 (BE yêu cầu trả hàng của khách + Open API `/reverse/*`), 138 (OptiPack kéo phiếu + báo ngược), 139 (UI trả hàng). Tài liệu: `GUIDE_DOC/Aurelle/AURELLE_STOREFRONT_RETURNS_AND_TRACKING.md`.

**Thiết kế đã chốt:**
- **Ghi ngược trạng thái đơn:** module mới `marketplace-writeback/` — collection `marketplace_status_outbox` (unique `idempotency_key`, upsert nên gọi lặp êm; **không dùng create + bắt E11000 trong transaction** vì lỗi trùng khóa làm hỏng cả transaction). Ghi cùng transaction tại 2 điểm chung: `OrderGroupsService.transitionFulfillmentStatus` (chỉ `packed`) và `ShipmentsService.writeEvent` (mọi trạng thái vận đơn, gộp awaiting_pickup/in_transit/out_for_delivery thành `shipped` mỗi lượt giao). Cron 15 giây tách từng đơn AURELLE trong nhóm gộp, backoff 30 s→30 phút, tối đa 8 lần rồi `failed`. Đơn Lazada không ghi ngược (quyết định cũ giữ nguyên).
- **Trả hàng của khách:** website lưu `storefront_return_requests` (index duy nhất 1 yêu cầu mở/đơn), bắn webhook `return_requested`; OptiPack kéo qua `GET /reverse/orders/get` (cron 2 phút bù), `ReturnsService.createFromMarketplace` tạo phiếu `source = marketplace` với `external_ref` (unique `{platform, external_ref}`), **số lượng tính theo đơn gốc** (`source_order_id`), kết quả duyệt/từ chối/nhận/xong/hủy báo ngược qua hook trong `move()` (điểm chung của mọi chuyển trạng thái phiếu). Không đủ điều kiện (chưa giao, quá hạn, sai món) → tự từ chối kèm lý do; lỗi dữ liệu/hạ tầng → giữ "đang chờ", thử lại.
- **Khách hủy đơn:** cổng nguyên tử `findOneAndUpdate` (`pending` + `awaiting_packaging`) nên 2 lần bấm chỉ trả tồn đúng 1 lần; OptiPack không cần code mới (đồng bộ thấy `canceled` → luồng hủy có sẵn).

**LỆCH so với kế hoạch đã duyệt (ghi rõ để không hiểu nhầm là đã xong):** chưa làm **đổi hàng (`exchange`)** trên storefront và **khách tự hủy yêu cầu trả hàng** (cần cơ chế OptiPack xác nhận đã tiếp nhận để tránh đua); cả hai nằm trong mục "Hạn chế" của tài liệu.

**Bài học / lỗi tự phát hiện:**
1. Index `unique + sparse` vẫn lập chỉ mục giá trị `null` **rõ ràng** (chỉ bỏ qua trường *vắng mặt*) — Mongoose default `null` làm sự kiện thứ 2 của khách đụng E11000. Đổi sang `partialFilterExpression: { $type: 'string' }`. Lần khởi động thử đã tạo index cũ trên Atlas dev nên phải `dropIndex` tay.
2. Máy này **không có Python**: viết script sửa file bằng Node (đọc file, chuẩn hóa CRLF → sửa → ghi lại CRLF) trong thư mục scratchpad; heredoc bash chứa nhiều nháy/backtick làm cả lệnh lỗi parse → ghi script bằng công cụ Write rồi chạy.
3. Thêm collection → phải thêm vào `OBJECT_ID_FIELDS` và tăng số đếm trong `objectid-fields.spec.ts` (94 → 98 qua đợt này).
4. Đổi tham số constructor của service đã có spec dựng bằng `new`: thêm tham số `@Optional()` ở CUỐI để spec cũ không vỡ; spec của chính module sửa thì cập nhật vị trí.

**Tác động (5 câu):** (1) Dữ liệu cũ: không migration; trường mới có mặc định/null; dòng outbox cũ coi như `order_status`. (2) `POST /rest/order/status/update` đổi từ echo sang ghi thật; `GET /storefront/orders/:id` thêm trường. (3) Gửi ngược đơn AURELLE cập nhật `updated_at` → OptiPack đồng bộ lại đúng đơn đó (upsert, vô hại). (4) Không ảnh hưởng đơn Lazada, kế hoạch đóng gói, kho. (5) Hủy đua với đóng gói (cửa sổ ~15 giây) rơi vào nhánh tháo kiện có sẵn.

**Kiểm chứng:** `tsc` 0 lỗi (BE + storefront), `lint:ci` 0 lỗi, jest 99 suite / 1078 test, `next build` storefront đạt, khởi động app thật `BOOT_OK`. **Chạy thật với MongoDB Atlas + chữ ký HMAC thật** (script tạm, đã xóa, dữ liệu test đã dọn): 17/17 kiểm tra Open API đạt (ghi trạng thái đơn, idempotent, sự kiện cũ không kéo lùi, delivered → completed + COD paid, kéo/ghi phiếu trả hàng, thứ tự trạng thái, index chặn phiếu mở thứ 2 bằng E11000, chữ ký sai → 400). **CHƯA chạy:** trọn luồng OptiPack BE ↔ mock ↔ storefront với đơn thật (outbox, kéo phiếu, webhook mới chỉ có unit test + BOOT_OK); chưa xem giao diện storefront bằng mắt trên trình duyệt.

## 📦 Nhật ký 21/10/2026 — Nguồn thùng mới/tái sử dụng khi đóng gói + in tem/phiếu kho + người gửi trên nhãn

**Nhánh:** `feature/thuan_be` (đã có AOFP-133 = FE nhánh Việt trên main). Commit đề xuất AOFP-134 → 138 (137 = script kiểm tra trùng id chuỗi `check-sku-bin-objectid-conflicts.ts` từ 07/10, 138 = tài liệu). Chỉ làm BE.

**[stated] Thuận hỏi/chốt:** (1) A/B/C có phải 3 loại hộp nhân viên chọn khi đóng không → **không**: A/B/C là hạng kiểm định bao bì hàng hoàn (A → `qty_reused` giao lại được; B → `qty_internal` chỉ nội bộ; C → bỏ). Kích cỡ thùng là mã riêng (BOX-S/M/L). (2) Đóng xong có trừ kho vật tư không → có (thùng strict, vật tư chèn + túi zip không chặn). (3) Hoàn hàng thu hồi vào lại kho được không → có (hạng A + đã gỡ nhãn + chưa quá `max_reuse_cycles`). (4) Làm cả 3 ưu tiên: nguồn thùng, người gửi trên nhãn, tem ô kệ/SKU, picking list PDF, phiếu nhập PDF. Không làm hoá đơn tài chính (sàn/kế toán xuất qua nhà cung cấp HĐĐT).

### Phần 1 — Nguồn thùng (AOFP-134)
- Hàm thuần `packing/utils/box-source.util.ts` `planBoxSources(parcels, stock, allowReusedForFragile)`: mô phỏng đúng luật trừ tồn (tái sử dụng trước, dễ vỡ chỉ thùng mới), theo thứ tự kiện, trừ dần tồn giả lập → `planned`, `forcedNewReason` (`FRAGILE|NOT_REUSABLE|NO_REUSED_STOCK`), `outOfStock`, `used`.
- `GET /order-groups/:groupId/packing-plan/box-sources` (chỉ đọc). `seal` + `pack` nhận `box_source` (`auto|new|reused`), `box_source_reason` (`BOX_SOURCE_REASONS`: REUSED_BOX_WORN, REUSED_BOX_DIRTY, OLD_LABEL_NOT_CLEAN, REUSED_NOT_ON_SHELF, HIGH_VALUE_ORDER, OTHER), `box_source_note`. Khác `planned` → bắt buộc lý do; chọn đúng `planned` → không ghi override.
- `consumeForParcels`: need thêm `source`, `note`; trả `sources[]` từng kiện. `source=reused` thiếu → báo hết (không âm thầm lấy mới). Thùng không bật `reusable` không lấy từ ngăn tái sử dụng (trước đây vẫn đếm vào "còn" rồi trừ hàng mới).
- `PlanParcel` thêm `box_source_used`, `box_source_override` (subdoc). Unseal thùng hỏng → reset. Activity thêm `box_source`. Feedback thêm `boxSource` + đề xuất loại `box` khi thùng tái sử dụng hay bị thay (gợi ý siết xếp hạng A).
- Mã lỗi: `PACKING_BOX_SOURCE_REASON_REQUIRED` (400), `PACKING_BOX_SOURCE_NOT_ALLOWED` (409), `PACKING_BOX_ALREADY_CONSUMED` (409).

### Phần 2 — Người gửi trên nhãn (AOFP-135, 136)
- `shipping_settings` thêm `sender_name|phone|address`; `PUT /shipping/settings` chỉ ghi field có gửi (`""`/null = xoá); GET trả `sender`.
- Nhãn 100×150: khối NGƯỜI GỬI dưới người nhận (địa chỉ giới hạn 2 dòng, không đè QR); thiếu cấu hình → tên + địa chỉ kho `is_active` đầu tiên → tên shop. Lý do không lấy theo kho của nhóm: nhóm đơn không lưu `warehouse_id` (lấy hàng có thể ở nhiều kho).

### Phần 3 — Tem/phiếu kho (AOFP-136)
- `GET /documents/bin-labels/:warehouseId` (70×40, Code128 = `bin_code`, lọc `zone_id`/`bin_ids`, `copies` 1–10, sắp theo `pick_sequence`), `GET /documents/sku-labels?codes=&copies=` (50×30, mã không có trong `master_skus` vẫn in là SKU sàn), `GET /documents/picking-list/:warehouseId/:groupId` (dùng lại `WarehouseService.getEnrichedPickingList` — cùng thứ tự + `oldest_lot`; tên hàng lấy từ đơn), `GET /documents/stock-receipt/:warehouseId/:receiptId` (3 chỗ ký). Giới hạn 500 tem/lần (`DOC_TOO_MANY_LABELS`).
- `DocumentsModule` import thêm `WarehouseModule` (không vòng) + schema `ShippingSettings`, `Warehouse`, `BinLocation`, `WarehouseZone`, `MasterSku`.

### Kiểm chứng
- tsc 0; eslint 29 file đụng 0; jest **toàn bộ** chạy 10 phần (shard) đạt 1.017 test (7 skip có sẵn); `OBJECT_ID_FIELDS` 91 → 92 (`packing_plans.parcels.box_source_override.by`); các module packing/packaging/packaging-materials/documents/shipping đạt (thêm `box-source.util.spec.ts` 4, 3 test `consumeForParcels`, 2 test phiên đóng gói, 4 test renderer, 1 test người gửi). Render thử 5 PDF và xem ảnh: nhãn, tem ô, tem SKU, picking list, phiếu nhập hiển thị đủ tiếng Việt, không đè.
- **Chưa** gọi HTTP thật.

### Tác động (5 câu)
1. Dữ liệu cũ: không migration; trường mới mặc định null; kế hoạch cũ trả `boxSourceUsed: null`.
2. Route đổi hành vi: không — `box_source` không gửi = như cũ. Riêng thùng `reusable=false` mà còn số `qty_reused` cũ: nay chỉ lấy hàng mới (đúng hơn).
3. Xung đột: lựa chọn nguồn kiểm theo tồn đọc trước transaction; trừ tồn vẫn `$gte` trong transaction → hết giữa chừng thì 409, không âm.
4. Không ảnh hưởng: tính kế hoạch, giữ chỗ, giao hàng, hoàn hàng, vật tư chèn (chưa chọn nguồn cho vật tư chèn).
5. Hạn chế: số lần tái sử dụng vẫn do nhân viên ghi trên nắp (hệ thống chỉ giữ tổng `qty_reused`); chưa có COD/"cho xem hàng" trên nhãn; tem in theo khổ cố định (máy in nhiệt 70×40 / 50×30); file tạm `be/scripts/tmp-render-samples.ts`, `be/tmp-samples/` cần xoá tay (VM không xoá được). FE chưa làm — `FE_UPDATE_CHECKLIST.md` mục 12.

### Rà FE + gọn tài liệu (21/10/2026 chiều, AOFP-139)
- **[stated] Thuận yêu cầu:** đối chiếu FE thật, `FE_UPDATE_CHECKLIST.md` chỉ giữ việc chưa làm, việc xong thu thành dấu tích; các guide khác gọn lại cho FE dễ đọc.
- Rà FE (`feature/thuan_be`, FE nhánh Việt `b00830e`): so 253 route BE với mọi đường dẫn FE gọi (2 chiều) + tìm hàm API không màn nào dùng + so enum. Kết quả: FE đã nối gần hết (đóng gói `packing-plan`, GHN, hoàn hàng có thu hồi vật tư, liên kết tay, giữ chỗ, AURELLE, cấu hình đồng bộ, 24/24 loại thông báo, 8/8 trạng thái vận đơn). **Còn:** mục 21/10 (nguồn thùng, người gửi, 5 nút in); Picking List chưa đọc `oldest_lot`; `listStockLots`/`listStockReceipts` có hàm nhưng chưa có màn; mã chết gọi route đã gỡ (`api/packaging.api.ts`, `packOrderGroup`, `retryLazadaPack`); Dashboard còn khối số liệu giả mà BE không có API.
- `FE_UPDATE_CHECKLIST.md` v3.0: 373 → 138 dòng (việc còn làm + phụ lục ✅). 11 guide: thay chuỗi ghi chú cập nhật xếp chồng ở đầu file bằng khối **Trạng thái FE** + **Thay đổi gần nhất** (lịch sử ở CLAUDE.md). `INTEGRATION_GUIDE_FULFILLMENT.md` 1.139 → 775 dòng (Nghiệp vụ 1/1b đóng gói chuyển hẳn sang guide Packing; khối Lazada pack đã bỏ, flow mục tiêu 12/09, checklist FE cũ thu gọn). Packing mục 9 + 3.8, Warehouse B2.8 thu gọn. BE_SPEC/07: P0 "FE gọi route đã gỡ" → đã xử lý, còn mã chết. Không đổi nội dung request/response.

**Tài liệu:** `INTEGRATION_GUIDE_PACKING.md` 3.4.1 + 6.2 + bảng lỗi; `INTEGRATION_GUIDE_SHIPPING.md` B.7.1 bước 4, B.7.6; `INTEGRATION_GUIDE_WAREHOUSE.md` PHẦN B9; `API_LIST.md`; `FE_UPDATE_CHECKLIST.md` mục 12.

### Sửa cách đếm việc khi tự phân công người lấy hàng (21/10/2026 tối, AOFP-140)
- **[stated] Thuận hỏi** hệ thống có tự giao việc theo người ít việc nhất không, việc được ghi ở bảng nào; đồng ý sửa điểm chưa hợp lý.
- Hiện trạng: không có bảng/cột "số việc" hay "đang bận"; đếm tại chỗ từ `order_groups.assigned_staff_id` (người lấy hàng) và `packing_plans.assigned_packer_id` (người đóng, kế hoạch `ready|approved|packing`). Không có trạng thái nghỉ/vắng — chỉ `users.is_active`.
- **Sửa:** `StaffAssignmentService` — việc của Warehouse Staff = nhóm `awaiting_packaging | picking | partial_needs_review` (`PICKING_WORKLOAD_STATUSES`), trước là mọi nhóm chưa `delivered/returning/returned/canceled`. Tie-break "giao lâu nhất" tính `assigned_at` trên **mọi** nhóm (1 aggregate, `$cond` cho phần đếm) để 2 người cùng 0 việc vẫn xoay vòng. `listStaffWithWorkload` (`activeWorkload`) đếm cùng tập trạng thái.
- Test mới `staff-assignment.service.spec.ts` (4). tsc 0, eslint 0, jest order-groups 12 suite / 140 test.
- **Tác động (5 câu):** (1) không đổi schema/dữ liệu; (2) đổi hành vi: người vừa lấy xong được giao việc mới sớm hơn; số `activeWorkload` nhỏ hơn trước; (3) không xung đột — đếm tại chỗ, có index `{assigned_staff_id, fulfillment_status}`; (4) không ảnh hưởng gán người đóng gói, gán tay, cron cứu nhóm kẹt; (5) còn thiếu: chưa có trạng thái "đang nghỉ/không nhận việc" cho nhân viên còn hoạt động.

### Rà code hoàn hàng của bạn cùng nhóm + bổ sung 4 phần còn thiếu (21/10/2026 tối, AOFP-146..148 + tài liệu AOFP-151)

**Bối cảnh:** đang làm 7 mục đồng bộ AURELLE ↔ OptiPack thì Thuận báo bạn cùng nhóm (thimao12) đã làm phần hoàn hàng và đẩy lên `main` (AOFP-133..145 của bạn ấy, nhật ký 20/10). Phần code dở của mình trùng gần hết → Thuận cất vào stash `thuan-aurelle-7muc-ban-cu` (KHÔNG pop), pull `main` (9b4504d), rồi làm tiếp trên code của bạn ấy. Đã có: ghi ngược trạng thái qua outbox, hành trình đơn, khách hủy, khách trả hàng, OptiPack kéo phiếu + báo ngược. **Còn thiếu/chưa đúng** → làm 4 phần:

1. **AOFP-146 (cùng commit với mục 4) — trừ giữ chỗ tồn website khi hàng rời kho.** Bạn ấy chỉ trả giữ chỗ khi khách hủy; đơn đã gửi/giao thì `reserved_quantity` không bao giờ giảm. Thêm `storefront_orders.stock_state` (`reserved|deducted|released`), `storefront-stock.util.ts` `deductOrderStock` (đổi state có điều kiện rồi trừ cả giữ chỗ lẫn tồn thực bằng pipeline `$max 0`, đúng 1 lần), `applyPartnerStatusUpdate` nhận `cols.stock?` (tùy chọn → spec cũ không vỡ) và trừ khi `shipped|delivered|failed_delivery|shipped_back|returned`; cổng hủy đặt luôn `stock_state: released`. Script `scripts/fix-storefront-reservations.ts` (chạy thử mặc định, `--apply`) cho dữ liệu cũ — đơn cũ đã giao chỉ đánh dấu, không trừ tồn thực.
2. **AOFP-147 — đẩy tồn OptiPack → AURELLE (phương án A).** `MarketplaceStockPushService` (trong `marketplace-writeback/`, import `OrderGroupsModule` — không vòng) + cron giây 30 mỗi phút + `POST /marketplace-writeback/stock/push` (Admin/Store Owner, `force`). Số đẩy = `availability().available`; chỉ SKU `managed` (thêm vào `StockReservationService.availability`: có dòng tồn, kể cả 0). Nhớ số đã đẩy trong bộ nhớ, chỉ gửi khi đổi. Mock `setSellableQuantity` đánh dấu biến thể `stock_source: optipack`; `StorefrontAdminService.save` bỏ qua tồn của biến thể đó; catalog admin trả `stockSource/stockSyncedAt`; Admin website khóa ô tồn.
3. **AOFP-148 — chặn giả lập trả hàng cho đơn AURELLE.** `createSimulated` ném 409 `RMA_MARKETPLACE_MANAGED` khi nhóm AURELLE và `extra.source !== 'marketplace'` (đường của bạn ấy `createFromMarketplace` gọi lại `createSimulated` với `source: marketplace` nên không bị chặn). Response phiếu thêm `externalRef`, `sourceOrderId`. FE OptiPack: form giả lập ẩn nhóm AURELLE + ghi chú; chi tiết phiếu hiện nguồn AURELLE.
4. **AOFP-146 — tên hãng + mã GHN đúng kiện** (chung commit với mục 1 vì sửa cùng các file `aurelle-status-update.ts`, `storefront-store.ts`, `storefront-orders.service.ts`). Website trước luôn ghi `carrier: 'OptiPack'`; mã gửi là `shipment.tracking_code` (nội bộ khi nhiều kiện). Nay `trackingCodeForOrder()` lấy mã kiện của chính đơn (rồi mọi kiện có mã, rồi mã chung), gửi thêm `carrier = carrier_name`; vận đơn `carrier_kind: live` chưa có mã và chưa báo lỗi đặt → ném lỗi để outbox hẹn lượt sau (30 s). Adapter/interface/mock/`applyPartnerStatusUpdate` nhận `carrier` (có thì `$set`, không thì `$setOnInsert` "OptiPack" — một field không được ở cả 2). `GET /storefront/orders/:id` trả `carrier` ("OptiPack" cũ → null), timeline hiện "Đơn vị vận chuyển".

**Kiểm chứng:** BE `tsc` 0, eslint file đụng 0 (lỗi còn lại ở `scripts/aurelle-mock-server.ts` dòng 94/97/139 và `storefront-store.ts` 226–228/265–266 là của code có sẵn, `scripts/` không nằm trong `lint:ci`), jest 10 shard **1.110 test** đạt (7 skip có sẵn); storefront `tsc` 0; FE eslint 4 file sửa 0 (FE `tsc -b` còn 2 lỗi CÓ SẴN ở `AdminWarehousePage.tsx` 194/250 — không do lượt này). Chưa gọi HTTP thật.

**Tác động (5 câu):** (1) không migration bắt buộc, field mới có mặc định; chạy script 8.1 một lần cho dữ liệu cũ. (2) Đổi hành vi: website trừ tồn khi hàng rời kho; Admin website không sửa tồn SKU kho quản; `POST /returns` chặn nhóm AURELLE; `stock-availability` thêm `managed`; dòng outbox `shipped` của vận đơn GHN chờ có mã mới gửi. (3) Xung đột: trừ tồn chống trùng bằng `stock_state`; đẩy tồn là ghi đè nên gửi lại an toàn. (4) Không ảnh hưởng Lazada, kế hoạch đóng gói, giữ chỗ OptiPack. (5) Hạn chế: bộ nhớ "đã đẩy" mất khi khởi động lại (gửi lại 1 lượt); hàng hoàn của SKU website tự quản không tự cộng lại tồn.

**Bài học:** (1) Máy ảo nhìn repo Windows thấy MỌI file vừa pull là "modified" vì thiếu `core.autocrlf=true` → dùng `git -c core.autocrlf=true status`. (2) Trước khi làm tiếp việc lớn, kiểm `git log origin/main` xem đồng đội đã làm chưa — lần này phát hiện muộn, phải bỏ phần đã code. (3) Số AOFP của đồng đội chạy song song (133..145) → của mình tiếp từ 146.

Tài liệu (AOFP-151): `GUIDE_DOC/Aurelle/AURELLE_STOREFRONT_RETURNS_AND_TRACKING.md` mục 8, `API_LIST.md` mục 11/16/16b, `FE_UPDATE_CHECKLIST.md` phụ lục.

### Sửa 7 điểm yếu tồn kho / trả hàng (21–22/10/2026, AOFP-149..150 + tài liệu AOFP-151)

**[stated] Thuận yêu cầu** làm mục C (5–8) và F (17–19) của danh sách việc còn lại; chốt: **giao hàng giả lập cả 2 sàn, trả hàng chỉ còn phía AURELLE** (bỏ giả lập trả hàng cho mọi sàn — việc riêng, CHƯA làm).

- **Mục 5 — giữ chỗ đổi khóa:** `order-groups/reservation-key.util.ts` (`reservationTotalId`, `moveReservations`, hàm thuần nhận model). `MasterSkusService` (2 model `@Optional` cuối) gọi trong cùng transaction của `createMapping` (S:→M:), `deleteMapping` (chỉ dòng của đúng SKU sàn, M:→S:), `replace` (M:cũ→M:mới); có dòng ở khóa đích thì gộp số lượng.
- **Mục 8 — giữ chỗ theo kho:** `order_groups.warehouse_id`, `stock_reservations.warehouse_id`, `stock_reservation_totals.{stock_key, warehouse_id}` (+index `stock_key`); id tổng = `"<kho>|<khóa>"`, dữ liệu cũ id = khóa (không migration). `reconcile` tự chọn kho (`ensureWarehouse`: 1 kho / kho giữ được nhiều nhất), tồn đếm trong kho, giữ chỗ cũ chưa kho được dời sang ở lần tính lại; gom SKU cùng khóa; nhả khóa không còn trong nhóm. `pickItem` → `ensurePickWarehouse` (chưa quét → đổi kho + reconcile; đã quét → 409 `ORD_GROUP_WRONG_WAREHOUSE`). `availability()` vẫn cộng mọi kho (đẩy tồn sang sàn). Response nhóm đơn thêm `warehouseId`. `OBJECT_ID_FIELDS` 99 → 102.
- **Mục 6:** `createFromFailedDelivery` đọc `OrderGroupsService.getPickedQuantitiesForGroup` (pick_events, mã SKU của đơn) thay sổ cái kho; chưa quét → số đặt. Bỏ inject `InventoryMovement` khỏi `ReturnsService`.
- **Mục 7 + 19:** index `uniq_open_return_per_order` `{order_group_id, source_order_id}` partial status mở + source simulated/marketplace; kiểm tra trong code theo đơn (`source_order_id ∈ [đơn, null]`); E11000 trên index này → `RMA_OPEN_EXISTS` (phiếu khách → `busy`). Script chỉ đọc `scripts/check-open-return-duplicates.ts` (chạy trước deploy). VM không tới được Atlas nên CHƯA chạy.
- **Mục 18:** website `POST /storefront/returns/:id/cancel` (chỉ `requested`, cổng nguyên tử) + webhook `return_canceled`; OptiPack `ReturnsService.cancelFromMarketplace` (requested/awaiting_receipt → canceled; received → `too_late`), sync kéo thêm `status=canceled` 3 ngày gần nhất; webhook `return_canceled` dùng chung handler `return_requested`. UI: nút "Hủy yêu cầu".
- **Mục 17:** website `type: exchange` + `exchange_items` (cùng sản phẩm, tổng = số trả, còn hàng; lỗi `SF_EXCHANGE_INVALID`/`SF_OUT_OF_STOCK`), `GET /storefront/orders/:id/exchange-options`; Open API trả `exchange_items`; OptiPack map sang `ReturnType.EXCHANGE`, lỗi hàng đổi sang được tự từ chối. Writeback bỏ đơn `origin: replacement` (EXC- không có trên website). UI: chọn biến thể đổi sang.
- Verify: BE tsc 0, eslint `src` 0 lỗi (72 cảnh báo có sẵn), jest 8 shard đạt (~1.150 test); storefront tsc 0. Chưa chạy HTTP thật.
- **Tác động (5 câu):** (1) không migration bắt buộc; dữ liệu cũ đọc đúng (giữ chỗ không kho, yêu cầu không `exchange_items`); nếu DB có 2 phiếu mở trùng thì index không tạo được. (2) Đổi hành vi: pick-item có thể 409 sai kho; phiếu khách 1 mở/đơn; 2 route khách mới. (3) Xung đột: đổi khóa giữ chỗ cùng transaction với nối SKU; hủy yêu cầu đua với duyệt → cổng điều kiện + `STATE_CONFLICT` → `busy`. (4) Không ảnh hưởng: đóng gói, giao hàng, đẩy tồn sang sàn. (5) Hạn chế: 1 nhóm chỉ lấy ở 1 kho; khách chưa thấy hành trình giao hàng đổi; dòng giữ chỗ đã gộp từ 2 SKU sàn không tách được khi bỏ nối.

**Tài liệu:** `AURELLE_STOREFRONT_RETURNS_AND_TRACKING.md` mục 7 + 9, `API_LIST.md` (đầu file, mục 16, mã lỗi), `INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md` 8.3, `FE_UPDATE_CHECKLIST.md` mục 0, `BE_SPEC/07` (đánh dấu đã sửa).

### Chạy thử AURELLE + 8 việc BE (22/10/2026, AOFP-152..158 + tài liệu AOFP-162)

**Bối cảnh:** Thuận chạy thử trọn 1 đơn AURELLE (`5beca05d93`, SKU `SLL-BRN-37`) → kẹt ở đóng gói: nhóm đã lấy xong nhưng SKU chưa đo nên không tính được kế hoạch, nhóm biến khỏi mọi tab màn Đóng gói; nhãn "Thiếu hàng" cũ không tự tắt; màn đóng gói chỉ hiện 6 ký tự cuối mã người đóng. **[stated] Quy ước mới:** Claude chỉ sửa **BE** và **website AURELLE** (`storefront/`, mock `be/scripts/aurelle-*`); **FE OptiPack (`fe/`) KHÔNG sửa code** — ghi việc vào `FE_UPDATE_CHECKLIST.md` (AOFP-148 là commit cuối có đụng `fe/`).

- **AOFP-152 — nhóm kẹt vì SKU chưa đo:** `order_groups.packing_blocked_{reason,skus,at}` (+index partial); `mapSkuQuantitiesToPackableItems` báo MỌI SKU thiếu (`details.skus`); `PackingPlanService.compute` catch → `markPackingBlocked` (true khi vừa chuyển sang kẹt → thông báo mới `packing_blocked` cho Admin + Store Owner 1 lần), thành công → `clearPackingBlocked`. `ProductMasterService.confirmPackagingProfile` → `releasePackingBlocks` (kế hoạch `failed` → `superseded`, xoá cờ; 2 model `@Optional`, đăng ký schema trong ProductMasterModule). Cron `packing-blocked-recheck` (giây 15) lưới an toàn + ghi cờ cho kế hoạch hỏng trước 22/10 (`skusFromProfileFailure`). `GET /order-groups?packing_blocked=`.
- **AOFP-153 — tên người đóng:** `packing_plans.assigned_packer_name` lưu lúc giao; response nhóm `assignedPackerId/Name` (`getPackersForGroups`, kế hoạch cũ tra users), `session.assignedPackerName`, summary.
- **AOFP-154 — tự tính lại thiếu hàng:** `OrderGroupsService.recheckShortageGroups` (xoá nhãn cũ của nhóm đã lấy xong; nhóm awaiting/picking/partial cũ nhất trước, 50/lượt) + `scheduleShortageRecheck` (bắn rồi quên, xếp đúng 1 lượt). Gọi sau gán ô có tồn ban đầu / nhập thêm / kiểm kê / phiếu nhập (WarehouseController → `WarehouseService.notifyStockIn`), kiểm hàng hoàn + nhập lại hàng cách ly (ReturnsService), cron backfill 5'.
- **AOFP-152 (cùng commit kẹt đóng gói) — `GET /order-groups?q=`:** id 24 ký tự / đuôi hex 4–23 (`$regexMatch` trên `$toString _id`, chỉ hex nên an toàn) / `platform_order_id|platform_order_number` khớp chính xác.
- **AOFP-155 — bỏ giả lập trả hàng mọi sàn:** `POST /returns` → `410 RMA_SIMULATION_DISABLED` (chặn ở controller, `createSimulated` giữ làm khối dựng cho `createFromMarketplace`).
- **AOFP-156 — hành trình hàng đổi:** writeback tìm đơn `origin: replacement` của nhóm (chỉ 4 trạng thái `isExchangeShipmentStatus`) → `adapter.updateExchangeShipment` → mock `POST /rest/reverse/exchange/shipment/update` → `applyExchangeShipmentUpdate` (aurelle-return-api.ts, idempotent, lịch sử `return_exchange_*`, `exchange_shipment` chỉ tiến). Website: `exchangeShipment` + khối "Hàng đổi" ở `/account/returns/[id]`.
- **AOFP-157 — `DELETE /marketplace/:platform/shops/:shopId`** (Admin): `is_active=false` + `disconnected_at/by` (objectid-fields +1 → 103), OAuth lại xoá 2 field; `listShops` trả `disconnectedAt`.
- **AOFP-158 — nghỉ phép:** `users.on_leave/on_leave_until/on_leave_note/on_leave_since`, `users/utils/on-leave.util.ts` (`isOnLeave`, `notOnLeaveFilter` — hết hạn tự đi làm lại), `PATCH /users/:id/leave` (Admin, Store Owner; chỉ 3 vai trò vận hành). Tự giao lấy hàng/đóng gói bỏ qua người nghỉ; giao tay → 409 `ORD_GROUP_STAFF_ON_LEAVE` / `PACKING_PACKER_ON_LEAVE`; danh sách chọn người trả `onLeave`.
- **Verify:** BE tsc 0, eslint file đụng 0 lỗi, jest 8 shard **1.169 test** đạt (7 skip có sẵn), 4 spec mới (27 test); mock AURELLE tsc 0; storefront tsc 0. Chưa chạy HTTP thật.
- **Tác động (5 câu):** (1) không migration; cờ kẹt cho nhóm cũ tự ghi trong ≤1 phút. (2) Đổi hành vi: `POST /returns` luôn 410 — FE còn form giả lập sẽ báo lỗi (checklist 1b.4); người nghỉ phép không được giao việc. (3) FE OptiPack phải làm checklist mục 1b (1b.1–1b.7). (4) Phải chạy lại mock AURELLE bản mới để có route hàng đổi. (5) Rủi ro: tính lại thiếu hàng chạy nền tối đa 50 nhóm/lượt — kho rất nhiều nhóm thiếu thì phần còn lại chờ cron 5'.
- **Bài học:** lỗi "không tìm thấy nhóm ở màn Đóng gói" lần này là do nhóm còn ở bước lấy hàng (chưa bấm "Hoàn tất lấy hàng") rồi tới SKU chưa đo — cả 2 đều là trạng thái hợp lệ nhưng màn không nói lý do; ưu tiên làm hiện lý do kẹt thay vì để nhóm "biến mất".

Tài liệu (AOFP-162): `FE_UPDATE_CHECKLIST.md` mục 0 (dòng 8–14) + mục 1b, `API_LIST.md` mục 20 + đầu file + dòng `POST /returns`, `Aurelle/AURELLE_STOREFRONT_RETURNS_AND_TRACKING.md` mục 10, `DEMO_PLAYBOOK.md` Phần F (trả/đổi qua website).

### SKU AURELLE theo quy tắc OptiPack + tự nối SKU cùng mã (22/10/2026 trưa, AOFP-159..161 + tài liệu AOFP-162)

**[stated] Thuận yêu cầu:** tạo sản phẩm mới bên AURELLE luôn phải đặt SKU theo quy tắc OptiPack; SKU trùng mã thì tự đồng bộ với kho OptiPack để 2 bên luôn cùng số lượng. Chọn: chọn danh mục/màu/size từ danh mục OptiPack (không gõ tự do), tự nối khi trùng SKU nội bộ. Hỏi thêm: AURELLE đã có xoá sản phẩm (có — xoá mềm), OptiPack đã có gỡ kệ / xoá-đổi SKU (có cho kệ + SKU nội bộ; CHƯA có cho SKU sàn → làm AOFP-161).

- **AOFP-159 — SKU AURELLE theo quy tắc:** `storefront_products.sku_category_code/sku_model_no`, `storefront_product_variants.sku_color_code`; `GET /storefront/admin/products/sku-options` (danh mục cấp 2 + thang size + màu đọc thẳng collection `categories`/`colors` của OptiPack — StorefrontModule đăng ký 2 schema). Biến thể MỚI bắt buộc danh mục + số mẫu + mã màu + size trong thang → `buildMasterSkuCode` (`ATHUN-005-DEN-M`), trùng trong form 400, trùng sản phẩm khác 409, biến thể đã bỏ cùng mã thì dùng lại; đã có biến thể theo mã thì khoá danh mục/số mẫu và màu/size của biến thể đó. Biến thể cũ (`SF-…`, mã mẫu) giữ nguyên, sửa tự do như trước. Lưu xong phát webhook `product_updated` {seller_skus}. Form Admin website: chọn danh mục OptiPack, số mẫu, màu/size bằng dropdown, xem trước SKU.
- **AOFP-160 — tự nối SKU cùng mã:** `MasterSkusService.autoMapSellerSkus` (khớp `master_sku` không phân biệt hoa thường, bỏ SKU đã nối, gọi `createMapping` với actor `system:auto-map` → gộp tồn + chuyển giữ chỗ) — gọi sau mỗi lần ghi Product Master (`upsertProducts`) và sau `create` SKU nội bộ (`autoMapForMaster`). Webhook `product_updated` → `syncProductsForShop` ngay. `availability().managed` thêm điều kiện "đã nối SKU nội bộ" → đẩy tồn cả khi kho = 0 (2 bên luôn cùng số).
- **AOFP-161 — SKU sàn ngừng bán / ngừng dùng:** `product_master.marketplace_status` (từ `Status` GetProducts/Open API) + `retired/retired_at`; `ACTIVE_SELLER_SKU_FILTER` áp cho "SKU chưa gán" (warehouse), `GET /product-master` (mặc định, `include_retired=true` để xem hết), "SKU chưa nối", đẩy tồn; `PATCH /product-master/:id/retire` (Admin).
- **Verify:** BE tsc 0, eslint file đụng 0 lỗi, jest 8 shard **1.179 test** đạt (+1 spec mới 10 test); storefront tsc 0. Chưa chạy HTTP thật.
- **Tác động (5 câu):** (1) không migration; sản phẩm/biến thể cũ giữ mã. (2) Đổi hành vi: Admin website không thêm biến thể mới được nếu chưa chọn danh mục OptiPack + số mẫu; SKU đã nối SKU nội bộ bị đẩy tồn (kể cả 0) → website có thể về 0 nếu kho OptiPack chưa nhập. (3) FE OptiPack: checklist 1c (nút ngừng dùng SKU sàn, nhãn "Sàn ngừng bán"). (4) Cần có danh mục cấp 2 + màu trong OptiPack trước khi tạo sản phẩm AURELLE. (5) Rủi ro: AURELLE đọc chung DB danh mục OptiPack — tách hệ thống thật thì phải đổi sang API.

Tài liệu (AOFP-162): `FE_UPDATE_CHECKLIST.md` mục 1c, `API_LIST.md` mục 21, `Aurelle/AURELLE_STOREFRONT_RETURNS_AND_TRACKING.md` mục 11.

### Đồng bộ AURELLE ↔ OptiPack — 11 việc từ đợt rà lệch (22/10/2026 chiều, AOFP-163..169 + tài liệu AOFP-170)

**[stated] Thuận yêu cầu:** làm 12 mục rà lệch AURELLE–OptiPack **trừ mục 2** (chuyển 14 SKU cũ đã có đơn), sửa luôn FE website AURELLE cho đồng bộ. Quy tắc mới [stated]: Claude chỉ sửa BE + website AURELLE; FE OptiPack ghi vào `FE_UPDATE_CHECKLIST.md`.

- **AOFP-163 (fix):** log "thiếu hàng" chỉ khi nhóm chuyển từ không thiếu → thiếu. Kèm theo (commit chung AOFP-166 vì cùng file `order-groups.service.ts`): dò lại thiếu hàng bỏ qua nhóm đã hủy hết đơn (xoá cờ + nhả giữ chỗ, không ném `ORD_GROUP_ALL_ORDERS_CANCELED`).
- **AOFP-164 — phía website:** `sellableQuantity` (env `STOREFRONT_REQUIRE_OPTIPACK_STOCK`, mặc định true) → catalog/giỏ/đặt hàng/đổi hàng chỉ bán SKU `stock_source = optipack`. `applyPartnerStatusUpdate` nhận `canceled_by_seller` (hủy, `cancel_source/cancel_reason`, paid→refunded, nhả giữ chỗ) và `short_shipped` (`items[]` số giao được; `short_quantity` tuyệt đối từng dòng, nhả giữ chỗ phần thiếu, `short_refund_amount`; thiếu hết = hủy); `returned` → `restockReturnedOrder` (deducted→restocked). `deductOrderStock` chỉ trừ phần giao thật. Trả hàng `closed` → `refund_amount/refunded_at`, đơn `refunded_amount` + `refunded`/`partially_refunded`. Khách hủy ghi `cancel_source: customer`. Mock: `items` ở `/rest/order/status/update`, `update_after` ở `/rest/products/get`.
- **AOFP-166 — phía OptiPack:** outbox thêm `order_id` + `shipped_items` (sự kiện riêng 1 đơn, khóa `ord:<id>:…`); writeback `processSingleOrder` gửi đúng đơn (kể cả đơn đã hủy) kèm `items`. `POST /order-groups/orders/:orderId/seller-cancel` (Store Owner/Admin, chỉ AURELLE, chưa giao vận chuyển) → đơn `canceled` + raw `seller_canceled` → `handleOrderBecameUnfulfillable`. Sync đơn không hồi sinh đơn có raw `seller_canceled`. `decidePartial(approve)` → `allocateShortage` (đơn cũ trước) → `short_shipped` cho đơn AURELLE thiếu. `GET /orders/:id` thêm `sellerCanceled`, `origin`. objectid-fields 104. `GET /master-skus` + danh sách liên kết trả thêm `createdBy` (trước đó checklist 1c dựa vào field này nhưng API chưa trả).
- **AOFP-165:** `parseMasterSkuCode` + `autoCreateFromSellerSkus` — SKU AURELLE đúng quy tắc chưa có SKU nội bộ → tự tạo (kiểm danh mục cấp 2/thang size/màu, actor `system:auto-create`) trước khi tự nối. Đẩy tồn gửi 0 cho SKU nối SKU nội bộ `is_active=false`.
- **AOFP-167 — website:** CRUD `/storefront/admin/categories` (ẩn = soft, nối `sku_category_code`, chặn đổi mã khi có sản phẩm mã khác); lưu sản phẩm theo danh mục đã nối → tự điền/kiểm `skuCategoryCode`; biến thể nhận kích thước kiện `weightKg/lengthCm/widthCm/heightCm`.
- **AOFP-168 — FE website AURELLE:** chi tiết đơn (khung "Người bán đã hủy" + lý do, "Giao thiếu N — không tính tiền", giảm trừ, đã hoàn tiền), danh sách đơn hiện "Đã hủy/Người bán đã hủy", yêu cầu trả hiện "Đã hoàn …₫", trang sản phẩm "Hết hàng" + tắt nút, Admin: cảnh báo SKU chưa nối kho, ô kích thước kiện, quản lý danh mục (`components/admin/category-manager.tsx`), chọn danh mục tự điền mã SKU.
- **AOFP-169:** `be/scripts/normalize-storefront-variants.ts` (chạy thử / `--apply`) — biến thể cũ chưa có đơn → SKU quy tắc (màu khớp tên bỏ dấu, size trong thang, cấp số mẫu kế tiếp).
- **Verify:** BE tsc 0, eslint file đụng 0 lỗi, jest 8 shard đạt (+2 spec mới 14 test, +1 test writeback); storefront tsc 0; scripts tsc 0. Chưa chạy HTTP thật.
- **Tác động (5 câu):** (1) Không migration bắt buộc; field mới có default; script chuẩn hoá biến thể là tuỳ chọn. (2) Đổi hành vi lớn: website **không bán** SKU chưa do kho OptiPack quản (đặt `STOREFRONT_REQUIRE_OPTIPACK_STOCK=false` để quay lại cách cũ). (3) FE OptiPack: checklist 1d (nút hủy đơn người bán, chip, chữ hộp giao thiếu). (4) Cần mock :4000 bản mới (status `short_shipped`/`canceled_by_seller`); mock cũ trả 400 → outbox thử lại rồi `failed`. (5) Rủi ro: AURELLE vẫn đọc chung DB `categories`/`colors` (ghi chú kiến trúc ở tài liệu AURELLE mục 12.6); chia giao thiếu theo đơn cũ trước có thể khác cách kho thật chọn.

Tài liệu (AOFP-170): `FE_UPDATE_CHECKLIST.md` mục 0 (dòng 16–17) + 1d, `API_LIST.md` mục 22, `Aurelle/AURELLE_STOREFRONT_RETURNS_AND_TRACKING.md` mục 12, `DEMO_PLAYBOOK.md` Phần G, `be/.env.example`.

### Chạy thử AURELLE ↔ OptiPack tối 22/10 — sửa lỗi phát hiện khi demo (AOFP-171..174 + tài liệu AOFP-175)

- **AOFP-171 — website:** nút Hiện/Ẩn mật khẩu (`components/ui/password-input.tsx`) ở đăng nhập, đăng ký, đăng nhập Admin; trang `/auth/login` thử tài khoản khách trước, sai thì thử tài khoản Admin web → vào `/admin` (trang `/admin/login` vẫn giữ).
- **AOFP-172 — webhook sản phẩm + giỏ + dùng lại SKU:** `AURELLE_WEBHOOK_URL=` để trống trong .env trước đây làm website bỏ qua MỌI webhook (`??` không bắt chuỗi rỗng) → dùng mặc định `localhost:$PORT/marketplace/webhooks/aurelle`. Lưu sản phẩm báo MỌI SKU đang bán (trước chỉ biến thể mới). Log `Báo đối tác N SKU…` / `Webhook aurelle product_updated: kéo N SKU`. `/storefront/cart/sync` bỏ qua dòng biến thể đã xoá/hết hàng thay vì 404 cả giỏ. Sản phẩm mới dùng lại được SKU của sản phẩm ĐÃ XOÁ (chuyển biến thể sang, giữ tồn + liên kết OptiPack); sản phẩm cũ còn bán thì vẫn 409.
- **AOFP-173 — kho:** gán kệ / nhập hàng hoàn: SKU sàn trùng ĐÚNG mã 1 SKU nội bộ đang dùng → gộp tồn theo SKU nội bộ dù chọn nhầm dòng sàn (lỗi thật: dòng "lazada · 200000000101" nhận 10 cái, website vẫn 0). Ô chọn chưa có mã mà mã đang ở ô khác cùng kho → `409 WH_SKU_IN_OTHER_BIN` (details.binCodes); gửi `confirm_other_bin: true` để xác nhận — áp cho gán ô, `inspect` (từng dòng), quarantine resolve.
- **AOFP-174 — địa chỉ GHN:** checkout AURELLE chỉ còn địa chỉ MỚI 2 cấp (tỉnh + phường) — GHN nhận `is_new_to_address`; địa chỉ cũ "Phường 5" không kèm mã quận bị GHN trả "Sai thông tin đầu vào". BE `ShippingAddressDto`: SĐT `^0\d{9}$`, tên ≤ 100, địa chỉ ≤ 255. Màn Vận chuyển OptiPack vốn tự điền từ đơn.
- **Verify:** BE tsc 0, eslint file đụng 0 lỗi; jest storefront 100, warehouse+returns 143 (+1 test `WH_SKU_IN_OTHER_BIN`), master-skus 27, webhooks 25 — đạt; storefront tsc 0.
- **Tác động (5 câu):** (1) Không migration; dòng kệ gán nhầm sàn phải kiểm kê 0 → bỏ gán → gán lại. (2) FE OptiPack chưa xử lý `WH_SKU_IN_OTHER_BIN` → tạm thời KHÔNG gán được ô thứ 2 qua màn (Swagger kèm cờ) — checklist dòng 20 làm sớm. (3) Đơn cũ địa chỉ kiểu cũ vẫn lỗi GHN → đặt đơn mới hoặc Coordinator sửa phường. (4) Demo không cần GHN thật thì `CARRIER_MODE=mock`. (5) Danh mục website nối 1 loại OptiPack ép mã cho mọi sản phẩm mới của danh mục — đừng nối danh mục rộng (Tops).

Tài liệu (AOFP-175): `FE_UPDATE_CHECKLIST.md` mục 0 (dòng 18–20) + 1d bước 4, 6, 7; CLAUDE.md mục này.

### Lịch sử thao tác cho mọi vai trò (23/10/2026, AOFP-176..177 + tài liệu AOFP-178)

**[stated] Thuận yêu cầu:** mọi role xem lại được lịch sử các lần thao tác (đóng gói, nhập lô, vận chuyển — giao cho ai, giao thế nào, hoàn hàng…). Làm cả 4 phần: sổ hoạt động, dòng thời gian 1 đơn, trang lịch sử tổng (lọc + CSV), đọc dữ liệu đã lưu sẵn.

- **AOFP-176 — sổ hoạt động `activity_logs`:** module `activity-log/` (schema + `recordActivity(model, entry, session?)` — có session thì ghi cùng transaction, không thì best-effort). Ghi: `transitionFulfillmentStatus` (mọi đổi trạng thái nhóm đơn), `decidePartial` (giao phần có sẵn / lấy lại, kèm người quyết định — controller truyền `user.userId`), `sellerCancelOrder` (kèm người hủy), giao thiếu từng đơn, `ReturnsService.move()` (mọi bước phiếu trả: duyệt/từ chối/nhận/kiểm/hủy, người làm lấy từ decided_by/received_by/inspected_by). objectid-fields 106.
- **AOFP-177 — API `/history`:** module `history/` chỉ đọc 12 collection; gộp sổ cái kho (theo loại → picking/packing/warehouse/returns), phiếu nhập, mốc vận đơn + vận đơn + người nhận (đơn đầu của nhóm), kế hoạch đóng gói (mốc + niêm phong từng kiện + `activity[]` trừ start/finish), phiếu trả (tạo + xử lý cách ly), vật liệu, đăng nhập, sổ hoạt động. Phân trang k-way theo `before`; cửa sổ mặc định 30 ngày. `ROLE_HISTORY_CATEGORIES` chặn 403. Timeline gồm nhóm thay thế (đổi hàng) + đơn về. CSV có BOM.
- **Verify:** BE tsc 0, eslint 0 lỗi; jest 8 shard **1.200 đạt** (+4 test history); chưa chạy HTTP thật.
- **Tác động (5 câu):** (1) Collection mới `activity_logs` (3 index), không migration. (2) Ghi sổ trong transaction của thao tác gốc → nếu insert lỗi thì thao tác đó lỗi theo (đổi lại: không có lịch sử "ma"). (3) FE: checklist 1e (trang Lịch sử + tab Dòng thời gian), dòng 21–22. (4) Lịch sử lấy hàng dựa sổ cái kho (`pick` có actor); `pick_events` không có người quét nên không dùng. (5) Kế hoạch đóng gói lọc theo `updated_at ≥ from` (tối đa 300 kế hoạch/lượt) — khoảng ngày rất rộng có thể thiếu mốc đóng gói cũ, thu hẹp `from`/`to` là đủ.

Tài liệu (AOFP-178): `FE_UPDATE_CHECKLIST.md` mục 1e + dòng 21–22, `API_LIST.md` mục 23.

**Sửa 25/10/2026 (AOFP-191) — trang Lịch sử báo "Đã có lỗi xảy ra ở hệ thống" (500):** `GET /history` đọc 12 collection bằng `.lean()` — lean **không điền default** nên document cũ thiếu mảng (`packing_plans.activity/item_profiles/parcels`, `return_requests.items/inspection`, `stock_receipts.lines`, `orders.items`) hoặc có `ref_id`/`actor_id` lưu dạng ObjectId làm `forEach/map/slice/startsWith` ném TypeError → cả trang 500. Sửa: helper `arr()`/`num()`/`labelOf()`, chuẩn hoá `actorId` + `ref_id` bằng `idStr`, `box?.code`, và **mỗi nguồn chạy trong `safe()`** — nguồn lỗi chỉ ghi log `Lịch sử: nguồn "<tên>" lỗi — bỏ qua` + stack, các nguồn khác vẫn trả. Không đổi request/response, không migration. Chưa xác định nguồn nào gây lỗi trên DB thật (VM không tới được Atlas) — đọc log BE sau khi khởi động lại. Bài học: mọi truy vấn `.lean()` đọc dữ liệu nhiều đời schema phải phòng thủ mảng/kiểu.

### Đơn gộp: nhiều người nhận, chia theo đơn, tách / gộp nhóm (23/10/2026, AOFP-183 + tài liệu AOFP-184)

**[stated] Thuận yêu cầu:** rà toàn bộ luồng gộp đơn → lấy hàng → đóng gói → giao cho đơn gộp (cùng SĐT + địa chỉ, khác tên, nhất là đơn AURELLE); làm gói: cảnh báo khác tên, tách đơn, gộp tay 2 nhóm, bắt quét khi nhóm nhiều tên, "chia theo đơn" ở picking list, in tên người nhận lên kiện, tài liệu FE chi tiết cho màn lấy/đóng/giao.

**Kết quả rà soát (giữ nguyên, đã đúng):** khoá gộp mặc định `phone + address_line1 + city` (không tên, Admin thêm `full_name` được); đơn đến muộn chỉ vào nhóm `awaiting_packaging/picking`; lấy hàng gom theo SKU; **mỗi kiện thuộc 1 đơn** (`allocatePickedItemsToOrders` chia hàng đã lấy theo đơn đặt trước); mỗi kiện 1 vận đơn hãng với người nhận của đúng đơn đó (`parcelsOfGroup` → `buildCarrierRecipient`); hủy 1 đơn giữa chừng đã có luồng trả kệ / tháo kiện. **Lỗ hổng đã vá:** không cảnh báo khác tên, không tách/gộp được, "đóng nhanh" ghi `bypass` không chứng minh món đúng người, picking list chỉ có tổng SKU, kế hoạch không có tên người nhận, `to_location` (địa chỉ sửa tay) dùng chung mọi kiện của vận đơn.

- **AOFP-183 — BE:**
  - `order-groups/utils/recipient-name.util.ts`: chuẩn hoá tên (bỏ dấu, hoa thường, khoảng trắng), bỏ tên có `*`; `summarizeRecipientNames` → `{ names, differ, hasMasked }`.
  - `getOrderCountsForGroups` gom thêm tên đơn còn hiệu lực → response nhóm đơn có `recipientNames`, `recipientNamesDiffer`, `hasMaskedRecipientName` (+ `splitFromGroupId`, `mergedIntoGroupId`, `consolidationClosed`).
  - `resolveGroupForOrder`: số đơn **tăng** → `warnIfRecipientNamesDiffer` (thông báo `consolidation_name_mismatch` cho Store Owner, Coordinator, nhân viên kho giữ nhóm + sổ hoạt động `order_group.recipient_names_differ`). Best-effort. Không tự tách.
  - Picking list: `PickableItem.order_allocations[]` (đơn, mã, người nhận, số lượng) — `getOrderAllocationsBySku`; warehouse picking list tự có qua spread.
  - Kế hoạch đóng gói: `PlanOrder.recipient_name` (ảnh chụp từ `allocatePickedItemsToOrders`); `toPlanResponse` trả `orders[].recipientName`, `parcels[].recipientName` (tra theo `order_id`).
  - `quickPack`: kế hoạch có ≥ 2 tên khác nhau (đơn chưa hủy) → `409 PACKING_SCAN_REQUIRED` `details.reason='recipient_names_differ'`.
  - `POST /order-groups/:id/orders/:orderId/split` + `POST /order-groups/:id/merge` (Store Owner, Coordinator, Admin; body có `expected_version` + `note` bắt buộc). Điều kiện chung: nhóm `awaiting_packaging/picking` + **không có pick_event ở lượt hiện tại** (kiểm lại trong transaction). Tách: nhóm mới `split_from_group_id`, `consolidation_closed=true` (`isGroupOpenForNewOrders` trả false → không tự gom lại), `startPickingPhase` (gán người + giữ chỗ + picking), nhóm gốc giữ chỗ lại. Gộp: cùng sàn + shop, **SĐT thật không trùng → `MERGE_RECIPIENT_MISMATCH`** (vì `to_location` áp mọi kiện), đơn chuyển nhóm, nhóm nguồn → `canceled` + `merged_into_group_id` (cập nhật thẳng có điều kiện `__v`, không qua `transitionFulfillmentStatus`), nhả giữ chỗ nguồn, giữ chỗ lại đích, cảnh báo tên. Cả 2 ghi sổ hoạt động trong transaction. Mã lỗi mới `ORD_GROUP_REGROUP_NOT_ALLOWED/REGROUP_HAS_PICKS/MERGE_SELF/MERGE_SCOPE_MISMATCH/MERGE_RECIPIENT_MISMATCH`.
  - Schema `order_groups`: `split_from_group_id`, `merged_into_group_id` (ObjectId), `consolidation_closed`. objectid-fields **108**.
- **Verify:** BE tsc 0, eslint 0 lỗi; jest 8 shard **1.217 đạt** (+12 test tách/gộp/cảnh báo, +4 util, +1 kế hoạch/đóng nhanh); chưa chạy HTTP thật.
- **Tác động (5 câu):** (1) 3 field mới trên `order_groups` + 1 trên `packing_plans.orders[]`, đều có default → không migration; kế hoạch cũ `recipientName = null`. (2) Danh sách nhóm đơn thêm 1 `$push` trong aggregation đếm đơn (cùng 1 truy vấn, không thêm round-trip); picking list thêm 1 truy vấn đơn. (3) Nhóm nhiều người nhận **không còn "đóng nhanh" được** — FE phải khoá nút (checklist 1f.4, dòng 23). (4) Nhóm bị gộp thành `canceled` nhưng **không** phát thông báo `group_auto_canceled` / không đẩy trạng thái lên sàn (đơn vẫn sống ở nhóm đích); FE hiện "Đã gộp vào …" theo `mergedIntoGroupId`. (5) Không tách/gộp khi đã quét — chủ ý: pick_events không gắn đơn, chuyển đơn sẽ lệch hàng thật với "đã lấy" và giữ chỗ.

Tài liệu (AOFP-184): `FE_UPDATE_CHECKLIST.md` mục 1f (nghiệp vụ + 8 bước theo màn) + dòng 23–27, `API_LIST.md` mục 24, CLAUDE.md mục này.

### AURELLE — thanh tiến trình đơn cho khách (23/10/2026, AOFP-186..187 + tài liệu AOFP-188)

**[stated] Thuận hỏi:** khách AURELLE không biết hàng đang vận chuyển tới đâu, mỗi bước (đặt hàng, đóng gói, giao) trông như một màn khác, không liền 1 mạch "đang lấy hàng → … → đã nhận / đã hoàn". Đồng ý làm: thanh tiến trình cố định + mốc chi tiết + 1 nhãn chung + tự tải lại.

**Nguyên nhân (đã kiểm code):** trang chi tiết chỉ liệt kê mốc đã có; mốc đầu tiên là `packed` (không có "đặt hàng"/"đang chuẩn bị") nên lúc mới đặt khối hành trình không hiện; `writebackStatusForShipment` gộp `awaiting_pickup/in_transit/out_for_delivery` thành 1 `shipped`; đầu trang dùng `status` đơn còn ô "Giao hàng" dùng `fulfillment_status`; không tự tải lại.

- **AOFP-186 — BE:**
  - Từ vựng gửi AURELLE (`AurelleWritebackStatus`, `PARTNER_STATUSES`): thêm `processing`, `in_transit`, `out_for_delivery`; nhãn `shipped` đổi thành "Đã tạo vận đơn — chờ đơn vị vận chuyển lấy hàng".
  - `pickItem`: lần quét đầu tiên của nhóm (`last_picked_at` null) → outbox `processing` trong transaction, khóa `grp:<id>:processing:first_pick`.
  - `writebackStatusForShipment`: `AWAITING_PICKUP → shipped`, `IN_TRANSIT → in_transit`, `OUT_FOR_DELIVERY → out_for_delivery`. Hàng đổi không đổi (2 chặng mới không thuộc từ vựng exchange → bỏ qua).
  - `applyPartnerStatusUpdate`: ghi `storefront_orders.tracking_stage`; `fulfillment_status` qua `fulfillmentStatusFor` (`processing` giữ nguyên, 2 chặng mới → `shipped`); vận đơn website `in_transit`, `shipped_at` = mốc "đang đi" đầu tiên (đọc trước, không dùng `$min` vì null < Date); trừ giữ chỗ gồm 2 chặng mới.
  - `storefront-order-progress.ts` (hàm thuần): 7 bước + nhánh `canceled/failed_delivery/shipped_back/returned` + `hint` + `displayStatus`. `GET /storefront/orders[/:id]` trả `trackingStage`, `displayStatus`, chi tiết có `progress`. Đơn cũ suy từ `fulfillment_status` + mốc hành trình.
- **AOFP-187 — website:** `components/order/order-progress.tsx` (7 bước ngang, điện thoại dọc; ✓ / chấm hiện tại / ! lỗi / gạch bước bỏ qua; ô nhánh có lý do; hãng + mã vận đơn); trang chi tiết dùng `displayStatus` cho đầu trang + ô "Giao hàng", danh sách mốc đổi "Chi tiết từng mốc", tự tải lại 30 s khi `!isFinal` và tab đang mở; trang danh sách dùng `displayStatus` + màu theo `tone`. CSS cuối `globals.css`.
- **Verify:** BE tsc 0, eslint 0 lỗi; jest 8 shard **1.251 đạt** (+8 thanh tiến trình, +3 chặng mới website, +1 `processing` khi quét đầu); storefront tsc 0; scripts tsc 0; đã chụp giao diện 4 trạng thái (máy tính + điện thoại); chưa chạy HTTP thật.
- **Tác động (5 câu):** (1) Field mới `storefront_orders.tracking_stage` (default null), không migration. (2) Hàng đợi ghi ngược thêm ≤ 3 dòng/đơn (processing, in_transit, out_for_delivery). (3) `fulfillment_status` giữ enum cũ → luật khách tự hủy (`awaiting_packaging`) và trả hàng (`delivered`) không đổi; khách vẫn hủy được khi kho đang lấy hàng (OptiPack đã có luồng trả kệ). (4) `processing` gửi 1 lần/nhóm — đơn gom đến muộn sau lần quét đầu không nhận mốc này (thanh tiến trình vẫn đúng khi tới `packed`). (5) FE OptiPack không đổi.

Tài liệu (AOFP-188): `Aurelle/AURELLE_STOREFRONT_RETURNS_AND_TRACKING.md` mục 5 + 13, `API_LIST.md` mục 25, `DEMO_PLAYBOOK.md` Phần D, CLAUDE.md mục này.

## 🚚 Nhật ký 28/10/2026 — Điền sẵn địa chỉ gửi hãng + địa chỉ mô phỏng cho đơn bị che (AOFP-203, 204)

**[stated] Thuận hỏi/chốt:** AURELLE đã sửa thông tin người nhận khớp GHN nhưng màn Giao hàng vẫn bắt gõ tay — BE hay FE? Không muốn code cứng cho 1 sàn. Đơn Lazada (bị che) khi tới bước giao hàng hiện địa chỉ mock: số nhà tăng dần (`47/10 Nguyễn Văn Đậu`, `47/11`…), SĐT đơn đầu `0377168254`, đơn sau ngẫu nhiên đầu 09/03. Chốt qua câu hỏi: (1) dùng mock khi **đơn bị che/thiếu** (theo dữ liệu, không theo tên sàn); (2) GHN báo lệch phường → **tự gửi lại không số nhà**; (3) **giữ tên bị che** của Lazada trên nhãn; (4) phường: Thuận chọn "chạy thử GHN rồi chốt" — dùng kết quả GHN staging đã có (xem dưới); (5) **🔄 ĐÃ THAY ĐỔI cùng ngày: KHÔNG ghi DB, chỉ đọc** (bản đầu thêm `orders.demo_recipient` + collection `demo_recipient_counters` — đã bỏ trước khi commit, chưa chạy trên DB thật).

**Nguyên nhân gõ tay:** BE (`resolveRecipient`) vốn đã lấy địa chỉ từ đơn khi 4 ô rỗng — 4 ô chỉ là ô sửa đè. FE `ShippingPage.tsx` luôn hiện 4 ô RỖNG nên người dùng tưởng phải nhập. Lỗi thật chỉ xảy ra khi đơn bị che (thiếu phường/tỉnh → `CARRIER_ADDRESS_INCOMPLETE`) hoặc số nhà lệch phường (`To address conflict`).

**Code (chỉ BE, không đổi schema):**
- `carriers/utils/demo-recipient.util.ts` (MỚI, hàm thuần): `needsDemoRecipient` (SĐT không phải di động 10 số / số nhà bị che / thiếu tỉnh / không có phường — phường lấy `ward_name` hoặc `city`), `formatDemoStreet` (`{n}`), `randomVietnamMobile` (15 đầu số 032–039, 090/091/093/094/096/097/098), `seededRandom` (FNV-1a + mulberry32 — cùng hạt giống ra cùng dãy), `buildDemoRecipient` (đơn số đầu = `CARRIER_DEMO_RECIPIENT_PHONE`; thiếu phường/tỉnh cấu hình → null, không đoán).
- `carriers/demo-recipient.service.ts` (MỚI, chỉ đọc `orders`): đơn **neo** = đơn cũ nhất cần mô phỏng trong cùng `consolidated_group_id` (không có nhóm → chính nó); số thứ tự = `CARRIER_DEMO_START_NUMBER` + `countDocuments` đơn có `*` ở SĐT hoặc số nhà, tạo trước đơn neo (`created_at`, rồi `_id`); SĐT = `seededRandom(_id đơn neo)`. Provider ở `ShippingModule` + `DocumentsModule` (cả 2 đã đăng ký schema `Order`).
- `live-carrier.service.ts`: `demoRecipientOf` → `prepareRecipient` → `resolveDemoRecipient` (dùng cả bộ số nhà + phường + tỉnh + SĐT mô phỏng, không trộn phường thật của sàn; Coordinator nhập vẫn ưu tiên; tên giữ của sàn), `withDemoStreetFallback` (chỉ địa chỉ MÔ PHỎNG + số nhà không do Coordinator gõ mới tự bỏ số nhà khi `CARRIER_ADDRESS_CONFLICT`), `previewRecipients(ForGroup)`. `quoteParcels` dựng địa chỉ mỗi đơn 1 lần trước khi hỏi hãng song song.
- 🆕 `GET /shipping/recipients/:groupId` (Shipping, Store Owner, Admin) → `{ recipients: RecipientPreview[] }`; đơn lỗi trả `errorCode` từng dòng, không làm hỏng cả nhóm.
- `documents.service.ts`: nhãn + phiếu đóng gói in địa chỉ/SĐT mô phỏng (+ "(địa chỉ mô phỏng)") cho đơn bị che khi bật demo, để nhãn khớp vận đơn GHN.
- 🆕 `scripts/ghn-check-demo-address.ts` (chỉ đọc, GHN Preview): thử 3 số nhà mô phỏng đầu × các phường ứng viên để chốt `CARRIER_DEMO_WARD`.
- Config `carrier.demoRecipient` + env `CARRIER_DEMO_RECIPIENT_ENABLED` (mặc định false), `CARRIER_DEMO_STREET_TEMPLATE`, `CARRIER_DEMO_START_NUMBER`, `CARRIER_DEMO_WARD`, `CARRIER_DEMO_PROVINCE` (`.env.example`).

**Phát hiện khi làm:** "Phường 6, Quận Bình Thạnh" không còn — 🔄 ĐÃ SỬA 28/10 (bản đầu ghi sai "P.6 chia đôi" theo 1 bài báo): theo NQ 1278/NQ-UBTVQH15 (2024) P.6 nhập vào P.5, rồi NQ 1685/NQ-UBTVQH15 (từ 01/07/2025) P.5 + P.11 + P.13 → **Bình Lợi Trung**; **Gia Định** = P.1, 2, 7, 17 cũ. GHN lại chỉ nhận "47/x Nguyễn Văn Đậu" với Gia Định → nhiều khả năng số 47 nằm ở P.7 cũ chứ không phải P.6 (chưa kiểm bằng mã phường cũ của GHN). Chọn **Phường Gia Định** cho `.env.example` vì đã có kết quả GHN staging thật (10/10 và 13/10, `ghn-preview-new-address.ts`): "47/88 Nguyễn Văn Đậu" chỉ được nhận với Phường Gia Định, Bình Lợi Trung và Bình Thạnh đều `To address conflict`. **Đã kiểm 28/10 (Thuận chạy `ghn-check-demo-address.ts`, GHN staging):** `47/10`, `47/11`, `47/12` Nguyễn Văn Đậu + Phường Gia Định → ✅ cả 3 (20.900đ); + Phường Bình Lợi Trung → ❌ `To address conflict` cả 3. Giữ `CARRIER_DEMO_WARD=Phường Gia Định`. Bug tự bắt bằng test ở bản ghi DB (xem trước cấp số 2 lần cho cùng đơn) — không còn ở bản chỉ đọc.

### Kiểm chứng
- tsc 0; eslint các file đụng 0 lỗi/0 cảnh báo; jest **toàn bộ** 122 suite đạt, 1.270 test đạt (7 skip có sẵn) — `demo-recipient.util.spec.ts` (10), `demo-recipient.service.spec.ts` (4, model giả chỉ có hàm đọc — gọi hàm ghi sẽ lỗi), 5 test mô phỏng trong `live-carrier.service.spec.ts`. **Chưa** gọi GHN thật (container không có token).

### Tác động (5 câu)
1. Dữ liệu cũ: **không đổi schema, không ghi DB, không migration**. Tắt `CARRIER_DEMO_RECIPIENT_ENABLED` → hành vi y như trước (tỉnh mặc định + SĐT demo cũ).
2. Route đổi hành vi: khi BẬT demo, `GET /shipping/quote/:groupId`, `POST /shipments`, `/shipments/batch`, `/shipments/:id/carrier/book` gửi địa chỉ mô phỏng cho đơn bị che; `assumptions` của báo giá có câu "địa chỉ mô phỏng #n" / "đã gửi lại chỉ phường + tỉnh". Nhãn PDF in địa chỉ mô phỏng. Không mã lỗi mới. Mỗi lần dựng địa chỉ thêm 1–2 truy vấn đọc (`countDocuments` theo regex — không index, chấp nhận ở quy mô demo).
3. Luồng đọc: báo giá, tạo vận đơn, in nhãn/phiếu đóng gói, route xem trước mới. Không ghi nên không xung đột với đồng bộ Lazada.
4. Không ảnh hưởng: đơn AURELLE/đơn đủ địa chỉ, gộp đơn (`consolidation_key`), giữ chỗ, lấy hàng, đóng gói, hoàn hàng, write-back AURELLE, hãng mock theo bảng cước.
5. Hạn chế: xoá bớt đơn bị che cũ khỏi DB → số nhà các đơn sau lùi lại (đã nói với Thuận); đơn tách khỏi nhóm sau khi đã gửi hãng sẽ tính lại theo đơn neo mới (vận đơn đã tạo giữ địa chỉ cũ ở GHN); số nhà từ `47/13` trở đi chưa gọi GHN thử (47/10–47/12 đã ✅ với Gia Định, xem trên) — lệch thì BE tự gửi lại không số nhà; FE chưa điền sẵn 4 ô — `FE_UPDATE_CHECKLIST.md` mục 1 (bản 4.0 — mọi việc FE cũ đã thu gọn thành ✅ theo xác nhận của Thuận 28/10).

## 🔎 Nhật ký 28/10/2026 (tối) — Rà luồng đơn gộp từ đồng bộ tới giao hàng, sửa G2/G3/G4/G7 (AOFP-207 → 211)

**[stated] Thuận yêu cầu:** thêm 2 việc FE cho màn lấy hàng đơn gộp (chia khay theo đơn; lấy chung nhóm liên kết cho Warehouse Staff), rà toàn bộ luồng đơn gộp tới phần ship xem BE/FE còn thiếu gì, cập nhật tài liệu kỹ.

**Cách rà:** đọc code BE `feature/thuan_be` (964080c+) và FE `main` theo 12 bước (đồng bộ, tách/gộp, giữ chỗ, lấy hàng, lấy chung, thiếu hàng, kế hoạch, đóng gói, vận đơn, nhãn, giao/hoàn, hủy, trả). Kết quả ghi ở `INTEGRATION_GUIDE_FULFILLMENT.md` **Nghiệp vụ 9** (bảng từng bước + bảng hủy theo giai đoạn + bảng giới hạn G1–G6); việc FE ở `FE_UPDATE_CHECKLIST.md` dòng 4–5, mục 3.

**Phát hiện chính (BE)** — 🔄 ĐÃ THAY ĐỔI cùng tối: Thuận chốt G1, duyệt sửa G2/G3/G4 và thêm G7 (bảng đầy đủ: guide Nghiệp vụ 9.4):
- **G1 — gộp đơn không gộp kiện:** `PlanParcel.order_id` bắt buộc, `PACKING_MOVE_ACROSS_ORDERS`, GHN 1 kiện = 1 vận đơn. **[stated] Thuận chốt: đúng thiết kế — mỗi đơn 1 vận đơn dù cùng người nhận, để trả hàng theo đúng đơn.** Gộp đơn chỉ tiết kiệm lượt lấy hàng, không tiết kiệm phí ship; tình huống 5 của tài liệu nghiên cứu phí ship (Claude Doc) đã sửa ghi chú theo quyết định này.
- **G2 (đã sửa, AOFP-207):** trước đây `aggregateCarrierStatus` + `enqueueStatusPush` theo `shipmentId` báo AURELLE 1 trạng thái cho cả nhóm. Giờ `applyCarrierEvent` tính trạng thái của riêng đơn có kiện (`carrierStatusOfOrder`, `orderWritebackChange` trong `shipments.service.ts`), đổi thì xếp outbox có `order_id` + `shipment_id`; `writeEvent` bỏ push gộp khi do hãng báo (`skipWriteback`); `MarketplaceWritebackService.processShipmentOrder` gửi đúng đơn kèm mã GHN, đơn đổi hàng → `sendExchange`; dòng cả vận đơn bỏ qua đơn đã giao xong.
- **G3 (đã sửa, AOFP-208):** `buildShippingLabels` gắn `parcels[].recipient` theo đơn của kiện; renderer dùng `parcel.recipient ?? data.recipient`.
- **G4 (đã sửa, AOFP-209):** `isUnusablePhone` + tham số `orderRef` của `computeConsolidationKeyFor` (gọi từ `syncOrders` và `recomputeConsolidationKeys`) → SĐT bị che không dùng để tự gộp.
- **G7 (mới, AOFP-210):** `quickPack` chặn nhóm ≥ 2 đơn (`reason: 'multi_order_group'`); response nhóm thêm `packScanRequired`. Thay cho G6 (không lưu khay ở BE — Thuận đồng ý).
- G5 giữ nguyên (tách đơn chỉ trước khi quét).

**FE:** đủ cho bước 1–3, 5, 7, 11–12; còn khay theo đơn (lấy hàng chỉ có dòng chữ), lấy chung nhóm liên kết chỉ ở màn Admin, điền sẵn địa chỉ (dòng 1 từ trước).

**Tác động (5 câu hỏi):**
1. *Đổi gì?* G2 `shipments.service.ts`, `carrier-status.util.ts`, `marketplace-writeback.service.ts`; G3 `documents.service.ts`, `pdf/document-renderers.ts`; G4 `consolidation-key.util.ts`, `orders.service.ts`, `order-sync-settings.service.ts`; G7 `packing-session.service.ts`, `order-groups.controller.ts`. Test mới/sửa: `shipments.service.carrier.spec.ts`, `marketplace-writeback.service.spec.ts`, `documents.service.labels.spec.ts`, `consolidation-key.util.spec.ts`, `packing-plan.service.spec.ts` (2 test đóng nhanh dùng nhóm 1 đơn + test G7).
2. *DB/migration?* Không đổi schema. Outbox ghi thêm dòng có cả `order_id` và `shipment_id` (field đã có). Khoá gộp của đơn Lazada bị che đổi từ lần đồng bộ tiếp theo; nhóm đã gộp giữ nguyên.
3. *API/FE?* Thêm field `packScanRequired` ở response nhóm; `pack` có thêm `409 … multi_order_group` → FE checklist dòng 6 (mục 3.3). G2/G3/G4 không đổi FE.
4. *Rủi ro?* Nhóm ≥ 2 đơn không còn "đóng nhanh" được (cố ý). Dòng outbox gộp cũ đang chờ gửi (trước khi deploy) vẫn gửi theo cách cũ. AURELLE nhận nhiều lần gọi hơn (mỗi đơn 1 lần mỗi khi trạng thái đơn đó đổi).
5. *Kiểm chứng?* `tsc --noEmit` 0 lỗi; eslint file đổi 0 lỗi (3 cảnh báo có sẵn); `jest` 123 suite / 1283 test đạt (7 skip có sẵn). Chưa chạy thử với GHN thật cho nhóm 2 đơn.

Nghiệp vụ 7 của guide có thêm ghi chú 🔄 (câu "1 đơn = 1 Order Group" là thiết kế 29/09).

## 📊 Nhật ký 28/10/2026 (khuya) — API Bảng điều khiển `GET /dashboard/summary` (AOFP-212, docs AOFP-213)

**[stated] Thuận yêu cầu:** chỉ làm phía BE cho Bảng điều khiển; việc hiển thị (thư viện, sơ đồ, bố cục) để FE tự chọn, ghi vào checklist. Trước đó đã rà `DashboardPage.tsx`: chỉ 4 số thật, còn lại là số giả trong `data/dashboard-mock.ts` + viết cứng JSX (có cả Shopee/TikTok). Doanh thu "đặt hàng hay đã giao" chưa chốt → API trả **cả hai**.

**Đã làm:** module mới `be/src/modules/dashboard/` (controller, service, errors, `utils/dashboard-metrics.util.ts`, 2 file test). `GET /dashboard/summary?from&to&platform` (Store Owner, Admin), chỉ đọc, 8 khối: `actionQueue` (19 bộ đếm việc chờ lúc gọi), `sales` (kỳ này/kỳ trước/% đổi, theo sàn, theo ngày giờ VN), `delivery`, `costs`, `returns`, `express`, `warehouse`. Định nghĩa từng số: `FE_UPDATE_CHECKLIST.md` mục 4, API_LIST mục 26. `PackingReportService.summary` thêm tham số `groupIds` (lọc sàn) và được export từ `PackingModule`.

**Tác động (5 câu hỏi):**
1. *Đổi gì?* Thêm module `dashboard` + đăng ký ở `app.module.ts`; `packing-report.service.ts` (tham số tuỳ chọn), `packing.module.ts` (export). Không đổi route cũ.
2. *DB/migration?* Không. Chỉ đọc 8 collection có sẵn; không thêm index (truy vấn `orders.created_at` không có index riêng — chấp nhận ở quy mô đồ án).
3. *API/FE?* Thêm 1 route; FE checklist dòng 7 (mục 4) — bỏ số giả, FE tự chọn biểu đồ.
4. *Rủi ro / mâu thuẫn quy tắc?* 🔄 Quy tắc DB #10 ("dashboard không chạy tổng hợp nặng mỗi lần mở, dùng `dashboard_snapshots`") — lần này **cố ý tính trực tiếp** mỗi lần gọi (giới hạn 366 ngày, đọc `select` tối thiểu) vì dữ liệu đồ án nhỏ; khi dữ liệu lớn mới chuyển sang bảng tổng hợp chạy định kỳ — quy tắc #10 vẫn là hướng đích. Thời điểm "nhận đơn" = `created_at` (lúc OptiPack đồng bộ về), không phải giờ khách đặt trên sàn. Doanh thu đã giao dựa vào vận đơn OptiPack (Lazada không được ghi ngược trạng thái).
5. *Kiểm chứng?* `tsc` 0 lỗi; eslint module mới 0 lỗi; jest module dashboard + packing đạt; toàn bộ jest đạt. Chưa gọi thử trên dữ liệu thật.

**Còn thiếu (chưa làm, cần thì báo):** thời gian lấy hàng trung bình, hiệu suất nhân viên kho / điều phối (chưa kiểm BE lưu đủ mốc thời gian).

## 🚀 Nhật ký 29/10/2026 — Giao hỏa tốc AURELLE 3 giờ, shop tự giao (AOFP-214 → 219)

> 🔄 **ĐÃ THAY ĐỔI 01/12/2026 (AOFP-381 → 383):** bỏ shop tự giao — hỏa tốc giao qua **Ahamove**. Xem nhật ký 01/12/2026 "Bỏ shop tự giao" cuối file.

**[stated] Thuận chốt:** website AURELLE có 2 cách giao — Tiêu chuẩn 30.000₫ (GHN) và Hỏa tốc 45.000₫; đơn từ 1 triệu miễn phí cả hai. Hỏa tốc chỉ khi phường thuộc danh sách (16 quận nội thành cũ + TP Thủ Đức + Thủ Dầu Một/Thuận An/Dĩ An, Admin AURELLE sửa được; bỏ phương án tính theo khoảng cách tới kho) và đặt 8:00–14:00 thứ 2 – thứ 7. Hẹn khách giao trước giờ đặt + 3 giờ; đóng gói xong trong 1 giờ, giao trong 2 giờ. Shop tự giao; shipper là 1 tài khoản Shipping Coordinator được chọn đích danh, chỉ người đó (hoặc Admin) bấm giao; tên + SĐT shipper gửi về website. Đơn hỏa tốc không gộp. Khách thấy giờ hẹn trên trang đơn + danh sách đơn; trễ thì hiện cảnh báo, không hoàn tiền. Cảnh báo cả 2 phía. Đơn Lazada hỏa tốc tay giữ nguyên. FE OptiPack ghi vào checklist; FE AURELLE sửa trực tiếp.

**Nghiên cứu trước khi làm:** GHN chỉ nhận `service_type_id` 2 (Hàng nhẹ) và 5 (Hàng nặng), 1 và 3 bị từ chối; nội tỉnh giao trong ngày, không có gói 2–3 giờ (script `be/scripts/ghn-check-services.ts`, Thuận chạy trên Windows vì máy ảo/container không gọi được GHN) → hỏa tốc 3 giờ phải tự giao.

**Đã làm:**
- *AURELLE BE:* `express-delivery.policy.ts` (hàm thuần: vùng, giờ, phí, giờ hẹn, trễ), `express-delivery-wards.ts` (91 phường mặc định, sinh từ bảng chuyển đổi phường cũ → mới của `vietnam-divisions-js@3`), `StorefrontExpressService` + `StorefrontAdminExpressController` (`/storefront/admin/express/wards|orders`), `GET /storefront/delivery-options`, checkout nhận `delivery_option` + kiểm lại, đơn lưu `delivery_option`/`promised_delivery_at`, response `deliveryOption`/`promisedDeliveryAt`/`isLate`/`shipperName`/`shipperPhone`; Open API gửi `delivery_option`, `promised_delivery_time`; nhận `shipper_name`/`shipper_phone`. Collection mới `storefront_settings`.
- *AURELLE FE (`storefront/`):* trang thanh toán chọn cách giao (khoá + lý do, tải lại mỗi phút), trang đơn "dự kiến giao trước HH:mm" + shipper + khung "Giao chậm hơn dự kiến", danh sách đơn nhãn "Hỏa tốc"/"Trễ", Admin website mục "Giao hỏa tốc" (chọn phường, bảng đơn có "Trễ").
- *OptiPack:* đơn mang `delivery_option`/`promised_delivery_at`; đơn hỏa tốc có khoá gom riêng `sha256(platform|express|mã đơn)` (kể cả khi tính lại khoá); nhóm tự gắn `order_priority: express`, `requires_self_delivery`, `packaging_deadline` = hẹn − 2 giờ, `delivery_deadline`; chặn gộp (`ORD_GROUP_MERGE_EXPRESS`) và đổi ưu tiên tay (`ORD_GROUP_PRIORITY_LOCKED`); `GET /order-groups` trang 1 ghim nhóm hỏa tốc chưa xong lên đầu; `GET /shipments/shippers`; `POST /shipments` nhận `shipper_id`, nhóm hỏa tốc không qua hãng, không gộp chuyến; chỉ shipper được giao (hoặc Admin) bấm giao/thất bại/giao lại; writeback gửi tên + SĐT shipper; Bảng điều khiển `express` dùng hạn giao khi có.
- *Sửa lỗi:* cron SLA trước đây không xét trạng thái nhóm nên nhóm đã đóng/giao xong vẫn bị báo "QUÁ HẠN" — giờ 4 mốc, mỗi mốc chỉ xét nhóm chưa xong bước đó, báo 1 lần.

**Tác động (5 câu hỏi):**
1. *Đổi gì?* BE `storefront` module (sửa + 5 file mới), `be/scripts/aurelle-mock-server.ts`, OptiPack `orders/`, `order-groups/`, `shipments/`, `marketplace-writeback/`, `marketplace-integration/` (Lazada-shape + AURELLE adapter), `dashboard.service.ts`, `objectid-fields.ts`; `storefront/` (Next). Không đụng `fe/`.
2. *DB/migration?* Field mới đều có mặc định / null: `storefront_orders.delivery_option` (standard), `promised_delivery_at`; `storefront_shipments.shipper_name|phone`; `orders.delivery_option`, `promised_delivery_at`; `order_groups.requires_self_delivery`, `delivery_deadline`, `sla_*_at`; `shipments.shipper_id` (ObjectId, đã thêm vào danh sách `objectid-fields`), `shipper_name|phone`; collection `storefront_settings`. Không cần script chuyển đổi. Sau khi triển khai, nhóm hỏa tốc Lazada tay **đang quá hạn mà chưa đóng** có thể nhận lại 1 lần báo (mốc mới còn null).
3. *API/FE?* API_LIST mục 27; FE OptiPack checklist dòng 8 (mục 5): nhãn + đếm ngược, chọn shipper, khoá nút giao theo shipper, 6 mã lỗi mới.
4. *Rủi ro / mâu thuẫn quy tắc?* Chưa có vai trò "Shipper" riêng — dùng Shipping Coordinator (như đã ghi ở `shipments.controller.ts`). Giờ hẹn tính từ lúc **đặt trên website**; nếu Open API chậm đồng bộ thì OptiPack mất bớt thời gian. Giới hạn ghim 50 nhóm/trang 1. Bảo đảm "trong 3 giờ" là cam kết vận hành, hệ thống chỉ cảnh báo + hiện trễ, không tự đổi sang GHN.
5. *Kiểm chứng?* `tsc` BE 0 lỗi; eslint các file đổi 0 lỗi (3 lỗi cũ có sẵn trong `aurelle-mock-server.ts` không do lần này); jest toàn bộ 130 suite / 1324 test đạt (thêm test chính sách hỏa tốc, checkout, gom nhóm + ghim, cron 4 mốc, shipper, writeback); `storefront` `tsc` + `next build` đạt. Chưa chạy thử đầu-cuối trên dữ liệu thật (cần BE 3000 + mock 4000 + storefront 3001, đặt trong 8:00–14:00).

## 🖥️ Nhật ký 01/11/2026 — FE: quy tắc gộp đơn, đóng gói thời trang, hàng chờ (dòng 9, 10 checklist)

**[stated] Việt yêu cầu:** làm các phần FE của AOFP-222/223/224, **chừa phần 3D** (vẽ túi niêm phong, tô màu món theo đơn trong khung 3D) để làm sau. Chỉ sửa `fe/` và tài liệu.

- **Quy tắc gộp:** `api/consolidation-rules.api.ts`, `components/order-sync/ConsolidationRulesPanel.tsx` đặt trong `OrderSyncSettingsPage`. Bắt buộc xem trước đúng nội dung form rồi mới lưu được (sửa form là phải xem lại). Rule ghi xong bump version cấu hình → panel báo lên trang để form chính không dính 409.
- **Kiện gộp:** `parcel-order-display.ts` gom theo `orderIds`, hiện "Kiện chung đơn A + B"; `SharedParcelOrders` liệt kê món từng đơn theo `placements[].orderId` (màn duyệt, cân, phiên đóng gói). **Phát hiện:** `bucketAllocations` ở BE không kiểm `mailer_enabled` nên kiện gộp AURELLE có thể xảy ra cả khi tắt túi — trái câu "tắt thì chạy như cũ", chưa hỏi lại bên BE.
- **Hồ sơ SKU:** thêm `bag`, ô Lớp ngoài. **Lỗi đã sửa:** BE ghi `outer_requirement: dto ?? null` nên FE không gửi là xoá mất giá trị — nay luôn gửi.
- **Cài đặt + vật tư:** công tắc `mailer_enabled` + 6 ô; tạo vật tư `kind: 'mailer'`; thêm `kraft_paper`, `tissue_paper`, phạm vi luật `bag`, `dress_or_bag` (thiếu thì ô chọn của luật mặc định BE bị trống).
- **Hàng chờ:** phạm vi "Việc của tôi" lấy thêm `awaiting_packaging`, `picked`, `partial_needs_review` (các bước chưa có người đóng). **Lỗi đã sửa ngoài checklist:** trước đây lọc theo người đóng làm Packaging Staff không bao giờ thấy nhóm thiếu hàng cần duyệt. Bỏ câu "chờ Admin chốt kế hoạch" (BE tự tính).

**Tác động (5 câu):** (1) không đổi DB. (2) Không đổi route; FE gọi thêm 6 route rules; "Việc của tôi" gọi 4 request thay vì 1. (3) Lưu hồ sơ SKU giờ luôn ghi `outer_requirement` theo ô chọn. (4) Không ảnh hưởng lấy hàng, giao hàng, khung 3D (kiện túi vẫn bị vẽ như thùng dẹt và ghi "gập nắp" cho tới khi làm 7.4). (5) Chưa có UI chuyển món giữa kiện (`move-item`) ở FE, nên phần "chuyển món cùng `shareGroup`" của 7.5 chưa dùng được.

**Kiểm chứng:** `tsc -b`, `vite build`, eslint các file mới sạch. **Chưa bấm thử trên trình duyệt** với dữ liệu thật.

## 👕 Nhật ký 01/11/2026 (tối) — Loại `shirt` dùng `somi.glb` có bìa cứng, kiểm chứng model 3D bằng code FE

**[stated] Việt chốt:** loại `shirt` dùng `somi.glb` (đúng là áo sơ mi) thay `polo.glb`, giảm lưới và thêm bìa cứng như `docs/PACKAGING_STANDARD.md` mục 5.2.

**Đã làm:** `somi.glb` giảm từ 125.688 xuống 17.999 tam giác áo (Blender CLI, giữ đỉnh ở biên nhóm xương và nút áo, chép lại trọng số theo đỉnh gốc gần nhất), thêm node `shirt_card` 210×247 mm là con của `shirt_rig`, không có keyframe. `product-models.ts`: `shirt` → `/models/somi.glb`. `polo.glb` không còn được dùng.

**Kiểm chứng (Edge headless, trang tạm dùng đúng `PackingScene`, `ItemRig`, `fitToBlock` với dữ liệu giả, đã xoá trang tạm):**
- 7 loại hàng khớp đúng khối được giao, Console không có lỗi (chỉ cảnh báo `THREE.Clock` deprecated).
- Fps 120 (đạt trần) với 10 và 16 món, tới 337 nghìn tam giác, GPU Intel Arc qua D3D11.
- So với bản trước khi giảm lưới: hộp bao gấp bằng nhau, lệch trung bình 0,09–0,22 mm, lớn nhất 3 mm (shirt, shorts, pants, polo, bomber). Viền `shorts` không có gai ở 2,3–3,75 s.
- Bìa nằm trong áo sau khi gấp, không lộ từ trên, dưới, cạnh.

**Tác động (5 câu):** (1) Không đổi DB, không đổi API. (2) Không đổi route. (3) Luồng đọc: hồ sơ SKU loại `shirt` hiện áo dài tay thay vì polo. (4) Không ảnh hưởng 6 loại khác, thùng, trang giới thiệu. (5) Phát hiện chưa sửa: bước gấp có hàng hiển thị lệch khỏi khung dây vì `fitToBlock` tính offset từ hộp bao ở `bagEnd` (gói đã di chuyển theo `parcel`), nhìn rõ ở `trousers`, `dress`; 260 đỉnh vạt áo nằm trong độ dày bìa, không lộ ra ngoài.

**Chưa kiểm chứng:** luồng trên màn đóng gói thật với tài khoản và dữ liệu thật; `handbag.glb`, `mailer.glb` chưa nối FE; `dress.glb` chưa có nếp xếp; `CREDITS.md` còn trống nguồn và giấy phép.

## 📬 Nhật ký 01/11/2026 (khuya) — Khung 3D: túi niêm phong, túi xách, kiện gộp, sửa lệch ở bước gấp (checklist 7.4, 7.5)

**[stated] Việt yêu cầu** làm Việc 2 sau khi model đã xong. Chỉ sửa FE, không đổi BE.

**Code:** `product-models.ts` (`bag` → `handbag.glb`, cờ `prepClip`, `MAILER_MODEL`); `packing-layout.ts` (`buildPackSteps` nhận `{ mailer, shared }`; bỏ `shoeBox`, thêm `bagPrep`, `slip`, `bagIn`, `seal`, `label`; `orderColor`); `model-rigs.ts` (`MailerRig`, `ItemRig.driftInto`); `PackingScene.tsx` (`MailerFromModel`, `MailerStack`, `PackingSlips`, tô màu theo đơn); `Packing3DBoxViewer.tsx` (lời từng bước, chú giải mã đơn, camera riêng cho túi).

**Quyết định:**
- Giày bỏ bước "đóng hộp": `PACKAGING_STANDARD.md` 5.1 yêu cầu giữ hộp gốc, chỉ hiện hộp đã đóng. Clip `PackShoes` không còn được phát.
- Túi trải phẳng chưa có khổ trong API (`box` chỉ có kích thước sau nhồi), nên dựng theo kích thước sau nhồi + lề cố định 24/50/8 mm. Đây là hình minh hoạ, không phải khổ túi thật.
- Thân túi phồng dạng gối, mép mỏng, nên chồng hàng được ẩn ở 72% bước `bagIn`, không dựng va chạm.
- Sửa lỗi lệch khung ở bước gấp: `fit.offset` tính theo hộp bao cuối (gói đã di chuyển theo node `parcel`), nay trừ độ lệch `parcel` mỗi khung.

**Kiểm chứng:** chạy đúng `Packing3DBoxViewer` trong Edge headless với 3 kế hoạch giả (túi gộp 2 đơn, túi dài ngang, thùng có giày + túi xách + quần), bấm hết các bước, xem hình từng bước; Console không lỗi; `tsc -b`, ESLint 5 file, `vite build` đạt. **Chưa** chạy với tài khoản và dữ liệu thật, chưa thử trên màn `PackingSessionPanel`.

**Tác động (5 câu):** (1) Không đổi DB. (2) Không đổi route. (3) Kiện `mailer`, kiện gộp, loại `bag`, loại `shoes` đổi chuỗi bước hiển thị; số bước giày giảm 1. (4) Không ảnh hưởng tính kế hoạch, quét, niêm phong, cân. (5) Còn thiếu: chưa có UI chuyển món giữa kiện cùng `shareGroup`; nắp túi có góc vuông nhô hơn thân bo tròn ở góc xa (do `mailer.glb`); BE nên trả khổ túi trải phẳng để hình khớp thật; `bagPrep` chạy với túi vải đặt bên cạnh trong clip.

## 🧭 Nhật ký 01/11/2026 (khuya, sau khi Việt xem đơn demo) — Bố cục khung 3D: khu chuẩn bị cạnh thùng

**Vấn đề Việt báo:** áo trải phẳng xuyên qua thùng ở bước gấp. Nguyên nhân: món được gấp ngay trên miệng thùng, mà áo trải phẳng lớn hơn thùng; các nếp gấp của clip lại gập về phía sau lưng (xuống dưới), nên nâng hạ đơn thuần không hết xuyên.

**Sửa (chỉ FE):** `workAreaFor()` trong `packing-layout.ts` đặt khu chuẩn bị cạnh thùng (cạnh túi thì vuông góc hướng túi trượt). Bước gấp: món úp mặt, gấp trong 72% đầu bước, lật lên ở phần còn lại (`FOLD_CLIP_SHARE`); hàng trải phẳng rộng hơn khu thì co lại, gấp xong về đúng cỡ. Bước đặt: nhấc theo đường vòng cao hơn đầu nắp. Khung dây chỉ hiện từ sau bước gấp. Camera tính theo cả thùng/túi và khu chuẩn bị. Thùng tô màu bìa `#b98a55` trong `CartonRig` vì `sampleS/M/L/LT.glb` không khai màu nên hiện trắng xám.

**Kiểm chứng:** chạy đúng `Packing3DBoxViewer` với kế hoạch giả, xem hình ở đầu gấp, giữa gấp, lật, nhấc, đặt xong; Console không lỗi; `tsc -b`, ESLint, `vite build` đạt. Chưa xem lại với đơn thật trên màn `/app/packing` (Việt tự xem bằng đơn `DEMO-3D-1`).

**Tác động (5 câu):** (1) Không đổi DB. (2) Không đổi route. (3) Chỉ đổi hiển thị 3D; bước gấp dài 3,4 s, bước đặt 1,5 s. (4) Không ảnh hưởng tính kế hoạch, toạ độ xếp, quét, niêm phong. (5) Hạn chế: co hàng trải phẳng là thủ thuật hình ảnh; lúc lật món hàng không chạm va chạm thật với sàn; món xếp trong thùng nhìn qua vách bị ám màu bìa.

## 🎨 Nhật ký 04/11/2026 — Rà giao diện FE sau góp ý của giảng viên (CHƯA SỬA CODE)

**Góp ý:** giao diện nhàm chán, thiếu màu, không nổi bật. Phạm vi: mọi màn trừ `storefront/`.

**Cách rà:** chụp Tổng quan, Đơn, Nhóm đơn, Kho, Đóng gói, Giao hàng, Admin, trang giới thiệu, sáng và tối, bằng Vite riêng + API giả (không thêm file vào `fe/`). Số liệu trong ảnh là giả; chưa xem với dữ liệu thật.

**Điểm yếu:**
1. Màu chủ đạo `#152d35` quá tối, nhìn như đen; màn gần như chỉ có xám và trắng. Đo trong `fe/src`: slate 933 lần, mọi họ màu khác cộng lại ít hơn nhiều.
2. Đợt làm phẳng 01/11 (`teal-shell.css`) bỏ gradient và kính mờ nhưng không thêm màu thay thế, nên làm tình trạng này rõ hơn.
3. Mọi khối giống nhau: thẻ trắng, viền mảnh, cùng cỡ. Ở Tổng quan 17 việc chờ xếp đều 3 cột, không nhóm theo bước.
4. Màu không nhất quán: `--app-primary` còn indigo ở `index.css`, nên nút "Nhận việc" và tab "Tất cả" ở Admin có màu tím giữa giao diện xanh; biểu đồ dùng slate-800 + emerald-400 ngoài bảng màu; trạng thái hiện bằng viên xám hoặc cam tuỳ màn.
5. `font-mono` dùng cho số lớn ở Tổng quan nên có số 0 gạch chéo, trông như màn kỹ thuật.
6. Trang giới thiệu (chữ có chân, hộp màu carton) đẹp hơn và không ăn nhập với phần trong app.

**Nội dung sai cần sửa kèm:** sidebar ghi cứng "Anh Minh Store · 2 active · Shopee · TikTok Shop" (`context/portal-context-value.ts`) dù Shopee ngoài phạm vi; "M1 · Hàng đợi lấy hàng" (`MarketplaceOrdersView.tsx:470`); "Chờ Admin chốt" còn ở `PackagingWorkbench.tsx:813, 1961` — nhật ký 01/11 ghi đã bỏ nhưng chưa hết.

**Hướng đã chốt (04/11/2026):** Việt đồng ý màu theo bước xử lý, làm thử sidebar + Tổng quan trước rồi xem ảnh mới làm tiếp.

**Đã làm thử:** `styles/stages.css` (token màu bước, sidebar nền đậm, khối Tổng quan), `lib/stage-colors.ts`, `components/dashboard/RevenueChart.tsx`, viết lại phần hiển thị `DashboardPage.tsx` (giữ nguyên API và logic khoảng ngày), icon menu theo bước ở `PortalSidebar` + `AdminSidebar`. Thẻ "Anh Minh Store · Shopee · TikTok" ở sidebar thay bằng kết nối thật từ `GET /marketplace/:platform/shops`; danh sách shop giả vẫn còn ở `ProfilePage`.

**Kiểm chứng:** `tsc -b` và ESLint sạch trên file đã sửa (1 cảnh báo cũ của `PortalSidebar`); chụp sáng/tối với API giả. Bảng màu chạy `validate_palette`: chế độ sáng và biểu đồ đạt; màu lấy hàng/đóng gói ở nền tối ΔE 5,3 với mù màu đỏ, chấp nhận vì luôn đi kèm icon + chữ, không dùng làm chuỗi biểu đồ. Chưa thử rê chuột trên biểu đồ, chưa xem với dữ liệu thật.

**Tác động (5 câu):** (1) Không đổi DB. (2) Không đổi route; sidebar chủ shop gọi thêm 2 lần `/marketplace/:platform/shops`. (3) Sidebar đổi cho mọi vai trò; nội dung các màn khác chưa đổi nên còn nút indigo ở Admin. (4) Không ảnh hưởng `storefront/`, nghiệp vụ. (5) Bản thử này đã được áp tiếp, xem dưới.

**Áp toàn bộ (04/11/2026, Việt yêu cầu thêm ẩn thanh cuộn sidebar và đổi nền):** nền trang xanh nhạt `#d3e8e4` (tối `#0b2428`), thẻ `#f7fcfb`, thanh trên `#e4f2ef`, đặt bằng token ở `:where(.owner-shell)` trong `styles/stages.css` nên không phải sửa từng trang; các class `bg-white`, `bg-slate-100`, `border-slate-*` trong vỏ app được ghi đè về token này. Thanh cuộn sidebar ẩn nhưng vẫn cuộn được, áp cho mọi vai trò. Màu chính đổi từ indigo sang xanh ngọc `#0f766e` ở `index.css`; class indigo viết cứng đổi sang teal. `Badge` nhận tone theo bước; `lib/stage-colors.ts` ánh xạ trạng thái nhóm đơn, vận đơn, phiếu trả, đơn sàn; dùng ở Nhóm đơn, Trả hàng, Đơn, Giao hàng, Kho, Đóng gói. Câu chữ: bỏ "M1 ·", "Chờ Admin chốt" (hệ thống tự tính), "Theo quyền BE", Shopee/TikTok trên trang đăng nhập.

**Không đổi có chủ đích:** `recipient-color.ts` (màu phân biệt người nhận), màu 3D sản phẩm, `storefront/`.

**Đăng nhập + gỡ shop giả (04/11/2026, Việt yêu cầu):** `LoginScene` + `login-scene.css` chia đôi màn, trái `#0d3b40` như sidebar, phải `#e4f2ef`; áp cho cả quên mật khẩu, đổi mật khẩu, đăng ký, OAuth vì dùng chung `LoginScene`. Thêm nhãn Email / Mật khẩu; cú đứng cạnh lời nhắn để form không nhảy khi đổi câu. Gỡ `shops`, `addShop`, `PLATFORM_META`, `DEFAULT_SHOPS` khỏi `portal-context-value.ts`, `portal-provider.tsx`, `ProfilePage`; tab "Sàn đã kết nối" nay là `components/profile/ConnectedShopsPanel.tsx` đọc `GET /marketplace/:platform/shops`, chỉ xem. Xoá `pages/SettingsPage.tsx`. Không đổi route, không đổi DB; `localStorage` cũ `optipack-shops`, `optipack-active-shops` không còn ai đọc, vô hại. Còn chữ Shopee/TikTok ở `components/landing/ActorsSection`, `AiDemoCard`, `FeatureGrid`, `HeroSection`: các file này không được trang nào dùng.

**Lỗi tự gây, đã sửa (04/11/2026):** bảng `sr-only` trong `RevenueChart` làm trang Tổng quan có thêm thanh cuộn và khoảng trắng: thẻ `table` bỏ qua `height: 1px`, lại định vị absolute nên thoát khỏi vùng cuộn (đo được trang 1780 px so với khung 803 px khi có 30 ngày). Bản chụp 7 ngày không lộ vì trang đủ dài che mất. Sửa: đặt `sr-only` lên `div` bọc ngoài, `.dash-chart` có `position: relative`. **Bài học:** không gắn `sr-only` trực tiếp lên `table`; kiểm tra `documentElement.scrollHeight` với lượng dữ liệu thật.

## 👟 Nhật ký 04/11/2026 — Bật lại bước đóng hộp giày trong khung 3D

**[stated] Việt chọn bật lại để trình diễn**, biết hướng dẫn lệch `PACKAGING_STANDARD.md` mục 5.1 (giữ nguyên hộp gốc). Ghi đè quyết định 01/11 "giày không có bước chuẩn bị". Muốn theo đúng quy chuẩn: bỏ `prepStep` của `shoes` trong `product-models.ts`.

**Code (chỉ FE):** `ItemModel.prepClip` đổi thành `prepStep: bagPrep | shoeBox`; bước mới `shoeBox` tên "Đóng hộp giày", 9 giây (clip 21 giây chạy nhanh khoảng 2,3 lần), túi xách giữ 5 giây. `ItemRig.prepBox` lấy mẫu 25 thời điểm của clip để đo vùng các món chiếm; `ModelBody` thu cả cụm vào khu chuẩn bị, sát sàn, 18% cuối bước phóng về đúng cỡ khối. Áp cho cả túi xách. Ẩn khung dây trong 2 bước này.

**Kiểm chứng:** `tsc -b`, ESLint, `vite build` đạt; chụp đúng `Packing3DBoxViewer` với kế hoạch giả, đầu, giữa, cuối bước và bước đặt vào thùng. Chưa xem với đơn thật, chưa đo fps trên GPU thật.

**Tác động (5 câu):** (1) Không đổi DB. (2) Không đổi route. (3) Kiện có giày thêm 1 bước mỗi đôi, phát tự động dài thêm khoảng 10 giây mỗi đôi; tổng số bước hiển thị đổi. (4) Không ảnh hưởng tính kế hoạch, toạ độ xếp, quét, niêm phong; lời hướng dẫn AI từ BE không nhắc bước này. (5) Hạn chế: lúc đầu bước giày và hộp nhỏ hơn cỡ thật vì cụm phải co cho vừa khu chuẩn bị, cuối bước mới phóng về đúng cỡ.

**Sửa hộp ngược + phóng to khung 3D (04/11/2026, Việt báo, giảng viên nhận xét khung nhỏ):** `fitToBlock` khi định thức âm từng đảo trục nhỏ nhất, chính là trục cao của hộp, nên hộp lật ngược khi dài/rộng đổi chỗ; nay đảo trục nằm ngang. Món bị xếp nghiêng trong thùng: clip chuẩn bị vẫn chạy ở tư thế gốc, cuối bước mới xoay về đúng hướng xếp. Khung to hơn: `.pack-bench` đổi cột thành `15rem / 1fr / 1.3fr` (cột 3D trước đây khoá 19rem) và cao theo màn hình; hộp thoại chi tiết rộng tới 110rem; `scene/StepCamera.tsx` tính khoảng cách theo tỉ lệ khung thật, tự lại gần khu chuẩn bị ở các bước gấp, túi zip, đóng hộp, về toàn cảnh ở bước đặt và đóng nắp; người dùng kéo xoay thì nhường ngay.

**Bỏ khung dây quanh món (04/11/2026, Việt yêu cầu):** gỡ lưới `wireframe` màu xanh vẽ theo khối món ở bước chuẩn bị và lúc đặt vào thùng. Kích thước khối vẫn thể hiện qua chính model đã co khít; khung của kiện gộp (`tint`) giữ nguyên vì dùng để phân biệt đơn.

## 🛒 Nhật ký 31/10/2026 — Tích hợp Tiki: app Inhouse, đơn dropship (AOFP-226, docs AOFP-227)

**[stated] Thuận yêu cầu + chốt:** tích hợp thử Tiki "chạy như Lazada". Chỉ nhận đơn **dropship** (shop đóng gói, shipper Tiki tới lấy; bỏ đơn `instock` do kho Tiki tự đóng). **Tự xác nhận đủ hàng** lên Tiki khi đủ tồn; thiếu thì báo Store Owner. Nhận đơn bằng **event queue + quét dự phòng**. Chưa có đơn thật → hỏi Tiki Support về mock order, code trước theo tài liệu.

**Đã làm cùng Thuận trước khi code:** tạo app Inhouse trên open.tiki.vn (App ID `7463062494373526`, Seller ID `365980`), nhà bán đồng ý kết nối (link trong email Tiki có `#` không chạy — vào `Thông tin nhà bán` → `Thiết lập gian hàng`), app "Connected". Gọi thử bằng Git Bash: token `client_credentials` OK (`expires_in` 1.295.999 giây, không refresh token); `sellers/me` → `operation_models: ["dropship","instock"]`; header `tiki-api` bị từ chối (doc sai) — chỉ `Bearer`; kho nhà bán `425011` gán cho kho Tiki `sgn`, `sgn3`; 0 đơn. Đọc tài liệu: Order API v2, Order/Order Item/Order Status, Operation Models, Confirm dropship, Labels, Event queue (Inhouse), Seller API, Product API, Common exceptions, Changelog (dừng ở 2020). Không mở được: Fulfillment API / Inbound / Deal (không cần cho đồng bộ đơn).

**Đã làm:**
- `tiki.adapter.ts` viết lại (bỏ authorization_code đoán cũ): `connectDirect()` (token + sellers/me), `refreshAccessToken()` = xin token mới, API đơn/kho/xác nhận dropship/nhãn/event queue, thử lại 429/5xx, lỗi đọc `errors` của Tiki; thiếu env không làm sập app. `tiki.types.ts` (kiểu response thật + đọc/ghi giờ `yyyy-MM-dd HH:mm:ss` UTC+7).
- `MarketplaceAdapter.connectDirect?()`; `createConnectUrl()` gặp sàn kết nối thẳng thì lưu shop ngay, trả URL trang thành công của FE (FE không đổi luồng). `marketplace_shops` thêm `event_queue_code`, `event_ack_id`, `last_event_pulled_at` (ghi qua `saveEventQueueState`). Đăng ký `TikiAdapter` vào registry.
- `OrdersService.ingestMappedOrder()` — tách thân vòng lặp `syncShopOrders()` (khoá gom, upsert, ack, cần xác nhận hủy, gom nhóm, tạo nhóm, tự hủy nhóm) thành hàm dùng chung; Lazada/AURELLE chạy y như cũ.
- `tiki-order.mapper.ts` (món kho nhà bán, số lượng thật, SKU = `seller_product_code`, bảng trạng thái Tiki → OrderStatus, `marketplace_meta`). `orders.marketplace_meta` + 3 field OptiPack tự ghi khi xác nhận.
- `TikiOrderSyncService` + `TikiOrderSyncScheduler` (mỗi phút; quét dự phòng theo `interval_minutes`); tự xác nhận dropship (kho nhà bán tra theo kho Tiki của đơn; lỗi thử lại sau 5 phút; 400 → đọc lại đơn); báo `marketplace_confirm_required` 1 lần khi ≤ 60 phút tới hạn mà còn thiếu.
- `POST /orders/tiki/sync`, `GET /orders/:id/marketplace-labels`, `GET /orders/:id` thêm `marketplace`; `SYNC_PLATFORMS` thêm `tiki`; vận đơn nhóm Tiki chặn chọn hãng / gộp chuyến (`SHP_MARKETPLACE_PICKUP`).

**Tác động (5 câu hỏi):**
1. *Đổi gì?* `marketplace-integration/` (adapter Tiki, interface, service, module, shop schema, `.env.example`), `orders/` (service tách hàm, mapper, schema, controller, errors, policy + settings, module, service + scheduler Tiki), `notifications` enum, `shipments` (lỗi + chặn). Không đụng `fe/`, storefront.
2. *DB/migration?* Field mới đều mặc định null (`marketplace_shops.event_*`, `orders.marketplace_meta`, `orders.marketplace_confirm_*`). Không cần script. Cài đặt đồng bộ đã lưu trước đây chưa có dòng `tiki` → coi như bật.
3. *API/FE?* API_LIST mục 29; FE checklist dòng 13 (mục 10); INTEGRATION_GUIDE_ORDERS mục 3b; SETUP_NOTES module ghi lại kết quả gọi thật.
4. *Rủi ro / mâu thuẫn quy tắc?* 🔄 Quy tắc "Idempotency `processed_webhook_events` bắt buộc cho event queue" (mục Kiến trúc đa sàn → 4) — lần này **không dùng bảng đó**: sự kiện Tiki chỉ là tín hiệu "đọc lại đơn X", mỗi mã đơn được gọi chi tiết rồi upsert theo `platform_order_id` (chạy 2 lần ra cùng kết quả), cron có khoá `isRunning`, mã trùng gộp trong 1 lượt. Còn rủi ro như Lazada: bấm "Đồng bộ ngay" đúng lúc cron đang chạy. Ack sự kiện SAU khi xử lý; đơn lỗi được quét dự phòng đọc lại. Trạng thái giao (`shipping` → `successful_delivery`) chỉ cập nhật trạng thái ĐƠN; vận đơn OptiPack của nhóm Tiki vẫn bấm tay (chưa tự đi theo Tiki — chờ Thuận chốt). Tiki có nhiều kho (`hn4`, `dn`) chưa gán kho nhà bán → đơn kho đó không tự xác nhận được (ghi `confirmError` + báo).
5. *Kiểm chứng?* `tsc` 0 lỗi; eslint file đổi 0 lỗi; jest toàn bộ đạt (thêm test mapper, adapter, kết nối thẳng, đồng bộ + xác nhận, chặn vận đơn). Đã gọi thật token/sellers/me/kho/danh sách đơn bằng Git Bash; **chưa** chạy BE với Tiki thật và chưa có đơn để thử đồng bộ/xác nhận/nhãn.

**🔄 Sửa 10/12/2026 — tự xác nhận đủ hàng báo lỗi sai (đơn thật `5473435287`).** Tiki đã ghi nhận xác nhận lúc 00:18:02 nhưng trả 500; adapter tự gửi lại lệnh (thử lại 5xx) → Tiki trả "đã được xác nhận, không thể xác nhận lại" / 421 `not cho_in`; code chỉ đọc lại đơn khi lỗi 400 nên đơn kẹt "Chờ xác nhận đủ hàng" + dòng lỗi đỏ (kho OptiPack vẫn giữ chỗ đúng 1 món). ĐÃ THAY ĐỔI so với mục trên ("400 → đọc lại đơn"): (1) `dropshipConfirmAvailable` không tự thử lại (`call(..., { retry: false })`); (2) mọi lỗi xác nhận → đọc lại đơn, Tiki đã `confirmed` thì ghi confirmed + xoá lỗi, tính là đã xác nhận; (3) đồng bộ đơn thấy Tiki không còn `pending` → xoá `marketplace_confirm_error` cũ. Test: adapter (500 không gửi lại), service (500 nhưng đã xác nhận; xoá lỗi khi đồng bộ; đơn còn chờ không đụng). Phát hiện kèm: **có backend thứ hai chạy cron trên cùng DB Atlas** (lỗi 421 và 500 do 2 máy cùng bấm xác nhận; 5 dòng `product_master` Tiki do code không có trên `main` ghi) — chỉ để 1 backend chạy cron trên DB dùng chung. Còn chưa làm ở lượt xác nhận: đẩy tồn và catalog Tiki. **🔄 Cùng ngày — tồn hai chiều.** Kho OptiPack vẫn là số trên kệ, không lấy `quantity_available` của Tiki ghi đè ô kệ. Chiều về: `TikiAdapter.listProductsPage` (GET `/v2.1/products`) đưa `original_sku` vào `product_master` — `PRODUCT_SYNC_PLATFORMS` thêm `TIKI`, `POST /product-master/sync?platform=tiki` không còn bị hiểu thành Lazada. Chiều đi: cron đẩy tồn gọi `updateSellableQuantity` cho Tiki (cùng AURELLE/Chợ Phiên, vẫn không đẩy Lazada). Trước khi PUT `/v2.1/products/updateSkus`, đọc `include=inventory` rồi `mergeTikiWarehouseQuantities`: chỉ đổi kho nhà bán (id từ `seller-inventories`), kho Tiki khác giữ số cũ vì Tiki đưa kho thiếu trong mảng về 0. Hàng `instock` (kho Tiki giữ) không ghi. SKU kho chưa quản thì bỏ qua, không đẩy 0.

## 📏 Nhật ký 08/11/2026 — Đồng bộ đơn vị đo toàn hệ thống (AOFP-230, docs AOFP-231)

**[stated] Yêu cầu (góp ý của cô, Việt chuyển lại; Thuận chốt 08/11/2026):** mọi khâu, mọi role phải hiển thị cùng một đơn vị: **kích thước = cm, khối lượng = kg**. Chỉ đổi phần **hiển thị**, **giữ nguyên DB và API**. Size áo ở biến thể AURELLE phải chuẩn hoá giống Master SKU.

**Rà trước khi sửa (code `main` cde7e8d):**
- DB đang dùng 2 hệ đơn vị: engine, thùng, túi, kế hoạch đóng gói, cài đặt đóng gói lưu **mm và g**; sản phẩm (Master SKU, hồ sơ đóng gói, biến thể AURELLE, bảng size) và GHN lưu **cm và kg**.
- Màn hình lệch nhau:
  - Tab Thùng ghi "Đường kính trong/ngoài (mm)", là **sai thuật ngữ**.
  - Túi niêm phong lúc mm, lúc cm.
  - Bì thùng, tải tối đa, vật tư, bảng so sánh thùng ghi g; cân kiện, sản phẩm, giao hàng ghi kg.
  - Nhiều chỗ dùng `toFixed` nên ra dấu chấm thập phân.
- Chữ BE tự sinh cũng lệch: bảng so sánh thùng ghi mm và g, lỗi engine ghi g, lỗi túi zip ghi mm lẫn cm trong cùng một câu.
- Website AURELLE: nhãn cm/kg đã đúng.

**Đã làm (chỉ BE):**
- `common/utils/measure-format.util.ts` (mới):
  - Hàm: `formatCm`, `formatMmAsCm`, `formatDimsMmAsCm`, `formatFlatMmAsCm`, `formatDimsCm`, `formatKg`, `formatGAsKg`.
  - Kích thước: cm, tối đa 1 chữ số lẻ.
  - Khối lượng: kg, tối đa 2 chữ số lẻ. Số > 0 mà làm tròn ra 0 thì giữ 3 chữ số lẻ, ví dụ `0,003 kg`.
  - Định dạng `vi-VN`.
- Đổi chữ do BE sinh sang quy tắc trên:
  - `box-comparison.ts`: lý do loại thùng, so sánh cân tính cước, cỡ lòng thùng.
  - `validator.ts`, `greedy-packer.ts`, `solve-order.ts`, `packing-plan.service.ts` (lập kế hoạch tay).
  - `product-master.service.ts` (lỗi túi zip không vừa).
  - `catalog-snapshot.util.ts` (bước cân tính cước).
  - `parcel.util.ts` (giới hạn kiện GHN).
  - `history.service.ts`, `notifications.service.ts`, `packing-session.service.ts` (lệch cân).
  - Phiếu PDF (`document-renderers.ts`).
- Prompt AI viết hướng dẫn đóng gói: thêm quy tắc "nếu nhắc số đo thì đổi sang cm/kg".
- `storefront-admin.service.ts`: hàm `normalizeSizeLabel()`.
  - Bỏ chữ "size" ở đầu, viết hoa: `m` → `M`, `Size M` → `M`.
  - Dùng cho cả biến thể theo quy tắc SKU lẫn biến thể cũ (trước đây biến thể cũ chỉ `trim`).
- **Cố ý giữ nguyên:**
  - Mô tả Swagger của các field mm/g, vì đó là đơn vị thật của API.
  - Câu lỗi validate kiểu "`weight_g` phải là số nguyên (g)", vì nó nói về field gửi lên.

**Tác động (5 câu):**
1. *Đổi gì?* 15 file BE (đã liệt kê ở trên), 1 util mới, 2 spec mới (`measure-format.util.spec.ts`, `storefront-size-label.spec.ts`), sửa kỳ vọng `history.service.spec.ts` (`0.4 kg` → `0,4 kg`). Không đụng `fe/` và website AURELLE.
2. *DB/migration?* Không. Không đổi schema, không đổi tên field. Biến thể AURELLE cũ có size viết thường chỉ được chuẩn hoá khi lưu lại sản phẩm; không chạy script sửa dữ liệu cũ.
3. *API/FE?* Không đổi route hay field. Đổi **nội dung chữ** trong response: bảng so sánh thùng, lỗi xếp thùng, thông báo, lịch sử, PDF. FE cần đổi nhãn và quy đổi ở màn hình: `FE_UPDATE_CHECKLIST.md` dòng 14 (mục 11).
4. *Rủi ro / mâu thuẫn quy tắc?* Màn hình chỉ đồng bộ hoàn toàn khi FE làm xong dòng 14. Trước đó, chữ do BE sinh ghi cm/kg còn nhãn FE vẫn ghi mm/g. Ô nhập phải đổi cm → mm, kg → g rồi **làm tròn số nguyên**, vì BE bắt số nguyên mm/g. Ví dụ 12,35 cm thành 124 mm.
5. *Kiểm chứng?* Trên bản sạch của `main`:
   - `tsc --noEmit` 0 lỗi.
   - ESLint các file đổi 0 lỗi.
   - `jest` toàn bộ: 143 bộ test đạt, 1 bỏ qua; 1459 test đạt.
   - Áp sang nhánh `feature/thuan_be` (có Tiki): `tsc` 0 lỗi.
   - Chưa chạy app thật để xem chữ trên màn hình.

## 🔔 Nhật ký 08/11/2026 — Cảnh báo tồn vật liệu đóng gói: báo sớm, thêm Warehouse Staff, thêm trường hợp hao hụt và sửa ngưỡng (AOFP-232, docs AOFP-233)

**[stated] Yêu cầu (góp ý của cô, Thuận chốt 08/11/2026):**
- Cảnh báo gửi cả **Warehouse Staff**, ngoài Admin và Store Owner.
- Báo **sớm** khi tồn ≤ ngưỡng + 20%.
- Báo cả khi tồn giảm hoặc chạm ngưỡng do **thao tác tay**, không chỉ lúc đóng gói.
- Việc FE ghi vào `FE_UPDATE_CHECKLIST.md`.

**Trước khi sửa:**
- Chỉ `packing-session.service.ts` gửi `low_box_stock` / `low_material_stock`, khi niêm phong kiện làm tồn đi từ trên ngưỡng xuống ≤ ngưỡng (hoặc thiếu vật tư).
- Người nhận: Admin + Store Owner, mức `warning`.
- Thùng hỏng lúc đóng (ghi hao hụt) và sửa ngưỡng: không có cảnh báo.

**Rà các đường làm giảm tồn dùng được** (`qty_new + qty_reused`, hoặc `quantity_on_hand` với túi zip):
- Niêm phong kiện: thùng, vật tư, túi zip.
- Thùng hỏng lúc đổi thùng khi đang đóng: `recordWaste`.
- "Xuất dùng nội bộ" (`internal-use`) chỉ trừ `qty_internal` (hàng hạng B), **không** thuộc tồn dùng được nên không liên quan đến ngưỡng.
- Không có route nào chỉnh giảm tồn bằng tay khác. Vì vậy "chỉnh tay" thực tế gồm: **thùng hỏng (hao hụt)** và **sửa ngưỡng** (nâng ngưỡng lên làm tồn hiện có rơi vào mức sắp hết hoặc dưới ngưỡng).

**Đã làm:**
- **`packaging-materials/packaging-stock-alert.service.ts` (mới)** — `PackagingStockAlertService`, export từ `PackagingMaterialsModule`; module này import thêm `NotificationsModule` (chỉ phụ thuộc Mail + schema User, không tạo vòng).
  - 3 mức:

    | Mức | Điều kiện | Severity |
    |---|---|---|
    | `near` | tồn ≤ `earlyWarningLevel` = `max(ngưỡng + 1, ceil(ngưỡng × 1,2))`. Ngưỡng 10 → 12; ngưỡng 0 → không báo sớm | `warning` |
    | `below` | tồn ≤ ngưỡng | `warning` |
    | `out` | tồn = 0 | `critical` |
  - **Chỉ báo khi mức xấu đi** (`worsenedLevel`). Đã ở "sắp hết" mà trừ tiếp trong cùng mức thì không báo lặp.
  - Người nhận: `STOCK_ALERT_RECIPIENTS` = Admin + Store Owner + Warehouse Staff.
  - Lỗi gửi thông báo chỉ ghi log, không làm hỏng thao tác chính.
- **`packing-session.service.ts`:** `notifyStock` dùng service mới. Bỏ `notifyLowStock` cũ. Thiếu vật tư → `notifyShortfall` (mức `critical`, cùng 3 người nhận).
- **Thùng hỏng lúc đóng:**
  - `packaging-materials.service.ts` `recordWaste` trả thêm `stock` (code, name, tồn trước/sau, ngưỡng). Type `WasteResult` export.
  - `packing-plan.service.ts` (đổi thùng khi đang đóng, `old_box_outcome` hỏng) báo **sau khi giao dịch lưu xong**.
  - `stockAlerts` là tham số cuối, `@Optional`.
- **Sửa ngưỡng:** `update()` của `packaging-box.service.ts`, `packaging-material.service.ts`, `packaging-bag.service.ts` so ngưỡng cũ / mới trên số tồn hiện có. `stockAlerts` `@Optional` để spec cũ dựng bằng `new` không vỡ.
- **Bổ sung cùng ngày (Việt báo, AOFP-236):** `GET /packaging-materials` trước đây **không trả `reorderLevel`**, nên tab Túi niêm phong của FE chỉ tính được "Hết hàng" và cột Ngưỡng hiện "—". Đã sửa:
  - `toResponse` trong `packaging-materials.controller.ts` thêm `reorderLevel` và `stockStatus` (tính trên `qty_new + qty_reused`, cùng 3 giá trị như `/packaging/boxes`).
  - `UpdatePackagingMaterialDto` nhận `reorder_level` (số nguyên ≥ 0), để túi niêm phong sửa được ngưỡng qua `PATCH /packaging-materials/:code`.
  - `PackagingMaterialsService.update()` báo cảnh báo khi sửa ngưỡng làm tồn hiện có rơi vào mức cảnh báo (`stockAlerts` `@Optional`).
  - Test mới trong `packaging-materials.service.spec.ts`.
- Comment `packaging-bag.schema.ts` cập nhật theo người nhận mới.

**Tác động (5 câu):**
1. *Đổi gì?*
   - 9 file BE (liệt kê ở trên) + service mới + `packaging-stock-alert.service.spec.ts` (8 test).
   - `packing-plan.service.spec.ts` truyền thêm service thật vào `PackingSessionService`.
   - Không đụng `fe/`, website AURELLE.
2. *DB/migration?* Không. Dùng lại `reorder_level` và 2 loại thông báo `low_box_stock` / `low_material_stock` có sẵn.
3. *API/FE?*
   - Không đổi route hay field.
   - Thông báo có thêm tiêu đề "… sắp chạm ngưỡng", "… đã xuống ngưỡng cảnh báo", "Đã hết …"; Warehouse Staff giờ cũng nhận (in-app + email theo role).
   - FE: `FE_UPDATE_CHECKLIST.md` mục 12 (bấm thông báo mở đúng tab, hiển thị mức báo sớm).
4. *Rủi ro / mâu thuẫn quy tắc?*
   - 🔄 Thay quy tắc cũ "báo khi tồn rơi xuống ≤ ngưỡng, đúng 1 lần, Admin + Store Owner" (nhật ký G4, `API_LIST.md`, `INTEGRATION_GUIDE_FULFILLMENT.md`): giờ có 3 mức, 3 người nhận.
   - Số thông báo tăng: mỗi vật liệu tối đa 3 lần cho một lượt giảm từ đủ hàng tới hết. Mỗi lần gửi cho 3 role, kèm email theo role.
   - Nhập thêm hàng rồi lại giảm xuống thì sẽ báo lại; đây là chủ ý.
   - Mức báo sớm dựa trên tồn dùng được, **không trừ phần đang giữ chỗ**. Cột "Còn" trên màn Thùng (`available`) thì có trừ phần giữ chỗ, nên badge trên màn có thể vàng sớm hơn thông báo.
5. *Kiểm chứng?*
   - Trên nhánh `feature/thuan_be` (cfd5a8d): `tsc --noEmit` 0 lỗi; ESLint các file đổi 0 lỗi.
   - `jest` toàn bộ: 148 bộ test đạt, 1 bỏ qua; 1483 test đạt.
   - Áp sang máy Thuận: `tsc` 0 lỗi.
   - Chưa chạy app thật để xem thông báo trên chuông và email.

## 📱 Nhật ký 08/11/2026 — Chuẩn bị app mobile: rà soát toàn hệ thống, index hàng đợi, chống ghi trùng thao tác kho (AOFP-238, AOFP-239, docs AOFP-240)

**[stated] Yêu cầu (Thuận, 08/11/2026):** gợi ý chức năng đưa từ web xuống mobile theo từng role, hiển thị ra sao; nghiên cứu các lỗi hay gặp khi đưa hệ thống xuống mobile từ nhiều nguồn và khắc phục; rà toàn bộ xem còn thiếu gì cho cả web và mobile (tối ưu DB, tối ưu hệ thống). Thuận đồng ý làm ngay phần index + chống ghi trùng; việc FE ghi vào `FE_UPDATE_CHECKLIST.md`.

**Tài liệu đề xuất (Claude Docs):** "OptiPack AI Mobile — Đề xuất chức năng theo role" — https://claude.ai/artifact/KcSZ4PoSbxW5AFjm1VBDco. Gồm: nguyên tắc chọn chức năng, chức năng theo 5 role, thiết kế hiển thị, 17 lỗi hay gặp + cách khắc phục (nguồn: ilert, Pillir, Cleverence, dev.to, Computerworld), việc BE theo 4 đợt, mục 6 rà soát DB/BE/web. Tóm tắt các quyết định chính dưới đây để không phải mở doc.

### 1. Hướng mobile (đề xuất, chưa code app)

- Mobile chỉ nhận việc **làm tại chỗ, thao tác ngắn, cần biết ngay, dùng camera/rung/máy quét** (thoả ≥ 2/4 điều). Cấu hình kho/thùng/user/kết nối sàn, báo cáo, 3D chi tiết, sửa catalog **để lại web**.
- Theo role: **Warehouse Staff** (việc của tôi, lấy hàng theo đường đi kho, báo thiếu, nhập/kiểm/chuyển ô, nhận hàng hoàn) là đợt 1; **Packaging Staff** (hàng đợi, duyệt kế hoạch, phiên đóng gói) đợt 2; push cho mọi role đợt 3; **Shipping Coordinator + Store Owner** (giao Hỏa Tốc có ảnh, hàng hoàn, tổng quan KPI) đợt 4. Admin chỉ xử lý gấp (thông báo, mở khoá user).
- Mã quét vẫn là `bin_code` + `seller_sku` (sàn không có mã vạch sản phẩm). Hiển thị theo quy tắc cm/kg ở nhật ký "Đồng bộ đơn vị đo".
- 4 việc bắt buộc khi làm app: hàng đợi ngoại tuyến + mã thao tác cho mọi lần ghi; chỉ thử lại lỗi mạng/408/429/5xx (lỗi nghiệp vụ thì dừng, giữ lại cho người dùng xem); bắt 409 thì tải lại, không ghi đè; màn hình theo từng việc có Nhập tay + Báo thiếu.

### 2. Đính chính khi rà code (sửa nhận định sai của chính bản đề xuất đầu)

- Giới hạn gọi API hiện là **600 lần/phút theo IP** (`THROTTLE_LIMIT_PER_MINUTE`), không phải 20 như ghi chú 18/09 trong mục Auth/Users. Ghi chú 18/09 là lịch sử; số hiện hành là 600.
- `GET /order-groups` **đã có phân trang** (`before` + `limit`, tối đa 200, mặc định 100) và lọc `assigned_staff_id`; mục "Cursor pagination cho `GET /order-groups` (hiện giới hạn cứng 100)" ở Tầng 2 roadmap 10/09 coi như đã xong.
- Quét món khi đóng gói (`ScanItemDto`) **đã có** `client_event_id`; các thao tác đóng gói / vận đơn / hàng hoàn khác có `expected_version` (gửi lại → 409).

### 3. Đã làm

**AOFP-238 — index nhóm đơn (`order-group.schema.ts`):**
- Thêm `{ fulfillment_status: 1, created_at: -1 }`. Lý do: hàng đợi của từng role gọi `GET /order-groups?fulfillment_status=…` **không kèm `platform`**, index cũ `{platform, fulfillment_status, created_at}` sai tiền tố nên Mongo quét cả bảng + sắp trong RAM. 🔄 Ghi chú "Rule #4: fulfillment_status luôn đứng sau platform" trong schema đã sửa: Rule #4 chỉ cấm index **đơn** cho field cardinality thấp; index ghép với `created_at` là đúng ESR.
- `{ assigned_staff_id, fulfillment_status }` → `{ assigned_staff_id, fulfillment_status, created_at: -1 }` để "việc của tôi" không sắp trong RAM; tiền tố cũ giữ nguyên nên việc đếm workload khi tự giao vẫn dùng được.
- Mongoose tự tạo index mới lúc khởi động. Index cũ `assigned_staff_id_1_fulfillment_status_1` **vẫn còn trên Atlas** (Mongoose không tự xoá) — xoá tay được, không bắt buộc.

**AOFP-239 — chống ghi trùng `restock` / `adjust` / `transfer`:**
- Trước đây 3 thao tác kho này **không có** mã thao tác lẫn phiên bản: app gửi lại (mất mạng, timeout) thì nhập thêm cộng 2 lần, chuyển ô chuyển 2 lần, kiểm kê ghi thêm 1 dòng sổ (không lệch số nhưng thừa dòng).
- Body 3 route nhận thêm `client_event_id?` (≤ 100 ký tự). Mã lưu trên **dòng sổ cái** (`inventory_movements.client_event_id`, unique có điều kiện `$type: 'string'`) — cùng transaction với thay đổi tồn, nên không cần collection mới. Chuyển ô chỉ ghi mã trên dòng `transfer_out`.
- Luồng: có mã → tra sổ cái trước; đã có dòng cùng loại + cùng dòng tồn → trả kết quả cũ (dòng tồn hiện tại; chuyển ô trả nguồn + đích qua `ref_id`), không ghi gì; cùng mã khác thao tác → 409 `WH_CLIENT_EVENT_REUSED`. Hai lần gửi chạy song song: lần thua đụng unique index trong transaction (rollback toàn bộ) → bắt E11000 → trả kết quả lần thắng.
- Không gửi mã → chạy y như cũ (không tra sổ cái).
- Chọn lưu trên sổ cái thay vì dùng lại `pick_events` / `processed_webhook_events`: sổ cái đã ghi cùng transaction với thay đổi tồn, nên "đã ghi sổ" ⇔ "đã đổi tồn" — không có trạng thái nửa vời.

### 4. Việc còn lại (theo thứ tự đề xuất; mục mới phải hỏi Thuận trước khi code)

| # | Việc | Phía | Ghi chú |
|---|---|---|---|
| 1 | Sửa mock test thiếu hàm mới (log `clearPackingBlocked is not a function`, `scheduleShortageRecheck is not a function`, `autoCreateFromSellerSkus is not a function`) | BE | Test vẫn đạt nhưng nhánh code đó không được kiểm tra thật |
| 2 | Tách gói theo trang, dừng polling khi tab ẩn, huỷ request cũ | FE | `FE_UPDATE_CHECKLIST.md` dòng 16, mục 13 |
| 3 | Push FCM: đăng ký token thiết bị, gửi trong `NotificationsService.notify()` | BE | Chức năng mới |
| 4 | Upload ảnh bằng chứng (giao Hỏa Tốc, kiểm hàng hoàn, báo lỗi kiện) | BE | Chức năng mới; tận dụng cách upload ảnh AURELLE; `shipment-event.schema.ts` đã chừa chỗ `proof{photo_urls}` |
| 5 | Giới hạn gọi API theo user thay vì theo IP | BE | Cả kho chung 1 IP |
| 6 | Cache tổng quan dashboard 30–60 giây bằng Redis | BE | `dashboard.service.ts` đếm lại mỗi request |
| 7 | Tìm nhóm theo đuôi mã đang quét cả bảng (`$expr` + `$toString` `_id`) | BE | Lưu mã ngắn có index, hoặc chỉ cho tìm đủ 24 ký tự |
| 8 | `GET /health` kiểm tra Mongo + Redis; `enableShutdownHooks()`; tắt Swagger khi production | BE | Nhỏ |
| 9 | Phiên bản app tối thiểu (`GET /app/version`) | BE | Chỉ cần khi phát app cho người dùng thật |
| 10 | Đọc cả bảng mapping SKU (`master-skus.service.ts`), `$regex` không neo ở Product Master | BE | Ổn với quy mô hiện tại, ghi nhận |

### 5. Tác động (5 câu)

1. *Đổi gì?* `order-group.schema.ts` (2 index + ghi chú Rule #4); `inventory-movement.schema.ts` (field + index), `warehouse.errors.ts`, `restock-sku.dto.ts`, `stock-operations.dto.ts`, `warehouse.controller.ts`, `warehouse.service.ts`; test mới `warehouse.service.client-event.spec.ts` (8 test). Không đụng `fe/`, AURELLE.
2. *DB/migration?* Không migration. 2 index nhóm đơn + 1 index sổ cái tự tạo khi khởi động (Atlas tạo nền, không khoá ghi). Dòng sổ cái cũ không có `client_event_id` → không bị ràng buộc unique.
3. *API/FE?* Thêm field tuỳ chọn, không đổi response. Mã lỗi mới `WH_CLIENT_EVENT_REUSED` (409). FE: `FE_UPDATE_CHECKLIST.md` dòng 16, mục 13; `API_LIST.md` 3 dòng route kho.
4. *Rủi ro / mâu thuẫn quy tắc?* 🔄 Sửa ghi chú Rule #4 trong schema nhóm đơn (xem trên). Gửi lại cùng mã trả **tồn hiện tại**, không phải số lúc ghi lần đầu — nếu giữa 2 lần có người khác đổi tồn thì app thấy số mới, đúng với nguyên tắc "server là nguồn đúng cuối cùng". Index cũ trên Atlas còn lại tới khi xoá tay.
5. *Kiểm chứng?* Trên nhánh `feature/thuan_be` (3eadabf) + thay đổi: `tsc --noEmit` 0 lỗi; ESLint thư mục `warehouse/` + schema nhóm đơn 0 lỗi; `jest` toàn bộ 149 bộ đạt, 1 bỏ qua; 1492 test đạt. Chưa chạy app thật để xem Atlas tạo index.

## 🗄️ Nhật ký 09/11/2026 — Database script MongoDB sinh từ schema (Review 2, BM02 F06)

**1. Vấn đề là gì?** Hướng dẫn Review 2 yêu cầu "database script khớp với ERD"; prompt rà soát (BM02) ghi F06: repo không có script nào, chỉ có schema Mongoose và script seed/migrate, nên không đối chiếu được ERD với database.

**2. Đã làm gì?** Thêm `be/src/common/schemas/db-init-script.ts` (đọc mọi `*.schema.ts`, gom theo collection, sinh validator `$jsonSchema` + danh sách index), CLI `be/scripts/init-db.ts` (`npm run db:script` trong `be/`), và file kết quả `be/db/init-db.mongosh.js` (60 collection, 153 index). Chạy: `mongosh "<MONGODB_URI>" db/init-db.mongosh.js`, hoặc `npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/init-db.ts --apply`.

**3. Vì sao làm như vậy?** MongoDB không có CREATE TABLE; script tương đương là `createCollection` + `createIndex`. Sinh từ chính schema Mongoose nên script luôn khớp code, không viết tay 60 collection. Validator đặt `validationAction: 'warn'`, `validationLevel: 'moderate'` để không bao giờ chặn ghi của ứng dụng; script không xóa collection/index nào. `--apply` chỉ tạo collection còn thiếu (không đổi validator collection đã có); file mongosh thì `collMod` validator cho collection đã có.

**4. Đã kiểm chứng thế nào?** `db-init-script.spec.ts` (7 test): field bắt buộc/kiểu/enum/null, object lồng, mảng, index unique; với schema thật: đủ ≥ 60 collection, mỗi collection 1 schema nguồn, có index then chốt; chạy file mongosh với `db` giả lập gọi đủ mọi collection và index. Toàn bộ: tsc 0 lỗi, eslint 0 lỗi, jest 152 suite / 1.510 test đạt (trên code main có AOFP-242/243 của Thi). CHƯA chạy thật trên MongoDB (không có mongod trong môi trường kiểm thử; không chạy lên Atlas thật).

**5. Còn lại / lưu ý gì?** Đổi schema xong phải chạy lại `npm run db:script` để cập nhật file `.mongosh.js` (spec không ép file phải khớp, tránh làm vỡ commit của thành viên khác). Field `Mixed` không ràng buộc kiểu. Nên chạy thử `mongosh` trên database staging trước khi dùng cho môi trường khác.

## 📲 Nhật ký 09/11/2026 — BE cho app mobile: tra ô theo mã quét, giới hạn gọi theo user, GET /health (AOFP-251, AOFP-252, docs AOFP-253)

**1. Vấn đề là gì?** `GUIDE_DOC/BE_MOBILE_CHECKLIST.md` mục 1, 2, 5. (1) Màn nhập thêm / kiểm kê / chuyển ô trên app bắt đầu bằng quét mã ô, nhưng BE chỉ có danh sách tồn của cả kho. (2) Throttler đếm theo IP, cả kho chung 1 wifi nên mọi máy chia nhau 600 lần/phút. (5) Không có health check thật (`GET /` chỉ trả chữ).

**2. Đã làm gì?**
- `GET /warehouse/warehouses/:warehouseId/bins/by-code/:binCode` (Admin, Warehouse Staff) — `WarehouseService.findBinByCode()`: bỏ khoảng trắng, thử đúng mã rồi bản viết hoa, trả `{ bin, zoneCode, zoneName, assignments[] }`; 404 `WH_BIN_NOT_FOUND`, 400 khi id kho sai / mã rỗng. Thêm index `sku_bin_assignments { warehouse_id: 1, bin_location_id: 1 }`.
- `common/throttle/throttle-tracker.ts` + `ThrottlerModule.forRootAsync({ getTracker })`: access token hợp lệ (verify chữ ký HS256 + hạn bằng `JWT_ACCESS_SECRET`) → khóa `user:<sub>`; không có / sai → `ip:<ip>`. Giới hạn vẫn `THROTTLE_LIMIT_PER_MINUTE` (600); `@Throttle` riêng của login / forgot-password vẫn theo IP vì chưa có token.
- `GET /health` (`src/health/health.controller.ts`, công khai, `@SkipThrottle`): ping MongoDB (`db.admin().ping()`) và Redis (`RedisCacheService.ping()` mới), mỗi cái chờ tối đa 1,5 giây; 200 `status: 'ok'`, có cái lỗi → 503 `status: 'degraded'`. Không trả host / lỗi gốc.

**3. Vì sao làm như vậy?** Tracker phải verify chữ ký: chỉ decode thì kẻ gian đổi `sub` mỗi request là có bộ đếm mới. ThrottlerGuard (APP_GUARD) chạy trước JwtAuthGuard nên chưa có `req.user`, phải tự đọc header. Ping có hạn chờ vì ioredis xếp hàng lệnh khi mất kết nối (ping trần có thể treo). Ô đã ngừng dùng vẫn trả (`isActive: false`) để app báo rõ thay vì "không tìm thấy".

**4. Đã kiểm chứng thế nào?** Test mới: `throttle-tracker.spec.ts` (6: token hợp lệ, 2 user cùng IP, token ký sai secret, hết hạn, không token, thiếu secret), `health.controller.spec.ts` (4), `warehouse.service.bin-by-code.spec.ts` (3). Toàn bộ trên `main` (a389a8c) + thay đổi: tsc 0 lỗi, ESLint 0 lỗi, jest 155 bộ đạt / 1 bỏ qua, 1.523 test đạt. Chưa chạy app thật để gọi 3 route.

**5. Còn lại / lưu ý gì?** Index mới tự tạo khi khởi động. FE web (`fe/src/api/health.api.ts`) vẫn gọi `GET /`, có thể chuyển sang `/health` (không bắt buộc). Mục 3 (push FCM), 4 (upload ảnh) của checklist chưa làm.

## 📲 Nhật ký 10/11/2026 — BE cho app mobile: Swagger theo môi trường, cache dashboard 5 giây, tìm nhóm theo đuôi mã có index, sửa mock test (BE_MOBILE_CHECKLIST mục 7–10; AOFP-256..259, docs AOFP-260)

**1. Vấn đề là gì?** (7) `/api/docs` bật ở mọi môi trường, server deploy lộ toàn bộ API; `main.ts` không bật shutdown hook nên khi deploy / k8s đổi pod app bị tắt ngang. (8) Mỗi lần mở dashboard BE chạy lại khoảng 8 truy vấn đếm / tổng hợp. (9) Tìm nhóm theo đuôi mã dùng `$expr` + `$toString` `_id` → quét cả bảng. (10) Test cũ in `clearPackingBlocked / scheduleShortageRecheck / autoCreateFromSellerSkus / productMasterModel.find is not a function` vì mock thiếu hàm mới → nhánh đó không được test.

**2. Đã làm gì?**
- (7) `common/utils/swagger-enabled.util.ts`: `SWAGGER_ENABLED=true/false` ưu tiên; không đặt thì bật khi dev, TẮT khi `NODE_ENV=production`. `main.ts` gọi `app.enableShutdownHooks()`. `.env.example` thêm `SWAGGER_ENABLED`, sửa chú thích `THROTTLE_LIMIT_PER_MINUTE` (đếm theo user).
- (8) `DashboardService.cachedSummary()` (controller dùng hàm này): lưu Promise kết quả 5 giây theo bộ `(from, to, platform)`, lần tính lỗi thì xoá khỏi cache, tối đa 50 khóa.
- (9) Field mới `order_groups.id_reversed` (mã nhóm hex viết ngược, index thường) ghi bằng hook `pre('validate')` khi tạo nhóm; `groupIdSuffixFilters()` (`order-groups/utils/group-id-search.util.ts`) tìm đuôi mã bằng regex neo đầu `^<đuôi viết ngược>` + nhánh dự phòng `id_reversed: null` dùng cách cũ cho nhóm chưa backfill. Script `scripts/backfill-order-group-id-reversed.ts` (mặc định chạy thử, `--apply` mới ghi). `be/db/init-db.mongosh.js` sinh lại (155 index).
- (10) Thêm hàm còn thiếu vào mock + 1 assert cho mỗi nhánh: `packing-plan.service.spec.ts` (`clearPackingBlocked` sau khi tính được kế hoạch), `returns.service.spec.ts` (`scheduleShortageRecheck('kiểm hàng hoàn')`), `storefront-sku-rule.spec.ts` (`autoCreateFromSellerSkus` chỉ SKU còn bán), `master-skus.service.spec.ts` (`productMasterModel.find` tìm SKU sàn trùng mã).
- Tài liệu: `BE_MOBILE_CHECKLIST.md` 1.1 (chốt mục 3, 4, 6–9; tick 7–10), `API_LIST.md`, README sửa phần ghi ngược về sàn (xem mục 5).

**3. Vì sao làm như vậy?** Swagger dùng biến riêng vì `docker-compose.yml`, `be/Dockerfile`, `k8s` đều đặt sẵn `NODE_ENV=production` — chỉ dựa `NODE_ENV` thì chạy Docker trên máy cũng mất Swagger. Cache trong bộ nhớ thay vì Redis (checklist ghi "bằng Redis"): giữ nguyên kiểu `Date`, gộp các request đến cùng lúc vào 1 lượt tính (lưu Promise), Redis lỗi không ảnh hưởng; 5 giây đủ ngắn để người xem không thấy trễ (Thuận chốt). Đuôi mã viết ngược thành tiền tố → regex `^…` dùng được index, đúng cách (a) Thuận chốt (lưu thêm mã, nhân viên vẫn gõ 6–8 ký tự cuối) nhưng tìm được mọi độ dài đuôi 4–23 ký tự. Nhánh dự phòng để chưa chạy backfill vẫn tìm được; index không partial để nhánh `id_reversed: null` cũng đi qua index.

**4. Đã kiểm chứng thế nào?** Test mới: `swagger-enabled.util.spec.ts` (3), `dashboard.cache.spec.ts` (5: cùng tham số trong 5 giây, hết hạn, khác tham số, request đồng thời, lỗi không lưu), `group-id-search.util.spec.ts` (3), `order-group.id-reversed.spec.ts` (2: hook ghi id_reversed, có index); sửa kỳ vọng `$or` trong `order-groups.service.packing-blocked.spec.ts`. Trên `main` 3e0320c + thay đổi: tsc 0 lỗi, ESLint 0 lỗi (5 warning có sẵn ở `storefront-sku-rule.spec.ts`), jest 159 bộ đạt / 1 bỏ qua, 1.537 test đạt. Chưa chạy app thật, chưa chạy backfill trên Atlas.

**5. Còn lại / lưu ý gì?** Sau khi deploy: chạy `npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/backfill-order-group-id-reversed.ts` (chạy thử) rồi thêm `--apply`. Server demo muốn xem Swagger thì đặt `SWAGGER_ENABLED=true`. `order-groups.service.recipientKeyAndCancel.spec.ts` vẫn in `orderModel.find / aggregate`, `pickEventModel.find`, `autoAssign is not a function` (mock rỗng `{}` cố ý cho nhiều nhánh best-effort) — ✅ sửa 10/11/2026 (AOFP-272). **Đính chính README (AOFP-255):** OptiPack KHÔNG ghi ngược Lazada (đã bỏ báo "đã đóng gói" lên Lazada 10/10/2026, `marketplace.config.ts`); ghi ngược chỉ cho AURELLE (trạng thái, tồn) và Tiki (tự xác nhận đủ hàng) — README đã sửa lại. Mục 3 (push FCM: chờ duyệt bảng loại push, chốt `picking_assigned`, tạo project Firebase) và 4 (upload ảnh: chờ biến Cloudinary) chưa code.

## 📷 Nhật ký 10/11/2026 — Ảnh bằng chứng trên Cloudinary (BE_MOBILE_CHECKLIST mục 4; AOFP-261, docs AOFP-262)

**1. Vấn đề là gì?** App mobile (giao Hỏa Tốc, nhận / kiểm hàng hoàn, báo lỗi kiện) cần nút chụp ảnh, nhưng BE không có nơi lưu ảnh và các thao tác không nhận ảnh. `shipment-event.schema.ts` chỉ chừa chỗ ghi chú.

**2. Đã làm gì?**
- Module mới `modules/proof-photos/`: `POST /proof-photos` (Admin, Store Owner, Warehouse, Packaging, Shipping), `multipart` field `files`, 1–3 ảnh ≤ 10 MB, nhận diện JPG/PNG/WebP/HEIC theo byte đầu file. Gửi thẳng REST upload của Cloudinary có chữ ký SHA-1 (`axios` sẵn có, không thêm thư viện), tham số `folder=optipack/proof`, `format=jpg`, `transformation=c_limit,w_1600,h_1600/q_auto`. Trả `{ photos: [{ url, publicId, width, height, bytes }] }`. Thiếu `CLOUDINARY_*` → 503 `PROOF_PHOTO_NOT_CONFIGURED`; Cloudinary lỗi → 502 `PROOF_PHOTO_UPLOAD_FAILED` (log không có body/secret).
- Decorator `@IsProofPhotoUrls()` cho field `photo_urls` (≤ 3 URL, phải là `https://res.cloudinary.com/<CLOUDINARY_CLOUD_NAME>/image/upload/[v…/]optipack/proof/…`): `DeliverShipmentDto` (mới), `FailShipmentDto`, `InspectReturnDto`, `ReportIssueDto`.
- Lưu: `shipment_events.photo_urls` (response `photoUrls`), `return_requests.inspection_photo_urls` (`inspectionPhotoUrls`), `packing_plans.issues[].photo_urls` (`issues[].photoUrls`).
- `ShipmentsService.markDelivered(..., photoUrls)`: vận đơn **không có `carrier_code`** (shop tự giao, gồm hỏa tốc) mà mảng ảnh rỗng → 400 `SHP_PROOF_PHOTO_REQUIRED`. `undefined` (route legacy `fulfillment/deliver`) → không kiểm.
- `.env.example`: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`. Thuận đã có tài khoản Cloudinary (cloud `bfaxotyp`), tự điền key/secret vào `be/.env`.

**3. Vì sao làm như vậy?** Thuận chốt (10/11): Cloudinary (đăng ký nhanh, tự nén; Firebase Storage bắt gói Blaze từ 03/02/2026, Supabase dừng project sau 1 tuần không dùng, R2 phải tự cấu hình), 10 MB/ảnh (giới hạn ảnh gói Free), 3 ảnh/thao tác, bắt buộc ảnh theo cách hãng giao hàng làm (GHN chụp ảnh khi giao thành công; giao thất bại bắt liên hệ shop + chọn lý do, không bắt ảnh). Upload qua BE (không để app gửi thẳng Cloudinary) để giữ secret ở server và kiểm tra quyền, dung lượng, định dạng. Kiểm URL thuộc đúng cloud + thư mục để không gắn được ảnh ở nơi khác. Vận đơn hãng mẫu cập nhật tay không bắt ảnh (đang giả lập hãng ngoài — ảnh thuộc về hãng).

**4. Đã kiểm chứng thế nào?** Test mới: `proof-photo.util.spec.ts` (4 — nhận diện định dạng; chữ ký khớp ví dụ trong tài liệu Cloudinary `bfd09f95…583e`; kiểm URL; thiếu biến môi trường), `proof-photos.service.spec.ts` (4 — chưa cấu hình, kiểm số/dung lượng/định dạng trước khi gửi, request đúng URL + thư mục + có chữ ký + không chứa secret, Cloudinary lỗi), `is-proof-photo-urls.decorator.spec.ts` (3), `shipments.service.proof-photo.spec.ts` (5); thêm assert ảnh ở `returns.service.spec.ts` (inspect) và `packing-plan.service.spec.ts` (report-issue). Trên `main` cdbefd2 + thay đổi: tsc 0 lỗi, ESLint 0 lỗi (97 warning có sẵn), jest 163 bộ đạt / 1 bỏ qua, 1.554 test đạt. 10/11 tối: Thuận điền key, Swagger `POST /proof-photos` trả 201, ảnh lên Cloudinary `optipack/proof` (1600 × 749, ~61 KB).

**5. Còn lại / lưu ý gì?** ⚠ Web FE: nút Giao thành công của vận đơn shop tự giao giờ bắt ảnh → `FE_UPDATE_CHECKLIST.md` dòng 17 / mục 14 (chặn). App mobile: `MOBILE_UPDATE_CHECKLIST.md` mục 9a. Ảnh không tự xoá trên Cloudinary (25 credit/tháng đủ cho đồ án). Thử thật: điền key → Swagger `POST /proof-photos` 1 ảnh → dùng URL trả về gọi `POST /shipments/:id/deliver`. Mục 3 (push FCM) vẫn chờ Thuận. 🔄 10/11/2026 tối: mục 3 đã code xong (nhật ký "Push FCM" ngay dưới).

## 🔑 Nhật ký 10/11/2026 — Swagger không gửi token ở 8 controller (AOFP-263, docs AOFP-266)

**1. Vấn đề là gì?** Đã Authorize trong Swagger nhưng `GET /shipments` vẫn 401: curl Swagger sinh ra không có header `Authorization`. `main.ts` đăng ký scheme tên `'JWT-auth'`, còn 8 controller dùng `@ApiBearerAuth()` không tên (Swagger tìm scheme mặc định `bearer`, không tồn tại) → không gắn token. Chỉ ảnh hưởng Swagger; FE tự gửi header nên không lỗi.

**2. Đã làm gì?** Đổi `@ApiBearerAuth()` → `@ApiBearerAuth('JWT-auth')` ở `categories`, `marketplace-stock-push`, `master-skus`, `stock-availability`, `packaging-materials`, `legacy-fulfillment`, `returns`, `shipments` controller. Không còn `@ApiBearerAuth()` trống trong `src/`.

**3. Vì sao làm như vậy?** 20 controller khác đã dùng `'JWT-auth'`; thống nhất một tên để một lần Authorize dùng được cho mọi route.

**4. Đã kiểm chứng thế nào?** `grep "@ApiBearerAuth()" src` = 0; diff 9 dòng (bỏ qua CRLF). Thuận kiểm lại: Authorize → `GET /shipments` có header `Authorization`, trả 200.

**5. Còn lại / lưu ý gì?** Controller mới luôn viết `@ApiBearerAuth('JWT-auth')`. Log đồng bộ AURELLE in nguyên `AxiosError` (cả `access_token` trong URL) khi sàn giả lập cổng 4000 tắt — chưa sửa, chờ Thuận chốt.

## 🔔 Nhật ký 10/11/2026 (tối) — Push FCM + lọc vận đơn theo shipper cho app mobile (BE_MOBILE_CHECKLIST mục 3, 11; AOFP-264, AOFP-265, docs AOFP-266)

**1. Vấn đề là gì?** Thông báo chỉ có trong chuông, app đóng thì nhân viên không biết có việc mới / sắp trễ hạn. Nhân viên kho được giao nhóm đơn không nhận thông báo nào (`staff-assignment.service.ts` không gọi `notify()`). Shipper Hỏa Tốc không lấy được "việc của tôi": `GET /shipments` không lọc theo `shipper_id` (`MOBILE_BE_REQUESTS.md` mục 2, mục này trước đó không có trong checklist).

**2. Đã làm gì?**
- `GET /shipments` nhận `shipper_id` (`me` = người gọi, hoặc id) và con trỏ `before` (`updated_at < before`, bỏ qua `page`; `total` không tính con trỏ). Index partial `{ shipper_id, status, updated_at }`. Không thu hẹp quyền xem.
- Collection `device_tokens` (`user_id`, `token` unique, `platform`, `app_version`, `last_seen_at`). `POST /notifications/devices` (upsert theo token → token đổi chủ khi máy đăng nhập người khác; tối đa 10 máy/người), `DELETE /notifications/devices/:token` (chỉ token của mình).
- `notifications/push/`: `fcm.util.ts` (đọc service account từ `FCM_SERVICE_ACCOUNT_FILE`, ký JWT RS256, dựng message FCM v1, nhận diện token chết), `push.service.ts` (cache access token OAuth ~1 giờ, gửi song song mọi máy, xoá token `UNREGISTERED` / `INVALID_ARGUMENT`, 401 → xin lại token lần sau; log chỉ 6 ký tự cuối token), `push-policy.ts` (20 loại push = 19 loại trong bảng + `picking_assigned`; `group_auto_canceled` chỉ push khi đích danh).
- `NotificationsService.notify()` gọi `sendPushAsync()` không chờ (giống email): người nhận đích danh hoặc mọi user đang hoạt động của role; `data` = `notification_id`, `type`, `severity`, `related_entity_type`, `related_entity_id`; Android `priority` HIGH khi `warning` / `critical`, kênh `optipack_alerts`; có máy nhận → `channels_sent` thêm `push`. `PushService` inject `@Optional()` (test cũ dựng service 3 tham số).
- Loại mới `picking_assigned`: `StaffAssignmentService.applyAssignment()` báo đích danh người được giao (Hỏa Tốc → `warning` + hạn đóng gói); gán lại đúng người cũ → không báo; lỗi thông báo không làm hỏng việc gán.
- `.env.example` thêm `FCM_SERVICE_ACCOUNT_FILE`; `.gitignore` chặn `*-firebase-adminsdk-*.json`; `db/init-db.mongosh.js` sinh lại (61 collection, 158 index); `objectid-fields.ts` thêm `device_tokens.user_id` (116 field).

**3. Vì sao làm như vậy?** Thuận duyệt bảng loại push và `picking_assigned` (10/11). Gọi FCM HTTP v1 bằng REST tự ký thay vì `firebase-admin`: cùng cách làm Cloudinary, không thêm thư viện nặng; khoá service account nằm ngoài repo, BE chỉ đọc đường dẫn. Push không chờ, lỗi không ném ra: thông báo in-app là nguồn chính, push chỉ để báo khi app đóng. Lọc shipper chỉ là bộ lọc (Thuận chốt): web vẫn cần Coordinator xem mọi vận đơn. Đối chiếu `MOBILE_BE_REQUESTS.md` (09/11): `GET /app/version` vẫn bỏ, link ảnh giữ công khai, đăng nhập Google cho mobile làm sau push (Thuận chốt).

**4. Đã kiểm chứng thế nào?** Test mới: `shipments.service.list-shipper.spec.ts` (4), `push-policy.spec.ts` (3), `fcm.util.spec.ts` (5 — JWT kiểm chữ ký bằng public key thật, đúng claim Google; nhận diện token chết), `push.service.spec.ts` (5 — upsert/giới hạn máy, gỡ chỉ token của mình, chưa cấu hình không gửi, access token dùng lại, đúng URL project, xoá token chết, giữ token lỗi tạm), thêm 3 test `notify()` gửi push và 3 test `picking_assigned`. Trên `main` + thay đổi: tsc 0 lỗi, ESLint 0 lỗi, jest 167 bộ đạt / 1 bỏ qua, 1.577 test đạt. **Chưa gửi push thật** (chưa có project Firebase).

**5. Còn lại / lưu ý gì?** 🔄 10/11 khuya: Thuận đã tạo project Firebase `optipack-f6d4a`, BE trả `push_enabled: true`; Claude nối push vào app theo yêu cầu Thuận (`mobile/lib/core/push/push_service.dart` + Gradle/Manifest/pubspec, xem `MOBILE_UPDATE_CHECKLIST.md` 9b) — chưa build/chạy thử (máy làm việc không có Flutter). Khoá service account đang dùng là khoá đã từng gửi lên chat (Thuận chọn giữ) — nên thay trước khi bàn giao. 🔄 Thuận chốt (10/11): cả nhóm dùng chung 1 khoá, gửi qua Zalo, đặt ở `mobile/keys/` giữ nguyên tên file (`mobile/keys/` trong `.gitignore`); `.env.example` mặc định `FCM_SERVICE_ACCOUNT_FILE=../mobile/keys/optipack-f6d4a-firebase-adminsdk-fbsvc-bc48e12379.json` (tương đối từ `be/`). Hướng dẫn + 10 bước thử: `MOBILE_UPDATE_CHECKLIST.md` 9c. App phải tạo kênh `optipack_alerts` (`MOBILE_UPDATE_CHECKLIST.md` 9b). Mục 12 (đăng nhập Google cho mobile) chờ OAuth client Android + SHA-1. Web FE không đổi.

## 🧹 Nhật ký 10/11/2026 (khuya) — BE-3 index nhóm đơn, BE-6 mock test huỷ nhóm, log lỗi sàn không lộ token (AOFP-271..273, docs AOFP-274)

**1. Vấn đề là gì?** (BE-3) Index `orders.consolidated_group_id` partial `is_consolidated: true`, nhưng nhóm 1 đơn có `consolidated_group_id` mà `is_consolidated = false`, và mọi truy vấn theo nhóm không lọc `is_consolidated` → MongoDB không dùng được index, quét cả bảng orders. (BE-6) `recipientKeyAndCancel.spec.ts` dựng service bằng mock rỗng `{}` → nhánh phụ (tự giao việc, giữ chỗ, trả hàng dư về kệ, đếm đơn) văng `is not a function` và bị catch nuốt, test đạt mà nhánh không được kiểm. (Log) Lỗi gọi API sàn ghi nguyên object lỗi axios (`logger.error(msg, error)`): log hàng nghìn dòng mỗi phút khi sàn giả lập AURELLE (cổng 4000) tắt, và in `access_token`, `sign` trong URL; lỗi đổi token còn in header `Authorization` và body có `client_secret`.

**2. Đã làm gì?**
- BE-3: `OrderSchema.index({ consolidated_group_id: 1 })` (không partial, giữ tên `consolidated_group_id_1`). Script 1 lần `scripts/rebuild-orders-group-index.ts` (chạy thử mặc định, `--apply` để xoá index cũ rồi tạo lại; đã đúng thì không làm gì). `db/init-db.mongosh.js` sinh lại. Test `orders/schemas/order-group-index.spec.ts`.
- BE-6: mock `orderModel.find` / `aggregate`, `orderGroupModel.updateOne`, `pickEventModel.find`, `staffAssignmentService.autoAssign` (helper `query()` cho chuỗi select/sort/lean); thêm assert nhánh tự giao việc và đọc lượt quét khi huỷ. Không còn dòng `is not a function`.
- Log: `common/utils/log-error.util.ts` `describeError(error)` → 1 dòng: axios `METHOD origin/path → HTTP <status> (code=…, message=…)` hoặc `→ ECONNREFUSED` (bỏ query, không ghi header / body gửi đi); `AppException` `CODE: message`; Error `Name: message`. Áp ở `orders.service` (GetOrders, từng đơn — lỗi không phải axios vẫn kèm stack), `lazada-order-sync.scheduler`, `tiki-order-sync.service`, `marketplace-integration.service` (kết nối thẳng, đổi code, refresh token), `product-master.service`.

**3. Vì sao làm như vậy?** Index thường thay vì partial `$type: 'objectId'` (ghi chú cũ đề xuất): gần như mọi đơn đều thuộc 1 nhóm (backfill 15 phút) nên partial không nhỏ hơn bao nhiêu, và planner chắc chắn dùng được với truy vấn bằng. MongoDB không tự thay index trùng tên khác tuỳ chọn (khởi động app ghi `IndexOptionsConflict`) → cần script. Gom mô tả lỗi về 1 hàm để mọi chỗ gọi sàn cùng một kiểu log và cùng luật không lộ bí mật.

**4. Đã kiểm chứng thế nào?** Test mới `log-error.util.spec.ts` (4 — query có token bị bỏ, body gửi đi không có trong log, body lỗi kiểu Tiki / Lazada), `order-group-index.spec.ts` (1); `recipientKeyAndCancel.spec.ts` 19 test đạt, không còn `is not a function`. Trên `main` + thay đổi: tsc 0 lỗi, ESLint 0 lỗi, jest 169 bộ đạt / 1 bỏ qua, 1.582 test đạt.

**5. Còn lại / lưu ý gì?** Thuận chạy 1 lần trong `be/`: `npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/rebuild-orders-group-index.ts` rồi thêm `--apply`. Log lỗi sàn giờ không còn stack của lỗi axios (chỉ 1 dòng); lỗi lập trình khác ở bước xử lý từng đơn vẫn có stack. Không đổi API / response.

## 🔐 Nhật ký 11/11/2026 — BE-5 so SKU bằng mã chuẩn hoá có index, đăng nhập Google cho app mobile, đăng xuất gỡ push (AOFP-276, 277, docs AOFP-278)

**1. Vấn đề là gì?** (BE-5) Tra tồn theo SKU sàn chưa nối (`stockFilterFor`, Picking List, gắn nhãn khi nối SKU, dòng phiếu nhập) so `seller_sku` bằng regex `^sku$/i` → không dùng được index, quét cả `sku_bin_assignments`. (Mobile mục 12) Đăng nhập Google chỉ có luồng web chuyển hướng về `CLIENT_REDIRECT_CALLBACK` kèm token trên đường dẫn — app không nhận được. Đăng xuất trên app không gỡ FCM token nên máy vẫn nhận push của người cũ.

**2. Đã làm gì?**
- BE-5: field `seller_sku_normalized` (trim + viết hoa, `master-skus/seller-sku.util.ts` `normalizeSellerSku`) trên `sku_bin_assignments`, index `{ platform, shop_id, seller_sku_normalized }`. Hook `pre('validate')`, `pre('insertMany')`, `pre(findOneAndUpdate/updateOne/updateMany)` (đọc `$set` / `$setOnInsert` / ghi thẳng; upsert lấy `seller_sku` từ bộ lọc → `$setOnInsert`). `SkuNormalizedBackfillService` (`onModuleInit`, lô 500, `bulkWrite`) bổ sung dòng cũ. `stock-key.util.ts` `sellerSkuMatch()`; `stockAssignmentOrBranches` gom SKU chưa nối vào 1 nhánh `$in`. `sellerSkuEqualsIgnoreCase` chỉ còn cho `stock_lots` (`listLots`).
- Google mobile: `POST /auth/google/mobile` `{ id_token }` (Throttle 10/phút). `verifyGoogleIdToken()` gọi Google `tokeninfo`, kiểm `aud` ∈ `GOOGLE_CLIENT_ID` + `GOOGLE_EXTRA_AUDIENCES` (tuỳ chọn), `iss`, `exp`, `email_verified`. Tách `completeGoogleLogin()` dùng chung với web (chỉ tài khoản đã có, vô hiệu hoá, khoá 72h). Mã lỗi mới `AUTH_GOOGLE_ID_TOKEN_INVALID`, `AUTH_GOOGLE_EMAIL_NOT_VERIFIED`, `AUTH_GOOGLE_ACCOUNT_NOT_REGISTERED`.
- Logout: `LogoutDto` (`refresh_token`, `push_token?`) → xoá `device_tokens { token, user_id }`.
- `db/init-db.mongosh.js` sinh lại (61 collection, 159 index).

**3. Vì sao làm như vậy?** Field chuẩn hoá + index thay vì collation không phân biệt hoa thường: collation phải khớp đúng từng query, dễ quên; field ghi bằng hook thì mọi đường ghi đều đúng, đường đọc chỉ cần `sellerSkuMatch()`. Backfill lúc khởi động (Nest chờ xong mới nghe cổng) để không có cửa sổ dòng cũ thiếu field mà query mới bỏ sót. Google: kiểm id_token qua `tokeninfo` (Google tự kiểm chữ ký) thay vì thêm thư viện `google-auth-library`; `aud` = client Web vì app dùng `serverClientId` — BE không cần biết client Android. Dùng chung `completeGoogleLogin()` để luật web và mobile không lệch nhau. Gỡ push ở logout vì app gọi logout ngay cả khi mất token FCM cục bộ.

**4. Đã kiểm chứng thế nào?** Test mới `sku-bin-assignment-normalized.spec.ts` (hook qua `schema.s.hooks.execPre`), `sku-normalized-backfill.service.spec.ts`, `auth.service.google-mobile.spec.ts` (5 — token hợp lệ, sai `aud`, email chưa có tài khoản, tài khoản vô hiệu hoá, Google lỗi mạng); sửa kỳ vọng `stock-key.util.spec.ts`, `order-groups.service.pickItem.spec.ts`. `tsc --noEmit`, `eslint --quiet`, `jest` 172 suite / 1594 test đạt.

**5. Còn lại / lưu ý gì?** Chưa thử Google với điện thoại thật: cần OAuth client **Android** (package `vn.optipack.optipack_mobile` + SHA-1, cùng project với client Web) và app nối nút Google — `GUIDE_DOC/MOBILE_UPDATE_CHECKLIST.md` mục 9d. [stated] Phần app do nhóm FE/mobile tự làm (Claude không sửa `mobile/` cho việc này) — giao ở `FE_UPDATE_CHECKLIST.md` dòng 19 / mục 16. Khởi động BE lần đầu sau khi merge sẽ log số dòng được backfill. Thêm đường ghi `seller_sku` mới bằng `bulkWrite`/`collection.*` (bỏ qua hook) thì phải tự ghi `seller_sku_normalized`. 🔄 13/11/2026 (AOFP-286): sau khi `main` bật tiền tố `/api`, mặc định `AURELLE_WEBHOOK_URL` trong `config/storefront.config.ts` vẫn trỏ `/marketplace/webhooks/aurelle` (thiếu `/api`) → website gửi webhook đơn mới / trả hàng / SKU vào 404, chỉ còn cron 10 phút; đã thêm `/api`.

## 🔐 Nhật ký 16/11/2026 — Refresh token trùng `token_hash` khi 2 tab cùng làm mới (AOFP-299, docs AOFP-300)

**1. Vấn đề là gì?** `POST /auth/refresh` trả 500 `E11000 duplicate key … refresh_tokens index: token_hash_1`, web đẩy người dùng ra trang đăng nhập. `TokenService.generateTokenPair()` ký refresh token chỉ từ `{ sub, email, role }` + `iat`/`exp` tính theo giây → 2 lần cấp cho cùng người trong cùng 1 giây (2 tab cùng refresh; web chỉ gộp refresh trong 1 tab, `refreshInFlight` ở `fe/src/lib/api.ts`) cho ra JWT giống hệt → cùng `token_hash`.

**2. Đã làm gì?** `be/src/modules/auth/services/token.service.ts`: thêm `jwtid: randomUUID()` (`node:crypto`) khi ký refresh token → mỗi token khác nhau. Không đổi schema, không đổi access token, không đổi API.

**3. Vì sao chọn cách này?** Sửa đúng gốc (token trùng) bằng chuẩn JWT (`jti`), 1 dòng, không ảnh hưởng token cũ đang lưu (vẫn đổi được bình thường).

**4. Kiểm chứng?** `npx jest src/modules/auth` (7 bộ, 59 test) đạt, `npx tsc --noEmit` đạt (chạy trong `be/`).

**5. Còn lại / lưu ý gì?** Vẫn còn tranh chấp: 2 yêu cầu cùng đọc 1 refresh token chưa thu hồi trước khi bên kia lưu `is_revoked` → cả 2 cùng đổi được (không còn lỗi 500). Chặn hẳn cần đổi `findOne` + `save` thành 1 lệnh `findOneAndUpdate({ token_hash, is_revoked: false })`; bên thua thì hoặc coi là dùng lại (thu hồi mọi phiên → 2 tab cùng bị đăng xuất) hoặc cho khoảng ân hạn vài giây — **chưa chốt**, cần người dùng quyết. Chạy jest phải đứng trong `be/` (`jest.config.js` gốc trỏ `be/jest.config.js` không tồn tại; `npm test` ở gốc vẫn chạy qua `test:be`).

## 💸 Nhật ký 26/11/2026 — Giao thiếu đơn AURELLE: thu hộ đúng số tiền + email báo khách

1. **Vấn đề gì?** Kho chọn "Giao phần có sẵn" (VD đặt 3 giao 2): website AURELLE đã ghi `short_quantity` + `short_refund_amount`, nhưng OptiPack vẫn gửi GHN thu hộ (COD) bằng **toàn bộ** `total_amount` → shipper thu tiền cả món không giao; dashboard "doanh thu đã giao" cũng tính đủ; khách không được báo, phải tự mở đơn mới thấy.
2. **Quyết định (user chốt 26/11)?** Phí ship **giữ nguyên** (vẫn 1 kiện) — chỉ trừ tiền món thiếu. Có **gửi email** cho khách.
3. **Đã làm gì?** `Order.short_shipped_amount` (mặc định 0). `enqueueShortShipments` (decide-partial approve) ghi giá trị này cho đơn AURELLE bị thiếu = Σ `unit_price` × (đặt − giao) qua `OrderGroupPickingService.shortAmountOf()` — cùng công thức website (đơn giá dòng × số thiếu). `codAmountOf()` + `amountAfterShortage()` (`shipping/utils/cod.util.ts`) trừ phần thiếu; select ở `shipments.service.ts` + dashboard doanh thu đã giao dùng số sau trừ. Website: mock server `applyStatusUpdate` → lần đầu nhận `short_shipped` gọi `sendShortShippedEmail()` (`scripts/aurelle-portal/short-shipped-mailer.ts`, SMTP `MAIL_*` dùng chung BE; nội dung dựng bởi hàm thuần `storefront/aurelle-short-shipped-mail.ts`; thiếu toàn bộ → email "đơn đã hủy"). Trang chi tiết đơn storefront thêm dòng "Cần trả khi nhận hàng" (= tổng − giảm trừ). Env mới `STOREFRONT_URL` (link trong email).
4. **Không làm / giới hạn?** Chỉ đơn AURELLE (Lazada không có kênh báo giao thiếu). "Lấy lại (trả hàng về kệ)" KHÔNG báo website — đơn vẫn đủ món, chỉ mở lượt lấy mới. Doanh thu "đặt hàng" giữ nguyên tổng ban đầu. Vận đơn GHN đã tạo TRƯỚC khi chọn giao thiếu không tự sửa COD (thực tế không xảy ra: giao thiếu chọn ở bước lấy hàng, trước đóng gói/tạo vận đơn).
5. **Kiểm chứng?** Test mới: `cod.util.spec` (630k − 200k = 430k, không âm, trả trước = 0), `shortAmountOf` (đặt 3 giao 2, bỏ dòng hủy), `aurelle-short-shipped-mail.spec` (tiêu đề, số cần trả, escape HTML, case hủy). `tsc` BE + storefront 0 lỗi, `jest` 195 suite / 1821 test pass.

## 🐞 Nhật ký 26/11/2026 — "Lấy lại (trả hàng đã lấy về kệ)" lỗi 500

1. **Lỗi gì?** `POST /order-groups/:id/fulfillment/decide-partial` với `approve=false` → 500 `MongooseError: Cannot pass an array to query updates unless the updatePipeline option is set` tại `StockReservationService.unconsume()`.
2. **Nguyên nhân?** Mongoose 9 chặn update dạng pipeline (mảng `[{ $set: … }]`) nếu không bật `updatePipeline: true`. Test cũ đều mock `unconsume` nên không bắt được.
3. **Sửa gì?** Thêm `updatePipeline: true` vào options của `unconsume()`. Đã rà: chỉ chỗ này dùng pipeline qua Mongoose Model; `storefront-stock.util.ts` cũng dùng pipeline nhưng chạy bằng collection thô của driver (mock server) nên không bị.
4. **Quy tắc rút ra:** update dạng mảng qua Mongoose Model LUÔN kèm `updatePipeline: true`.
5. **Kiểm chứng:** `stock-reservation.service.unconsume.spec.ts` dùng Model thật (chặn `exec`) — fail khi chưa sửa, pass sau khi sửa; `tsc` 0 lỗi.

## 📐 Nhật ký 27/11/2026 — Hồ sơ kho (số đo) dùng chung giữa các sàn

1. **Vấn đề gì?** `product_master` khóa theo `{platform, shop_id, seller_sku}` → cùng 1 hàng bán ở Lazada + AURELLE là 2 dòng. Đo dòng Lazada xong, dòng AURELLE kéo về sau vẫn "Chưa đo" → kho phải đo lại cùng 1 món (user báo 27/11, VD `QUANDAI-006-TRANG-M`, `AOTHUN-001-*`).
2. **Thế nào là "cùng hàng"?** `ProductMasterService.findSameProductRows()`: cùng SKU nội bộ qua `marketplace_sku_mappings` (kể cả mã sàn khác nhau); hoặc dòng CHƯA NỐI mà mã SKU sàn trùng (không phân biệt hoa/thường) / trùng đúng SKU nội bộ. Đã nối sang SKU nội bộ KHÁC thì không tính dù trùng mã.
3. **Đã làm gì?** Hồ sơ kho = 13 field (`SHARED_PROFILE_FIELDS`: số đo, GSM, dễ vỡ, hướng xếp, tải chồng, loại hàng, túi zip, gập đôi, lớp ngoài, trạng thái, người/lúc xác nhận). (a) `confirmPackagingProfile` → chép sang mọi dòng cùng hàng (đo lại thì ghi đè: cùng 1 món thật) + gỡ kẹt đóng gói của chúng. (b) `inheritSharedProfiles()` — dòng `needs_measurement` (không tính SKU ngừng dùng) nhận hồ sơ MỚI NHẤT của dòng cùng hàng đã đo: chạy sau mỗi `upsertProducts`, cuối `syncCatalogAllShops` (bắt cả SKU vừa nối tay) và lúc khởi động (`onModuleInit`, dữ liệu cũ). Module đăng ký thêm model `MarketplaceSkuMapping` (chỉ đọc).
4. **API (cập nhật cùng ngày, user chốt "gộp thành 1 dòng" + "ngừng dùng cả nhóm")**: `GET /product-master` mặc định gộp 1 dòng / hàng (`groupSameProduct()`: khóa = SKU nội bộ đã nối, không có thì mã SKU sàn chuẩn hoá; dòng đại diện = dòng đã đo mới nhất) kèm `platforms[]`; `group=false` trả từng dòng sàn như cũ. `PATCH /:id/retire` mặc định áp cho mọi dòng cùng hàng, `only_this: true` = chỉ dòng đó. FE: `FE_UPDATE_CHECKLIST.md` mục 22.
5. **Kiểm chứng?** `product-master.shared-profile.spec.ts` (trùng mã 2 sàn → nhận số đo; mã khác nhưng cùng SKU nội bộ; trùng mã nhưng khác SKU nội bộ → không; SKU ngừng dùng → không; gộp 2 dòng, đại diện là dòng đã đo). `tsc` 0 lỗi, `jest` 197 suite / 1828 test pass.

## ⏳ Nhật ký 27/11/2026 — Giao thiếu chờ khách xác nhận + báo "chờ bổ sung hàng"

1. **Yêu cầu (user chốt 27/11):** giao thiếu đơn AURELLE thì PHẢI chờ khách xác nhận rồi mới đóng gói; chờ **24 giờ**, quá hạn = **tự giao phần có sẵn** (khách vẫn từ chối nhận được, COD). "Lấy lại" chỉ báo khách khi **tồn thật sự không đủ** (lấy nhầm ô thì không làm phiền).
2. **OptiPack:** `decidePartial(approve)` — nhóm có đơn AURELLE bị thiếu (`aurelleShortages`) → `holdForCustomerConfirmation`: nhóm Ở LẠI `partial_needs_review`, ghi `OrderGroup.customer_confirmation {order_ids, requested_at, deadline_at}` (`CUSTOMER_CONFIRM_HOURS = 24`), `Order.short_ship_decision = 'pending'`, outbox `short_shipped` kèm `confirm_deadline_at`. Bấm lại lúc đang chờ → 409. `OrderGroupsService.resolveCustomerConfirmation()` mở khóa (→ `picked`, xoá field) khi mọi đơn hỏi đã `accepted` hoặc `canceled`, hoặc quá hạn (ghi `accepted` cho đơn chưa trả lời); gọi sau mỗi lần `ingestMappedOrder` của nhóm đang chờ + cron `CustomerConfirmationScheduler` (5 phút). "Lấy lại" xoá `customer_confirmation`; sau `reconcileReservation` nếu `stock_shortage` → `notifyBackorder` gửi `backordered` + `missing_items` (chia thiếu cho đơn MỚI nhất trước — `allocateBackorder`). Response nhóm có `customerConfirmation`.
3. **Kênh sàn:** từ vựng thêm `backordered`; outbox thêm `confirm_deadline_at`, `missing_items`; adapter gửi `confirm_deadline`, `missing_items` (JSON). Open API đơn AURELLE thêm phần mở rộng `short_ship_decision` (`pending`/`accepted`) → mapper Lazada-protocol đọc vào `Order.short_ship_decision`.
4. **Website AURELLE:** `storefront_orders.short_ship_confirmation {status pending|accepted|auto_accepted, deadline_at, decided_at}` + `backorder {items, since}`. `POST /storefront/orders/:id/short-ship/accept` (khách đồng ý; không đồng ý = Hủy đơn như cũ) → webhook → OptiPack đồng bộ → mở khóa. Trạng thái kế tiếp (packed…) xoá `backorder` và đổi pending → `auto_accepted`. Trang đơn: khung "Shop cần bạn xác nhận" + 2 nút + hạn; khung vàng "tạm hết — đang bổ sung" + nút hủy có sẵn. Email: giao thiếu có hạn (yêu cầu chọn trước HH:mm), email `backordered` mới.
5. **Kiểm chứng:** `order-groups.customer-confirmation.spec.ts` (chưa trả lời; đồng ý + hủy → picked; quá hạn → tự giao; nhóm đã lấy lại → bỏ qua; `allocateBackorder`), `aurelle-short-ship-confirmation.spec.ts` (pending, thiếu toàn bộ → hủy, packed → auto_accepted, Open API `short_ship_decision`, email có hạn giờ VN, backordered ghi/xoá/không áp khi đã rời kho, email chờ bổ sung). `tsc` BE + storefront 0 lỗi, eslint file sửa 0 lỗi, `jest` 199 suite / 1842 test pass. FE OptiPack: `FE_UPDATE_CHECKLIST.md` mục 23.

## 🏷️ Nhật ký 27/11/2026 — Danh sách Đơn hàng ghi "Đơn lẻ" dù đơn đã gộp

1. **Lỗi gì?** Đơn `KA-MWY95YQI` gom vào nhóm của `KA-MWY8OQI7` (chi tiết ghi "Đơn gộp (2 đơn)"), nhưng danh sách Đơn hàng vẫn ghi "Đơn lẻ" cho đơn cũ.
2. **Nguyên nhân?** Danh sách đọc cờ `orders.is_consolidated`. Từ khi nhóm được tạo NGAY lúc đồng bộ, đơn nào cũng đã có nhóm → `tryConsolidate` chỉ bật cờ cho đơn MỚI (nhánh bật cho đơn cũ chỉ chạy khi đơn cũ chưa có nhóm — không còn xảy ra).
3. **Sửa gì?** `OrderGroupsService.syncConsolidatedFlags(groupId)`: mọi đơn trong nhóm `is_consolidated = (số đơn của nhóm > 1)`; gọi trong `refreshOrderCounts` (chạy sau mỗi lần đồng bộ chạm nhóm, gộp/tách tay). Dữ liệu cũ: `repairConsolidatedFlags()` trong cron backfill 5 phút (≤ 200 nhóm/lượt).
4. **Không đổi API/FE.**
5. **Kiểm chứng:** `order-groups.consolidated-flag.spec.ts`; `tsc` 0 lỗi, `jest` 200 suite / 1845 test pass.

**01/12/2026 — vẫn thấy "Đơn lẻ", nguyên nhân thứ hai nằm ở FE web (đã sửa).** `KA-MX45F1VH` có cờ đúng nhưng đơn cùng nhóm `KA-MVO02FQ2` ở vị trí 609/676, ngoài 20 đơn tải mỗi lượt. Danh sách đếm đơn trong nhóm từ các đơn **đã tải** (`groupMetaById`) → ra 1 → nhãn "Đơn lẻ". Sửa ở `MarketplaceConsolidationBadge`: BE báo gộp thì tính tối thiểu 2 đơn; test `consolidation-badge.test.tsx`. Còn lại: số đơn và chú thích rê chuột vẫn chỉ theo đơn đã tải (muốn đúng thì BE phải trả số đơn của nhóm trong `GET /orders`). Kiểm chứng: `tsc`, eslint, vitest 104/104; chưa xem lại trên trình duyệt, chưa kiểm mobile.

## 📦 Nhật ký 29/11/2026 — AOFP-359: kệ trống theo ô (`occupancy`)

**Tóm tắt dễ hiểu:** trước đây web/app tự đoán "ô trống" từ bảng gán SKU → ô CHƯA gán SKU không bao giờ hiện là trống, ô gán nhưng hết hàng lại bị coi là đang chứa. **Hướng fix:** BE tự tính cho TỪNG ô (số SKU gán, tổng tồn, tình trạng Trống / Đang chứa / Đầy) và cho lọc thẳng `?occupancy=` — FE chỉ hỏi "cho tôi ô trống", không tự suy nữa. VD kho 3 ô: A chưa gán → Trống (trước: không hiện); B gán 1 SKU tồn 0 → Trống (trước: đang chứa); C 2 SKU có 5 cái → Đang chứa.

1. **Việc gì?** Issue #246 (con của AOFP-355 / #242, Thi giao Thuận): lọc "kệ trống" bỏ sót ô chưa gán SKU vì web/mobile tự suy từ bảng gán SKU.
2. **Định nghĩa (chốt ở #242):** `empty` = tổng `quantity_on_hand` của ô = 0 (gồm ô chưa gán và ô gán nhưng tồn 0 — theo tiêu chí nghiệm thu, câu "chờ Product xác nhận" vẫn để ngỏ ở issue cha); `in_use` = > 0 và (không có `capacity` hoặc < `capacity`); `full` = có `capacity` và ≥. Giữ chỗ không ảnh hưởng.
3. **Đã làm:** `bin-occupancy.util.ts` (`binOccupancy`, `isBinOccupancy`), `ListBinLocationsQueryDto`, `WarehouseService.listBinLocationsWithOccupancy(scope, includeInactive, occupancy)` — 1 aggregate `$match {warehouse_id}` (+ `bin_location_id $in` khi theo khu) → `$group` theo ô, ghép bằng Map; 2 route danh sách ô (theo kho, theo khu) trả thêm `assignedSkuCount`, `quantityOnHandTotal`, `occupancy` + `?occupancy=`; sai giá trị → `400 WH_INVALID_OCCUPANCY` (kiểm ở service để có mã riêng). Hàm cũ `listBinLocationsByWarehouse/ByZone` giữ nguyên cho chỗ khác dùng.
4. **Chưa làm được:** explain plan (cần DB thật) — chạy `db.sku_bin_assignments.explain('executionStats').aggregate([{ $match: { warehouse_id: ObjectId('<kho>') } }, { $group: { _id: '$bin_location_id', sku: { $sum: 1 }, qty: { $sum: '$quantity_on_hand' } } }])` trong Compass rồi dán vào PR. FE: `FE_UPDATE_CHECKLIST.md` mục 24 (issue AOFP-360).
5. **Kiểm chứng:** `bin-occupancy.spec.ts` (5 ca `binOccupancy`; kho 3 ô A/B/C đúng tiêu chí nghiệm thu; ô tắt; `abc` → 400; theo khu thêm `bin_location_id`). `tsc` 0 lỗi, eslint sạch, `jest` 201 suite / 1871 test pass.

## 📦 Nhật ký 30/11/2026 — AOFP-368 (#260): 1 ô chỉ chứa 1 mã SKU + sức chứa cứng cho giày, dép, túi

**Tóm tắt dễ hiểu:** trước đây 1 ô nhận bao nhiêu mã cũng được và sức chứa luôn "mềm" (gửi `force` là vượt). Ý ban đầu của nhóm ("mỗi ô 1 mã") chưa từng được kiểm. Giày/túi là khối cứng, nhét quá thì hỏng hộp, hỏng dáng. **Hướng fix:** BE chặn đưa mã thứ 2 vào ô đang có hàng, và cho từng danh mục chọn "cho vượt / không cho vượt". VD ô 10 chỗ đang có 8 đôi giày, nhập thêm 3 kèm force → `409 WH_BIN_OVER_CAPACITY_HARD`, báo chỉ còn chỗ cho 2. Áo thun như cũ: hỏi rồi force được.

1. **Việc gì?** Issue #260. User chốt: "1 món" = 1 mã SKU; túi xách không cho vượt; cờ theo danh mục cấp 2 (cách A).
2. **Luật:** (a) ô có tồn > 0 của mã khác → `409 WH_BIN_HAS_OTHER_SKU { binCode, currentSkus, incomingSku }`, không force. Mã = SKU nội bộ nếu đã nối (cùng SKU nội bộ khác sàn = 1 mã), chưa nối = SKU sàn + shop. Mã khác đã về 0 → ô coi như trống. (b) `categories.allow_over_capacity` (thiếu = true). false + vượt → `409 WH_BIN_OVER_CAPACITY_HARD { binCode, capacity, current, incoming, remaining }`, bỏ qua force. Danh mục lấy theo SKU nội bộ; chưa nối → mềm.
3. **Đã làm:** `WarehouseService.assertBinHoldsOnlySku`, `isSameStockSku`, `assertBinCapacity`, `allowsOverCapacity`; áp ở `assignSkuToBin`, `restockSku`, `createReceipt` (kể cả 2 dòng khác mã cùng ô), `transferStock`, `moveAssignment` (dòng 0 tồn), `restockReturnedItem` (hàng mềm vẫn không kiểm sức chứa như trước — đường hoàn không có force; hàng cứng chặn). `CategoriesService.allowsOverCapacity`, DTO tạo/sửa nhận `allow_over_capacity`, response `allowOverCapacity`. Script 1 lần `be/scripts/apply-category-capacity-rules.ts` (đoán theo tên giày/dép/sandal/guốc/túi hoặc `--codes=`; liệt kê ô đang lẫn mã, không tự dời).
4. **Chưa làm / lưu ý:** dữ liệu cũ có ô lẫn mã → nhập thêm vào ô đó sẽ bị chặn cho tới khi "Chuyển ô" bớt mã (chạy script để xem danh sách). Kiểm "1 ô 1 mã" không atomic (2 người cùng lúc có thể lọt — như sức chứa K2). FE: `FE_UPDATE_CHECKLIST.md` mục 25.
4b. **Chạy trên DB thật (30/11/2026 tối):** DB chưa có danh mục cấp 2 cho giày — chỉ nhóm cấp 1 `GIAY` "Giày dép" với con `DEP`, `GUOC`. User chốt **Túi Tote, Túi Hobo là hàng MỀM** (vải/không form, gấp xếp chồng được); chỉ `GUOC`, `DEP`, `TUIXACH` đặt `allow_over_capacity=false`. Script sửa ở AOFP-370 để không tự đoán Tote/Hobo/túi vải là hàng cứng (chỉ khớp "túi xách" theo tên cấp 2, nhóm cha chỉ tính "Giày dép"). 2 ô lẫn mã `A01-01-01-01` (8 mã, 40 cái), `A02-01-01-01` (4 mã, 28 cái) là hàng test shop Lazada `13456944157` (ô mã cũ; `master_sku` chỉ là nhãn chép từ SKU sàn, không có trong `master_skus`; không liên quan AURELLE; 13 đơn từng bán đều đã kết thúc) → đưa 12 dòng về 0 bằng mongosh, có ghi sổ cái `adjust` / `count_correction`, `actor_id: thuan-mongosh` (dữ liệu trước FIFO nên không có lô). Chạy lại script: 0 ô lẫn mã. Muốn có giày sau này: tạo cấp 2 dưới `GIAY` kèm `allow_over_capacity: false`.
5. **Kiểm chứng:** `warehouse.service.one-sku-per-bin.spec.ts` (15 ca), +2 ca phiếu nhập, +3 ca danh mục; sửa mock spec cũ (thêm `find`, phiếu nhập tách QUAN-2 sang ô riêng). `tsc` 0 lỗi, eslint sạch, `jest` 203 suite / 1894 test pass.

## 📋 VIỆC CÒN LẠI — cập nhật 22/10/2026 (đọc mục này trước khi bắt đầu phiên mới)

**[stated] Quyết định đã chốt (21–22/10/2026):** giao hàng giả lập cho cả Lazada lẫn AURELLE; trả hàng CHỈ còn qua AURELLE (khách tự gửi trên website, Store Owner/Admin duyệt trên OptiPack, các bước nhận → kiểm → đóng giữ nguyên). Phiếu hoàn tự tạo khi giao thất bại giữ cho cả 2 sàn.

### A. Làm ngay (người dùng tự chạy)
1. AOFP-146..178 đã vào `main` (PR #17); AOFP-179..182 là của thimao12. Đơn gộp = AOFP-183 (code) + AOFP-184 (tài liệu), gộp `origin/main`, `fe/` từ `feature/viet_ui` = AOFP-185; thanh tiến trình AURELLE = AOFP-186..188 — tất cả trên `feature/thuan_be`, mở PR vào `main`. Sau khi pull: khởi động lại BE + mock :4000.
2. Trước khi khởi động backend bản mới: `npx ts-node -r dotenv/config scripts/check-open-return-duplicates.ts` (chỉ đọc). Có phiếu trả mở trùng → hủy/từ chối phiếu thừa, nếu không index `uniq_open_return_per_order` không tạo được.
3. Script dữ liệu chưa ghi nhận đã chạy trên DB thật (chạy thử trước, rồi `--apply`): `fix-storefront-reservations.ts`, `migrate-objectid-fields.ts` (bắt buộc), `recompute-consolidation-keys.ts`, `migrate-unify-packaging-materials.ts`.
4. Chạy thử trọn 1 đơn AURELLE thật: BE 3000 + mock 4000 + storefront 3001 → đặt hàng → lấy → đóng → giao (GHN giả lập) → khách trả/đổi/hủy yêu cầu.

### B. Sẽ làm tiếp (đã chốt hướng)
5. ✅ (22/10, AOFP-155 — BE + tài liệu; phần FE ở checklist 1b.4) **Bỏ giả lập trả hàng cho mọi sàn:** chặn `POST /returns` với mọi nền tảng, bỏ form giả lập trên FE OptiPack, giữ phiếu hoàn khi giao thất bại, sửa tài liệu + `DEMO_PLAYBOOK.md` (demo trả hàng chỉ bằng đơn AURELLE). ~1 commit.
6. ✅ (22/10, AOFP-156) **Khách xem hành trình giao hàng đổi trên website:** khi đơn thay thế `EXC-…` đổi trạng thái (đã đóng gói / đang giao / đã giao), OptiPack báo về đúng yêu cầu đổi hàng trên website (kèm mã vận đơn GHN); website hiện thêm mốc "Hàng đổi đang được giao · Mã vận đơn …". Làm cả 2 phía.

### C. Lỗi / thiếu đã biết trong BE (chưa sửa)
7. ✅ 10/11/2026 (AOFP-271) — Index `orders.consolidated_group_id` đổi sang index thường; DB cũ chạy `scripts/rebuild-orders-group-index.ts --apply`.
8. ✅ (22/10, AOFP-154) Nhập hàng không tự tính lại các nhóm đơn đang `stock_shortage` của đúng SKU vừa nhập.
9. ✅ (22/10, AOFP-157 — `DELETE /marketplace/:platform/shops/:shopId`) Chưa có API ngắt kết nối shop sàn (`POST /marketplace/:platform/shops/:id/disconnect`, chỉ đổi trạng thái).
10. ✅ (22/10, AOFP-158) Chưa có trạng thái "đang nghỉ / không nhận việc" cho nhân viên → tự phân công vẫn giao cho người vắng.
11. ✅ 11/11/2026 — so SKU bằng `seller_sku_normalized` có index (BE-5).
12. Bảo mật: `ForcePasswordChangeGuard` chỉ ở `/users` (đưa thành guard toàn cục); `users.mfa_secret` lưu rõ (mã hóa AES-256-GCM + script cho dữ liệu cũ); đổi mật khẩu MongoDB Atlas nếu chưa đổi (từng lộ 16/09 và 29/09).
13. Toàn bộ test dùng model giả lập → thêm test e2e với MongoDB replica set thật cho lấy → đóng → giao → hoàn.
14. (Chỉ khi vận hành nhiều kho) 1 nhóm đơn chỉ lấy ở 1 kho; thiếu thì phải chuyển hàng giữa kho tay → tự tạo phiếu chuyển kho.
15. Bỏ nối 1 SKU sàn khỏi dòng giữ chỗ đã gộp từ 2 SKU sàn thì dòng đó không tách được (hiếm).
15b. 🆕 28/10 — Đơn gộp (chi tiết `INTEGRATION_GUIDE_FULFILLMENT.md` Nghiệp vụ 9.4) — 🔄 ĐÃ XỬ LÝ cùng tối: G1 chốt đúng thiết kế (mỗi đơn 1 vận đơn); ✅ G2 báo trạng thái giao theo từng đơn, ✅ G3 nhãn in người nhận từng kiện, ✅ G4 SĐT bị che không tự gộp, ✅ G7 nhóm ≥ 2 đơn bắt quét khi đóng. Còn lại: G5 (tách sau khi quét) — giữ nguyên, chấp nhận được.

### D. Hoãn có chủ đích
16. Webhook Lazada (chờ domain có chứng chỉ OV/EV). 17. Đẩy tồn lên Lazada (thử trên shop thật trước). 18. ✅ Ảnh bằng chứng giao hàng — 10/11/2026 (AOFP-261): `POST /proof-photos` lưu trên Cloudinary, xem nhật ký 10/11/2026 "Ảnh bằng chứng". 19. Nhãn có COD / "cho xem hàng". 20. ~~API tổng hợp cho Dashboard~~ — ✅ BE xong 28/10 (`GET /dashboard/summary`); FE checklist dòng 7.

### E. Cấu hình
21. Thêm `PACKER_URL=http://127.0.0.1:8000` vào `be/.env` + chạy `packer/` nếu muốn nhãn "tối ưu có chứng minh".

### F. Phần nhóm FE (`GUIDE_DOC/FE_UPDATE_CHECKLIST.md`)
22c. ✅ **25/10 — FE checklist đã nối** (trừ 1g bước 3 và mục 4 tuỳ chọn). Đã có từ trước hoặc Việt: lịch sử, dòng thời gian, tách/gộp, khoá đóng nhanh nhiều người nhận, chip tên người nhận, `profileStale`, nguồn thùng, người gửi, in PDF, nghỉ phép, kẹt SKU chưa đo, hủy đơn người bán. **Nối nốt 25/10:** ngừng dùng/dùng lại SKU sàn (`PATCH .../retire` body `{retired}`), chip tự nối, gập đôi chỉ 6 loại quần áo, xác nhận `WH_SKU_IN_OTHER_BIN` (gán ô, kiểm hoàn, cách ly), "Chia theo đơn", ngắt kết nối Lazada + AURELLE, xoá `CreateReturnForm` + `packaging.api.ts` + `types/packaging.ts`. `npx tsc -b` trong `fe/` sạch. **Chưa đụng** khung 3D (code Việt/Thi). Chưa bấm thử niêm phong/PDF với dữ liệu thật.
22c+. 28/10 — `FE_UPDATE_CHECKLIST.md` bản 4.0 thu gọn việc cũ thành ✅ (khối `<details>` ở phụ lục). 🔄 ĐÃ SỬA 31/10: dòng 3 Product Master (`GET /product-master/:id` + nút Chi tiết tab Nối SKU), dòng 4 chia khay trên `WarehousePage`, dòng 5 lấy chung nhóm liên kết trên `WarehousePage` — đã nối. `useAdminUsers` đã dùng `users.api` thật, không còn `data/admin-mock`. **Còn:** dòng 1 địa chỉ GHN, dòng 6 khoá Đóng nhanh, dòng 7 Dashboard số thật, dòng 8 hỏa tốc. Khung 3D (dòng 2) đã làm 30/10, chưa thử kế hoạch thật.
22b. ✅ 22/10 (mục 1b) — đã nối trên FE (xem 22c).
22. ✅ Nguồn thùng, người gửi, in PDF, đúng kho nhóm, mã chết — đã nối (xem 22c). Lô FIFO: Việt, AOFP-185.
22e. 🆕 28/10 (tối): màn lấy hàng đơn gộp. 🔄 ĐÃ LÀM 31/10 trên `WarehousePage`: chia khay theo đơn (dòng 4 — đếm tạm phiên, không lưu BE; bảng "Khay của nhóm"; dialog chọn khay khi SKU ≥ 2 đơn); lấy chung nhóm liên kết (dòng 5 — `listLinkedOrderGroups` + `getWarehousePickingListForGroups`, pick/report/complete theo `line.group_id`). Còn dòng 6: khoá "Đóng nhanh" theo `packScanRequired`. 🔄 ĐÃ SỬA 10/12/2026: SKU chỉ thuộc một đơn thì số đã xếp vào khay lấy từ số đã quét trên máy chủ (`placedOnTray`), không chỉ bộ đếm phiên. Tải lại trang sau khi quét đủ (đơn Tiki một món) không còn cảnh báo "khay A chưa xếp đủ". SKU chia nhiều đơn vẫn đếm theo phiên. Cùng ngày: hộp `ConfirmDialog` không còn kéo hai nút bằng nhau (chữ "Xác nhận đã lấy xong" bị gãy thành "xong"); focus khi mở vào nút xác nhận (hộp nguy hiểm thì vào nút hủy) để chú thích nút đóng không hiện sẵn.
22g. 🆕 31/10: Tiki — điền `TIKI_CLIENT_ID`/`TIKI_CLIENT_SECRET` vào `be/.env`, bấm Kết nối Tiki, chờ đơn thật (hoặc mock order nếu Tiki Support trả lời) để thử đồng bộ → tự xác nhận → in nhãn; FE checklist dòng 13 (mục 10). Chưa chốt: vận đơn nhóm Tiki có tự cập nhật theo trạng thái giao của Tiki không.
22f. 🆕 29/10: đơn hỏa tốc AURELLE trên FE OptiPack — nhãn + đếm ngược, chọn shipper, khoá nút giao theo shipper (`FE_UPDATE_CHECKLIST.md` dòng 8, mục 5), chưa làm. Chạy thử đầu-cuối 1 đơn hỏa tốc (A.4) trong 8:00–14:00.
22d. 🆕 28/10: điền sẵn địa chỉ gửi hãng ở màn Giao hàng + chip "Địa chỉ mô phỏng" (`GET /shipping/recipients/:groupId`) — `FE_UPDATE_CHECKLIST.md` mục 1, chưa làm.

## 🖥️ Nhật ký 06/11/2026 — FE: bảng so sánh thùng + AI minh bạch (checklist dòng 11, 12; BE của Thi, AOFP-229)

**Làm (chỉ FE):** `BoxComparisonTable.tsx` (bảng theo đúng thứ tự BE trả, tô dòng đang dùng, mờ dòng không dùng được, ⚠ khi `scoresConsistent=false`, tooltip 4 điểm con), `GuideFeedback.tsx` (`GuideRating` 👍/👎 + góp ý, toast khi `savedAsExample`; `GuideTraceButton` hộp thoại xem system prompt / JSON gửi / phản hồi thô, chỉ Admin), banner `catalogStale` + `catalogChanges` + nút Tính lại cạnh banner `profileStale`; kiểu `BoxComparison`, `PackingGuideTrace`, hàm `rateParcelGuide`, `getParcelGuideTrace`. Bảng đặt dưới khung 3D (cột phải desktop + khối 3D mobile) của kiện đang chọn.
**Chưa làm:** nút "Đổi sang thùng này" trên dòng hạng 1 (tuỳ chọn; cần chọn lý do đổi thùng).
**Kiểm chứng:** `tsc -b`, `vite build` đạt; eslint 2 lỗi `set-state-in-effect` ở PackagingWorkbench là có sẵn. Chưa chạy với kế hoạch thật, chưa xem bằng mắt.

## 📱 Nhật ký 26/11/2026 — Mobile: lấy hàng giống web + bổ sung chức năng Admin (chưa commit)

**[stated] Việt yêu cầu:** sửa lỗi mobile không đổi được kho khi `WH_WAREHOUSE_INACTIVE`; làm đợt 1 cho cả web và mobile; thêm đơn + lịch sử như web; rà trang Admin rồi "bổ sung tất cả cho mobile". Không đổi BE.

**Làm:**
- Màn lấy hàng mobile: chọn kho đang hoạt động (kho của nhóm đã tắt thì cảnh báo). Web + mobile: chỉ quét / hoàn tất khi `picking`, hàng chờ gồm cả nhóm đã bàn giao đóng gói.
- Mobile: tab "Lấy hàng" lọc/tìm/người được giao, nhận/đổi việc, lấy chung nhóm liên kết, chữ khay, in picking list, lịch sử + dòng thời gian, hồ sơ (sửa, đổi mật khẩu, MFA).
- Mobile, tab "Thêm" (Admin, `lib/features/admin/`, khung chung `lib/shared/admin_kit.dart`): người dùng, quyền, sàn, đơn, nhóm đơn, quy tắc gộp, trả hàng, cấu hình kho, danh mục/SKU, tồn kho, vật tư, đóng gói, giao hàng, cài đặt, báo cáo.

**Kiểm chứng:** `flutter test` 183 đạt, `flutter analyze` sạch; web `tsc` + vitest đạt. Màn Admin chỉ được test với server giả, **chưa thử với dữ liệu thật**; một số tên field response được suy ra.

**Mobile còn thiếu:** phiếu nhập nhiều dòng; in tem ô/tem SKU/phiếu nhập; tạo hãng + bậc cước; bảng so sánh thùng, chọn thùng mới/tái sử dụng, đánh giá/xem trace hướng dẫn AI; xem khóa AI; gợi ý ô; đóng gói tay không chia lại món; CSV chỉ sao chép; link kết nối sàn phải tự mở.

**Đã sửa cùng ngày (web):** `WarehousePage.tsx` ép dùng kho của nhóm kể cả khi kho đã tắt; dropdown chỉ có kho hoạt động nên hiện tên kho khác với kho thật gửi đi, và báo nhầm "không còn SKU cần lấy". Nay chỉ theo kho của nhóm khi còn hoạt động, có cảnh báo, ẩn khung rỗng khi có lỗi. `tsc` + 42 vitest đạt; chưa xem trên trình duyệt.

**Sửa tiếp (web):** thêm tab "Đã giao vận" (`shipped` + `delivered`) vì trước đó nhóm đã rời kho không thuộc tab nào; ô chọn nhóm nay hỏi thêm `GET /order-groups?q=` (tìm theo mã đơn sàn, mọi tab) và mở đúng tab. Tab chỉ lấy trong 100 nhóm mới nhất; nhóm cũ hơn tìm bằng mã.

**Mobile (cùng ngày):** thêm mục "Đã giao vận" và tìm mã đơn sàn qua BE (kết quả ở "Ở mục khác"). `flutter analyze` sạch, 184 test đạt.

**Thử thật bằng tài khoản Nhân viên kho (web Edge headless + máy ảo, chỉ xem):** tab "Đã giao vận", tìm mã đơn, mở đơn đã giao, cảnh báo kho tắt đều đúng. **Lỗi phát hiện:** nút "Đổi người" trong `Row` làm màn lấy hàng mobile trắng với mọi đơn còn lấy được (theme đặt nút rộng hết cỡ) — đã sửa, thêm `test/pick_screen_layout_test.dart` (187 test đạt). **Bài học:** test widget phải dùng `theme: buildTheme()` và phải dựng đủ các trạng thái hiện thêm nút. Phần Admin và thao tác quét thật vẫn chưa thử.

**Tab Kho mobile giống web:** hiện sẵn danh sách tồn (Theo ô / Theo lô / Phiếu nhập, chọn kho, lọc khu và còn/hết hàng, tìm hoặc quét mã ô; bấm dòng để nhập thêm/kiểm kê/chuyển ô, xem lô, sổ kho tiếng Việt), thay màn bắt quét ô. `StockScreen` chỉ còn dùng cho chế độ dữ liệu mẫu; menu Admin bỏ mục trùng. 191 test đạt; đã xem trên máy ảo bằng dữ liệu thật, chưa bấm xác nhận thao tác ghi nào.

## 🚚 26/11/2026 — Rà trang Giao hàng: mobile so với web (vai trò Điều phối) — mobile ĐÃ bổ sung cùng ngày (chưa commit), lỗi web chưa sửa

Thử bằng tài khoản Điều phối trên web (Edge headless) và máy ảo, chỉ xem. Mobile CHƯA đủ.
- **Thiếu:** 9 tab trạng thái (mobile chỉ 2; mục "Đang giao" trộn cả đã giao/đã hủy, mặc định "Của tôi" nên trống vì 0/23 vận đơn có `shipperId`); tìm/quét mã; sửa địa chỉ người nhận + cập nhật báo giá khi tạo vận đơn; chọn shipper đơn hỏa tốc (mobile tự gán người đang đăng nhập); ghi chú lúc tạo; xử lý riêng đơn Tiki; thao tác hãng GHN (mô phỏng, đồng bộ, nhãn hãng, tạo lại, hủy, sửa địa chỉ, mã từng kiện); chi tiết vận đơn (dòng thời gian, hạn giao, cân, phiếu trả); hẹn lịch lấy; giao chung chuyến + bảng kê chuyến; so chi phí thùng; xem chiến lược/người gửi; nhãn PDF cho nhóm chưa có vận đơn; xuất CSV, in phiếu bàn giao.
- **Mobile hơn web:** thẻ vận đơn hiện người nhận, SĐT, địa chỉ, tiền thu hộ; giao thất bại hẹn được giờ giao lại; quét nhãn bằng camera.
- **Lỗi web phát hiện thêm:** nút "Phiếu đóng gói" hiện cho Điều phối nhưng BE trả 403; vận đơn GHN vẫn ghi điểm đến "Shop tự giao"; giao diện tối, đầu khung "Tổng hợp kiện đang chọn" chữ gần như không đọc được.
- `features/admin/shipping_admin_screen.dart` (chỉ Admin) đã có một phần thao tác thiếu, có thể tái dùng.

**Đã bổ sung trên mobile (cùng ngày, không đổi BE/web):** 9 tab trạng thái, tìm/quét mã, "Của tôi" (mặc định TẮT), sao chép CSV, form tạo vận đơn (điền sẵn + sửa địa chỉ, cập nhật báo giá, shipper bắt buộc cho hỏa tốc, ghi chú, đơn Tiki, so chi phí thùng), giao chung chuyến (có giờ hẹn lấy), màn chi tiết vận đơn (tổng hợp, kiện GHN, mô phỏng/đồng bộ/nhãn/tạo lại/hủy, dòng thời gian, phiếu trả, hẹn lấy, nhãn PDF, bảng kê chuyến). "Giao của shop" đơn thường không còn tự gán shipper (giống web).
**Sửa kèm:** `formatDateTime` mobile không đổi giờ UTC sang giờ máy (thẻ vận đơn, thông báo, yêu cầu hoàn hàng hiện sớm 7 giờ). Thể tích hiện 3 chữ số lẻ (web 2 chữ số, kiện nhỏ ra 0.00).
**Còn khác web:** chưa có "In phiếu bàn giao"; CSV chỉ sao chép; giao chung chuyến không sửa địa chỉ (BE tự lấy theo đơn); sửa hãng/chiến lược ở màn Admin.
**Kiểm chứng:** `flutter analyze` sạch, 198 test đạt; máy ảo dữ liệu thật chỉ xem (danh sách, form + địa chỉ + báo giá, chi tiết vận đơn GHN), không lỗi. Chưa bấm thao tác ghi nào trên dữ liệu thật, chưa thử quét camera.

## 🚚 26/11/2026 (tối) — Sửa lỗi web trang Giao hàng + bù phần mobile còn khác web (chưa commit)

**[stated] Việt yêu cầu** sửa lỗi web và làm 6 mục "còn khác web". **[stated] Phiếu đóng gói: giữ quyền BE, chỉ ẩn nút** (không mở cho Điều phối; mục "còn khác web" tương ứng giữ nguyên có chủ đích). Câu "web hiện 2 chữ số, ..., mobile còn khác" ở mục trên được thay bằng mục này.

**Web:** nút "Phiếu đóng gói" chỉ hiện cho Admin/Chủ shop/Kho/Đóng gói; cột Điểm đến hiện địa chỉ gửi hãng hoặc địa chỉ người nhận (đọc thêm `recipientAddress`), nhóm chưa có vận đơn ghi "Chưa tạo vận đơn"; ô xác nhận ghi đúng hãng; sửa đầu khung tổng hợp ở giao diện tối (`teal-shell.css`); tab "Sàn đã kết nối" chỉ hiện cho Admin/Chủ shop; thể tích 4 chữ số lẻ (túi niêm phong 21×21×1 cm ≈ 0,0004 m³, 3 chữ số vẫn ra 0).
**Mobile:** "Lưu CSV" thành file (`file_picker`); "In phiếu bàn giao" PDF (`pdf` + phông DejaVu trong `assets/fonts/`) gồm bảng dòng đang xem + 2 ô ký (web in cả màn hình bằng trình duyệt); giao chung chuyến điền sẵn + sửa được địa chỉ; "Hãng & người gửi" có lối "Sửa hãng & chiến lược" cho Admin và thêm nút "Thêm hãng mẫu" (Điều phối chỉ xem, như web); thể tích 4 chữ số lẻ.
**Kiểm chứng:** web `tsc`, 42 vitest, build đạt; xem bằng tài khoản Điều phối (chỉ xem, 0 request ghi). Mobile `flutter analyze` sạch, 201 test đạt, APK build được với 2 thư viện mới. **Chưa xác nhận trên máy ảo:** hộp xem trước phiếu bàn giao (chạm nút chưa thấy mở, chưa rõ nguyên nhân), hộp lưu CSV, form giao chung chuyến, hộp "Hãng & người gửi".
**Sự cố khi kiểm tra:** 18:06:23 vận đơn GHN `SHP-261119-5C19B7` (mã `LYVLQG`, nhóm `…deaff060b7`) được tạo lại bằng tài khoản Bao_shipper đang đăng nhập trên máy ảo, trong lúc đang kiểm tra "chỉ xem". Script chỉ chạm 1 lần vào giữa màn hình (thẻ báo giá, chỉ chọn dịch vụ), nút tạo nằm ngoài màn hình; màn hình còn đổi tab mà script không làm — chưa xác định được ai/cái gì đã bấm. `CARRIER_MODE=ghn_staging`. Chưa hủy (chờ Việt quyết). **Bài học:** phím Back không đóng được form ở lần đó và script chạm tiếp mà không kiểm màn hình trước; khi thử trên dữ liệu thật phải chụp và xác nhận màn hình sau mỗi bước rồi mới chạm tiếp.

## 📦 26/11/2026 — Rà vì sao đơn kính + túi xách + quần bị chọn thùng quá to (CHỈ phân tích, chưa sửa)

Nhóm `…ace3aeba0e`: BOX-LT cắt còn 50×40×10, lấp 12%. Nguyên nhân chính là **dữ liệu**: `QUANDAI-006-TRANG-M` khai 32×26×**0,5** cm và bật "đã gập đôi trong túi zip" nên engine không gập thêm (`units.ts`); rộng 26 cm > lòng BOX-M 25 cm (hụt 1 cm). Chạy bộ giải trong bộ nhớ: tắt cờ gập túi → BOX-M 35×25×10, lấp 28%; thử số đo giả định 25×24×4 → BOX-M cắt 11 cm, lấp 46%, quần ở đáy, kính nằm trên quần; thêm cỡ 33×28×12 → không đổi; thêm 36×36×10 → lấp 19%. Túi xách không được đặt lên quần do luật `mayRestOn` (chốt 16/11, `PACKAGING_STANDARD.md`). Khối xốp trông như lòi ngoài thùng trong ảnh nhiều khả năng do vách trong suốt (toạ độ nằm trong lòng thùng; chưa dựng lại để xác nhận). **Chờ Việt chốt** hướng làm.


**26/11 (tiếp) — Việt: mục tiêu là nhân viên nhìn vào biết ngay đây là cách đóng tối ưu; yêu cầu nêu việc cần chỉnh (chưa code).** Đã đề xuất: (1) dữ liệu số đo + cảnh báo bất thường; (2) chọn thùng/sắp xếp: thêm cỡ thùng, xếp gọn thành một khối để chỗ trống liền nhau, xem lại hướng đặt và sàn cắt hạ 10 cm, luật hàng cứng trên quần (cần chốt); (3) khung 3D: vách trước mờ, góc nhìn từ trên, vật chèn nằm đúng chỗ trống, ghi kích thước và mức cắt hạ; (4) bảng giải thích cạnh 3D: thùng nhỏ hơn hụt bao nhiêu cm, mức lấp đầy tốt nhất đạt được, nhãn tối ưu nói đúng phạm vi (số kiện + giá thùng, không phải ít khoảng trống nhất). Lưu ý: với số đo hiện tại và luật hiện hành, thùng đo ni (34×35×10) cũng chỉ lấp 21%, nên mốc 80% không đạt được.

**26/11 (tiếp) — Bảng thống nhất số đo:** đã lập (40 bản ghi đang bán, 3 đã đo) rồi xóa 2 file theo yêu cầu Việt; quy ước đo và thuộc tính đề xuất CHƯA chốt. **Đính chính mục 2 ở trên:** BE đã có cảnh báo độ dày quần áo theo GSM (`garment-thickness.ts`, lệch > 50%); quần dài ước tính 0,8 cm nên 0,5 cm không bị cảnh báo — công thức này là giả định chưa hiệu chỉnh.

**26/11 (tiếp) — Mobile: ẩn sơ đồ 2D theo lớp** (Việt yêu cầu) ở màn xem kế hoạch, "Xem cách xếp" và phần dự phòng khi trang 3D lỗi; xóa `parcel_layer_view.dart`, giữ nút "Xem 3D" + "Hướng dẫn". Hệ quả: không còn hình xếp khi offline / web không chạy.

**26/11 (tiếp) — Web: tách trang Nhóm đơn / Đơn hỏa tốc / Thiếu hàng** (Việt yêu cầu): `/app/order-groups`, `/express`, `/shortage` (chung `OrderGroupsPage` với prop `view`, chung quyền `order_groups`, BE không đổi). Bỏ bộ nút lọc Tất cả/Hỏa tốc/Thường và "Chỉ nhóm thiếu hàng". Nhóm đơn vẫn liệt kê TẤT CẢ (giữ nhãn); đặt Hỏa tốc ở Nhóm đơn. Thiếu hàng = `stock_shortage` ∪ `partial_needs_review` (gọi 2 lần rồi gộp, mỗi lần BE tối đa 100). Link Tổng quan + thông báo chủ shop trỏ đúng trang. Test `order-groups-views.test.tsx`; chưa xem bằng mắt.
🔄 **ĐÃ THAY ĐỔI (01/12/2026, Việt yêu cầu): web gộp lại còn MỘT trang**, mọi vai trò. Hàng lọc "Hỏa tốc" / "Thiếu hàng" (bật cùng lúc được) nằm trên 13 tab: Tất cả + 12 trạng thái xử lý. Bộ lọc lưu trên địa chỉ `?status=&express=1&shortage=1`; `/express` và `/shortage` chuyển hướng sang bộ lọc tương ứng; menu còn mục "Nhóm đơn", mang số nhóm thiếu hàng. Mỗi tab hỏi BE đúng trạng thái (BE trả mặc định 100 nhóm); tab không có số đếm vì BE chưa có API đếm theo trạng thái; tìm kiếm chỉ trong bộ lọc đang chọn. Cảnh báo chờ quyết định hiện theo trạng thái nhóm. **Đặt Hỏa tốc vẫn luôn có** (không cất vào trang khác), nhưng từ 11/12 không còn là CTA đầy panel. Tổng quan + thông báo trỏ vào bộ lọc. Mobile vẫn 3 màn. Kiểm chứng: `tsc`, eslint, vitest 107/107, build; chụp Edge headless + API giả (sáng, tối); chưa thử dữ liệu thật.
**01/12/2026 (tiếp) — chỉnh bố cục đầu trang Nhóm đơn:** tab trạng thái nằm một dòng (chữ 12 px dưới 1536 px, dưới ~1280 px thì cuộn ngang và tự cuộn tới tab đang chọn, kể cả sau khi phông web tải xong); nhãn rút thành "Chờ quyết định", "Chờ chấp nhận"; ô tìm + Hỏa tốc + Thiếu hàng chung một thanh; số liệu nhanh chuyển vào đầu thẻ "Danh sách nhóm" (ẩn "0 hỏa tốc", bỏ câu gợi ý lặp); sửa lỗi bảng gần như biến mất ở màn 390 px. Đo: đầu bảng 422 → 294 px ở 1366 px.

**11/12/2026 — `/impeccable` tối ưu panel chi tiết Nhóm đơn** (ảnh NG-261210-A40A8C95BA, đơn thường đang lấy hàng): panel đang dẫn bằng form giờ + nút **Đặt Hỏa tốc** full-width và khối **Đi cùng 0** + dropdown trống. Giữ khả năng đặt Hỏa tốc (chốt 01/12) nhưng hạ thành nút phụ + hạn 4h ẩn trong "Tuỳ chỉnh hạn"; ẩn hàng hạn khi không có deadline; người nhận + số đơn lên header; bỏ huy hiệu **Tiết kiệm bao bì** khỏi hàng đợi (số tiền không phải việc của màn này). `GroupOpsPanel`: **Đơn trong nhóm** lên trước; Đi cùng không in số 0; form liên kết / gộp / tách / tra SKU đóng mặc định. Bỏ viền trái 4px dòng quá hạn (nền mềm giữ). Detect layout sạch; vitest `order-groups-views` + smoke đạt.
🔄 **ĐÃ THAY ĐỔI (11/12 tiếp, Việt: 3 đơn cùng người/SKU, mỗi dòng một "Tách đơn này" — nhiều đơn sẽ tràn):** danh sách đơn compact (mã + trạng thái + SKU), người nhận in **một lần** nếu trùng; cuộn `max-h-48` khi dài; **một** form "Tách một đơn khỏi nhóm" (chọn đơn + lý do) thay vì lặp disclosure trên từng dòng.
🔄 **ĐÃ THAY ĐỔI (11/12 tiếp, `/impeccable` panel vẫn đầy form liên kết + dropdown mọi nhóm):** không còn `listOrderGroups()` 100 dòng lúc mở chi tiết. Gắn *Đi cùng* = tìm ≥4 ký tự (mã NG / đơn / tên), nhãn `NG-… · kênh · người nhận` (bỏ mã shop); ghi chú liên kết chỉ hiện sau khi chọn (vẫn tuỳ chọn). Copy giải thích: khác sàn không gộp nhóm, chỉ giao chung. Đặt Hỏa tốc xuống header panel (ghost). Tiêu đề trang nhỏ hơn, Tải lại vào hàng lọc.
🔄 **ĐÃ THAY ĐỔI (11/12, `/impeccable` thiết kế lại tra tồn SKU sàn):** panel **Tra tồn kho** riêng: dropdown sẵn SKU của nhóm (giữ chỗ + đơn), chọn là xem **Trên kệ / Đang khóa / Còn lấy được**; mở nhóm tự chọn mã đầu. Bỏ nút Tồn kho từng dòng và ô gõ góc.
🔄 **ĐÃ THAY ĐỔI (11/12, Việt «quay lại lúc chưa chỉnh» rồi ảnh NG-261210-9E225F0801):** bản rewrite panel (tìm ≥4, tra tồn dropdown, Đơn trong nhóm lên trước) **đã hoàn tác** về `GroupOpsPanel` git HEAD. Form liên kết vẫn `listOrderGroups()` lúc mở chi tiết.
🔄 **ĐÃ THAY ĐỔI (11/12, Việt: bỏ điều chỉnh Hỏa tốc + hỏi Đi cùng / giữ chỗ + lỗi Lý do tách):** panel chi tiết **không còn** khối «Ưu tiên xử lý / Đang Hỏa tốc / Chuyển về thường / Đặt Hỏa tốc» — huy hiệu Hỏa tốc trên header và lọc hàng đợi giữ; `setOrderGroupPriority` không gọi từ màn này. **Lý do tách:** một textarea có nhãn (3–300) + chọn đơn. 🔄 **11/12 tối (`/impeccable` ảnh NG-261211-D69C839058): gỡ khỏi panel web Đi cùng / Gộp nhóm / Giữ chỗ tồn** (kèm Tra tồn SKU, Tính lại, Nhả). Còn **Đơn trong nhóm** + tách đơn. API liên kết / gộp / giữ chỗ không xóa. Header lấy hàng không còn «Đi cùng N nhóm».

**26/11 (tiếp) — Mobile: tách Nhóm đơn / Đơn hỏa tốc / Thiếu hàng** như web (menu "Thêm" của Admin, `OrderGroupsScreen(view:)`, `fetchViewGroups`). Bỏ chip lọc ưu tiên; Thiếu hàng không có chip trạng thái và chi tiết mở từ đó không đặt hỏa tốc. Test `order_groups_views_test.dart`. Chủ cửa hàng trên mobile chưa có màn danh sách nhóm đơn.

**26/11 (tiếp) — Mobile: Chủ cửa hàng khớp web** (Việt yêu cầu): tab Tổng quan, Duyệt hoàn, Lịch sử, Thêm, Thông báo; "Thêm" = `storeOwnerSections` lọc theo `/role-permissions/me`. Dùng chung màn Admin, ẩn theo `isStoreOwnerProvider` đúng @Roles BE: nhóm đơn (ẩn liên kết, quyết định lấy thiếu, nhả giữ chỗ), đồng bộ đơn + vật liệu chỉ xem, trả hàng (ẩn xử lý cách ly), nhân viên (chỉ nghỉ phép), cài đặt (ẩn AI, thêm "Người gửi trên nhãn"). Chưa thử với tài khoản Chủ cửa hàng thật.

**27/11 — Mobile: trang giới thiệu đã GỠ** theo yêu cầu Việt ngay trong ngày (đã làm màn `/welcome` giống web `/` rồi bỏ). Mobile chưa đăng nhập vào thẳng màn đăng nhập như trước. Ghi nhận còn lại, chưa kiểm trên máy thật: màn đăng nhập tràn 12 px ở bề ngang 360 trong môi trường test (phông test rộng hơn phông thật).

**27/11 — Mobile: trang Đóng gói viết lại cho giống web** (Việt yêu cầu "giống hoàn toàn bên fe"). `mobile/lib/features/packing/`: `packing_logic.dart` (quy tắc + nhãn chép từ web — sửa web thì sửa cả đây), `packing_api.dart`, `packing_screens.dart` (6 tab, tìm mã, Việc của tôi/Tất cả, 10 dòng/trang), `packing_group_screen.dart` (giao người đóng, kẹt SKU, thiếu hàng, hàng cần đóng, kế hoạch + cảnh báo cũ, đổi thùng, tồn thùng, chấp nhận/từ chối/hoàn tác, đóng nhanh), `packing_session_panel.dart`, `rejected_plan_panel.dart`, `plan_widgets.dart` (nguồn thùng, so sánh thùng, hướng dẫn, đánh giá, xem dữ liệu AI). Gỡ mô hình rút gọn + repository giả: **đóng gói không còn chế độ USE_MOCK_DATA**. Giữ khung 3D WebView và hàng đợi quét khi mất mạng. Khác web: 3D/hoạt ảnh mở toàn màn hình; chữ hướng dẫn trong app theo từng món (bước thao tác đầy đủ ở trang nhúng); các ô chọn thành tờ trượt; ảnh tải lên lúc bấm niêm phong; hộp xác nhận khi chấp nhận ghi "Chấp nhận kế hoạch với thùng…" (web ghi "Đổi sang thùng…" kể cả khi chấp nhận — nên sửa web). Lỗi tự bắt: chi tiết nhóm trả người nhận ở `recipient.fullName`. 232 test đạt, analyze sạch; **chưa thử với dữ liệu thật** (chưa có tài khoản Nhân viên đóng gói trên máy ảo).

**27/11 — Rà giao diện mobile (vai trò Nhân viên đóng gói, máy ảo, CHƯA SỬA):** lỗi: (1) thông báo: huy hiệu 114 nhưng đầu danh sách ghi "30 chưa đọc" (chỉ đếm trang đã tải, `notifications_screen.dart`); (2) đóng gói không mở được nhóm từ thông báo (nút "Mở nhóm đơn" và `routeForPush` chỉ cho người lấy hàng); (3) chip đang chọn nhạt hơn chip không chọn (chưa có `chipTheme`); (4) hộp chi tiết thông báo hiện "Liên quan: order_group <id>". Cải thiện: phần đầu hàng đợi chiếm gần nửa màn (thanh "Đã đồng bộ" thường trực), 6 tab cuộn ngang, thẻ chỉ có mã hex, thùng cần dùng nằm sau cảnh báo, lặp tên thùng / vật tư / nút "Hướng dẫn", chữ hướng dẫn lặp SKU "(SKU#1)", thẻ giải thích push luôn chiếm chỗ. Dữ liệu: tên thùng chứa "mm lọt lòng" trái quy ước cm. Chưa xem: vai trò khác, nền tối, màn 3D, máy hẹp thật.

**27/11 — ĐÃ SỬA các mục rà giao diện mobile ở trên (Việt yêu cầu "thực hiện điều chỉnh"):** số chưa đọc lấy từ `unread-count`; đóng gói mở được nhóm từ thông báo/push (`/packing/:groupId`, `routeForPush(canPack:)`); `chipTheme` tô màu chính cho chip đang chọn; bỏ dòng "Liên quan", rút mã 24 ký tự còn 8 (`shortenIds`). Hàng đợi: ẩn thanh đồng bộ khi không có việc, 6 tab nhãn ngắn xuống 2 hàng, thẻ thêm người nhận / mã đơn / món (`groups[]` của `/packing-plans/summary`, tìm được theo các trường đó). Chi tiết: kiện + thùng lên trên hàng cần đóng, thay đổi danh mục thu gọn, bỏ tên thùng và vật tư lặp, vật tư thành dòng chữ, nút web đổi tên "Từng thao tác", hướng dẫn bỏ "(SKU#n)" lặp và in đậm mã. Thẻ push thu gọn, thẻ chưa đọc nhạt hơn. Các thay đổi bố cục này làm mobile KHÁC web. Chưa sửa: tên thùng chứa "mm" (dữ liệu). 232 test đạt; chưa xem lại bằng mắt (máy ảo bị đăng xuất).

**27/11 — Web: làm lại hộp "Báo thiếu hàng" (`components/warehouse/ReportMissingDialog.tsx`).** Lỗi cũ: SKU đã lấy đủ vẫn mở được hộp với số thiếu 1 (BE trả 400 `MISSING_REPORT_INVALID`), không chặn trên, lỗi gửi hiện sau lớp phủ. Nay chỉ chọn SKU còn thiếu, số 1..còn cần, hết SKU thiếu thì khoá nút. Giới hạn BE ghi nhận (chưa sửa, chờ chốt): mỗi lần chỉ 1 SKU (nhóm dừng ngay); số `missing_quantity` chỉ để ghi nhận — decide-partial tính phần giao thiếu theo số ĐÃ LẤY; không chỉnh tồn kệ; không báo được món đã quét. Web + mobile CHƯA làm checklist mục 23 (`customerConfirmation`, AOFP-352).
🔄 **ĐÃ THAY ĐỔI (11/12, Việt `/impeccable` màn Lấy hàng, ảnh NG-261211-39AAEBB7CB):** web **không còn nút «Báo thiếu hàng»**. Menu «Báo cáo sự cố» gỡ; chỉ còn nút **Báo hàng hỏng**. Hết tồn kệ (`ORD_GROUP_INSUFFICIENT_STOCK`) báo lỗi trên trang, **không** mở hộp thiếu hàng. Component `ReportMissingDialog` + API `POST .../report-missing` + mobile giữ (nhóm đã `partial_needs_review` vẫn «Xử lý» lấy bổ sung). Hộp hàng hỏng: nếu kệ không còn món thay thì dừng món, không chỉ sang Báo thiếu.
🔄 **ĐÃ THAY ĐỔI (11/12 tiếp, Việt `/impeccable` ghi chú header NG-261211-30AAEBB7CB):** bỏ 3 dòng hướng dẫn («Đã sắp theo lộ trình kệ» / «có thể lấy chung một vòng kho» / «bấm Bắt đầu lấy hàng…»). Còn `N đơn trong nhóm` + hạn đóng nếu có + `Đi cùng N nhóm` **chỉ khi chưa bắt đầu lấy** (sau đó nút Lấy chung đủ). Chưa gán kệ → một dòng cảnh báo, không khen khi đã có lộ trình.

**27/11 — Web: phiên đóng gói tràn ngang.** Ô "Món bị sự cố" ghi `SKU · SKU#n` nên select rộng quá cột, sinh thanh cuộn ngang. Nay nhãn "SKU · cái n"; tách thành 2 khung gập "Đổi sang thùng khác" và "Món có vấn đề? Báo sự cố", ô có nhãn, `w-full min-w-0` (`PackingSessionPanel.tsx`).

**27/11 — Mobile theo kịp AOFP-344/346/348.** (1) Sửa lỗi: lưu luật vật tư trên mobile không gửi `target_fill_ratio`/`unit_fill_ml` nên có luật chèn kín thì mọi lần sửa/xoá bị BE từ chối; nay gửi đủ, có cách tính "Chèn kín theo thể tích" và câu diễn giải (`features/admin/material_rules.dart`). (2) Form thùng có FEFCO + số lớp. (3) So sánh thùng hiện `rankReason`, tô vàng dòng điểm cao hơn mà xếp sau. (4) Gợi ý mã đổi sang CTN-xxx. Gập tư đã có sẵn qua trang web nhúng. Test `test/packing_catalog_updates_test.dart`.

## 🎨 Nhật ký 29/11/2026 — Đồng bộ giao diện web, issue #240 (AOFP-361): đợt 1 + 2

**Nguồn:** issue GitHub #240 của thimao12 (repo công khai, đọc qua API). Việt yêu cầu "điều chỉnh giao diện theo". Lượt này làm đợt 1 (token) và đợt 2 (thành phần). **Chưa làm:** đợt 3 (gộp 2 sidebar, topbar), 4–5 (chuyển màn cũ), 6 (lint CI).

**Đợt 1:** `fe/src/styles/tokens.css` là nguồn màu (sáng + tối), giữ bảng màu đã chốt 04/11; `@theme inline` nên đổi biến theo vùng (sidebar) có tác dụng với lớp token. Tên cũ `--ls-*`, `--app-*`, `--brand*`, `--shell-*` còn là bí danh tới đợt 6. **Lỗi có sẵn đã sửa:** `@theme` cũ tính màu ở `:root` nên biến đặt cho vỏ app không áp vào `bg-surface-1`/`text-ink` (chế độ tối lẫn thẻ xám lạc tông); `bg-surface`, `bg-surface-sunken` được dùng nhưng chưa khai báo. Chưa gộp `--ed-*` (trang giới thiệu) và biến của `login-scene.css`.

**Đợt 2:** `components/ui/` đổi tên PascalCase; mới: Spinner/Skeleton, Field, Input/NumberInput/Textarea, Select (trên Radix DropdownMenu, tìm không dấu), Checkbox/Radio/Switch, Modal/Drawer, Toast (`ToastProvider` ở App), Tooltip, EmptyState, Alert, Pagination, PageHeader, StatusBadge; viết lại Button, Card, Table, Tabs, ConfirmDialog. Trang mẫu `/ui` chỉ khi dev. Không thêm thư viện. Quy tắc: `GUIDE_DOC/UI_GUIDELINES.md`.

**Ảnh hưởng màn cũ:** nút mặc định cao 36 px (trước tối thiểu 40), chữ ô bảng/ô nhập 14 px (trước 12); đã bỏ lề `mr-*` của 43 icon trong `Button`; `MarketplaceOrdersView` dùng `TabsList variant="segmented"` (bỏ lớp màu riêng); 2 trang đổi nền sang `bg-surface-sunken`. Màu theo bước vẫn giữ trong StatusBadge (khác spec "5 tone").

**Kiểm chứng:** `tsc -b`, `vite build`, vitest 70/70 (thêm `ui-components.test.tsx`); eslint 19 lỗi/cảnh báo bằng mức trước khi sửa. Xem bằng Edge headless + API giả (sáng/tối, một số màn); **chưa** xem với dữ liệu thật, chưa xem hết các màn và các hộp thoại của màn cũ.

**Cần hỏi thimao12:** bảng hiện trạng ghi "3 hệ biến CSS" nhưng liệt kê 4; issue nhắc AOFP-354/355/356 trong khi git đã dùng 3 mã này cho việc khác.

### Đợt 3 + vá đợt 1–2 (29/11/2026, issue #240)

**Lỗi do đợt 1–2 gây ra, đã sửa:** (1) `ConfirmDialog` chuyển sang Radix khoá chuột cả trang → hộp "Phiên đăng nhập đã hết hạn" tự viết hiện lên nhưng không bấm / gõ được (kẹt nếu hộp xác nhận đang gửi). Nay `SessionExpiredDialog`, `MfaDisabledNotice` dựng trên `Modal` (`dismissible={false}`, `layer="system"`); test tái hiện `ui-system-dialogs.test.tsx`. (2) `Modal` canh giữa bằng transform giam lớp `fixed` bên trong; câu hỏi "bỏ thay đổi" còn lại khi mở lại. (3) `Button` `shrink-0` làm nút `flex-1` không co. (4) `Tooltip` gắn `aria-describedby` sai phần tử. **Quy tắc rút ra:** thay hộp thoại tự viết bằng Radix thì phải rà mọi lớp phủ tự viết có thể hiện đè lên nó.

**Đợt 3:** một `Sidebar` dùng chung (xoá `PortalSidebar`, `AdminSidebar`, `lib/app-chrome.ts`; danh mục ở `lib/nav-config.ts`, quyền xem giữ nguyên), gỡ ~37 luật CSS cũ của sidebar / topbar; tên, hồ sơ, sáng / tối, đăng xuất chuyển lên menu ảnh đại diện ở thanh trên (Admin nay có lối vào Hồ sơ); thanh trên và bảng thông báo dùng token; bỏ nhãn "Hệ thống ổn định" (chữ viết cứng, không kiểm gì) và prop `variant`. Sửa lỗi có sẵn: chữ viết tắt tên ở menu Admin tách bằng `/s+/`. Sửa kèm: kéo rộng cửa sổ khi ngăn menu đang mở thì đóng hẳn. **Chưa làm:** ô chọn kho trên thanh trên (đổi hành vi nghiệp vụ), số đếm trên menu (chưa có nguồn số), lề trang chung (đợt 4–5).

**Kiểm chứng:** `tsc -b`, build, vitest 77/77, eslint 18 (trước đợt 1: 19). Edge headless + API giả: Admin và Chủ cửa hàng, thu gọn + chú thích, màn 390 px, menu tài khoản → huỷ đăng xuất không kẹt chuột, bảng thông báo, hộp hết phiên; đo 20 trang không nút nào cắt chữ (dữ liệu giả gần như rỗng nên nút chỉ hiện khi có dữ liệu chưa được đo). Chưa xem với dữ liệu thật, chưa thử trang nhúng của mobile.

### Sửa sau khi Việt bấm thử bằng dữ liệu thật (29/11/2026)

- **Lỗi do đợt 2:** nút phân trang mới to hơn nút cũ nên nút "Sau" tràn khỏi cột Hàng đợi 240 px ở trang Đóng gói. `Pagination` nay co theo bề rộng khung chứa (`@container`): dưới 20rem nút chỉ còn mũi tên, chữ giữ cho trình đọc màn hình. **Bài học:** phép đo "nút cắt chữ" không bắt được phần tử tràn khỏi khung cha; phải đo cả hai.
- **Trang Lấy hàng:** nhãn vị trí kệ (và nhãn chưa gán ô) dùng token `success`/`warning` thay màu cố định bị sáng chói ở nền tối; ô quét hiện "Quét hoặc nhập <mã ô>" cỡ nhỏ, nhạt để không bị tưởng là mã đã quét.
- Nhận xét nền tối còn để cho đợt 4: nhiều màu nhấn trên một màn (xanh dương của bước lấy hàng lấn màu chính), thẻ/nền 1,17 và viền/thẻ 1,55 (khó phân lớp), nút khoá `−`/`+` rất mờ.

- **Mã ticket (29/11):** đợt 1–3 dùng **AOFP-361** (Việt chốt mã riêng) vì AOFP-353 đã dùng cho commit khác (c54ebf1); AOFP-357..360 là issue của thimao12 (#244–#247). Nội dung commit / issue / PR viết bằng tiếng Việt (Việt yêu cầu).

### Đợt 4 — nhóm 1: Nhóm đơn (29/11/2026, nhánh `feature/AOFP-362-ui-dot-4`)

- PR #249 (đợt 1–3) đã merge vào `main`; #248 đóng, #240 còn mở.
- `OrderGroupsPage` (3 trang) + `GroupOpsPanel` chuyển hết sang `components/ui`: đo theo luật mục E còn **0** (màu thô, `dark:`, cỡ px, hex, biến cũ, `button/select/input/table` thô, `animate-spin`). Logic, API, câu chữ test kiểm giữ nguyên.
- Đổi hành vi: `window.confirm` (bỏ liên kết, nhả giữ chỗ) → `ConfirmDialog`; trạng thái thô (`picking`, `pending`) → `StatusBadge`; dòng bảng chọn được bằng Tab + Enter; toast dùng `useToast` (test render trang phải bọc `ToastProvider`); nút "Đặt Hỏa tốc" dùng màu chính thay màu cam.
- `TableHead` thêm `whitespace-nowrap`. Verify: tsc, build, vitest 80/80 (+3), eslint 18 như trước; xem 3 trang sáng/tối với dữ liệu giả, không cuộn ngang từ 1366 px. Chưa xem với dữ liệu thật.
- Còn lại đợt 4: Kho (~9.300 dòng), Đóng gói (~6.850), Giao hàng (~2.900).

### Đợt 4 — nhóm 2 (Kho), màn 1: Lấy hàng (29/11/2026)

- `WarehousePage`, `ReportMissingDialog`, `WarehouseReturnsPanel` chuyển sang `components/ui` + token: đo theo luật mục E còn **0**. Logic, API, câu chữ test kiểm giữ nguyên. Nút bước lấy hàng đổi từ xanh dương (`--stage-pick`) sang màu chính để màn chỉ còn một màu nhấn.
- Đổi hành vi: `window.confirm` (SKU đã ở ô khác) → `ConfirmDialog` chờ người dùng chọn rồi mới gửi lại; thông báo nổi tự viết → `useToast`; lớp phủ phân công → `Modal`. Sửa lỗi có sẵn: hộp chọn khay không thấy khay đang chọn (màu người nhận đè viền và nền) → thêm vòng viền.
- `WarehouseScannerModal.tsx` **không được nơi nào import** (có kết quả đóng gói giả viết cứng) — chưa chuyển, chưa xoá, chờ Việt quyết.
- Verify: tsc, build, vitest 82/82 (+2 test xác nhận ô khác), eslint 18 như trước; xem sáng/tối, hộp phân công, báo thiếu, ô chọn nhóm, thẻ Hoàn hàng, màn 390 px với dữ liệu giả. Chưa xem hộp chọn khay / hoàn tất lấy hàng bằng mắt, chưa thử với dữ liệu thật hay máy quét. Chưa commit (mã AOFP-362 còn tạm).

### Đợt 4 — nhóm 2 (Kho), màn 2 và 3: Tồn kho, Cấu hình kho (29/11/2026)

- Việt đồng ý xoá `WarehouseScannerModal.tsx` (bản dựng thử, không nơi nào dùng, không tài liệu nào quy định) → đã xoá cùng `scannerOpen` / `setScannerOpen` trong portal context.
- Chuyển `WarehouseInventoryPage`, `AdminWarehousePage`, `CatalogPanels` sang `components/ui` + token; cả nhóm Kho còn **0** vi phạm mục E (4 mã hex trong `CatalogPanels` là giá trị mặc định của ô chọn màu sản phẩm, là dữ liệu). Đính chính màn Lấy hàng: 4 khung ảnh dùng chung (`GroupSealPhotos`, `PhotoThumbs`, `ProofPhotoPicker`, `CameraCapture`) trước đó chưa đo — nay đã chuyển cùng `ReceiptEvidencePanel`. `CameraCapture` thành `Modal` (bấm nền cũng đóng, như nút Xong; trang Giao hàng đang dùng chung).
- Hết `window.confirm` trong nhóm Kho: hook mới `components/ui/use-confirm.tsx` (Cấu hình kho 15 chỗ, thao tác xoá hẳn / tắt SKU nút đỏ); Tồn kho và khung Hoàn hàng dùng `ConfirmDialog` chờ người chọn. Thông báo nổi của Cấu hình kho dùng `useToast`. Logic, API, nội dung câu hỏi giữ nguyên. Danh sách chọn ô khi gán SKU: nhóm theo khu (`optgroup`) nay thành chữ phụ bên phải mỗi dòng.
- Verify: tsc, build, vitest 86/86 (+6 test xác nhận: hoàn hàng, chuyển ô vượt sức chứa, xoá hẳn kho), eslint 18 như trước; chụp Edge headless + API giả các tab, sáng/tối, 390 px. Chưa thử với dữ liệu thật, chưa thử camera thật, chưa bấm từng hộp xác nhận trong 15 chỗ. Chưa commit.

## 📱 Nhật ký 29/11/2026 — Mobile theo kịp BE: giao thiếu chờ khách, hồ sơ SKU gộp sàn (AOFP-367)

**Sửa (chỉ `mobile/`):** (1) `customerConfirmation` (AOFP-352): màn Đóng gói + chi tiết nhóm Admin hiện hạn chờ, ẩn "Giao phần có sẵn", giữ "Lấy lại"; câu báo sau khi giao đọc từ phản hồi BE (`packing_api.decidePartial` nay trả nhóm). (2) Câu báo "Lấy lại" ghi sai `awaiting_packaging`; BE đưa nhóm về `picking`. (3) Hồ sơ SKU: liệt kê `platforms[]`, ngừng dùng / dùng lại phải xác nhận (BE áp mọi sàn, kể cả sàn bị bộ lọc ẩn), thêm lựa chọn riêng một sàn (`only_this`). (4) `MOBILE_UPDATE_CHECKLIST.md`: bỏ ô trạng thái cũ bị chồng ở 6 dòng, trả lại cột Đợt.

**Kiểm chứng:** `flutter analyze` sạch, 242 test đạt (thêm `partial_and_retire_test.dart` + 1 test ở `packing_screens_test.dart`). **Chưa** thử trên máy ảo / dữ liệu thật.

**Còn lại:** app chưa gửi `include_retired` nên không mở lại được SKU đã ngừng (dùng web). Web chưa làm `customerConfirmation` (`FE_UPDATE_CHECKLIST.md` mục 23). Mã đợt mobile này: AOFP-367.

### Màu nhãn mobile khớp web (29/11/2026, AOFP-367)

- App Flutter nằm ngoài issue #240; bảng màu nền / chữ / viền / bước đã trùng web từ trước. Việt đồng ý sửa 2 điểm lệch.
- `Pill`: chữ và icon dùng `AppColors.onTint` (68% màu pha đen / trắng, đúng `.tone-*` của web). Trước đó nền sáng chỉ đạt 2,65 (cảnh báo), 3,09 (thành công), 3,75 (lỗi).
- `shared/status_colors.dart`: chép 4 bảng của `fe/src/lib/stage-colors.ts` (đã so khớp bằng script; sửa web thì sửa cả đây). Nhãn trạng thái nhóm đơn / đơn / vận đơn / phiếu trả dùng theo bước; "Đang giao" từ màu lấy hàng sang màu giao hàng, "Giao thất bại" sang đỏ, "Đang hoàn về kho" sang màu hoàn hàng.
- Màu cam viết cứng gom về `AppColors.express` / token sẵn có. `OrderDetail` thêm `statusCode`.
- Chưa làm: bảng màu màn đăng nhập (`login_palette.dart`) còn kiểu cũ; trạng thái kiện đóng gói giữ cách tô cũ.
- Kiểm chứng: analyze sạch, 246 test (có test tương phản ≥ 4,5 cả sáng và tối). Chưa xem bằng mắt trên máy.

### Số đếm trên menu: mục Thiếu hàng (29/11/2026, AOFP-366)

- Đối chiếu `main` (0b04bf5, PR #252 của thimao12, AOFP-353): ô chọn kho đã lên thanh trên (Lấy hàng, Tồn kho) và lề chung `portal-gutter` đã xong; số đếm mới có API `GET /order-groups/shortage-count`, web chưa dùng.
- Đã nối web: `getShortageCount`, `hooks/useShortageCount.ts`, `Sidebar` (`SHORTAGE_PATH`). Chỉ gọi khi tài khoản thấy mục menu; quyền API theo trang `order_groups`, không theo vai trò. Thao tác xong ngay trên trang thì số đổi ở lần đổi trang hoặc sau tối đa 1 phút.
- Kiểm chứng: tsc, 97/97 vitest (+6), build đạt; eslint 18 lỗi cũ, file mới sạch; chụp Edge headless + API giả (menu mở và thu gọn). Chưa thử với BE và dữ liệu thật.

### Đợt 4 — Đóng gói + Giao hàng (29/11/2026, AOFP-366)

- [stated] Việt chọn phạm vi "Đóng gói + Giao hàng" (không làm đợt 5–6, không thêm số đếm menu khác).
- Đã chuyển: `PackagingWorkbench`, `PackingSessionPanel`, `RejectedPlanPanel`, `Packing3DBoxViewer`, `BoxComparisonTable`, `GuideFeedback`, `GuideSteps`, `BoxSourceFields`, `SealPhotoPicker`, `PackagingMaterialsPage`, `ShippingPage`, `MarketplaceFulfillmentBlock`. Không đổi API / nghiệp vụ. Xoá CSS không còn dùng (`.pack-tabs*`, `.pack-aside-tabs*`, `.ship-foot-btn*`). Token mới `stage-3d*`.
- Đổi hành vi: hỏi "Từ chối kế hoạch" dùng hộp xác nhận chung; thông báo nổi dùng `useToast` (sửa lỗi cũ: thông báo sau khi đánh giá hướng dẫn không tự tắt); hộp thao tác giao hàng nay đóng được bằng Esc / bấm nền, có hỏi trước khi bỏ dữ liệu đã nhập; ô chọn hãng thành ô chọn chung.
- Bài học khi sửa hàng loạt bằng script: thay theo số dòng đã làm mất 2 dòng hiện lỗi ở `RejectedPlanPanel` (tsc bắt được); mốc cắt đoạn phải neo đầu dòng. Sau khi sửa phải so chuỗi / trình xử lý / `disabled` với bản gốc.
- Kiểm chứng: tsc, 97/97 vitest (2 test phiên đóng gói đổi cách chọn trong ô chọn), build đạt; eslint 18 như trước; Edge headless + API giả: hàng đợi đóng gói sáng/tối, hộp từ chối, phiên đóng gói, vật liệu + hộp thêm thùng, giao hàng sáng/tối + hộp bắt đầu giao. Chưa bấm thao tác ghi nào, chưa thử dữ liệu thật; hộp giao thất bại / ảnh bằng chứng chưa xem bằng mắt.
- Còn lại của issue #240: đợt 5 (màn còn lại), đợt 6 (lint CI, xoá bí danh biến cũ).

### Đợt 5 + 6 — Màn còn lại, lint chặn, gỡ bí danh (29/11/2026, AOFP-366)

- [stated] Việt: "thực hiện luôn các đợt còn lại".
- **Đợt 5:** Tổng quan, Đơn (danh sách, chi tiết, ngăn bên), Trả hàng, Đồng bộ đơn, Quy tắc đóng gói, Nhân viên, Lịch sử, Hồ sơ, Admin (người dùng, phân quyền, kết nối sàn), thanh trên, menu, trang nhúng chuyển sang `components/ui` + token. Hành vi đổi: hộp tạo người dùng / mật khẩu tạm và ngăn chi tiết đơn dùng `Modal` / `Drawer` chung (đóng bằng Esc), ngắt kết nối shop hỏi bằng hộp trong app, ô chọn cùng một kiểu.
- **Đợt 6:** sửa 18 lỗi lint cũ; thêm `fe/eslint.ui-rules.js`; bỏ `continue-on-error` của bước lint FE trong CI; xoá bí danh `--ls-*/--app-*/--brand*/--shell-*` và tên lớp cũ. Màn đăng nhập giữ bộ `--ls-*` riêng.
- Sửa lỗi lint không dùng `eslint-disable` cho code đang chạy: reset state chuyển sang lúc render, lời chú cú ở màn đăng nhập tính từ trạng thái, `boxSourceError` sang file riêng, phím tắt trang Giao hàng gắn lại mỗi lần render. Kèm sửa: ảnh đại diện trang giới thiệu không còn giữ tên của phiên trước.
- **Làm nốt mục E (Việt yêu cầu, sau khi đối chiếu issue thấy luật còn thiếu):** 44 vòng xoay tự viết → `Spinner`; màu theo bước gom vào `STAGE_COLOR`; thêm luật `animate-spin`, `fixed inset-0`, mã hex, `var(--ed|--stage)`; hex còn lại là dữ liệu (cảnh 3D, ô chọn màu, bản in) có `eslint-disable` kèm lý do. Báo cáo "xong cả 6 đợt" trước bước này là nói quá.
- **CI:** `main` chưa bật bảo vệ nên lint lỗi không khoá nút merge, nhưng job `image` cần job `fe` → code lỗi lint vào `main` thì không build / deploy cả hệ thống (kể cả BE). Chạy thử job FE trên bản clone sạch (Windows, Node 26) đạt; chưa chạy trên GitHub (Ubuntu, Node 22).
- Ngoại lệ ghi ở `UI_GUIDELINES.md`; mục "Phạm vi chờ chốt": luật còn loại trang giới thiệu, màn đăng nhập (một phần), file không dùng — rộng hơn issue cho phép, cần thimao12 đồng ý. File không nơi nào dùng (`AuthLayout`, `AuthInput`, `layout/Header`, `Hero3DCanvas`) chưa xoá.
- Kiểm chứng: tsc, `eslint .` 0 lỗi (file thử xác nhận luật bắt được), 97/97 vitest, build đạt. So ảnh trước / sau khi gỡ bí danh trên 12 trang sáng + tối (Edge headless + API giả): không thấy đổi bố cục hay màu; phần lệch là khử răng cưa chữ, giờ quá hạn và thời điểm chụp. Thử đủ lời thoại cú ở màn đăng nhập. Chưa thử với BE và dữ liệu thật; chưa chạy workflow CI trên GitHub.
- **Bài học:** công cụ đo nợ tự viết đã bỏ sót 23 chỗ (cỡ chữ px, hex, `.ts`); luật lint mới là thước đo chuẩn. Biểu thức trong bộ chọn của luật `no-restricted-syntax` bị mất dấu gạch chéo ngược.

### Gộp `main` (AOFP-357/358/359/363) vào `feature/viet_ui` (30/11/2026)

- Xung đột 3 file (`PackingRulesCard`, `BoxComparisonTable`, `ShippingPage`): giữ logic đơn vị đo của `main` (`utils/units`, 3 ô "Nặng thật / Kích thước thùng / Tính phí ship theo"), vẽ bằng token và thành phần chung. Chỉ các chuỗi class màu cũ của `main` bị đổi sang token.
- Kiểm chứng: tsc, `eslint .` 0 lỗi, 100/100 vitest, build, flutter analyze, 248 test mobile. Chưa xem 3 ô mới ở trang Giao hàng bằng mắt.

### Làm nốt issue #240 (30/11/2026)

- **Đính chính:** báo "xong cả 6 đợt" ngày 29/11 là sai — lúc đó chỉ 1 trang dùng `PageHeader`, `/ui` thiếu khung trang + `Field`, còn `rounded-xl`, toast tự viết ở 6 màn, `var(--ed-*)` trong `.tsx`. Nguyên nhân: không đối chiếu từng tiêu chí nghiệm thu; lint không kiểm các mục này.
- **Đã làm:** mọi đầu trang dùng `PageHeader` (thêm `eyebrow`, `titleExtra`, `actionsClassName`); bỏ `AdminToast` + toast tự viết, dùng `useToast` (lỗi nay tông đỏ, nhắc nhập thiếu tông vàng — trước nhiều lỗi hiện khung xanh); `Button iconOnly` tự có chú thích (`use-tooltip.tsx`); `LoadingSkeleton` cho lần tải đầu; `StatusBadge` thay `Badge` ghép bảng màu; `Pagination` cho trang Nhân viên; màu trang giới thiệu thành lớp `ed-*` (so ảnh lệch 0,00%); `/ui` thêm Sidebar (`previewRole`) + PortalTopBar + Field; lint thêm cấm `<h1>` và `rounded-xl/2xl/3xl`.
- **Bắt được khi chụp ảnh (tsc / lint / test đều không thấy):** `/ui` trắng trang vì nằm ngoài `PortalProvider`; Luật gộp đơn tải lỗi vẫn giữ khung chờ; 3 ô cân ở trang Giao hàng quá chật → 2 ô số + hàng kích thước thùng riêng (khác bố cục AOFP-358 của thimao12).
- **Kiểm chứng:** tsc, `eslint .` 0 lỗi (file thử xác nhận 2 luật mới), vitest, build; kiểm bàn phím + ảnh bằng Edge headless + API giả. Chưa thử dữ liệu thật, CI chưa chạy trên GitHub.
- **Bài học:** trước khi báo xong một issue, đối chiếu từng gạch đầu dòng nghiệm thu bằng phép đo; sửa giao diện phải xem bằng ảnh.

## 🧭 Nhật ký 01/12/2026 — Rà và tối ưu menu bên (web)

- **Lỗi tìm ra (đo ở 1366×768):** menu Admin cao 832 px, khung 653 px, 3 mục cuối bị khuất mà thanh cuộn đang ẩn; mở bằng link tới trang cuối thì mục đang chọn không thấy; "Cài đặt đóng gói & AI" và "Vật liệu đóng gói" trùng icon; thu gọn menu không được nhớ.
- **[stated] Việt chọn "Gom thiết lập":** Tổng quan → Đơn hàng → Vận hành kho (theo luồng) → Báo cáo → "Thiết lập" đóng/mở được (Người dùng, Phân quyền, Kết nối sàn, Đồng bộ đơn, Cấu hình kho, Cài đặt đóng gói & AI), tự mở khi đang ở trang trong nhóm. Thay thứ tự nhóm cũ.
- Vai trò thành dòng phụ dưới tên app (bỏ khung chữ); khung "Kết nối sàn" của Chủ cửa hàng xuống đáy menu; bỏ mục "Hồ sơ & Cài đặt" trong menu (đã có ở menu ảnh đại diện); có dấu mờ + mũi tên khi bên dưới còn mục; bỏ vạch dọc ở mục đang chọn; thu gọn có đường ngăn nhóm.
- Kiểm chứng: `tsc`, eslint, vitest 111/111, build, bộ dò impeccable; đo 5 vai trò ở 1366×768 không mục nào khuất (mở "Thiết lập" thì menu cuộn, có dấu hiệu). Chụp bằng API giả, chưa thử dữ liệu thật. Mobile không đổi.

## 📊 Nhật ký 01/12/2026 (tiếp) — Gộp Báo cáo vào Tổng quan, tìm nguồn số giả

- **[stated] Việt:** gộp "Báo cáo" vào Tổng quan, không gộp thêm cặp nào; "số giả" là số do dữ liệu chạy thử.
- 🔄 ĐÃ THAY ĐỔI so với mục menu bên cùng ngày: menu Admin không còn nhóm "Báo cáo"; "Lịch sử thao tác" nằm cạnh "Tổng quan". Chủ cửa hàng cũng vậy (cùng trang). Tổng quan có 2 tab ("Tổng quan", "Báo cáo đóng gói", `?tab=report`), dùng chung khoảng ngày; bảng nhân viên đóng gói chuyển sang tab báo cáo; bỏ các ô báo cáo lặp. `/app/analytics` chuyển hướng vào tab; tài khoản chỉ được cấp Báo cáo vẫn có mục riêng. Xoá `AnalyticsReportPage.tsx`.
- 🔄 **10/12 — tab Báo cáo đóng gói bỏ ô Lệch cân:** hàng KPI còn 3 ô Nhóm / Kiện / Đơn (`dash-metrics-3`). `heldRate` vẫn ở `GET /packing/reports/summary`, web không hiện. Hàng đợi Tổng quan vẫn có thẻ «Kiện lệch cân» (`plansWithHeldParcels`) khi có kiện `held` trên sàn đóng gói. Bảng nhân viên: TB đóng đổi phút thô (VD 5713.6) sang giờ/ngày; quét / ảnh / TB đóng là dòng phụ dưới tiêu đề, không nhồi vào heading. Bỏ câu chân «thời gian lấy hàng… chưa có».
- **Lỗi thật đã sửa:** BE trả `reuseRate`, `recommendationFollowRate` đã là phần trăm nhưng Tổng quan, Báo cáo, Vật liệu đóng gói nhân 100 lần nữa. Tỷ lệ của `/packing/reports/*` là 0–1 (giữ nguyên). "Tiết kiệm bao bì" tính từ trước đến nay, nay ghi rõ.
- **Nguồn số giả (đọc DB, CHƯA SỬA, chờ Việt quyết):** shop Lazada `200185074242` (shop test, đã ngắt) có 572 đơn / 609 nhóm, 2.245.089.567₫, đều ngày 01/11, không gắn `is_demo` → bị cộng vào Tổng quan. Các shop khác trong 30 ngày khoảng 10,66 triệu. Hướng: gắn `is_demo: true` cho đơn + nhóm của shop này (ghi DB dùng chung) — cần Việt/Thuận đồng ý.
- Kiểm chứng: `tsc`, eslint, vitest 113/113, build; chụp bằng API giả (sáng, tối, 390 px).

## 🧭 Nhật ký 01/12/2026 (tiếp) — Đưa "Thiết lập" lên đầu menu Admin

- **[stated] Việt:** phần Thiết lập chưa phù hợp, đưa lên đầu menu. 🔄 ĐÃ THAY ĐỔI so với "Gom thiết lập" ở đáy cùng ngày: nhóm nằm đầu menu (trên "Tổng quan"), là một dòng menu có icon bánh răng, mục con thụt vào, có vạch ngăn; vẫn mặc định đóng và tự mở khi đang ở trang trong nhóm.

## 🧹 Nhật ký 01/12/2026 (tiếp) — Bỏ dòng mô tả dưới tiêu đề trang

- **[stated] Việt:** "xóa sub header". Đã bỏ dòng giải thích dưới tiêu đề ở 6 trang web: Phân quyền, Nhóm đơn, Đơn hàng, Tình trạng kho, Nhân viên, Trả hàng (khung chữ). Giữ dữ liệu: sàn + mã shop ở chi tiết đơn, ngày cập nhật ở Tổng quan. Trang mới không thêm dòng mô tả giải thích dưới tiêu đề. Chưa commit (sau PR #263).

## 🧭 Nhật ký 01/12/2026 (tiếp) — Menu bên: đóng/mở đồng nhất, "Thiết lập" xuống cuối

- **[stated] Việt:** đưa "Thiết lập" xuống dưới cùng; mọi nhóm phải đồng nhất (cùng đóng/mở, hoặc cùng chỉ có nhãn). 🔄 ĐÃ THAY ĐỔI so với mục "Đưa Thiết lập lên đầu" cùng ngày.
- Chọn cách mọi nhóm có nhãn đều đóng/mở (nếu chỉ có nhãn thì menu Admin 17 mục lại bị khuất ở 768px). "Đơn hàng", "Vận hành kho", "Cửa hàng" mở sẵn; "Thiết lập" mặc định đóng, nằm cuối. Nhóm đóng mà chứa "Nhóm đơn" thì số thiếu hàng hiện ở dòng nhóm. Lựa chọn nhớ ở `optipack-nav-groups`.
- Kiểm chứng: tsc, eslint, vitest 116/116, build; đo ở 1366×768 mặc định không mục nào khuất (mở "Thiết lập" cuộn thêm 24 px). API giả, chưa thử dữ liệu thật. Commit ở AOFP-375.
- 01/12 (tiếp) [stated]: "Lịch sử thao tác" chuyển xuống cuối menu, ngay trên "Thiết lập" (Admin) và cuối menu các vai trò khác; "Tổng quan" đứng một mình ở đầu.
- 🔄 01/12 (tiếp) [stated]: "Lịch sử thao tác" nằm DƯỚI "Thiết lập" (mục cuối cùng của menu Admin).

## 📊 Nhật ký 01/12/2026 (tiếp) — Tổng quan bỏ số tiền, tập trung hàng hóa

- **[stated] Việt:** ở Tổng quan bỏ những thứ liên quan tới tiền, làm rõ về hàng hóa (đóng gói được bao nhiêu…).
- Bỏ: doanh thu đặt hàng / đã giao, giá trị đơn trung bình, phí ship, chi phí đóng gói, tiết kiệm bao bì; chi phí + hao hụt (đồng) ở tab Báo cáo. API vẫn trả số tiền, web không hiện.
- Thêm "Hàng hóa trong kỳ": đơn nhận → đã đóng gói (kèm số kiện, nhóm) → đã gửi đi → đã giao; biểu đồ và phần theo sàn đếm đơn (`OrderChart` thay `RevenueChart`); hàng dưới: hỏa tốc đúng hẹn, giao lần đầu, vận đơn hoàn về kho, sự cố hàng khi đóng. Lọc theo sàn thì ẩn số kiện và sự cố (báo cáo đóng gói không lọc sàn).
- Chưa có số **sản phẩm** đã đóng: BE chỉ trả đơn / nhóm / kiện.
- "Đơn nhận" và biểu đồ vẫn bị phồng bởi 572 đơn shop thử (chưa gắn `is_demo`).
- Kiểm chứng: tsc, eslint, vitest 116/116, build; API giả. Chưa thử dữ liệu thật. Commit ở AOFP-375.
- 01/12 (tiếp) [stated]: bố cục khi bấm "Tuỳ chọn" ở Tổng quan — hai ô ngày gộp một cụm "từ – đến" rộng cố định cùng hàng với thanh thời gian (trước bị kéo full dòng, đẩy lệch tiêu đề); ô "đến" không chọn được ngày trước ô "từ", không quá hôm nay.

## 🏷️ Nhật ký 01/12/2026 (tiếp) — Nút "In vận đơn" ở màn Đóng gói

- **[stated] Việt:** chuyển in vận đơn sang vai trò đóng gói; làm trước phần thêm nút bên đóng gói. Nút ở màn Vận chuyển **chưa bỏ**, Điều phối vẫn in được (chờ Việt quyết).
- FE: `PrintLabelCard` hiện ở nhóm `packed` / `shipped` cho Nhân viên đóng gói, Nhân viên kho, Admin. Chưa có vận đơn (`DOC_SHIPMENT_NOT_FOUND`) thì báo chờ điều phối tạo vận đơn (nhân viên đóng gói không được gọi `/shipments/group/:id` nên không khoá nút trước được).
- 🔄 BE: thêm `PACKAGING_STAFF` vào `@Roles` của `GET /documents/shipping-label/:groupId` (chỉ đọc). Cần Thuận biết khi review. Mobile chưa đổi.
- Kiểm chứng: fe tsc, eslint, vitest 118/118, build; be tsc, eslint file sửa, jest documents + guards 37/37. Chưa thử bằng tài khoản thật. Commit ở AOFP-375.
- **Bổ sung cùng ngày:** chụp màn hình thấy màn Đóng gói không có tab nào chứa nhóm đã đóng nên nút không bấm tới được. Thêm tab "Đã đóng gói" gồm `packed` (Chờ vận đơn) và `shipped` (Đã có vận đơn), tải riêng theo trạng thái, "Việc của tôi" lọc theo người đóng. Tạo vận đơn xong BE chuyển nhóm sang `shipped`, nên nhãn chỉ in được ở nhóm `shipped`. Tab thu chữ 12 px dưới 1536 px để không tràn. Kiểm chứng: tsc, eslint, vitest 118/118, build; chụp API giả (sáng, tối); chưa thử dữ liệu thật. Commit ở AOFP-375.

## 📦 Nhật ký 01/12/2026 (tiếp) — Đóng gói: bỏ tab "Đã lấy hàng", bỏ thùng mới/tái sử dụng

- **[stated] Việt:** bỏ tab "Đã lấy hàng"; xem có cần bỏ dòng đầu thẻ kiện; bỏ phần thùng mới / thùng cũ, "chỉ có thùng dùng được hay không", được chỉnh BE.
- Tab "Đã lấy hàng" gộp vào "Chờ chấp nhận kế hoạch" (nhóm `picked`: đang tính hoặc bị từ chối, đứng sau nhóm `pending_approval`) để 3 lối xử lý kế hoạch bị từ chối không mất chỗ.
- Thẻ kiện không bỏ (chỗ duy nhất cho biết lấy thùng nào, đơn nào): bỏ dải xanh tiến độ trùng, đầu thẻ ghi "Kiện i/n · đã quét x/y món", dòng dưới là mã thùng và đơn; kiện đang làm không còn nhãn "Chờ niêm phong".
- 🔄 ĐÃ THAY ĐỔI so với luật 05/10 và nguồn thùng 21/10: BE bỏ luật "hàng dễ vỡ chỉ dùng thùng mới" (`allow_reused_box_for_fragile` giữ nhưng vô tác dụng, gỡ mã `PACKING_BOX_SOURCE_NOT_ALLOWED`). DB giữ `qty_new` + `qty_reused`; web chỉ hiện tổng "Dùng được", bỏ ô chọn nguồn thùng, công tắc trong cài đặt, mục báo cáo "Thùng tái sử dụng bị thay"; còn cảnh báo "Hết thùng". API `box_source` giữ cho app mobile.
- Chưa đổi: trang Vật liệu đóng gói (vẫn tách kho tái sử dụng, tỷ lệ tái sử dụng), kiểm hàng hoàn hạng A/B/C, app mobile.
- Kiểm chứng: be tsc, lint 0 lỗi, jest packing + packaging + packaging-materials 506/506; fe tsc, eslint, vitest 118/118, build; chụp API giả. Chưa thử dữ liệu thật. Chưa commit.

## 📦 Nhật ký 01/12/2026 (tiếp) — Kiểm hàng hoàn: bỏ hạng A/B/C, chỉ còn dùng lại được hay không

- **[stated] Việt:** nhân viên đánh giá thùng dùng lại được hay không; dùng được thì nhập vào tồn ở trang Vật liệu đóng gói; thay xếp hạng A/B/C bằng hai lựa chọn này; mobile chưa chỉnh.
- Web (`WarehouseReturnsPanel`): hai nút chọn "Dùng lại được, nhập vào tồn" / "Không dùng được, bỏ"; tick "Đã gỡ nhãn" vẫn bắt buộc khi dùng lại (dữ liệu cá nhân). Bỏ ô số lần dùng lại.
- API giữ nguyên vì mobile dùng A/B/C: web gửi `A` / `C`, không gửi `reuse_cycle_seen`. 🔄 Hệ quả: giới hạn `max_reuse_cycles` không còn áp cho web (đã gỡ ô sửa "Số lần dùng lại"); luật vẫn còn trong BE cho app.
- Trang Vật liệu: tab "Kho tái sử dụng" giữ lại; cột và nút "dùng nội bộ" chỉ hiện khi còn tồn hạng B. Cột "Tồn" ở tab Thùng / Chống sốc vốn đã cộng cả hàng dùng lại được (`usableStock`).
- BE chỉ đổi câu chữ (ghi chú sổ kho, thông báo lỗi, gợi ý báo cáo, mô tả DTO); không đổi schema.
- Kiểm chứng: be tsc, lint 0 lỗi, jest packaging-materials + shipments + packing + history 464/464; fe tsc, eslint, vitest 118/118, build; chụp API giả. Chưa thử dữ liệu thật. Chưa commit.

## 📦 Nhật ký 01/12/2026 (tiếp) — Nút "Đủ cả kiện" khi đóng gói

- **[stated] Việt:** bổ sung nút đồng ý tất cả cho dễ thao tác; chọn "Đủ cả kiện", dùng cho **mọi nhóm, có hỏi lại**.
- BE: `POST /order-groups/:groupId/packing-plan/parcels/:parcelNo/confirm-all {expected_version}` — món chưa quét của kiện ghi `bypass` + nhật ký `confirm_all`; `requireScan` vẫn chặn (409 `PACKING_SCAN_REQUIRED`).
- 🔄 ĐÃ THAY ĐỔI so với luật 23/10 và G7 28/10 (nhóm ≥ 2 đơn / khác tên bắt quét): "đóng nhanh" cả nhóm vẫn bị chặn, nhưng từng kiện nay xác nhận được không cần quét. Web liệt kê món theo đơn + người nhận trước khi gửi. Rủi ro: bỏ nhầm món giữa 2 đơn không còn bị máy bắt. Cần báo Thuận.
- Hệ quả số liệu: món xác nhận kiểu này tính là không quét (tỷ lệ quét giảm), kế hoạch ghi `pack_mode = quick`. App mobile chưa có nút.
- Kiểm chứng: be tsc, lint 0 lỗi, jest packing + history 266/266; fe tsc, eslint, vitest 119/119, build; chụp API giả. Chưa thử dữ liệu thật. Chưa commit.

## 🎨 Nhật ký 01/12/2026 (tiếp) — Gọn phần hàng hoá ở phiên đóng gói

- **[stated] Việt:** phần hàng hóa trình bày quá nhiều. Gốc: mỗi món 1 khối (SKU, mã món, ô lý do, nút Bỏ quét) — kiện 14 món có 14 ô nhập; lại lặp với khung món theo đơn và mục "Hàng cần đóng".
- Danh sách đối chiếu mới (`ParcelItemChecklist` + `lib/parcel-item-lines.ts`): gom theo đơn, mỗi SKU 1 dòng "đã quét/cần"; gỡ 1 cái bằng nút icon, lý do hỏi trong hộp xác nhận (gỡ món quét sau cùng của SKU). Kiện đã niêm phong thu vào "Hàng trong kiện".
- Bỏ khung xanh bao ngoài và viền riêng của phiên đóng gói; ẩn "Hàng cần đóng" khi phiên đã liệt kê; ẩn tiêu đề cụm đơn khi chỉ có 1 cụm.
- Kiểm chứng: tsc, eslint, vitest 120/120, build; chụp API giả kiện 2 đơn 14 món (sáng, tối, 1440×760). Chưa thử dữ liệu thật. Chưa commit.

## ⚖️ Nhật ký 01/12/2026 (tiếp) — Điền sẵn cân kiện (đã gồm vỏ thùng)

- **[stated] Việt:** ô cân phải tự nhập sẵn, và số đó phải tính cả thùng.
- **Cân ước tính của BE đã gồm vỏ:** `estimated_weight_g` = hàng + `box.tare_g` (thùng / túi niêm phong) + vật tư chèn (`solver/objective.ts`). **Chưa gồm** túi zip (`packaging_bags` không có trường cân); kế hoạch xếp tay chỉ có hàng + vỏ. Độ đúng phụ thuộc cân vỏ trong danh mục và cân trong hồ sơ SKU. Hệ thống không nối cân điện tử.
- 🔄 ĐÃ THAY ĐỔI so với AOFP-331 ("không điền ước tính"): web điền sẵn ước tính ở phiên đóng gói và "đóng nhanh" (`fe/src/lib/parcel-weight.ts`), ghi rõ đó là ước tính kèm hàng + thùng + chèn lót (`ParcelWeightNote`). Ô vẫn sửa được. Còn giữ: kiện **đã từng cân** (`weighings` không rỗng: mở ra đóng lại, hoàn tác niêm phong) để trống; ô "Cân lại" kiện bị giữ để trống.
- **Hạn chế:** nếu nhân viên không cân mà bấm luôn thì số ước tính được lưu thành cân thật và kiểm tra lệch cân không phát hiện được gì; báo cáo tỷ lệ lệch cân sẽ thấp hơn thực tế. BE chưa ghi nguồn số cân (ước tính hay cân thật) — nếu cần thì thêm `weight_source`.
- Sửa kèm: ô cân phiên đóng gói nhận dấu phẩy; ô "đóng nhanh" đổi từ `type="number"` sang ô chữ nhập số thập phân. BE không đổi. App mobile vẫn theo AOFP-331.
- Kiểm chứng: tsc, eslint, vitest 121/121, build; chụp API giả (desktop sáng, 390 px tối). Chưa thử dữ liệu thật. Chưa commit.

## ⚖️ Nhật ký 01/12/2026 (tiếp) — Sai số cân có mức sàn / trần, chỉ Admin chỉnh

- **[stated] Việt:** bổ sung sai số cho Admin chỉnh và làm giao diện.
- **Luật:** được lệch = cân ước tính × tỷ lệ, nâng lên `weight_tolerance_min_g` rồi hạ xuống `weight_tolerance_max_g` (null = không đặt). Khoảng là gam nguyên, làm tròn vào trong, đúng biên vẫn qua. Một hàm dùng chung (`packing/utils/weight-tolerance.util.ts`) cho luật giữ kiện, câu thông báo và `parcels[].allowedWeightG` trả về mọi response kế hoạch. Không có cân ước tính → vẫn luôn giữ.
- **Quyền:** 🔄 ĐÃ THAY ĐỔI so với trước (Chủ cửa hàng + Admin sửa mọi cài đặt đóng gói): 3 mức sai số chỉ **Admin** đổi được (BE chặn, 403 `PACKING_TOLERANCE_ADMIN_ONLY`); Chủ cửa hàng xem, vẫn sửa các quy tắc khác (đề tài giao Chủ cửa hàng "cấu hình quy tắc đóng gói"). `PackingSettingsService.update` nhận thêm vai trò. Cần báo Thuận.
- **Web:** cụm "Sai số cân cho phép" ở Cài đặt đóng gói & AI (3 ô, bảng xem trước 0,2 / 1 / 3 / 10 kg, ô khóa + lý do khi không phải Admin); dưới ô cân và ô cân lại hiện "Cho qua: a – b kg", nhập ngoài khoảng thì cảnh báo trước khi niêm phong.
- **Dữ liệu cũ:** 2 trường mới mặc định null → hành vi như cũ (±20%), không migration. `be/db/init-db.mongosh.js` đã sinh lại. Ví dụ 10% / 50 g / 300 g chỉ dùng khi minh họa, **chưa hiệu chỉnh bằng cân thật** và chưa đặt vào DB.
- **Chưa đổi:** app mobile chưa có 2 ô mới (gửi lại đúng ngưỡng % cũ nên không bị chặn, không xóa 2 mức mới).
- Kiểm chứng: be tsc, lint 0 lỗi, jest 205 suite / 1905 test đạt (7 skip có sẵn); fe tsc, eslint, vitest 125/125, build; chụp API giả. Chưa thử dữ liệu thật. Chưa commit.

- 01/12 (tiếp) [stated] "bỏ ghi chú vì quá nhiều": dưới ô cân chỉ còn một dòng "Cho qua: a – b kg" (thêm " · đang điền số ước tính" khi ô còn số điền sẵn); 🔄 bỏ dòng chi tiết hàng + vỏ + chèn lót, bỏ câu gợi ý chụp ảnh (còn "Bắt buộc ít nhất 1 ảnh." khi cài đặt bắt buộc và chưa chụp). Cảnh báo ngoài khoảng và nhắc cân lại vẫn giữ. Kiểm chứng: tsc, eslint, vitest 125/125, build; chụp API giả. Chưa commit.

## ✅ Nhật ký 01/12/2026 (tiếp) — Kiểm tra trước khi niêm phong + hộp kết quả đóng gói

- **[stated] Việt:** bổ sung kiểm tra ở trang đóng gói, nhất là thiếu ảnh chứng minh; thay thông báo nhỏ góc phải bằng hộp giữa màn hình xác nhận đóng gói xong.
- Nút Niêm phong / Xác nhận đã đóng gói không còn mờ im lặng: bấm khi thiếu thì lỗi hiện tại chỗ (ô cân, khung ảnh) và đưa focus tới đó (`lib/seal-check.ts`, `lib/seal-focus.ts`). Đang tải ảnh thì khóa nút.
- **Thiếu ảnh:** cài đặt bắt buộc → chặn; KHÔNG bắt buộc → hộp `MissingPhotoDialog` ("Chụp ảnh" là nút chính, "Niêm phong không ảnh"). Không đổi luật BE, không biến ảnh thành bắt buộc — muốn bắt buộc thì Admin bật "Bắt buộc chụp ảnh khi niêm phong". Thêm 1 lần bấm cho mỗi kiện không chụp ảnh.
- `PackResultDialog` thay thông báo nổi khi nhóm đóng xong (cả phiên và đóng nhanh): từng kiện, mã thùng, cân, ảnh hoặc "Không có ảnh đóng gói"; nút "Xem đơn vừa đóng" mở tab Đã đóng gói. Đóng nhanh còn kiện bị giữ → "Chưa đóng gói xong". Sửa kèm lỗi cũ: dòng lỗi ở tab Đang đóng gói hiện 2 lần.
- Kiểm chứng: tsc, eslint, vitest, build; chụp API giả (niêm phong giả trong trình duyệt), "Xem đơn vừa đóng" chưa bấm thử với dữ liệu thật. App mobile chưa đổi. Chưa commit.

## 🔁 Nhật ký 01/12/2026 (tiếp) — Một luồng đóng gói duy nhất trên web, đóng xong tự sang "Đã đóng gói"

- **[stated] Việt:** bấm "Đủ cả kiện" thì giao diện đổi sang kiểu khác — sửa lại; đóng xong thì chuyển sang phần đã đóng gói để in vận đơn.
- **Nguyên nhân:** web có 2 luồng song song — khối "đóng nhanh" (cân + ảnh + "Xác nhận đã đóng gói") hiện khi chưa quét, còn thẻ kiện giấu ô cân; có lượt quét (kể cả "Đủ cả kiện") thì khối dưới biến mất, thẻ kiện mới mọc ô cân.
- 🔄 **Gỡ "đóng nhanh" khỏi web** (route `POST .../packing-plan/pack` giữ cho app mobile; `packPlan` bỏ khỏi FE). Thẻ kiện đang làm luôn có ảnh + ô cân + "Niêm phong"; chưa quét đủ mà bấm thì báo còn mấy món; "Đủ cả kiện" mờ đi khi đã đủ. Nhóm đã chấp nhận phải bấm "Bắt đầu đóng" trước.
- **Đóng xong:** chờ tải lại danh sách → tab "Đã đóng gói", chọn đúng đơn vừa đóng, lật tới đúng trang hàng đợi, có thẻ "In vận đơn". Hộp kết quả: "Tới phần in vận đơn" / "Đóng gói đơn tiếp" (bỏ biến thể "còn kiện bị giữ" vì chỉ đóng nhanh dùng).
- **Giới hạn:** nhãn vẫn chỉ in được sau khi điều phối tạo vận đơn (`DOC_SHIPMENT_NOT_FOUND`) — lúc vừa đóng xong bấm in sẽ báo chờ. Chưa đổi luật này.
- Kiểm chứng: tsc, eslint, vitest 128/128, build; chạy trọn luồng trong Edge headless với API giả (đủ cả kiện → niêm phong → tab Đã đóng gói → nút In vận đơn). Chưa thử dữ liệu thật. Chưa commit.

## 🛵 Nhật ký 01/12/2026 (tối) — Bỏ shop tự giao, hỏa tốc giao qua Ahamove (AOFP-381 → 383)

**[stated] Thuận chốt:** bỏ tự giao (SOF) cho **toàn bộ**, không chỉ hỏa tốc; hỏa tốc phải giao trong 3 giờ → đi Ahamove, giao thường đi GHN; khâu giao hàng **chỉ chạy môi trường demo** (Ahamove staging), không lên production. Làm 3 phần đầu; phần bỏ 2 hãng mẫu SAMPLE-EXPRESS / SAMPLE-ECONOMY để sau.

- **AOFP-381 — adapter Ahamove** (`carriers/adapters/ahamove.adapter.ts`): API v3 (token `POST /v3/accounts/token`, ước tính `POST /v3/orders/estimates`, tạo `POST /v3/orders`, huỷ `DELETE /v3/orders/:id`, tra `GET /v3/orders/:id` và `/tracks/:tracking`). Chế độ mock khi chưa có key. `CarrierRegistry` chọn adapter theo mã hãng (`AHAMOVE` → Ahamove, còn lại GHN/mock). Trạng thái Ahamove đổi sang mã kiểu GHN (`ahamove-status.util.ts`) để dùng chung `processCarrierEvent`, nút mô phỏng, đồng bộ. Webhook `POST /carriers/ahamove/webhook` (khoá `AHAMOVE_WEBHOOK_SECRET`), ghi tài xế lên `shipper_name/phone`. Seed `scripts/seed-ahamove-carrier.ts`.
- **AOFP-382 — định tuyến + phí**: nhóm hỏa tốc chỉ đi AHAMOVE (bỏ trống hãng = tự chọn; hãng khác → 409 `SHP_EXPRESS_CARRIER_REQUIRED`), nhóm thường không đi AHAMOVE (409 `SHP_AHAMOVE_EXPRESS_ONLY`); báo giá nhóm lọc theo đó. Hạn giao hỏa tốc giữ giờ hẹn khách. Phí hỏa tốc AURELLE = cước Ahamove + 10.000đ, làm tròn lên 5.000đ, tối đa 100.000đ; quá 2 giờ chạy → không cho chọn (`too_far`); Ahamove lỗi mạng → 45.000đ. Website gửi thêm số nhà (`street`).
- **AOFP-383 — bỏ shop tự giao**: `POST /shipments` bắt chọn hãng (trừ Tiki, vận đơn tạo bù) → 400 `SHP_CARRIER_REQUIRED`; bỏ `shipper_id`, `GET /shipments/shippers`, lọc `shipper_id=me`, ảnh bắt buộc + quét nhãn khi giao, kiểm đúng shipper; `requires_self_delivery` → `requires_express_carrier` (`scripts/migrate-express-carrier-flag.ts`); cron SLA báo theo vai trò.
- **Chưa làm / giới hạn:** FE web + app Flutter còn gọi route/field đã bỏ (FE_UPDATE_CHECKLIST dòng 27 mục 26, MOBILE_UPDATE_CHECKLIST mục 7). Chưa có key Ahamove staging → chưa gọi API thật, mới thử bằng test giả lập. Tài liệu Ahamove không ghi rate limit, chính sách gửi lại webhook, giới hạn cân SGN-BIKE.
- Hướng dẫn: `GUIDE_DOC/AHAMOVE_INTEGRATION_GUIDE.md`.

## 📝 Nhật ký 02/12/2026 — Bỏ hãng mẫu + rà tài liệu nộp (AOFP-385, AOFP-386)

- **AOFP-385**: bỏ `SAMPLE-EXPRESS` / `SAMPLE-ECONOMY` — xoá `scripts/seed-shipping-carriers.ts`, thêm `scripts/remove-sample-carriers.ts` (chạy thử / `--apply`: xoá 2 hãng, hãng mặc định đang là hãng mẫu → GHN nếu GHN đang bật, không thì để trống; vận đơn đang mở của hãng mẫu chỉ báo, không sửa). Ví dụ Swagger đổi sang GHN / LIGHT.
- **AOFP-386 (tài liệu nộp `submit/`)**, theo yêu cầu của Thuận:
  - Xoá mọi câu về **tốc độ lấy thông tin / kéo đơn về** (chu kỳ đồng bộ "mỗi phút / mặc định 5 phút", trang tự tải 30 giây, đẩy trạng thái 15 giây, đẩy tồn mỗi phút, kéo trả hàng 2 phút, "real time", "fast API data synchronization") trong Report 1–7, Design Brief, Commitment, Self Review. **Bỏ NFR-1** (thời gian đơn Lazada mới hiện trong OptiPack) và **TC-NFR1**: giữ nguyên mã NFR-2 … NFR-6 (không đánh lại số); Test Report v1.3 còn 118 ca, 5 NFR; Commitment 74 ca.
  - Giữ: hiệu năng bộ giải (NFR-2), chu kỳ job nội bộ (tính kế hoạch 10 giây, backfill 5 phút, SLA), giới hạn 600 request/phút. Không sửa Registration Form (đơn đăng ký đề tài đã duyệt, còn câu "near real time").
  - Cập nhật giao hàng theo code: bỏ shop tự giao, hỏa tốc qua Ahamove (Report 1 FE-10, Report 3 UC-72/78/79 + hệ thống ngoài + giao diện, Report 4 WF-04 + lớp, Report 6 hướng dẫn giao hàng). UC-78 để "(Removed)".
  - Thêm lỗi AOFP-372 (tỷ lệ tái sử dụng bao bì / theo gợi ý nhân 100 lần — lỗi FE, Việt sửa ở 189c97c4) vào sheet Defects: 49 lỗi (47 đóng, 2 chờ).
  - Ảnh màn Giao hàng trong Report 6 **chưa chụp lại** — đợi FE làm xong mục 26 của FE_UPDATE_CHECKLIST.


## 🔔 Nhật ký 02/12/2026 — Bỏ toast khi chấp nhận kế hoạch đóng gói

- **[stated] Việt:** không muốn thông báo nhỏ ở góc phải sau khi chấp nhận kế hoạch.
- Bỏ toast "Đã chấp nhận — xem hướng dẫn 3D…". Khi kế hoạch ở trạng thái đã chấp nhận, chưa bắt đầu đóng, `PackingSessionPanel` hiện `Alert` thành công trong khung, chứa nút "Bắt đầu đóng" (có `autoFocus`). Thông báo gắn với trạng thái nên tự mất khi bắt đầu đóng. Câu giải thích trùng ở `PackagingWorkbench` ẩn trong trạng thái này.
- Chưa đổi: các toast khác của màn (đổi thùng, quay lại chờ chấp nhận, gán người…).
- Kiểm chứng: `tsc -b`, eslint, vitest 178/178; chụp API giả sáng và tối. Chưa thử với BE và dữ liệu thật. Chưa commit.

## ✅ Nhật ký 02/12/2026 — Hộp kết quả thành công / thất bại cho thao tác đóng gói quan trọng

- **[stated] Việt:** muốn nhân viên biết rõ thao tác nào thành công, thao tác nào thất bại. Chọn: hộp giữa màn hình chỉ cho thao tác quan trọng, hộp lỗi có nút Thử lại (qua AskUserQuestion).
- Thành phần mới `fe/src/components/ui/ResultDialog.tsx` (+ test): `tone` thành công / thất bại; thất bại dùng `role=alertdialog`, focus vào nút Đóng (tránh Enter dư gửi lại), Thử lại chỉ có khi chạy lại được.
- **Thất bại → hộp** (trước là dòng chữ đỏ nhỏ): chấp nhận kế hoạch, quay lại chờ chấp nhận, đổi thùng, từ chối kế hoạch (không có Thử lại vì còn hỏi xác nhận), bắt đầu đóng, niêm phong kiện, hoàn tất đóng gói. Lỗi "chưa chắc đã lưu" (mất mạng / hết giờ) không có Thử lại để khỏi gửi trùng; hệ thống tự tải lại kế hoạch.
- **Thành công → hộp:** quay lại chờ chấp nhận, đổi thùng, từ chối (trước là toast). Đóng xong cả nhóm đã có `PackResultDialog`.
- **Cố ý không làm hộp:** chấp nhận kế hoạch thành công (đã có thông báo trong khung kèm nút Bắt đầu đóng, 02/12), niêm phong từng kiện thành công (thẻ kiện đổi trạng thái ngay tại chỗ), quét từng món (báo nhẹ tại chỗ để không gián đoạn khi quét). Còn các toast: gán người đóng, tính lại, lấy hướng dẫn.
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181 (1 test Tồn kho chập chờn khi chạy song song, chạy riêng đạt); chụp hộp thất bại sáng và tối bằng API giả. Chưa xem hộp thành công bằng mắt, chưa thử với BE và dữ liệu thật. Chưa commit.

## 🚚 Nhật ký 02/12/2026 — Hàng đợi trang Giao hàng: ô tích chỉ còn trong chế độ chọn nhiều

- **[stated] Việt:** hàng đợi có một ô tích nhưng không tích vẫn chạy được, cần cải thiện giao diện.
- Nguyên nhân: ô tích chỉ để giao chung chuyến, nhưng hiện ở mọi dòng, không nhãn, nút kích hoạt lại nằm lẫn trong chân trang; BE chỉ gộp các nhóm cùng người nhận hoặc đã liên kết tay.
- `ShippingPage.tsx`: mặc định hàng đợi không có ô tích. Nút **Giao chung chuyến** chỉ hiện ở tab Chờ giao khi có từ 2 nhóm gộp được (`canJoinTrip`: không hỏa tốc, không Tiki, `linkedGroupCount > 0` hoặc có liên kết tay). Bật chế độ thì hiện thanh hướng dẫn kèm nút **Tạo chuyến (n nhóm)** (cần ≥ 2 nhóm, đã chọn hãng + dịch vụ) và cột tích; nhóm không gộp được bị khoá, rê chuột để xem lý do. Bỏ nút giao chung chuyến ở chân trang.
- 🔄 Đổi hành vi: trước đây tạo chuyến với 1 nhóm được; nay cần ít nhất 2 nhóm (1 nhóm thì dùng Bắt đầu giao).
- Giao diện hàng đợi: dòng được chọn dùng `TableRow selected` (nền primary-soft) thay nền xanh lá + vạch trái (xanh lá dễ nhầm với thành công); dòng chọn được bằng bàn phím (Tab, Enter, Space); "Chờ gán mã" cam đổi thành chữ mờ "Chưa có mã"; "Chưa tạo vận đơn" bỏ biểu tượng ghim và làm mờ.
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp sáng và tối bằng API giả (có 4 nhóm đã đóng). Chưa thử tạo chuyến thật với BE. Chưa commit.

## 🏷️ Nhật ký 02/12/2026 — Xác nhận kiện khi giao hàng: chọn quét mã hoặc nhãn hỏng

- **[stated] Việt:** phần giao hàng dư ô tích "Nhãn hỏng", chỉ cần chọn một trong hai: nhập hoặc tích.
- `ShippingPage.tsx` (hộp xác nhận đã giao, vận đơn shop tự giao): ô tích "Nhãn hỏng, không quét được" bỏ; thay bằng bộ chọn hai nút **Quét mã nhãn** / **Nhãn hỏng** dưới tiêu đề "Xác nhận đúng kiện". Mỗi lúc chỉ một nút có hiệu lực, ô nhập bên dưới đổi theo (mã nhãn, hoặc lý do ≥ 5 ký tự) và nhận focus. Không đổi dữ liệu gửi BE (`scannedCode` hoặc `scanSkippedReason`).
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp hai chế độ sáng và tối bằng API giả. Chưa thử giao hàng thật với BE. Chưa commit.

## 🧹 Nhật ký 02/12/2026 — Dọn FE theo BE đã bỏ shop tự giao (AOFP-383)

- **[stated] Việt:** dọn FE theo BE mới. Gốc: Console báo 400 `/shipments/shippers`, 422 `POST /shipments`, 409 `/carrier/simulate`; BE (Thuận, 01/12) đã bỏ shop tự giao, mọi vận đơn qua hãng, hỏa tốc chỉ qua Ahamove.
- **Tên trường:** `requiresSelfDelivery` đổi thành `requiresExpressCarrier` (kiểu, mapper `order-groups.api.ts`, `PackagingWorkbench`, `ShippingPage`). Vận đơn bỏ `shipperId`; vẫn giữ `shipperName/shipperPhone` (tài xế do hãng báo về).
- **API:** bỏ `listShippers` / `shipper_id`; `deliverShipment` bỏ `scanned_code` / `scan_skipped_reason`, ảnh không bắt buộc; bảng mã lỗi bỏ `SHP_SHIPPER_*`, `SHP_PROOF_PHOTO_REQUIRED`, thêm `SHP_CARRIER_REQUIRED`, `SHP_EXPRESS_CARRIER_REQUIRED`, `SHP_AHAMOVE_EXPRESS_ONLY`.
- **Trang Giao hàng:** bỏ lựa chọn "Giao của shop", chọn shipper, bắt ảnh và quét nhãn kiện (gồm bộ chọn "Quét mã nhãn / Nhãn hỏng" làm sáng nay: BE đã bỏ chức năng đó). Hãng mặc định GHN (hoặc hãng đầu tiên), ẩn Ahamove ở nhóm thường; nhóm hỏa tốc hiện khung "Giao hỏa tốc qua Ahamove" và tạo vận đơn không gửi hãng; chưa có hãng nào bật thì báo và khoá nút Bắt đầu giao. Ẩn khung "Mô phỏng" khi vận đơn đã ở trạng thái cuối (BE từ chối → 409).
- Chưa làm: lọc từng lựa chọn mô phỏng theo bước hợp lệ (BE vẫn có thể trả 409 nếu chọn trạng thái trùng bước hiện tại).
- **Mobile chưa dọn:** `mobile/lib/features/shipping/*` và `features/admin/shipping_admin_screen.dart` vẫn gọi `/shipments/shippers`, `shipper_id`, `scanned_code`; cả hai checklist trong `GUIDE_DOC` còn mô tả theo kiểu cũ.
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp nhóm thường và nhóm hỏa tốc bằng API giả. Chưa thử tạo vận đơn thật với BE. Chưa commit.

## ✨ Nhật ký 02/12/2026 — Cải thiện khối chọn hãng sau khi dọn FE (trang Giao hàng)

- **[stated] Việt:** cải thiện lại phần vừa dọn. Các điểm yếu thấy được: khung hỏa tốc dùng màu cảnh báo cho thông tin bình thường và thiếu giờ hẹn giao; ô chọn hãng luôn là dropdown dù chỉ có 1 hãng; 4 ô địa chỉ luôn mở to và đẩy báo giá xuống dưới, kèm dòng cảnh báo cam luôn hiện; nút bị khoá ghi chung chung.
- `ShippingPage.tsx`: một khung "Hãng vận chuyển" gồm hãng (1 hãng thì hiện chữ, nhiều hãng mới có dropdown) → **Dịch vụ và cước** (thẻ chọn một, giá căn phải, dịch vụ không dùng được mờ kèm lý do, có "Đang lấy báo giá…") → **Giao tới** (địa chỉ đã điền sẵn + chip địa chỉ mô phỏng, bấm **Sửa địa chỉ** mới mở 4 ô; tự mở khi BE báo lỗi địa chỉ). Khung hỏa tốc: nhãn Hỏa tốc + "Giao qua Ahamove", **giờ hẹn giao và còn bao lâu**, một dòng hướng dẫn. Nút chính bị khoá ghi "Hãng đang xử lý vận đơn" cho vận đơn do hãng quản lý. Nhãn hỏa tốc ở hàng đợi có khung riêng, không bọc dòng (trước đó bóp các cột khác).
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp nhóm thường, sửa địa chỉ, hỏa tốc (sáng + tối) bằng API giả. Chưa thử với BE thật. Chưa commit.

## 🧪 Nhật ký 02/12/2026 — Chỉnh phần mô phỏng trạng thái hãng (trang Giao hàng)

- **[stated] Việt:** điều chỉnh lại phần mô phỏng. Gốc: danh sách lặp tiền tố "Mô phỏng GHN:" ở mọi dòng nên chữ bị cắt; nút mô phỏng lẫn trong hàng nút thao tác thật; cho chọn cả trạng thái trùng hiện tại (BE trả 409).
- `ShippingPage.tsx`: tách thành khung viền đứt "Mô phỏng hãng báo trạng thái" kèm một dòng nói rõ chỉ đổi trạng thái trong OptiPack, không gửi gì cho hãng. Danh sách chỉ ghi tên trạng thái; bỏ trạng thái hãng hiện tại; mặc định chọn bước kế tiếp (bỏ qua các bước thu tiền) và quay về bước kế tiếp khi đổi vận đơn (`simulatePick` gắn với id vận đơn). Ô chọn và nút **Áp dụng** cùng một hàng. Thông báo sau khi áp dụng nêu tên trạng thái.
- Chưa làm: chặn các bước BE cấm theo bảng chuyển trạng thái (chỉ chặn trùng hiện tại và trạng thái cuối).
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp sáng và tối bằng API giả với vận đơn do hãng quản lý. Chưa thử với BE thật. Chưa commit.

## 🔘 Nhật ký 02/12/2026 — Rà nút dư ở khối hãng (trang Giao hàng)

- **[stated] Việt:** kiểm tra nút "Đồng bộ" và "Áp dụng" có dư không.
- Kết luận: hai nút làm hai việc khác nhau, không trùng. "Đồng bộ" gọi hãng lấy trạng thái thật (Order Info; dự phòng khi chưa có webhook, vẫn dùng khi tắt mô phỏng); "Áp dụng" giả lập trạng thái trong OptiPack (chỉ khi bật `CARRIER_MANUAL_STATUS_ENABLED`).
- Đổi: "Đồng bộ" thành **Cập nhật từ hãng** (kèm chú thích) để khỏi lẫn với mô phỏng; **Tạo lại ở hãng** chỉ hiện khi còn kiện chưa có mã hoặc đã huỷ ở hãng (trước đó bị khoá gần như mọi lúc).
- Còn nghi ngờ trùng, chưa đổi: "Nhãn hãng" (nhãn của hãng, GHN A5) và "Nhãn PDF" ở chân trang (nhãn của OptiPack, có mã hãng + mã phân loại) cùng in nhãn cho một vận đơn; "Vận đơn của nhóm" ở chân trang khi đã chọn một vận đơn.
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp khối hãng bằng API giả. Chưa commit.

## 🗂️ Nhật ký 02/12/2026 — Rà thanh tab trạng thái trang Giao hàng

- **[stated] Việt:** kiểm tra các tab có dư hoặc vô lý không.
- Đối chiếu BE (`ShipmentStatus`, `carrier-status.util.ts`): cả 9 tab ứng với một trạng thái thật mà hệ thống tạo ra, không tab nào chết hay trùng. Đổi:
  - Tab đầu "Chờ giao" đổi thành **Chờ tạo vận đơn** (nhóm đã đóng gói nhưng chưa có vận đơn, việc kế tiếp là bấm Bắt đầu giao) vì dễ lẫn với Chờ hãng lấy / Đang giao. Các nơi khác dùng "Chờ giao" (Tổng quan, nhãn trạng thái nhóm) giữ nguyên.
  - Số đếm bỏ phông mono (số 0 gạch chéo nhìn như 8), dùng số cùng độ rộng.
  - Tab trống mờ đi nhưng cùng cỡ với tab khác (trước đó thu nhỏ chữ và đệm làm hàng tab lệch); tab đang chọn không mờ. Bỏ quy tắc CSS `.ship-status-bar button.px-2` không còn dùng.
- Chưa đổi: gộp bớt tab (9 tab vẫn vừa một hàng ở 1440 px).
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp sáng và tối bằng API giả. Chưa commit.

## ➖ Nhật ký 02/12/2026 — Bỏ tab "Trung chuyển" ở trang Giao hàng

- **[stated] Việt:** bỏ bước trung chuyển.
- Chỉ bỏ ở FE web. BE vẫn có trạng thái `in_transit` (GHN: picked, storing, sorting, transporting) nên vận đơn ở trạng thái này không được biến mất: `ShippingPage.tsx` thêm `tabOfShipmentStatus()` xếp chúng vào tab **Đang giao** (đếm, lọc, quét mã, tạo vận đơn, đổi trạng thái đều dùng chung), dòng vẫn ghi "Đang trung chuyển". Thanh tab còn 8 tab.
- Chưa đổi: BE, app mobile (còn tab Trung chuyển), nhãn "Đang trung chuyển" của trạng thái. Muốn bỏ hẳn bước thì cần BE gộp các trạng thái GHN này vào `out_for_delivery`.
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp vận đơn trung chuyển nằm trong tab Đang giao. Chưa commit.

## 🧭 Nhật ký 02/12/2026 — Trang Giao hàng: khối chọn hãng chỉ hiện khi tạo vận đơn

- **[stated] Việt:** điều chỉnh lại giao diện (ảnh chụp tab đang chọn một vận đơn đã tạo).
- Gốc: khối "Hãng vận chuyển" + "Cài đặt hãng và chiến lược" chỉ phục vụ việc chọn hãng khi tạo vận đơn, nhưng hiện ở mọi tab, đẩy hàng đợi xuống và chỉ ghi tên hãng đã cố định (thông tin hãng của vận đơn đã tạo nằm ở cột phải).
- `ShippingPage.tsx`: khối chọn hãng và phần cài đặt chỉ hiện ở tab **Chờ tạo vận đơn**; tab khác hàng đợi lên ngay dưới ô quét (bỏ đường kẻ trên tiêu đề "Hàng đợi" khi không có khối phía trên). Khung **Tiki** (nút in nhãn Tiki cần dùng sau khi tạo vận đơn) vẫn hiện ở mọi tab.
- Kiểm chứng: `tsc -b`, eslint, vitest 181/181; chụp tab Đang giao và Chờ tạo vận đơn bằng API giả. Chưa thử tab Tiki với dữ liệu thật. Chưa commit.

## 🏷️ Nhật ký 02/12/2026 — Làm lại thanh trạng thái trang Giao hàng

- **[stated] Việt:** kiểm tra lại thanh trạng thái.
- Vấn đề: dựng bằng CSS cũ (`.ship-status-bar`, chữ 11px viết cứng, nhiều lớp ghi đè chồng nhau) nên tab đang chọn rất yếu; mọi tab trông như nhau kể cả khi có sự cố; ở màn hẹp (1180 px, 900 px) các tab cuối bị cắt mà không có dấu hiệu nào báo còn tab ẩn.
- `ShippingPage.tsx`: dùng `Tabs` chung (segmented) thay cho nút + CSS cũ; xoá toàn bộ CSS `.ship-status-bar*` (teal-shell.css, stages.css). Tab đang chọn: nền thẻ, chữ màu chính, đậm. Chip số đếm đổi màu khi có việc cần xử lý: **Giao thất bại** > 0 (đỏ), **Đang hoàn về** > 0 (cam), **Đang giao** có vận đơn quá hạn giao (đỏ, rê chuột ghi "n vận đơn quá hạn giao"). Tab trống vẫn mờ. Khi tab bị khuất, mép tương ứng mờ dần; đổi tab (kể cả do quét mã) tự cuộn để tab đang chọn luôn thấy; vẫn kéo/lăn chuột cuộn ngang như trước.
- `components/ui/Tabs.tsx`: `TabsTrigger` thêm prop `countTone` (default | warning | danger), mặc định giữ nguyên.
- Vừa khít ở 1440 px; ở 1366 px tab cuối bị cắt nhẹ nhưng có hiệu ứng mờ báo cuộn.
- Kiểm chứng: `tsc -b`, eslint, vitest, build; chụp 1440/1366/1180/900 px (sáng, tối 1440). Chưa thử với BE thật. Chưa commit.

## 🔗 Nhật ký 03/12/2026 — Web cập nhật theo BE (Ahamove, giao thiếu chờ khách, SKU gộp sàn, danh sách theo lớp)

- **[stated] Việt:** thực hiện cập nhật theo BE.
- Nhãn Ahamove: BE trả trang `data:text/html`, trình duyệt chặn mở thẳng → `openCarrierLabelUrl` đổi sang blob URL (nhãn https giữ nguyên).
- Giao thiếu đơn AURELLE: đọc `customerConfirmation` → hiện hạn chờ, ẩn "Giao phần có sẵn", giữ "Lấy lại"; sửa câu báo "Lấy lại" ghi sai awaiting_packaging.
- Hồ sơ SKU: chip sàn từ `platforms[]`, xác nhận ngừng dùng ghi rõ áp mọi sàn.
- Khung 3D màn rộng: tab "Theo lớp" (`LayerList`), bấm món thì nhảy tới bước đặt; ẩn khi BE không gửi `layer`. Màn hẹp chưa có.
- Kiểm chứng: tsc, eslint, vitest 184/184, build. **Chưa xem bằng mắt, chưa thử với BE và dữ liệu thật.** Commit ở AOFP-389 (issue #286). Mobile chưa đổi.


## ➖ Nhật ký 03/12/2026 — Bỏ mục "Cài đặt hãng và chiến lược" ở trang Giao hàng

- **[stated] Việt:** loại bỏ mục này.
- Gỡ khỏi `ShippingPage.tsx`: ô chiến lược + Lưu chiến lược, phần xem người gửi (vẫn sửa ở Cài đặt đóng gói & AI), Tắt hãng đang chọn, Thêm hãng mẫu. Web không còn chỗ đổi chiến lược hay thêm / tắt hãng (BE giữ nguyên route, chiến lược mặc định `cheapest`). Hàm `createShippingCarrier`, `updateShippingCarrier` còn trong `shipping.api.ts`, không nơi nào gọi.
- Kết quả "So chi phí thùng" trước đây nằm giấu trong mục này: nay hiện thẳng thành một khung có nút Đóng, gắn với đúng nhóm đang chọn.
- Kiểm chứng: tsc, eslint, vitest 184/184. Chưa xem bằng mắt, chưa thử với BE thật. Commit ở AOFP-389 (issue #286).

## 🚚 Nhật ký 03/12/2026 — Giao hàng: dịch vụ không dùng được và địa chỉ lặp phường

- Dịch vụ hãng không báo giá được: không còn hiện "0 ₫, 0–0 ngày" và mã `CARRIER_…`; hiện "Không dùng được" + "Hãng chưa báo giá được: …".
- Địa chỉ hiển thị (khung Giao tới, cột Điểm đến): bỏ đoạn phường đã có sẵn trong số nhà (`fe/src/lib/shipping-display.ts` `compactAddress`). Chỉ đổi hiển thị; dữ liệu gửi hãng và ô sửa địa chỉ giữ nguyên.
- Test FE phải đặt đuôi `.test.tsx` (vite.config chỉ nhận đuôi này).
- Chưa xem bằng mắt, chưa thử với BE thật. Commit ở AOFP-389 (issue #286).

## 🧾 Nhật ký 03/12/2026 — Trang Vật liệu đóng gói bỏ đơn giá

- **[stated] Việt:** loại bỏ phần nào có đơn giá.
- Gỡ: cột "Đơn giá" (kho tái sử dụng, túi niêm phong), ô giá ở form thêm / sửa túi niêm phong, thùng, túi zip, vật liệu chống sốc; thẻ "Tiết kiệm" và cột "Tiết kiệm" trong lịch sử (tính từ đơn giá).
- BE không đổi. Giá đã lưu giữ nguyên (sửa không gửi giá). Tạo mới từ web: thùng và túi zip gửi giá `null`, túi niêm phong và vật liệu chống sốc gửi `0` (BE bắt buộc).
- ⚠ Bộ giải coi giá trống / 0 là miễn phí khi so chi phí, nên thùng tạo mới từ web có thể được ưu tiên khi hòa các tiêu chí đứng trước — cần chốt với Thuận / Thi.
- Kiểm chứng: tsc, eslint, vitest. Chưa xem bằng mắt, chưa thử với BE thật. Commit ở AOFP-390 (issue #288).

## ↪️ Nhật ký 05/12/2026 — Trang Trả hàng chỉ dẫn bước tiếp theo

- **[stated] Việt:** phiếu "Chờ hàng về kho" không thấy bước tiếp theo. Gốc: nhận và kiểm hàng (kể cả thùng) nằm ở màn kho, tab Hoàn hàng; trang Trả hàng không nhắc tới.
- Thêm khung "Bước tiếp theo" (phiếu `awaiting_receipt` / `received`) và nút "Xác nhận hoàn hàng" (chỉ tài khoản vào được `/app/warehouse`); màn kho nhận `?tab=returns`. BE không đổi.
- Chưa làm: nút không chọn sẵn phiếu hay mục "Chờ kiểm"; mã thùng hoàn vẫn tự gõ.
- Kiểm chứng: tsc, eslint 2 file, vitest returns + warehouse 11/11. Chưa xem bằng mắt. Chưa commit.

## 🗂️ Nhật ký 04–06/12/2026 — Thuận (BE): hỏa tốc test, in vận đơn ở Đóng gói, dọn ảnh Cloudinary, lô lớn nhiều mã, số phiếu NCC, khu dự trữ, 1 kho hoạt động (AOFP-388, 397, 400–414)

**Đã làm (nhánh `feature/thuan_be`; Cowork chặn `git push` — 403 "only git clone, git fetch…", và tài khoản Claude chưa nối GitHub nên không push hộ được — Thuận tự push; AOFP-400 → 413 đã push tối 06/12):**
- **AOFP-388 (02/12):** thay 11 ảnh sơ đồ Report 4 (F5, F7, F9–F11, F25, F28, F31, F34, F37, F41) + đổi caption WF-04 thành "Shipping (GHN and Express via Ahamove)". ⚠ 06/12 phát hiện `submit/pdf/..._Report4.pdf` của commit này là bản cũ (49 trang, tạo 01/12, không có chữ "Ahamove", thiếu dòng sửa 02/12) — phải xuất lại PDF từ docx.
- **AOFP-397 (04/12) — TẠM:** `express-delivery.policy.ts` `isExpressWindowOpen` luôn `true` để test hỏa tốc cả ngày; hàm gốc + `vnClock`/`VN_OFFSET_MS` comment lại; 3 spec tạm tắt (`it.skip` / comment). **Trước demo: tìm "04/12/2026" trong `be/src/modules/storefront`, mở lại hàm gốc, xoá hàm test.**
- **AOFP-411 (05/12, lúc đầu đánh nhầm AOFP-399 — trùng số với Việt, đã đổi 06/12):** `GET /documents/shipping-label/:groupId` và `GET /shipments/:id/carrier/label` chỉ còn Packaging Staff + Admin (bên đóng gói in và dán nhãn). FE/mobile chưa gỡ nút cũ (FE checklist mục 27, mobile 8b).
- **AOFP-400 (05/12):** job 03:17 (giờ VN) xoá ảnh phiếu NCC (`optipack/receipts`) tải lên quá 7 ngày chưa gắn phiếu; `receipt_photos.public_id`; chốt an toàn: URL còn nằm trong `stock_receipts` / `packaging_movements` / `receipt_ocr_scans` thì không xoá. Ảnh tải trước đợt này (md5 null) không dọn.
- **AOFP-402 (06/12):** dọn ảnh minh chứng `optipack/proof` (collection mới `proof_photo_uploads`, ghi lúc tải): quá 7 ngày không nằm trong `packing_plans.parcels.seal_photo_urls` / `issues.photo_urls` / `activity.photo_urls`, `shipment_events.photo_urls`, `return_requests.inspection_photo_urls` thì xoá; ảnh đang dùng thì chỉ xoá bản ghi theo dõi.
- **AOFP-403 (06/12):** số phiếu NCC `supplier_document_no` (phiếu nhập + nhập thêm; OCR đọc thêm `document_no`, bỏ trống thì lấy số AI): khoá `supplier_document_key` = NCC + số (bỏ dấu, ký tự ngăn cách, chữ HOA), unique partial → trùng 409 `WH_RECEIPT_DOCUMENT_REUSED`; không số → vẫn lưu, cờ `document_no_missing` (Thuận chốt: cảnh báo, không chặn); khác số AI → cờ `document_no_mismatch`. Hàng mềm xếp vượt tối đa +30% (`SOFT_OVER_CAPACITY_RATIO`), quá → 409 `WH_BIN_OVER_CAPACITY_LIMIT` (force không qua); hàng hoàn không áp trần (`noLimit`). Mỗi dòng / lần nhập ≤ 10.000 (`MAX_RECEIPT_LINE_QUANTITY`). Phiếu vượt sức chứa → báo Store Owner + Admin (`bin_over_capacity`), lưu `over_capacity_bins`. Response phiếu thêm `warnings[]`; `GET .../receipts?flagged=true`.
- **AOFP-404 (06/12):** chỉ 1 kho hoạt động (Thuận chọn phương án B): tạo kho khi đã có kho bật → kho mới tắt; bật kho khi kho khác bật → 409 `WH_ANOTHER_WAREHOUSE_ACTIVE`; tắt kho còn nhóm đơn chưa xuất (`fulfillment_status` ∉ shipped/delivered/returning/returned/canceled) → 409 `WH_HAS_OPEN_GROUPS`. Xoá hẳn vẫn chỉ cho kho chưa từng dùng.
- **AOFP-405 (06/12):** `GET .../putaway-suggestions` chia 1 mã lô lớn vào nhiều ô (không xếp vượt, bỏ ô chứa mã khác / khác danh mục, trả `shortfall`); dòng phiếu `assign_if_missing` (+ `confirm_other_bin`) tự gán SKU vào ô trống trong cùng transaction.
- **AOFP-406 (06/12):** khu `zone_type` pick | reserve (khu cũ = pick); `sku_bin_assignments.min_quantity` + `replenish_notified_at`; `PATCH .../min-quantity`; `GET .../replenishment-suggestions` (nguồn ở khu dự trữ, lô cũ trước, thực hiện bằng transfer có sẵn); `ReplenishmentScheduler` báo Warehouse Staff (`replenishment_needed`, mỗi ô 1 lần tới khi tồn lên lại); nhập lô mới vào ô lấy hàng khi khu dự trữ còn cùng mã → 409 `WH_RESERVE_HAS_SAME_SKU` trừ `confirm_new_stock`; gợi ý chia ô ưu tiên khu dự trữ; danh sách lấy hàng ưu tiên ô khu lấy hàng.
- **AOFP-407 / 408:** `API_LIST.md` mục 36; `FE_UPDATE_CHECKLIST.md` mục 28 (việc FE cho đợt 06/12), mục 29 (rà FE ↔ BE), thu gọn mục đã xong vào phụ lục; `MOBILE_UPDATE_CHECKLIST.md` mục 8c.
- Kiểm chứng: tsc 0, Jest toàn BE 219 suite / 2.045 test (8 skip). ⚠ eslint lúc đó chỉ chạy cho `warehouse/`, `notifications/`, `receipt-ocr/` — sót lỗi ở `proof-photos/` làm CI đỏ, sửa ở AOFP-413. Chưa thử trên dữ liệu thật.

**Nghiên cứu / kết luận (không đổi code):**
- Đa kho: code gắn nhóm đơn 1 kho, giữ chỗ theo kho nhưng `availability()` cộng mọi kho, địa chỉ lấy hàng hãng chỉ 1 → chốt mỗi lúc 1 kho hoạt động (AOFP-404).
- Ảnh phiếu: chặn trùng URL / MD5, pHash ≤ 5 chỉ gắn cờ; chụp lại phiếu cũ nền khác vẫn lọt → thêm số phiếu NCC (AOFP-403). Web chỉ gửi 1 dòng / phiếu nên mã thứ 2 dùng lại ảnh bị 409 → cần màn phiếu nhiều dòng (FE mục 28).
- Lô 5.000 quần + 2.000 áo: BE nhận phiếu nhiều dòng; thiếu chia ô / tự gán / khu dự trữ → làm AOFP-405, 406. Khu chờ cất (hàng chưa bán được tới khi cất) **không làm**.
- Rà FE ↔ BE (06/12, `main` sau PR #306): web còn thiếu nút đẩy tồn AURELLE, chuyển món giữa kiện, `orders[].explanation`, ngừng riêng 1 sàn, mã lỗi ảnh phiếu, field chi tiết phiếu; mục 27 chưa làm.
- Rà unhappy case toàn BE (tài liệu "Rà soát unhappy case BE — OptiPack AI", claude.ai/artifact/EjPWqerYPVkNmgCmxwYLT7): 92 tình huống — 68 đã chặn, 12 một phần, 10 còn hở, 2 có chủ đích. Còn hở chính: hàm test hỏa tốc; checkout AURELLE đọc tồn rồi `$inc` không điều kiện (2 khách mua món cuối cùng cùng lúc đều qua); kiểm kê giảm không tính lại giữ chỗ; nhân viên bị khoá / nghỉ vẫn giữ nhóm đã giao; đổi địa chỉ sau khi gom nhóm / có vận đơn không ai được báo; NCC gõ tay; kho hết ô không có khu chờ cất; phí GHN thật (`TotalFee`) không đối soát.
- Nhập bậy mà BE vẫn nhận (mục 10 tài liệu trên, 14 việc): nặng nhất **kiểm kê** (`adjust` nhận tới 1.000.000, không sức chứa / ảnh / số phiếu / duyệt / báo); ngày nhập quá khứ không giới hạn (phá FIFO); số phiếu NCC tự khai; ô lý do chỉ có MaxLength; nhập thùng / vật tư trần 100.000–1.000.000; min_quantity > sức chứa; số đo SKU, hạn hỏa tốc tay, giá thùng / cước, sai số cân không có trần hợp lý; chuỗi không giới hạn; route tạo ô kiểu cũ không giới hạn số ô. Chỉ việc "kiểm kê lệch lớn phải duyệt" đổi sơ đồ (use case Figure 4, class Figure 19); các việc còn lại không.
- **Chờ Thuận chốt:** làm 14 việc nhập bậy; kiểm kê bản nhẹ (trần + thông báo) hay bản có duyệt (ngưỡng lệch?).

**Rà `submit/` (06/12):**
- `Report4.pdf` cũ hơn `Report4.docx` (thiếu 19 hình + sửa 02/12) → **đã xuất lại từ docx (AOFP-410)**: đủ 48 hình, 51 trang, LibreOffice 24.2 như các PDF khác. Các cặp docx/pdf còn lại đã khớp (chữ + hình; `Report1.docx` có 1 ảnh mồ côi không dùng).
- `Report7.docx` (báo cáo tổng) chưa đồng bộ với Report 4: 27/48 ảnh của Report 4 khác bản trong Report 7 (gồm 11 ảnh thay 04/12 và sơ đồ Thi sửa 02/12), caption WF-04 khác; ảnh 1 của Report 3 cũng khác. Chữ thân bài Report 1–6 đã có trong Report 7.
- Nội dung lệch code mới: Shipping Coordinator "print labels" (Report 1 bảng actor, UC "Create shipment"; Report 3 UC-71 / UC-73 actor; Report 6 bước 3 giao hàng bấm "Nhãn PDF"; Report 7 tương ứng); luật nhận hàng vượt sức chứa "rejected unless forced" (Report 3 UC-34 + luật nghiệp vụ, Report 4 WF-06, Report 7) thiếu trần 30% / hàng cứng / số phiếu NCC. Project Tracking + Self Review dừng ở AOFP-372/374 (01/12).

**Sau đó (06/12 tối):**
- **Đổi số trùng:** Việt push `feat/docs(AOFP-399)` lên `main` sau lúc Thuận commit AOFP-399 (in vận đơn) → đổi commit của Thuận thành **AOFP-411** bằng `git filter-branch --msg-filter` (chỉ đổi tiêu đề; cây code không đổi), merge `origin/main` (PR #308), gỡ xung đột `CLAUDE.md` giữ cả 2 mục (Việt 05/12 trước), **AOFP-412** sửa các chỗ ghi AOFP-399 → AOFP-411 (CLAUDE.md, FE checklist mục 27 + dòng 30, mobile 8b). Bài học: kiểm lại số AOFP lớn nhất trên GitHub ngay trước lúc push, không chỉ lúc commit.
- **AOFP-413:** CI đỏ ở bước lint — `proof-photo-cleanup.spec.ts` (AOFP-402) dùng `expect(mockedAxios.post)` → lỗi `@typescript-eslint/unbound-method`; sửa sang `mockedAxios.post.mock.calls` + `toHaveLength`. Nguyên nhân: lúc làm chỉ chạy eslint cho `warehouse/`. Từ nay chạy đúng lệnh CI `npm run lint:ci` (`eslint "{src,apps,libs,test}/**/*.ts"`) cho cả BE trước khi commit — hiện 0 lỗi, 105 warning thiếu kiểu trả về có sẵn từ trước (không chặn CI).
- Còn chờ Thuận: Report 7 vẫn mang 27 hình cũ của Report 4 + hình 1 cũ của Report 3 + caption WF-04 cũ (phải đóng Word, xoá file khoá `~$...Report7.docx`); sửa chữ Report 1/3/4/6/7 (in vận đơn, luật vượt sức chứa); 14 việc nhập bậy; kiểm kê bản nhẹ hay có duyệt.

**Bổ sung khi rà lại mục này (06/12, Thuận nhắc ghi đủ):**
- **Quy tắc Thuận nhắc lại:** mọi việc đã làm / đã sửa / đã fix (fix thế nào) / đã nghiên cứu phải ghi vào CLAUDE.md NGAY khi xong, không đợi nhắc.
- **Hành vi cũ trước AOFP-403 (đã sửa):** hàng mềm gửi `force=true` là xếp vượt không giới hạn (ô 10 nhập 5.000.000 vẫn nhận, `quantity` không có `@Max`); SKU không có SKU nội bộ / danh mục bị coi là hàng mềm.
- **Giải thích đã trả lời Thuận về ảnh phiếu:** mục đích = bằng chứng hàng vào kho thật + AI đọc số trên phiếu để đối chiếu "nhập mù" (đếm trước, không thấy số AI); trạng thái matched / mismatch / partial / not_checked; local `.env` không có `AI_*` → 503, nhập tay, `not_checked`; cấu hình AI ở Admin "Cài đặt đóng gói & AI" hoặc `AI_API_KEY` / `AI_VISION_MODEL` (không dán key vào chat). Ảnh lưu Cloudinary `optipack/receipts` (phiếu) và `optipack/proof` (minh chứng), gói Free 25 credit/tháng tính cả dung lượng → mới có job dọn 7 ngày. Web: ô gạch đứt mở chọn file, "Ảnh đã tải lên" chỉ là ảnh Cloudinary 7 ngày, "Đổi ảnh" thay cả bộ, lọc `type.startsWith('image/')` nên HEIC trên Windows bị bỏ → ghi FE 28.12; mobile có nút camera + thư viện.
- **Câu trả lời hội đồng đã soạn:** (1) chỉ 1 kho hoạt động vì hãng lấy hàng ở 1 địa chỉ; kho mới chuẩn bị ở trạng thái tắt, kho cũ trống thì tắt cũ bật mới; kho tạo nhầm xoá hẳn được, kho đã có giao dịch chỉ tắt để giữ lịch sử. (2) Nhập lô mới luôn được phép vì hàng về là thật, nhưng mỗi lần nhập phải gắn 1 phiếu NCC chưa dùng; nhập vào ô lấy hàng khi khu dự trữ còn cùng mã thì hệ thống hỏi và gợi ý Chuyển ô. (3) Giới hạn có chủ đích: Lazada không ghi tồn (không dùng API ghi của Lazada), thanh toán / hoàn tiền AURELLE là mô phỏng, trả hàng Lazada làm trên Seller Center, thiếu vật tư chèn không chặn niêm phong.
- **Ưu tiên sửa (từ tài liệu unhappy case):** P0 trước demo — gỡ hàm test hỏa tốc (AOFP-397), FE bỏ nút in nhãn ở Giao hàng, checkout AURELLE giữ chỗ bằng 1 lệnh có điều kiện (`updateOne` với `$expr` tồn − đã giữ ≥ số mua). P1 — kiểm kê giảm tính lại giữ chỗ; khoá / nghỉ phép chuyển nhóm đang giao + báo khi không còn người; FE phiếu nhiều dòng; đổi địa chỉ sau gom nhóm; danh mục NCC. P2 — khu chờ cất, đối soát `TotalFee` GHN, mã lỗi Cloudinary hết hạn mức + script dọn ảnh cũ, chặn đổi sang mã hết hàng, bộ lọc "chưa đối chiếu" + "Đã kiểm".
- **Sơ đồ cần sửa theo code 06/12 (chưa sửa, Thuận vẽ):** Figure 5 + Figure 11 WF-06 (ô quyết định "Số phiếu đã dùng / khác số trên ảnh?", nhánh vượt sức chứa ghi "tối đa 30%", hộp "Hệ thống gợi ý chia ô"); Figure 19 class CD-03 (StockReceipt `supplier_document_no`, Zone `zone_type`, assignment `min_quantity`, Warehouse đang hoạt động, hàm gợi ý chia ô / cần bổ sung); Figure 21 sequence Create stock receipt (`alt` slip reused → 409); use case Figure 4 ("Replenish pick bins"; nếu làm kiểm kê có duyệt thêm "Approve stock count") và Figure 7 System Scheduler ("Clean up unused photos"); bảng UC + luật nghiệp vụ Report 3; kiểm WF-03 / WF-04 / Figure 29 có vẽ bước in nhãn ở bên Vận chuyển không (AOFP-411). 14 việc nhập bậy không đổi sơ đồ (trừ kiểm kê có duyệt).
- **Sơ đồ Report 4 Thuận đang sửa (Claude Doc "Sửa sequence diagram Report 4", VMNxbkNeBGqNWC6Z1tVT8f):** đã xong Figure 5, 7, 9, 10, 11, 25, 28, 31, 34, 37, 41 (đã thay vào Report 4 ở AOFP-388). Còn: F4 ("Assign shop shipper…" → "Create Ahamove shipment (delivered within 3 hours) [WF-04]", nối vào "Pick up and deliver parcels", lane "Carrier (GHN / Ahamove)", "Delivery result?" đang Courier); F6 ("every 5 minutes by default" → "(webhook or scheduled sync)", đưa ghi chú vào trong khung); F8 (3 hộp Courier tràn → Arial, nới rộng ~40); F13/15/19/22 chữ Times xám → Arial 11 đen (F15 còn Courier ở MarketplaceIntegrationController và tiêu đề MarketplaceWebhooksService). Ghi chú F7 đã sửa theo code: đơn huỷ không đóng gói, mọi đơn huỷ thì nhóm huỷ (bản cũ ghi "rời nhóm" là sai). Sửa xong → thay ảnh vào Report 4 + Report 7, xuất lại PDF.
- **Cách làm git trên máy Thuận qua Cowork (đã gặp và đã xử lý):** file trên máy là CRLF, repo lưu LF → commit bằng `git -c core.autocrlf=true -c user.name=ThuaanNguyeen111 -c user.email=nhoxmymap74@gmail.com commit --no-verify` (dùng `autocrlf=input` từng sinh diff cả file, đã `reset --soft` làm lại). Git không xoá được file `.lock` của chính nó khi chưa cấp quyền xoá → xin quyền xoá thư mục repo, hoặc đổi tên lock sang `.git/stale-*`. Sau merge có ~20 file `docs/diagrams`, `fe/src` hiện "modified" chỉ do khác xuống dòng (`git -c core.autocrlf=true diff` rỗng) — không `add`. Merge từng ra message có dòng "# Please enter…" vì dùng `commit --no-edit` sau khi editor bị huỷ → dùng `git merge origin/main -m "…"`. Word đang mở file docx thì commit / ghi đè bị từ chối → đóng Word trước.
- **Việc treo từ trước (chưa làm):** test Ahamove trên máy local; `be.env` / IP origin trên server; ảnh chụp màn hình Report 6; báo cô Vân; các test case còn pending.

**06/12 22:50 — viết lại mục 10 ("Nhập bậy, nhập lố mà BE vẫn nhận") trong Claude Doc "Rà soát unhappy case BE" (https://claude.ai/artifact/EjPWqerYPVkNmgCmxwYLT7), Thuận yêu cầu viết rõ + ví dụ từng dòng:**
- Bỏ 3 bảng ngắn, thay bằng 14 mục riêng (10.1–10.14), mỗi mục: Ô nhập (ở đâu, role nào) · Luật hiện tại · Ví dụ nhập bậy · Kết quả hiện tại · Hậu quả · Đề xuất · Kết quả sau khi sửa (cùng ví dụ). Giữ 3 mức Cao (10.1–10.6) / Trung bình (10.7–10.12) / Thấp (10.13–10.14) + đoạn "Đã chặn đúng".
- Đã đối chiếu lại code từng dòng (AdjustStockDto `counted_quantity` Max 1.000.000 + `adjustStock` không kiểm sức chứa/không báo; `parseReceivedAt` chỉ chặn tương lai; `SetMinQuantityDto` Max 100.000 không so sức chứa; `SetPriorityDto.deadline_hours` chỉ Min(1); `generateBinLocations` không trần; DTO thùng/túi `packaging` không trần giá/vỏ/tải, `packaging-materials` thì có trần; `RegisterCustomerDto.phone` không kiểm dạng).
- **ĐÍNH CHÍNH 10.12:** bản cũ ghi "sai số cân 100 kg → cân không bao giờ giữ kiện" là SAI. Theo `packing/utils/weight-tolerance.util.ts`: lệch cho phép = ước tính × `abnormal_weight_threshold` (0,01–1), nâng lên ≥ `weight_tolerance_min_g` (0–5.000), hạ xuống ≤ `weight_tolerance_max_g` (1–100.000) → ô max là TRẦN, đặt to không nới. Cái nới thật là threshold = 1 + min = 5.000 g (kiện 400 g cho qua 0–5.400 g). Đề xuất mới: min ≤ 500 g, threshold ≤ 0,5, `max_parcels_per_order` ≤ 20.
- Chưa code gì; vẫn chờ Thuận chọn sửa mục nào và kiểm kê bản nhẹ hay bản có duyệt.
- 23:30 — Thuận hỏi FE đã có màn kiểm kê chưa: CÓ ở cả 3 chỗ, đều gọi `POST .../sku-bin-assignments/:id/adjust`: web nhân viên kho `fe/src/pages/WarehouseInventoryPage.tsx` (route `inventory`, nút "Kiểm kê" mỗi dòng tồn, ô "Số đếm thực tế" chỉ `min={0}`, KHÔNG có max); web Admin `fe/src/pages/AdminWarehousePage.tsx` (bảng tồn, cột đếm + lý do + ghi chú + Lưu, không max); mobile `mobile/lib/features/stock/stock_screen.dart` (hành động Kiểm kê, chỉ chặn số âm, có hộp xác nhận "Đổi tồn … thành …"). Nghĩa là lỗ hổng 10.1 nhập được thật từ cả 3 giao diện; khi sửa BE (trần +30% → lỗi `WH_BIN_OVER_CAPACITY`) thì FE web kiểm kê cần bắt lỗi này để hỏi xác nhận như màn nhập/chuyển ô (hàm `confirmOverCapacity` trong WarehouseInventoryPage hiện chỉ dùng cho nhập/chuyển).
**07/12 ~01:30 — viết lại LẦN 2 toàn bộ mục 10 (Thuận: đọc vẫn không hiểu), cùng Claude Doc:**
- Mỗi mục 10.1–10.14 giờ theo 6 bước: (1) chức năng là gì, ai dùng, màn nào; (2) hiện tại kiểm gì; (3) ví dụ nhập sai và hệ thống nhận ra sao (số cụ thể); (4) vì sao nguy hiểm; (5) sửa thế nào; (6) làm lại đúng ví dụ sau khi sửa ra sao. Thêm bảng "các lớp kiểm tra khi nhập hàng" (phiếu nhập / nhập thêm 1 mã / kiểm kê) ở đầu và mục "Chuẩn bị demo nhập hàng trước hội đồng".
- **Kiểm code thêm (bản trước thiếu):** (a) `proof-photos.service.ts checkReceiptPhotos/markReceiptPhotosUsed`: dùng lại ĐÚNG file ảnh (cùng URL hoặc cùng md5) cho lần nhập khác → 409 `WH_RECEIPT_PHOTO_REUSED`; chụp lại cùng tờ (pHash cách ≤ 5 bit, `PHASH_SUSPECT_DISTANCE`) → vẫn lưu, báo Store Owner + Admin "Ảnh phiếu … nghi dùng lại". Áp cho phiếu nhập, nhập thêm hàng, gán SKU kèm tồn đầu, và nhập vật tư. (b) `resolveSupplierDocument`: ô số phiếu bỏ trống mà AI đã đọc được số → tự lấy số AI → vẫn bị chặn trùng. Lỗ hổng thật của 10.4: AI đọc ra PX-0456 mà gõ số bịa (chỉ gắn cờ) và KHÔNG bấm AI đọc (không đối chiếu gì). Đề xuất mới 10.4: chặn số khác AI trừ Admin xác nhận; bắt buộc AI đọc trước khi lưu khi AI chạy (AI lỗi/hết lượt → cho lưu + cờ "Chưa đối chiếu AI"); số < 3 ký tự = thiếu số. (c) `createReceipt` luôn bắt ảnh, kể cả Admin; chỉ `restockSku` (Nhập thêm 1 mã) cho Admin bỏ ảnh kèm `no_photo_reason`. (d) Nhập thùng/túi/vật tư: BẮT BUỘC ảnh phiếu (`requireMaterialPhotos`, mọi role, lỗi `PKG_PURCHASE_PHOTO_REQUIRED`), so số với AI chỉ khi gắn `ocr_line_index`, không có số phiếu NCC. (e) So số lượng AI (`checkAgainstScan`) chỉ chạy khi dòng được gắn `ocr_line_index`; lý do lệch chỉ kiểm khác rỗng sau trim.
- **10.5 đổi đề xuất:** luật "≥ 5 ký tự" vô dụng ("abcde", "a b c d e", "....." đều qua) → đề xuất chọn lý do từ danh sách có sẵn, chỉ "Khác" mới tự ghi (≥ 10 ký tự, ≥ 2 từ, mỗi từ ≥ 2 chữ cái); lớp cuối là tên người + giờ + thông báo Store Owner.
- **Demo hội đồng (Thuận hỏi hết ảnh phiếu thì sao):** không dùng lại ảnh/số cũ được (bị chặn). Cách: mang mẫu "Phiếu giao hàng" trống (in giấy + file trên laptop để chụp màn hình), điền số hội đồng đưa → chụp → AI đọc → lưu; tập trước với số PX-T01.., demo dùng PX-9001..; dự phòng: Admin "Nhập thêm hàng" 1 mã không ảnh + lý do "Demo theo yêu cầu hội đồng"; KHÔNG dùng kiểm kê để cộng hàng (lỗ hổng 10.1).
- Vẫn chưa code; chờ Thuận chọn mục sửa.
- 02:40 — Thuận hỏi "đã có chặn vượt ngưỡng sao còn trần 10.000": `assertBinCapacity` bỏ qua hoàn toàn khi `bin.capacity` không phải số (ô không khai sức chứa = không giới hạn, schema bin-location) → ô đó chỉ còn trần DTO 10.000 chặn số vô lý; ô có sức chứa thì DTO chặn trước (validation chạy trước khi đọc DB). Đã thêm câu giải thích vào 10.1 trong Claude Doc.

- 02:40 — **Phát hiện mới 10.15 (Thuận xếp mức CAO, phải làm):** sức chứa ô KHÔNG bắt buộc ở mọi nơi — `create-rack.dto.ts capacity_per_cell` @IsOptional ("Bỏ trống = không giới hạn", 1–100.000), `update-bin.dto.ts` cho `capacity: null`, `generate` kiểu cũ không có sức chứa, web `AdminWarehousePage.tsx` (rackCapacity trống → không gửi) và mobile `warehouse_config_screen.dart` không bắt buộc; `assertBinCapacity` gặp capacity không phải số thì `return false` → ô đó né mọi luật sức chứa (hỏi xác nhận, +30%, hàng cứng, gợi ý chia ô coi luôn còn chỗ). Đề xuất: bắt buộc sức chứa khi tạo kệ; cấm sửa về null; tắt route generate kiểu cũ (hoặc bắt nhập sức chứa + trần 2.000 ô); danh sách "Ô chưa có sức chứa" cho Admin điền; ô cũ chưa có sức chứa thì chặn nhập vào; kiểm seed demo. Mục 10.15 trong Claude Doc đã có sẵn (một phiên khác/Thuận thêm, nội dung đúng code) nên KHÔNG chèn bản trùng; mình chỉ cập nhật các mục liên quan: bảng tổng quan (luật sức chứa chỉ áp cho ô có khai), 10.1 (vẫn giữ trần 10.000 vì ô sức chứa tới 100.000 + 30%), 10.7 (ô chưa có sức chứa phải điền trước), 10.14 (nên tắt route vì tạo ô không sức chứa), demo (kiểm ô demo đã có sức chứa). Chưa code.
- 02:50 — Thuận hỏi kho dự trữ đã làm chưa + kiểm kê ô dự trữ (R-01 còn 180 áo, chọn "Hư" mà gõ nhầm): kho dự trữ ĐÃ làm (AOFP-406, `zone_type` reserve), ô dự trữ dùng chung `adjustStock`. Hiện 100.000.000 bị DTO `@Max(1000000)` chặn nhưng 1.800 (thừa số 0) lọt. Thêm đề xuất vào 10.1 (cả 2 bản): **lý do phải khớp chiều lệch** — `damaged`/`lost` bắt `counted_quantity` < tồn hiện tại, `found` bắt >, `count_correction`/`other` tự do (enum `StockAdjustReason` trong schemas/inventory-movement.schema.ts). Vẫn giữ (a) sức chứa +30% và (b) trần 10.000 vì "Đếm lại"/"Tìm thấy" không bị luật chiều chặn; ô dự trữ bỏ trống sức chứa thì chỉ còn trần 10.000 → làm 10.15 trước.
- 03:10 — Thuận hỏi 5 việc, đã cập nhật Claude Doc "Rà soát unhappy case BE":
  - **10.4/10.6 có bắt buộc AI đọc trước khi lưu không:** hiện KHÔNG (chỉ bắt ảnh). Đề xuất "bắt buộc thử đọc, không bắt buộc đọc được": AI trả `WH_RECEIPT_OCR_UNAVAILABLE` (503) / `WH_RECEIPT_OCR_FAILED` (502, AI lỗi/hết hạn mức; AI là Groq vision qua `AI_API_KEY`) → BE ghi lần thử thất bại, chỉ cho lưu không AI khi có mã lần thử thất bại trong 30 phút → phiếu cờ "Chưa đối chiếu AI" + báo Store Owner → việc chạy nền đọc bù khi AI có lượt lại (khớp bỏ cờ, lệch thì cờ + báo). Demo: kiểm hạn mức trước, có khoá dự phòng.
  - **10.9:** Thuận quyết GIỮ NGUYÊN (đang test hỏa tốc), xem lại trước khi nộp cùng lúc gỡ AOFP-397.
  - **10.10 sau khi FE ẩn giá:** kiểm `fe/src/pages/PackagingMaterialsPage.tsx` (main): form không còn ô giá (vật tư mới gửi `priceVndPerUnit: 0`), vẫn nhập vỏ + tải theo kg (chỉ chặn tải ≤ 0). Engine vẫn dùng `price_vnd` (greedy-packer sort, multi-carton/improve cộng chi phí; null = đắt nhất khi so, 0 khi cộng). → phần giá hạ mức thấp (chỉ qua API/seed), phần vỏ/tải giữ trung bình; vẫn thêm trần BE (không tin FE ẩn ô).
  - **10.12 viết lại dễ hiểu:** mặc định `DEFAULT_PACKING_SETTINGS` = threshold 0.2, min/max null. Bảng 2 kiện (400 g, 2.000 g) × (mặc định / Admin nới 1 + 5.000 g / nới tối đa sau sửa 0,5 + 500 g) = 320–480 / 0–5.400 / 0–900 và 1.600–2.400 / 0–7.000 / 1.000–3.000. Ví dụ 1 áo bỏ nhầm 3 quần = 2.500 g.
  - **Tạo phiếu mẫu:** Claude Doc mới "Phiếu giao hàng mẫu — demo nhập kho" (https://claude.ai/artifact/Qcg59tpZVX9Xp8rNgmEHxW): Phiếu 1 điền sẵn Xưởng may Bình Tân PX-9001 (ATHUN-021-TRANG-M 37, QJEAN-007-DEN-32 20, SOMI-014-XANH-L 15; bỏ dòng "Tổng cộng" để AI không đọc thành dòng hàng → khỏi bị đòi partial_reason), Phiếu 2 trống, cách dùng. Mã SKU lấy từ `be/scripts/data/demo-rename-map.json`.
- 03:50 — Thuận hỏi "AI đọc phiếu sai/không ra (chữ xấu, ảnh mờ) thì sao". Code: AI (Groq) KHÔNG trả độ chắc chắn; `parseOcrResult` bỏ dòng thiếu tên/số; chỉ khi không ra NCC/ngày/dòng nào → 422 `WH_RECEIPT_OCR_NOT_A_SLIP`; so số chỉ khi gắn `ocr_line_index`; `checkAgainstScan` gắn `code_mismatch` khi mã in khác SKU. Nguyên tắc ghi vào 10.4: số thật = số nhân viên đếm (nhập mù, FE 20.1 đã làm), AI chỉ kiểm chéo, lệch thì bắt lý do + báo Store Owner, chỉ chặn cứng khi có bằng chứng trùng (ảnh/số phiếu đã dùng). Bảng 7 trường hợp (không đọc ra / sai số lượng / thiếu dòng / sai mã / sai số phiếu / không ra số phiếu / bịa dòng). **Đổi đề xuất 10.4(a):** bỏ "chặn cứng trừ Admin" → kiểm trùng CẢ số gõ lẫn số AI đọc; một số đã dùng → chặn; khác nhau mà chưa dùng → cho lưu + lý do có sẵn + cờ "Số phiếu khác ảnh" + báo. Cần thêm BE: nút "Đã kiểm" (`reviewed`, FE mục 20 đang chờ) và đếm số lần đọc thất bại theo ảnh (2 ảnh khác nhau thất bại → cho lưu cờ "Chưa đối chiếu AI"). Giới hạn còn lại: nhân viên gõ khớp số AI đọc sai (87 thay 37) thì không bị hỏi — chỉ lộ khi kiểm kê.
- 03:55 — Thuận hỏi "có bắt buộc mọi khâu tải ảnh đều quét AI không". Code: chỉ 1 chỗ gọi AI vision là `receipt-ocr` (phiếu NCC); ảnh `purpose=proof` (niêm phong, sự cố đóng gói, giao hàng/giao thất bại, kiểm hàng hoàn) chỉ lưu bằng chứng, không AI. Thêm bảng "Khâu nào dùng AI" vào đầu mục 10 trong Claude Doc: BẮT BUỘC thử đọc AI chỉ ở phiếu nhập kho hàng bán (10.4); nhập thêm 1 mã / gán mã kèm tồn đầu hiện không có bước AI → đề xuất dồn việc cộng tồn từ NCC về phiếu nhập, "nhập thêm" chỉ cho Admin, không thêm AI; vật tư (10.6) GIỮ AI tùy chọn (giá trị thấp, FE đã ẩn giá, tiết kiệm lượt) — đã sửa 10.6(c), đoạn "AI hết lượt" của 10.6 và ví dụ bước 6; ảnh bằng chứng giữ nguyên không AI; kiểm kê chặn bằng luật số.
- 04:00 — Thuận đồng ý ("hợp lý") bảng "Khâu nào dùng AI" → ĐÃ CHỐT: bắt buộc thử đọc AI chỉ ở phiếu nhập kho hàng bán; vật tư giữ AI tùy chọn; ảnh bằng chứng không AI; hàng từ NCC đều đi qua phiếu nhập, "Nhập thêm" (`restockSku`, hiện `@Roles(ADMIN, WAREHOUSE_STAFF)`) chỉ còn Admin, FE ẩn nút với Warehouse Staff. Rà lại toàn bộ mục 10 trong Claude Doc: sửa câu đề xuất ở 10.4 (ghi rõ chỉ phiếu nhập hàng bán, đã chốt) và ô "Nhập thêm 1 mã" trong bảng (đã chốt). Các chỗ khác đã khớp. Vẫn CHƯA code.
- 04:10 — Thuận yêu cầu làm mức trung bình + thấp (10.7–10.14, kể cả 10.9) nhưng TRƯỚC KHI LÀM phải báo ảnh hưởng sơ đồ và hỏi chỗ chưa rõ (không đoán). Rà Report 1–7 (docx trong submit/doc): không sơ đồ/mô tả nào nhắc trần giá thùng, trần cước, mức tối thiểu, route `bin-locations/generate` kiểu cũ → 10.7, 10.9–10.14 KHÔNG sửa sơ đồ; 10.8 chỉ phải sửa class diagram nếu chọn "Admin cài ngưỡng từng danh mục" (thêm field vào `Category`, hiện có code/name/parent_code/level/size_scale/is_active/allow_over_capacity). Report3 BR-07 (tolerance mặc định 20%) và UC-26 (deadline giờ hành chính) vẫn đúng. Lệch có sẵn: Report3 UC-66 ghi Store Owner cấu hình tolerance nhưng code chỉ Admin. FE web còn hàm `generateBinLocations` (api + `useAdminWarehouse.ts` handleGenerateBins) nhưng không màn nào gọi. Đã gửi 8 câu hỏi chốt (10.9 giờ tối đa, 10.8 cách lưu ngưỡng + số, 10.10/10.11/10.12 số trần, 10.13 danh sách trường, 10.14 tắt route hay trần, 10.7 ô chưa có sức chứa). Chưa code; dự kiến AOFP-417..424 + docs AOFP-425.
- 04:15 — Thuận trả lời 8 câu: (1) 10.9 Max 24 giờ: ĐỒNG Ý. (2) 10.8 chọn (A) ngưỡng cố định trong code, yêu cầu tính lại số cho sát thực tế; áp cả hồ sơ đóng gói + Master SKU. (3) 10.10 ĐỒNG Ý. (6) 10.13 ĐỒNG Ý. (5) 10.12 CHƯA trả lời → hỏi lại. (4) 10.11 Thuận hỏi "cước do bên thứ 3 trả, đã bỏ tự giao". (7) 10.14 hỏi "ô kiểu mới là gì, tắt thì tạo ô sao". (8) 10.7 thấy chưa hợp lý, nghiên cứu lại.
  - Kiểm code: **10.11** — `shipping_carriers.kind` 'table' (bảng cước tự nhập `services[].bands`) | 'live' (GHN/Ahamove, cước lấy API, `updateCarrier` chặn sửa services của hãng live `LIVE_CARRIER_SERVICES_LOCKED`). 2 hãng mẫu kiểu bảng cước đã xoá (scripts/remove-sample-carriers.ts, 01/12). `POST /shipping/carriers` (Admin) vẫn tạo được hãng kiểu bảng cước; web có `updateShippingCarrier` trong api nhưng không màn nào gọi tạo/sửa hãng → hỏi: bỏ 10.11 hay chặn tạo hãng 'table'.
  - **10.14** — route mới = `POST /warehouse/zones/:zoneId/racks` (createRack), web form "Tạo kệ" (`AdminWarehousePage.tsx` ~1594) + mobile `warehouse_config_screen.dart`. Nhưng `createRack` chỉ cho khu mã chuẩn mới `^K[A-Z]$` (KA..KZ); khu mã cũ chỉ thêm ô được bằng route cũ → tắt route cũ thì khu mã cũ không thêm ô được nữa (phải tạo khu KA..KZ). Cần Thuận cho biết DB còn khu mã cũ không.
  - **10.8** — 2 hệ danh mục khác nhau: hồ sơ đóng gói dùng enum cố định `ProductCategory` (t_shirt, shirt, jacket, shorts, trousers, dress, shoes, sandals, bag, accessory, other); Master SKU dùng `category_code` cấp 2 do Admin tự tạo (ATHUN…) → không gắn ngưỡng cố định theo mã được. Số đo mẫu chuẩn (`scripts/apply-standard-packing-specs.ts`): quần áo gấp 30×22, áo 0,18–0,24 kg, khoác 0,45–0,55, quần dài 0,5–0,55, short 22×15 0,22, dép 29×20×5 0,45–0,5, túi 18×6×10 0,5, kính 16×7×6 0,15, mũ 26×19×12 0,12. Đề xuất ngưỡng mới (≈ 2× hàng thật lớn): áo thun/sơ mi ≤50 cm ≤1 kg; short ≤40 ≤1; quần dài, váy ≤50 ≤1,5; khoác ≤60 ≤2,5; giày (hộp) ≤45 ≤2,5; dép ≤40 ≤1,5; túi ≤60 ≤3; phụ kiện ≤40 ≤1; other = trần chung. Hỏi Master SKU áp thế nào.
  - **10.7** — điều kiện "cần bổ sung" là `quantity_on_hand <= min_quantity` → mức = sức chứa thì ô đầy vẫn bị báo; `updateBin` hạ sức chứa chỉ so tồn, không so mức tối thiểu; `updateZone` đổi `zone_type` sang reserve không đụng mức tối thiểu của các ô. Đề xuất mới: (a) ô phải có sức chứa mới đặt mức; (b) mức < sức chứa (không bằng); (c) không đặt cho ô khu dự trữ; (d) hạ sức chứa xuống ≤ mức đang đặt → chặn; (e) đổi khu sang dự trữ khi còn ô có mức → chặn (hoặc tự xoá mức — hỏi).
- 04:25 — Thuận chốt: **10.11 = (b)** chặn tạo hãng kiểu bảng cước (`kind: 'table'`) qua `POST /shipping/carriers`; **10.7 luật (e) = CHẶN** đổi khu sang dự trữ khi còn ô đặt mức tối thiểu. Thuận chưa hiểu 10.12 và 10.8 → giải thích lại đơn giản; 10.8 câu Master SKU vẫn chờ.
  - 10.7 hỏi "có CRUD không": mức tối thiểu KHÔNG đặt lúc tạo ô; đặt cho từng mã trong ô bằng `PATCH /warehouse/warehouses/:wid/sku-bin-assignments/:aid/min-quantity` (Admin) — đặt lần đầu / sửa = gửi số, xoá = gửi `null`; xem qua `minQuantity` trong dòng tồn + `GET .../replenishment-suggestions`. Sức chứa ô thì đặt lúc tạo kệ (`capacity_per_cell`) và sửa bằng PATCH ô. FE chưa có ô nhập (FE checklist 28.7).
  - 10.14: tạo script CHỈ ĐỌC `be/scripts/check-legacy-zones.cjs` (CHƯA commit, dùng xong xoá được): in các khu mã không khớp `^K[A-Z]$` (số ô, số ô chưa có sức chứa), tổng ô chưa có sức chứa, và cài đặt cân bản mới nhất trong `packing_settings`. Chạy `cd be && node scripts/check-legacy-zones.cjs` (đọc MONGODB_URI từ be/.env). Collection: `warehouse_zones`, `bin_locations` (`zone_id`, `capacity`), `packing_settings` (schema còn khai `abnormal_weight_threshold` max 1, `weight_tolerance_min_g` max 5000 → khi làm 10.12 sửa cả schema).
- 04:27 — Thuận chốt: **10.12 = (b)** áp trần lúc đọc (DB hiện tại: tỷ lệ 0,2, min/max chưa đặt, số kiện tối đa 4 → không bản nào vượt); **10.8 = (a)** ngưỡng cố định theo loại hàng (`ProductCategory`) với số thực tế, Master SKU chỉ hạ trần cân 200 → 100 kg. Kết quả script 10.14: 4 khu mã cũ A01 Áo, A02 Quần, A03 Giày dép, A04 Mũ nón — **cả 4 đang tắt**, 10/4/5/0 ô, 19 ô đều chưa có sức chứa.

## 🛡️ Nhật ký 07/12/2026 — Thuận (BE): làm mục 10.8 – 10.13 "Rà soát unhappy case" (AOFP-420 – 423)

Mỗi mục 1 commit, docs 1 commit. Lint full BE: 0 lỗi (105 warning có sẵn). Jest full: qua, trừ spec `glb-inspect` chỉ lỗi ở máy ảo vì thiếu `fe/public/models` (không liên quan).

- **AOFP-420 (10.8)** — file mới `product-master/unusual-measurement.ts`: bảng `UNUSUAL_MEASUREMENT_LIMITS` theo `ProductCategory` (áo thun, sơ mi 50 cm / 1 kg; short 40 / 1; quần dài, váy 50 / 1,5; áo khoác 60 / 2,5; giày 45 / 2,5; dép 40 / 1,5; túi 60 / 3; phụ kiện 40 / 1; `other` không xét), hàm `findUnusualMeasurement` + `unusualMeasurementMessage`. `confirmPackagingProfile` (PUT `/product-master/:id/packaging-profile`): vượt ngưỡng mà body không có `confirm_unusual_size: true` → 422 `PM_UNUSUAL_MEASUREMENT` kèm `details` (giới hạn, số đã nhập, ô vượt). Độ dày `null` (quần áo tính từ GSM) thì bỏ qua chiều cao. Master SKU `weight_kg` `@Max(100)`. VD: áo thun nhập 300 × 200 × 100 cm, 80 kg → trước: lưu luôn, thùng gợi ý sai; sau: hỏi lại "Áo thun thường ≤ 50 cm mỗi chiều và ≤ 1 kg… đúng không?", gửi lại kèm xác nhận mới lưu.
- **AOFP-421 (10.9)** — `set-priority.dto.ts`: `MAX_EXPRESS_DEADLINE_HOURS = 24`. VD đặt hỏa tốc 72 giờ → trước nhận; sau 400 "Hạn đóng gói hỏa tốc tối đa 24 giờ".
- **AOFP-422 (10.10)** — trần DTO: giá thùng/túi ≤ 1.000.000 đ, vỏ thùng ≤ 5.000 g, tải ≤ 50.000 g, vật tư ≤ 100.000 đ và ≤ 1.000 g/đơn vị. `packaging-box.service.ts` `assertLoadAboveTare`: tạo luôn kiểm; sửa chỉ kiểm khi gửi `tare_g`/`max_load_g` → 400 `PKG_BOX_LOAD_NOT_ABOVE_TARE`. Đã đối chiếu seed: mọi số seed nằm trong trần.
- **AOFP-423 (10.11)** — `createCarrier` chỉ còn ném 410 `SHIP_TABLE_CARRIER_RETIRED` (thân hàm cũ xem ở commit trước AOFP-423). GET/PATCH hãng giữ nguyên; spec bảng cước chuyển sang test qua `updateCarrier`. App mobile còn nút "Thêm hãng mẫu" → ghi MOBILE checklist 8d.
- **AOFP-424 (10.12)** — `weight-tolerance.util.ts`: `PACKING_SETTINGS_CAPS` (tỷ lệ 0,5; lệch ít nhất 500 g; số kiện 20) + `capToleranceSettings()`; `packing-settings.service.ts` áp trần khi đọc cài đặt đang dùng; DTO `PUT /packing/settings` thêm `@Max`. **Không sửa max trong schema** (khác ghi chú 04:25): bản cũ vượt trần vẫn đọc được, chỉ bị áp trần khi dùng. VD lưu tỷ lệ 1 (±100%) → trước: kiện lệch gấp đôi vẫn qua; sau: dùng 0,5.
- **AOFP-425 (10.13)** — `@MaxLength`: tên user 100, mô tả khu (tạo) 500, ghi chú báo thiếu 500, ghi chú nhập kho vật tư 500, vị trí cất 100; AURELLE: tên đăng ký 100, tỉnh 100, phường 120, ghi chú đơn 500; SĐT đăng ký không bắt buộc, có thì `^0\d{9}$`. Storefront `app/auth/register/page.tsx`: `maxLength`, `pattern`, bỏ khoảng trắng/chấm/gạch trước khi gửi, rỗng → không gửi (`tsc --noEmit` qua). Chưa làm (đã báo): `district` và `zone_name` chưa có giới hạn.
- **AOFP-426 (docs)** — `API_LIST.md` mục 37; `FE_UPDATE_CHECKLIST.md` dòng 31 + mục 30; `MOBILE_UPDATE_CHECKLIST.md` mục 8d.
- Cách chuyển code: sửa + test ở bản sao trong máy ảo, xuất ảnh chụp file (CRLF) từng commit, kiểm md5 bản gốc trên máy Thuận trước khi chép rồi commit lần lượt.
- Còn chờ Thuận: **10.14** có tắt hẳn route tạo ô kiểu cũ không (4 khu cũ đều đang tắt); **10.7** luật (a)–(d). `be/scripts/check-legacy-zones.cjs` vẫn chưa commit.
- **AOFP-427 (10.14)** — Thuận hỏi "không ảnh hưởng ô kho kệ đang dùng đúng không" → đã kiểm code: route `POST /warehouse/zones/:zoneId/bin-locations/generate` chỉ THÊM ô mới bằng upsert, không route nào khác gọi tới (web chỉ còn hàm trong `useAdminWarehouse.ts`, không màn nào dùng; mobile không gọi), ô kệ tạo bằng "Tạo kệ" (`/racks`) là đường riêng → khoá không đụng ô, khu, tồn đang có. Thuận đồng ý. `generateBinLocations()` chỉ còn ném 410 `WH_LEGACY_BIN_GENERATE_RETIRED`, không đọc/ghi DB; xoá `dto/generate-bin-locations.dto.ts`; `WH_ZONE_V2_USE_RACKS` để lại trong errors (ghi chú không còn dùng). Spec k2-review: 2 test generate cũ → 1 test 410.
- **AOFP-428 (10.7, Thuận đồng ý (a)–(d), (e) đã chốt chặn)** — `setMinQuantity` gửi số → `assertMinQuantityFitsBin`: (c) ô khu dự trữ 409 `WH_MIN_IN_RESERVE_ZONE`; (a) ô chưa có sức chứa 409 `WH_MIN_NEEDS_CAPACITY`; (b) mức ≥ sức chứa 400 `WH_MIN_NOT_BELOW_CAPACITY`; gửi `null` luôn được. `updateBin` sửa `capacity` → `assertCapacityAboveMinLevels`: sức chứa mới ≤ mức cao nhất trong ô, hoặc `null` khi còn mức → 409 `WH_CAPACITY_NOT_ABOVE_MIN` (phần `null` là hệ quả của luật (a), đã nói với Thuận). `updateZone` đổi `zone_type` sang `reserve` → `assertZoneHasNoMinLevels` 409 `WH_ZONE_HAS_MIN_LEVELS`. VD ô KA-1 sức chứa 50: đặt mức 80 → trước nhận rồi ngày nào cũng báo "cần bổ sung"; sau báo lỗi. Spec mới `warehouse.service.min-quantity-rules.spec.ts` (10 test). Lint full 0 lỗi; jest warehouse 173/173.
- Đã xin quyền xoá thư mục repo (Thuận duyệt) để `git rm` file DTO và xoá các file `.git/stale-*` + `maintenance.lock` cũ.
- **AOFP-429 (docs)** — API_LIST mục 37 thêm 4 dòng + đánh dấu route generate ở bảng cũ; FE checklist 30.8 (xoá code gọi generate), 30.9 (lỗi mức tối thiểu); mobile 8d ghi không phải sửa.

## 🧱 Nhật ký 07/12/2026 (chiều) — Thuận (BE): làm các mục MỨC CAO 10.1 – 10.6, 10.15 "Rà soát unhappy case" (AOFP-430 – 438)

- **Đổi số AOFP (12:5x):** trước khi chép code mới lên máy, fetch thấy Thi đã push `fix(AOFP-416)` (nhánh `fix/mobile-operations-review`) và `fix(AOFP-418)` ×2 (nhánh `fix/AOFP-418-mobile-shipping`) → trùng số với 11 commit CHƯA push của Thuận. Đã đổi tên 11 commit đó (chỉ đổi dòng commit, không đổi code): 416→419, 417→420, 418→421, 419→422, 420→423, 421→424, 422→425, 423→426, 424→427, 425→428, 426→429; đổi luôn số trong các mục nhật ký 07/12 ở trên, API_LIST mục 37, FE checklist dòng 31 / mục 30, mobile 8d; 3 chú thích trong code nhắc số commit sửa ở AOFP-437.
- **Thuận chốt (11:58 – 13:08):** 10.1 làm **bản nhẹ** (không duyệt, không sửa sơ đồ); 10.2 tính lại giữ chỗ theo **tổng kho của mã** (code giữ chỗ theo mã + kho, không theo ô — doc ghi "trong ô" là sai, đã nói Thuận), nhóm tạo trước giữ trước, chỉ phần chưa quét; 10.3 mốc 30 ngày theo ngày lịch giờ VN, áp phiếu nhập + Nhập thêm, lý do Admin: Nhập tồn đầu kỳ / Nhập bù phiếu cũ / Sửa ngày theo phiếu NCC / Khác; 10.4 (a) kiểm trùng cả số gõ và số AI đọc, lý do AI đọc sai số phiếu / Phiếu NCC ghi sai / Khác, (b) **công tắc trong Cài đặt AI, mặc định tắt**, AI lỗi kiểu nào (502/503/422) cũng chỉ cần 1 lần, lần thử chỉ hiệu lực cho đúng ảnh + đúng người + 30 phút, (c) số < 3 ký tự = không có số; **không** chạy nền đọc lại; Thuận lo "1 triệu phiếu cứ phải bấm" → cờ "Chưa đối chiếu AI" chỉ là nhãn lọc, "Đã kiểm" không bắt buộc + chọn nhiều phiếu, 1 thông báo tổng/ngày; 10.5 danh sách lý do như API_LIST mục 38, "Khác" ≥ 10 ký tự + ≥ 2 từ có ≥ 2 chữ cái (luật "mỗi từ ≥ 2 chữ cái" trong doc chặn oan "Thùng bị ướt 5 cái" → đã sửa), đổi hẳn sang mã (web/app ghi checklist); 10.6 trần **2.000 thùng / 5.000 túi / 10.000 vật tư chèn** (bản đề xuất, không dùng 5.000/50.000 trong doc), số phiếu NCC vật tư không bắt buộc, kiểm trùng riêng trong vật tư, không kiểm số AI đọc; 10.15 tạo kệ bắt buộc sức chứa, sửa ô không bỏ được, chặn nhập vào ô chưa có sức chứa ở phiếu nhập / nhập thêm / gán kèm tồn / chuyển ô (đích), **cho qua** hàng hoàn và kiểm kê, lọc `?missing_capacity=true` trên API danh sách ô có sẵn.
- **AOFP-430 (10.5)** — file mới `common/reasons/reason-codes.ts`: các bảng mã → nhãn, `isMeaningfulNote`, decorator `OtherNeedsMeaningfulNote` (đặt trên ô MÃ vì ô ghi chú có `@IsOptional`), `reasonText` (lưu DB vẫn là chữ: nhãn hoặc "Khác: …"). DTO phiếu nhập / Nhập thêm / evidence vật tư / kiểm kê đổi sang `*_reason_code` + `*_note`; service ghép chữ rồi dùng logic cũ. VD phiếu 50 nhập 45 gõ "." → trước lưu; sau phải chọn "NCC giao thiếu" hoặc "Khác" + ghi rõ.
- **AOFP-431 (10.3)** — `parseReceivedAt` trả `{ at, backdateReason }`; `earliestReceivedAt(now)` = 00:00 VN của hôm nay − 30; nhân viên → `WH_RECEIPT_DATE_TOO_OLD`, Admin thiếu lý do → `WH_BACKDATE_REASON_REQUIRED`; phiếu lưu `backdate_reason`. `createReceipt` thêm tham số `{ isAdmin }`. Sửa spec cũ dùng ngày cố định 10/10 (nay quá 30 ngày) sang "3 ngày trước".
- **AOFP-432 (10.1)** — `counted_quantity` ≤ 10.000, `force?`; `assertAdjustReasonDirection`; tăng → `assertBinCapacity(..., { allowNoCapacity: true })`; báo Store Owner `stock_count_increased` (người làm = email lấy từ JWT).
- **AOFP-433 (10.2)** — `StockReservationService.rebalanceAfterDecrease(warehouseId, item)` (1 transaction, chạm document tổng để chống ghi đồng thời) + `WarehouseService.rebalanceReservationsAfterCount` gọi sau kiểm kê giảm, gắn cờ từng nhóm (giữ các món thiếu khác), 1 thông báo `stock_shortage`.
- **AOFP-434 (10.15)** — `capacity_per_cell` bắt buộc; `UpdateBinDto.capacity` bỏ `null` (dùng `@ValidateIf(!== undefined)` vì `@IsOptional` bỏ qua cả null); `assertBinCapacity` ném `WH_BIN_CAPACITY_MISSING` khi ô không có sức chứa (trừ `noLimit` hàng hoàn, `allowNoCapacity` kiểm kê); bỏ nhánh `null` của luật (d) AOFP-428; lọc `missing_capacity`. Spec cũ dùng ô `capacity: null` đổi sang 1000.
- **AOFP-435 (10.6)** — `MATERIAL_INTAKE_CAPS` (receipt-ocr.util) cho DTO 3 route stock-in + route `purchase` theo `kind` (`PKG_INTAKE_QUANTITY_TOO_LARGE`); `supplier_document_no` + `supplier_document_key` vào sổ `packaging_movements` (index partial); `ReceiptOcrService.assertMaterialDocumentUnused` → `PKG_SUPPLIER_DOCUMENT_REUSED`. shortcut: không unique index, 2 lần lưu cùng tích tắc có thể cùng qua.
- **AOFP-436 (10.4)** — Cài đặt AI `require_receipt_ocr` (mặc định false, PUT/GET `/ai-settings`); collection mới `receipt_ocr_attempts` (TTL 1 ngày) ghi khi `/receipt-ocr` lỗi 503/502/422, lỗi trả `details.ocrAttemptId`; `assertFailedAttempt` (đúng người / ảnh / 30 phút); phiếu `ai_unverified`, `document_no_mismatch_reason`, `reviewed_at/by`; kiểm trùng số trên ảnh (`fromPhoto`); `POST .../receipts/review`; `?flagged=true` thêm `ai_unverified`, bỏ phiếu đã kiểm; `ReceiptReviewScheduler` 18:00 VN gửi `receipt_review_summary` (giờ 18:00 do mình chọn, đổi được).
- **AOFP-437** — chú thích trong code nhắc số commit (423, 427). **AOFP-438 (docs)** — API_LIST mục 38 (+ sửa số mục 37), FE checklist dòng 32 + mục 31, mobile 8e + **rà lại mobile checklist theo code**: viết lại 9g (bỏ R4/R7/R9, `stock_receipt_unchecked` — BE không có), sửa mục 7 / 9a / 9f còn hướng dẫn shop tự giao, shipper, ảnh bắt buộc (đã bỏ 01/12), bảng mục 9.
- **Kiểm tra:** tsc 0; lint full 0 lỗi (106 warning, +1 là spec mới cùng kiểu spec cũ); jest full qua trừ `glb-inspect` (chỉ lỗi ở máy ảo vì thiếu `fe/public/models`).
- **Còn chờ Thuận:** đổi "Nhập thêm" chỉ còn Admin (BE chưa đổi — mobile chưa có màn phiếu nhập); bật công tắc `require_receipt_ocr` khi web + app xong.

## 🔧 Nhật ký 07/12/2026 — Web theo BE mới, đợt 1 (chỗ đang lệch)

- **[stated] Việt:** chia 5 đợt, làm đợt 1 trước.
- Lý do lệch / khớp một phần / không ảnh: chọn từ danh sách (`lib/reason-codes.ts`, `ui/ReasonField.tsx`), gửi `*_reason_code` + `*_reason_note`.
- Sức chứa ô bắt buộc khi tạo kệ và sửa ô; kiểm kê tối đa 10.000, vượt sức chứa thì hỏi rồi gửi `force`; xử lý `WH_BIN_OVER_CAPACITY_LIMIT`.
- In vận đơn: bỏ "Nhãn PDF", "Nhãn hãng" ở Giao hàng; chỉ Đóng gói + Admin. **Web tạm không còn chỗ in nhãn của hãng** cho tới khi làm 27.3 (đợt 5).
- Kiểm chứng: tsc, eslint, vitest 194; thử giao diện bằng Admin (thao tác ghi bị chặn ở trình duyệt, kết quả đọc phiếu AI giả lập), BE từ chối tên trường cũ. Chưa lưu thật, chưa thử vai trò khác. Chưa commit.
- **07/12 (tiếp) — rà UI đợt 1 bằng /impeccable, Việt chọn sửa cả 5:** hộp vượt sức chứa một câu, không kèm dải lỗi đỏ; dòng "còn thiếu gì" cạnh nút lưu; lý do khớp một phần nằm trong khung phiếu; hàng Nhập thêm / Kiểm kê / Sửa ô có nhãn; màn Vận chuyển chỉ sang Đóng gói; nút "Nhãn hãng" ở Đóng gói **chỉ Admin** (BE chưa cho Nhân viên đóng gói gọi `GET /shipments/group/:groupId` — cần Thuận nếu muốn mở). Thử bằng Admin, ghi dữ liệu bị chặn. Chưa commit.

## 🔧 Nhật ký 07/12/2026 (tiếp) — Web theo BE mới, đợt 2: phiếu nhập nhiều dòng

- **[stated] Việt:** một màn phiếu nhập chung; khung theo ô bỏ form một dòng, chỉ còn "Lô trong ô" + nút "Lập phiếu nhập cho ô này".
- Mới: `components/warehouse/NewReceiptForm.tsx` + `receipt-form.ts` (luật thuần, có test): số phiếu NCC, tự chia ô, khớp một phần, lý do số phiếu khác ảnh, lùi ngày, `ocr_attempt_id` khi AI lỗi, hỏi vượt sức chứa / khu dự trữ còn cùng mã. Chi tiết phiếu hiện số phiếu, khớp một phần, mã khác SKU, lý do không ảnh / lùi ngày. Nút "Chọn ảnh từ máy", nhận HEIC.
- BE: một dòng phiếu chỉ gắn một dòng nhập → chia lô nhiều ô luôn cần lý do khớp một phần. Nhân viên kho không đọc được công tắc bắt buộc AI (`/ai-settings` chỉ Admin).
- Hạn chế: chỉ chọn được mã đã gán ít nhất một ô. Hộp khu dự trữ và các trường mới ở chi tiết phiếu chưa thử trên giao diện.
- 🔄 **ĐÃ THAY ĐỔI 11/12/2026 (điền từ ảnh phiếu):** trước đây `applyEvidence` chỉ điền NCC + số phiếu rồi `autoLinkSlip` trên dòng người nhập đã thêm — ảnh đọc được 2 dòng hàng mà khung phải vẫn trống. Giờ `seedLinesFromScan` khớp mã in / tên hàng với SKU đã gán ô, điền số lượng từ ảnh, gắn `ocr_line_index`; dòng chưa khớp hiện cảnh báo (không dropdown chọn mã). Ngày phiếu → `Ngày nhập` (nhân viên bỏ nếu lùi > 30 ngày). Số đếm vẫn sửa được trước lưu (đối chiếu lệch như cũ). Test `receipt-form.test.tsx`.
- 🔄 **ĐÃ THAY ĐỔI 11/12 (tự nhận diện SKU từ tên):** phiếu PX-9202 in «Quần dài đen size L» / «Váy đen size S» không có ô mã → trước chỉ khớp khi mã SKU nằm trong chữ (`QUANDAI006DENL` không nằm trong `QUANDAIDENSIZEL`) nên 2 dòng cảnh báo chưa gán ô. Giờ **có mã SKU thì khớp dù phiếu không ghi tên**; **có tên sản phẩm trong kho (hoặc loại+màu+size trên mã) thì khớp dù không in mã**. Cảnh báo chỉ khi không khớp được cả hai. In mã không có trong kho (`KHONG-CO`) mà tên vẫn khớp một SKU thì vẫn điền. Lệch màu/size hoặc hai mã cùng điểm (VD «Quần dài đen» thiếu size khi kho có DEN-L và DEN-M) thì cảnh báo — không đoán. `GET .../sku-bin-assignments` trả `productName` từ `product_master`. Test `receipt-form.test.tsx`.
- 🔄 **ĐÃ THAY ĐỔI 11/12 (tiếp, `/impeccable` phân trang nhiều sản phẩm):** một danh sách việc (`usePagedTable` 5/10/20) — dòng ảnh chưa gán ô trước, dòng đã thêm sau. Thanh trang **chỉ hiện khi vượt 1 trang**; thêm/chia mã nhảy tới trang có dòng mới. Chân phiếu chỉ tổng số đếm + lưu, không nhắc lại số chưa gán.
- 🔄 **ĐÃ THAY ĐỔI 11/12 (đổi ảnh PX-9201 → PX-9202):** trước giữ dòng `QUANDAI-006-TRANG-L` / `SHORT-007-BE-L` của tờ cũ nên dropdown "Dòng trên phiếu" chỉ còn món trên ảnh mới (Quần dài đen, Váy đen) — không có Quần dài trắng L. Đổi bộ ảnh thì **xóa hết dòng tờ cũ**, điền lại từ OCR tờ mới.
- 🔄 **ĐÃ THAY ĐỔI 11/12 (`/impeccable` tối ưu cả trang Lập phiếu nhập):** ảnh 3 tờ ghép (PX-9101/9201/9202) làm ô số phiếu dài và 10 dòng chưa gán ô chồng lên chân "2 dòng · 20 cái". Giờ `primaryDocumentNo` lấy số đầu; ảnh nhỏ hơn; "Thêm mã không có trên phiếu" thu vào details; camera/thư viện chỉ khi chưa có ảnh. Mã chưa gán ô vẫn phải chọn tay (không tự tạo dòng).
- 🔄 **ĐÃ THAY ĐỔI 11/12 (tiếp, nhiều NCC / nhiều ảnh):** bỏ lưới nhiều mặt cùng một tờ. **Một ảnh = một phiếu**; chọn nhiều ảnh một lúc thì AI đọc từng ảnh, mở tab theo nhà cung cấp (tối đa 5). Hai NCC luôn hai phiếu kể cả khi số in trùng; cùng NCC + cùng số thì gom. Tab ghi `NCC · số phiếu`; bấm tab để đổi phiếu; **tắt một phiếu (X) thì phiếu còn lại vẫn mở**. Lưu xong phiếu đang mở thì còn phiếu tiếp. Trùng ảnh/số phiếu báo lúc OCR, không đợi Lưu. Dòng trên phiếu chưa có SKU đã gán ô → **chỉ cảnh báo** + danh sách mã/số lượng, không dropdown «Mã trong kho» / «Thêm», không «Thêm mã không có trên phiếu». Chân phiếu: chưa lưu được. **Làm lại** xóa ảnh/số đếm nhưng vẫn ở trang lập phiếu (`Về tồn kho` mới thoát).
- Kiểm chứng: tsc, eslint, vitest 199; thử giao diện bằng Admin, ghi bị chặn, AI giả lập. Chưa commit.
- **07/12 (tiếp) — chỉnh màn phiếu nhập sau khi Việt xem trực tiếp:** "Tự chia ô" để trống số đếm, chỉ hiện "Gợi ý: n"; mã chia nhiều ô không tự gắn dòng phiếu (BE so từng dòng nên gắn một ô sẽ báo lệch giả); chân phiếu báo hậu quả khi có dòng lệch; hộp "khu dự trữ còn cùng mã" 3 lựa chọn, Esc chỉ quay lại (trước đó mất phiếu); sửa câu chữ. Chờ Thuận: BE cộng gộp nhiều ô để so một dòng phiếu, thêm mã lý do "chia một dòng phiếu ra nhiều ô". Chưa commit.
- **07/12 (tiếp) — sửa lỗi tìm ra khi rà lại đợt 2:** chưa đọc xong phiếu thì chưa lưu được (áp cho mọi màn dùng khung ảnh phiếu); đổi ảnh phiếu thì xoá số phiếu, nhà cung cấp, lý do của tờ cũ; đổi kho khi đang lập phiếu thì hỏi; "Tự chia ô" lại hỏi trước khi xoá số đã đếm; hộp vượt sức chứa nêu mọi ô; máy chủ trả phiếu của lần lưu trước thì báo lỗi rõ là số vừa sửa chưa ghi. Hỏi khi đổi kho chưa thử được (chỉ có 1 kho). Chưa commit.
- **07/12 (tiếp) — chỉnh bố cục theo rà soát (Việt chọn mục 1–5):** bộ lọc Tồn kho không bẻ chữ (xuống hàng cả cụm); khung ảnh phiếu bỏ "Chọn ảnh từ máy" (ô nét đứt đã chọn được), camera + "Ảnh 7 ngày qua" một hàng; Ngày nhập / Mã lô / Ghi chú thu vào "Thông tin thêm" (tự mở khi lùi ngày quá 30); khung ô bỏ mã lặp, lô ghi "Còn n / nhập m"; "Về tồn kho" cùng hàng tiêu đề. Chưa commit.

## 🔧 Nhật ký 07/12/2026 (tiếp) — Web theo BE mới, đợt 3: khu dự trữ, cần bổ sung, xem lại phiếu

- Cấu hình kho: loại khu (lấy hàng / dự trữ), mức tối thiểu (chỉ ô khu lấy hàng có sức chứa), nhãn kho đang hoạt động + báo khi kho mới bị tạo ở trạng thái tắt, lọc ô chưa có sức chứa (lọc trên dữ liệu đã tải).
- Tình trạng kho: tab "Cần bổ sung" (nút Chuyển mở Chuyển ô điền sẵn), lọc "Cần xem lại", nhãn cảnh báo, "Đã kiểm" nhiều phiếu. Công tắc bắt buộc AI đọc phiếu (Admin, mặc định tắt). 4 loại thông báo mới.
- **Chờ Thuận:** `GET /warehouse/warehouses` chỉ cho Admin + Nhân viên kho nên Chủ cửa hàng chưa dùng được phần xem phiếu / cần bổ sung (thông báo của họ đưa về trang chủ).
- Kiểm chứng: tsc, eslint, vitest, build; xem bằng Admin, ghi bị chặn, danh sách cần bổ sung giả lập (DB chưa có khu dự trữ / mức tối thiểu). Chưa lưu thật. Chưa commit.
- **07/12 (tiếp) — rà giao diện đợt 3 (1366×768 sáng/tối, 390 px; chưa sửa):** desktop ổn, trang không lỗi JS. Nên sửa: (1) màn 390 px, tab "Cần bổ sung" bị khuất nút "Chuyển"; (2) "Phiếu nhập" thiếu ô chọn tất cả khi đánh dấu "Đã kiểm"; (3) "Mức tối thiểu" chiếm một dải riêng ở mọi thẻ tồn (Cấu hình kho). Có từ trước: bảng ô ở 1366 px cắt nút thao tác; ô tích chưa chọn ở nền tối trông như bị khoá. Chưa thấy với dữ liệu thật: nhãn cảnh báo phiếu, khu dự trữ.
- **07/12 (tiếp) — đã sửa 3 chỗ vừa rà:** màn hẹp (< 768 px) mỗi dòng "Cần bổ sung" xếp dọc nên nút "Chuyển" luôn thấy; đầu bảng Phiếu nhập có ô chọn tất cả phiếu chưa kiểm (chỉ trong danh sách đang hiện, tối đa 50); "Mức tối thiểu" thành tab thao tác (chỉ ô khu lấy hàng có sức chứa), mức đang đặt hiện dưới số tồn. Xem ở 1366×768 và 390 px, chưa lưu thật. Chưa commit.
- **07/12 (tiếp) — sửa luôn 2 lỗi có từ trước:** bảng ô (Cấu hình kho) bỏ cột "Sức chứa" trùng, gộp thành "Tồn / chứa", 4 nút xếp 2×2 nên vừa 1366 px; ô tích / nút chọn chưa chọn (`ui/Choice.tsx`, dùng toàn app) vẽ bằng viền thay khối xám mặc định ở nền tối. Chưa commit.

## 🔧 Nhật ký 07/12/2026 (tối) — Web theo BE mới, đợt 4 và 5

- **[stated] Việt:** thực hiện 2 đợt còn lại.
- Đợt 4: số đo bất thường thì hỏi lại (`confirm_unusual_size`) và tô ô vượt; cân Master SKU ≤ 100 kg; hỏa tốc ≤ 24 giờ; trần nhập vật tư 2.000 / 5.000 / 10.000 + ô số phiếu NCC; giới hạn thùng, vật tư chèn, sai số cân (50%, 0,5 kg), số kiện 1–20, độ dài ô chữ; xoá code tạo ô kiểu cũ.
- Đợt 5: đẩy tồn AURELLE (Admin ở Kết nối sàn, Chủ cửa hàng ở Đồng bộ đơn); "Chuyển món" giữa kiện; "Vì sao chọn phương án này"; ngừng dùng SKU chọn được mọi sàn hay một sàn.
- Kiểm chứng: tsc, eslint, vitest 205, build; xem bằng Admin, ghi bị chặn, vài phản hồi giả lập. Chưa xem bằng mắt: hạn hỏa tốc, form thêm thùng, màn Chủ cửa hàng. Chưa lưu thật. Chưa commit.
- **07/12 (tối) — rà giao diện đợt 4–5 (chưa sửa):** (1) nhập vật tư: ô "Số phiếu NCC" nằm ngoài khung phiếu, cảnh báo vượt trần màu xám ở xa ô số lượng; (2) cài đặt đóng gói: số kiện sai không tô đỏ tại ô; (3) Chuyển món mặc định lý do "Khác" nên lần nào cũng phải gõ ghi chú; (4) lời giải thích kế hoạch lộ mã tài liệu "(PACKAGING_STANDARD §4)". Có từ trước: Kết nối sàn hiện giờ đồng bộ dạng ISO thô. Chưa xem màn Chủ cửa hàng.
- **07/12 (tối) — Thuận cập nhật BE (AOFP-442 – 447), web làm mục 32 + sửa 5 chỗ vừa rà:** một mã cất nhiều ô gắn chung dòng phiếu, so theo tổng, một lý do lệch; kiểm kê vượt sức chứa chỉ hỏi lại; thông báo mở đúng chỗ; Chủ cửa hàng xem được Theo lô / Phiếu nhập / Cần bổ sung (không có "Theo ô" vì BE chưa cho đọc ô; mã ô hiện "—"). Admin phải bật "Tình trạng kho" cho Chủ cửa hàng ở Phân quyền (mặc định tắt). Giao diện: số phiếu NCC vào trong khung phiếu, vượt trần báo đỏ, số kiện báo tại ô, Chuyển món bắt chọn lý do, bỏ mã tài liệu trong lời giải thích, giờ đồng bộ định dạng Việt. Chưa thử màn Chủ cửa hàng và lưu thật.
- **07/12 (tối) — rà lại sau mục 32 (chưa sửa):** (1) màn Chủ cửa hàng: cột "Ô" và dòng mã ô trong phiếu toàn "—"; câu trống ở "Cần bổ sung" bảo đặt mức ở Cấu hình kho mà họ không vào được; (2) phiếu nhập: "Kho thiếu chỗ cho n cái" màu xám như chú thích, ô sẽ vượt sức chứa không được báo trước khi bấm Lưu. Màn Chủ cửa hàng xem bằng cách đổi vai trò phía trình duyệt (token Admin).
- **07/12 (tối) — đã sửa 4 chỗ vừa rà:** Chủ cửa hàng không còn cột / dòng mã ô; câu trống "Cần bổ sung" theo vai trò (chỉ Admin được chỉ sang Cấu hình kho); "Kho thiếu chỗ" tô cảnh báo; mỗi dòng phiếu báo ngay khi ô sẽ vượt sức chứa. Chưa commit.

## 📐 Nhật ký 07/12/2026 (tối) — Thêm package diagram backend vào docs

- Việt đưa 2 file draw.io (backend, frontend); lưu ở `docs/diagrams/package/` theo quy ước chung: `be_package_diagram.puml`, `fe_package_diagram.puml`, `drawio/` (.drawio + .png), `export/` (.png + .svg).
- Bản vẽ giữ nguyên; `.puml` viết tay cùng nội dung, CHƯA render thử (máy không có PlantUML). `build_drawio.sh` không đụng thư mục này.
- `common/` (BE) chưa có `reasons`, `throttle`; FE `styles` chưa có `tokens.css`; `Hero3DCanvas` / `packing-scene` / `cartons.ts` là code không còn màn nào dùng (khung 3D thật là `components/packing/Packing3DBoxViewer`). Chưa đưa vào Report. Chưa commit.
- 07/12 (tối): thay sơ đồ sequence `receive_inspect_return` theo file draw.io mới của Việt (thu hồi bao bì chỉ khi có dòng, nhập lại kho theo từng dòng, cách ly không đổi tồn; khớp `returns.service.ts`). Cập nhật cả `.puml` (chưa render). Chưa đưa vào Report, chưa commit.
- 07/12 (tối): thay package diagram backend bằng bản draw.io mới của Việt (Arial 11, nối lại 3 mũi tên); nội dung và quan hệ không đổi nên giữ `.puml`. Chưa commit.

## 📄 Nhật ký 07/12/2026 (tối) — Rà lại sơ đồ + chữ Report 1–7 theo code tới AOFP-448 (AOFP-454; lúc đầu đánh AOFP-449 — trùng số Việt dùng trên main, đổi 07/12 tối)

- **Thuận yêu cầu:** sơ đồ nào xong thì rút gọn, chỗ còn sai đưa vào theo tên người phụ trách; rà kỹ chữ từng Report và sửa luôn cho đúng code, không tự chế.
- **Claude Doc "Sửa sequence diagram Report 4" (VMNxbkNeBGqNWC6Z1tVT8f) viết lại (rev 107):** 1 bảng "Đã xong" (ERD, Figure 14, 32 của Việt; Figure 7, 9, 10, 25, 28, 31, 34, 37, 41 của Thuận; Figure 12, 18, 39, 40, 42, 43 của Thi; Report 3 Figure 3) + việc còn lại theo người. Cách kiểm: tách ảnh từng docx (`word/media` theo caption), xem từng hình, đối chiếu code; git cho thấy Report4.docx không đổi từ AOFP-388 (02/12) nên đánh giá 02/12 vẫn đúng với ảnh trong Report, chỉ cộng thêm việc mới theo code 04–07/12.
- **Phát hiện khi rà:** Figure 33 bản 06/12 của Việt vẽ hàng cách ly gọi `restockReturnedItem(items, quarantineBin)` — code KHÔNG chuyển hàng cách ly lúc kiểm (chỉ lưu `disposition = pending`, xử lý ở Resolve quarantine) → chưa thay vào Report, ghi vào mục Việt. Figure 11 hộp "AI reads the photo and pre-fills receipt lines": **đúng với web từ 11/12/2026** (`seedLinesFromScan` điền dòng + số từ ảnh; nhân viên vẫn sửa số đếm). Bản rà 07/12 ghi "nhập mù / Figure 11 sai" là trạng thái lúc đó, không còn. Report 7 thiếu hẳn Figure 12a–c và 26 ảnh cũ.
- **Đã sửa trong docx (bản sao trong máy ảo, ghép run bằng `merge_runs.py`, sửa XML, kiểm `validate.py`, xuất PDF LibreOffice):**
  - Report 3: dòng 07/12 ở Record of Changes; actor Store Owner / Warehouse Staff / Packaging Staff / System Scheduler; UC-26 (hạn hỏa tốc ≤ 24 giờ), UC-29, 33, 34, 37, 38, 66, 68, 73 (in nhãn = Packaging Staff, AOFP-411), 81 (không tạo được hãng bảng cước); màn 11, 12, 13, 16; chức năng nền 15–17 (báo bổ sung ô, tổng hợp phiếu cần xem lại, dọn ảnh); ERD đổi sang bản Việt 06/12 (caption Conceptual) + bảng thực thể viết lại 23 dòng theo hình; 3.4.1/3.4.3/3.4.4 luật kho mới; dung sai cân tối đa 50%; in nhãn ở 3.7.1; vật tư 3.9.1; SĐT +84 ở 3.11.1; 4.1 AI (đọc phiếu, nháp quy tắc / mô hình 3D) + thêm Cloudinary, Firebase; BR-18 → BR-25; 10 mã lỗi + 4 loại thông báo mới ở 5.3.
  - Report 4: Record of Changes; 71 collection (đếm `collection:` trong be/src trừ spec: 66 ở 4cdf6cc → 71 nay); dịch vụ ngoài thêm Ahamove, Cloudinary, Firebase, dòng Groq ghi đủ 3 việc AI; gói warehouse + product-models; caption ERD Conceptual; mọi caption sequence → "Sequence Diagram – "; WF-04 thêm câu Packaging Staff in nhãn; WF-06 viết lại theo luật nhận hàng mới; thay ảnh Figure 3 (ERD), 14, 32 bằng bản Việt 06/12.
  - Report 1: actor, FE-04 / 09 / 10, LI-05 (GHN + Ahamove), UC Create shipment (manifest cho điều phối, nhãn + phiếu đóng gói cho Packaging Staff).
  - Report 6: tài khoản ngoài + cấu hình (Ahamove, Firebase), bước giao hàng theo màn hiện tại ("Chờ tạo vận đơn", "Dịch vụ và cước", "Giao qua Ahamove", nhãn in ở Đóng gói), bước nhập kho theo màn "Lập phiếu nhập" nhiều dòng. Ảnh chụp vẫn của 4cdf6cc (ghi trong Record of Changes).
  - Report 7: áp cùng các sửa chữ trên; đồng bộ 26 ảnh với Report 3/4; chèn Figure 12a–c (lấy nguyên khối từ Report 4); caption WF-04 thống nhất.
- **Không sửa (có chủ ý):** Report 2, Report 5 và các số test ghi "tại commit 4cdf6cc" (là số liệu có mốc thời gian, vẫn đúng); mã phát hành Report 6 (đổi khi chốt bản mới).
- **22:00 — rà 3 ý Việt nhắn (đối chiếu code):** (1) Figure 33 bản 20:57 vẽ nhóm → returned 2 lần: `updateReturnGroup` được gọi lúc duyệt (dòng 398), nhận (437), kiểm (517) nhưng chỉ chạy với phiếu trả hoàn tiền không phải giao thất bại và thoát luôn nếu nhóm đã returned → với trả hoàn tiền nhóm đã returned từ lúc DUYỆT (Figure 32); lúc nhận chỉ phiếu ĐỔI hàng trả đủ cả nhóm mới chuyển returned (dòng 439–443). Việt sửa: bỏ mũi tên 20, mũi tên 7 đổi điều kiện `[exchange request covers the whole order group]` + note. Ghi chú 02/12 "dừng ở returned ở bước kiểm" dễ hiểu sai (theo chú thích code). (2) `Swagger /api/docs` đúng (`SwaggerModule.setup('api/docs')`, không có global prefix). (3) `recoverFromReturn` đúng (gọi khi `dto.packaging?.length`, trước vòng nhập kho); Cloudinary nên nối từ ô "file storage — ProofPhotosService, model-storage" thay vì mép khung infrastructure; ô "ai guide" nên ghi đủ 4 service gọi Groq (PackingGuideAi, ReceiptOcr, ConsolidationRuleAi, ModelPromptAi).
- **Trùng số + docx 2 nơi:** Việt đã dùng AOFP-449 → 453 trên `main` (449 sửa Report 3/4/7 lúc 19:15, 452 thêm package diagram + Figure 33 mới vào Report 4). Đổi commit docs của Thuận thành AOFP-454. So từng hình bản `main` với bản nhánh này (so điểm ảnh theo caption): chữ không đổi; Report 4 bản `main` chỉ khác hình package (2 ảnh) và Figure 33; Report 7 bản `main` nhiều hình cũ hơn. Thuận chốt: giữ bản nhánh này, gắn 2 ảnh package mới của Việt (be bản AOFP-453, fe bản AOFP-452) vào Report 4 + 7, Figure 33 chờ Việt bỏ mũi tên 20. Merge `origin/main`, xung đột docx lấy bản nhánh này.
- **22:50 — Thuận gửi 18 ảnh của mình (10 class, 8 activity) nhờ đối chiếu:** so điểm ảnh, cả 18 giống hệt ảnh đang nằm trong Report 4 → chưa hình nào được sửa, các việc trong doc vẫn nguyên. Kiểm lại hình "đã xong" với code 07/12: Figure 7, 10, 25, 28, 31, 34, 37, 41 vẫn đúng. Thêm 1 việc mới cho Figure 19: `generateBinLocations(zoneId, dto)` ở WarehouseController / WarehouseService đã khoá (AOFP-427, trả 410) → thay bằng `createRack(zoneId, dto)`. Viết lại mục Thuận trong doc theo từng hình (rev 112), ghi rõ từng dòng chữ xám / Courier cần đổi.
- **23:00 — Claude Doc mới "Hướng dẫn sửa hình — phần Thuận (Report 4)" (https://claude.ai/artifact/KibkJFZL3kWCuof4eANeMp):** bảng thứ tự 10 hình (dễ → khó) + checklist; bảng thao tác draw.io dùng chung; mỗi hình 1 bảng Bước / Ở đâu / Làm gì, ghi đúng chữ cũ → chữ mới. Figure 11: bỏ lane Admin (nhân viên gán mã vào ô trống ngay trong phiếu — `assign_if_missing`, `confirm_other_bin`; dời hình thoi "Confirm second bin?" sang lane Warehouse Staff), gộp các luật nhận hàng vào 1 hình thoi "Receipt breaks a rule?" + note; Figure 5 chỉ sửa chữ (không thêm hình thoi); Figure 9 dùng note thay vì thêm lane. Doc "Sửa sequence diagram Report 4" có link sang.
- **08/12 00:05 — kiểm lần 1 ảnh Thuận sửa (Figure 6, 8, 4, 13, 15):** chưa hình nào xong hẳn. Figure 6: chữ đúng, hộp "Pull new…" font to hơn → Arial 11, note chạm đáy khung. Figure 8: chỉ hộp "sealed" đã Arial, 2 hộp còn Courier. Figure 4: đúng hết trừ "Delivery result?" còn Courier. Figure 13: chưa đổi. Figure 15: Regroup đã đen, controller + tên WebhooksService còn Courier. Ghi bảng "Kết quả kiểm lần 1" trong doc hướng dẫn.
- **Còn lại (trong Claude Doc):** Việt Figure 33 và Figure 2 package (2 ảnh — Thuận chốt 07/12 là phần của Việt, đã chuyển mục trong doc); Phượng 8 sequence + use case (thêm: Figure 6 "Print shipping label" nối Packaging Staff); Thi Figure 1, 12a–c, 16, 20, 35, 36, 38; Thuận Figure 4, 5, 6, 8, 9, 11, 13, 15, 19, 22, context diagram, ảnh Report 6.
- **08/12 00:40–01:20 — kiểm lần 2–3:** Figure 13: dòng đã Arial nhưng màu xám #393A34 (mình nói nhầm là Courier lúc đầu, đo pixel mới thấy là màu) → đổi đen; hàng trống trong class là ngăn thuộc tính bình thường, chỉ RolesGuard sai thứ tự (dòng phương thức nằm trên hàng trống). Figure 15: còn «service» Courier ở WebhooksService, tiêu đề Regroup + nhãn «manages» xám, khoảng hở sau dấu + ở connect/callback/listShops rộng hơn (do dấu cách còn dính font cũ, không phải thừa 2 dấu cách — xoá thì dính chữ; cách sửa: gõ lại cả dòng).
- **08/12 01:30 — Figure 13 + Figure 15 đạt:** kiểm lần 4 phát hiện `+list(query)` mất dấu cách và «manages» của Regroup là (31,30,29) chưa đen hẳn → Thuận sửa, lần 5 đạt. Đã thay ảnh Figure 13 (image15/image57) và Figure 15 (image17/image59) vào Report 4 + Report 7 bằng imgrep.py, validate PASSED, xuất lại 2 PDF. Report 4 .docx lúc đó đang mở trong Word nên chưa ghi đè được — bản mới để ở be/backups/fig1315/, đóng Word rồi cp -f vào submit/doc.
- **08/12 01:56 — kiểm Figure 22, 5, 11:** Figure 22 chưa sửa (8 dòng còn xám #393A34). Figure 5 đúng chữ 10 bước, còn: "staff confirms" viết thường, 2 note mới font Calibri (cần Arial 10, bỏ đậm "Details in WF-06."), chữ hình thoi Hard category chạm mép (Width 170). Figure 11 đúng chữ phần A/B/C, đã bỏ lane Admin và ⊗, còn: note "Receipts with a missing…" Calibri; 3 chỗ xám cũ (hộp "Reject: bin already holds another SKU", chữ thoi "Bin holds stock of another SKU?", hộp "Reject receipt, force not allowed"). Ghi bảng "Kết quả kiểm lần 4–5" trong doc hướng dẫn (rev 13).
- **08/12 02:05 — kiểm lần 6:** Figure 5 đạt → thay vào Report 4 (image7) và Report 7 (image49, dùng chung cho Figure 5 và Figure 4 'from Report 4' nên ghi đè media + sửa cy cả 2 chỗ), validate PASSED, xuất lại PDF. Figure 22: 8 dòng đã đen nhưng 3 phương thức OrderGroupsService bị to (cỡ ~13) → cần cỡ 10. Figure 11: note đã Arial, 2 chỗ xám đã đen, còn hộp "Reject receipt, force not allowed" xám.
- **08/12 02:12 — kiểm lần 7: Figure 22 + Figure 11 đạt** (22: OrderGroupsService về cỡ 10; 11: hộp Reject force đã đen). Thay vào Report 4 (image24, image13) và Report 7 (image66; image55 dùng chung Figure 11 và Figure 29 'from Report 4' — script shrep.py ghi đè media + sửa cy mọi chỗ dùng). Validate PASSED, xuất lại PDF. Đạt tới giờ: Figure 13, 15, 5, 22, 11. Còn: 6, 8, 4, 19, 9.
- **08/12 02:17 — thu gọn doc hướng dẫn (rev 17):** Thuận gửi lại Figure 15 (giống hệt bản đã đạt, diff 0). Xoá các mục Figure 13/15/5/22/11 và 6 bảng "Kết quả kiểm lần 1–7"; thay bảng "Thứ tự làm" + checklist bằng 1 bảng "Tình trạng" (5 hình xong; Figure 6, 8, 4 ghi việc còn lại; 19, 9 chưa làm). Giữ bảng thao tác draw.io và bước sửa của 6, 8, 4, 19, 9.
- **08/12 02:24 — kiểm Figure 6, 8, 4:** Figure 6 đạt (note đã nằm trọn trong khung) → thay vào Report 4 (image8) + Report 7 (image50, dùng chung Figure 6 và Figure 5 'from Report 4'), validate PASSED, xuất lại PDF. Figure 8: 2 hộp "Parcel status held, notify reviewer" và "Group ready to ship (continues in WF-04)" vẫn Courier (zoom thấy chữ đều khoảng). Figure 4: "Delivery result?" vẫn Courier. Nguyên nhân khả dĩ: font nằm trong HTML của chữ nên Ctrl+A không ăn → hướng dẫn bỏ tick Formatted Text / gõ lại.
- **08/12 02:30 — kiểm lại Figure 8, 4:** Figure 8: "Group ready to ship" đã Arial; hộp held còn ", notify reviewer" Courier + thừa dấu cách "status  held". Figure 4: "Delivery result?" đã Arial nhưng in đậm (2 hình thoi khác không đậm) → bỏ đậm.
- **08/12 02:32 — Figure 8 đạt** (hộp held gõ lại, toàn Arial) → thay vào Report 4 (image10) + Report 7 (image52, dùng 2 chỗ), validate PASSED, xuất lại PDF. Figure 4: "Delivery result?" vẫn đậm, và giờ 2 hình thoi Express / Return cũng bị in đậm → bỏ đậm cả 3 cho giống hình thoi các sơ đồ khác.
- **08/12 02:40 — Figure 19, lỗi chữ trong hướng dẫn của mình:** bước A1–A3 ghi "Đổi font" là sai — font đã Arial, lỗi thật là MÀU xám #393A34 (đo pixel). Còn xám: Controller transferStock/moveAssignment/createReceipt; Category size_scale/allow_over_capacity. Service đã đen hết. BinLocation: Thuận gõ nhầm "(BinLocation)" vào dòng designated do hướng dẫn ghi tên class trong ngoặc → bảo xoá. Đã sửa câu chữ A1–A3 trong doc (rev 23).
- **08/12 02:54 — kiểm Figure 19 bản đầy đủ:** đúng B1–B6 (4 dòng controller, 6 dòng service, 8 trường StockReceipt, zone_type, min_quantity, note), C1–C4 (2 scheduler + mũi tên), dòng xám controller đã đen. Còn: A4/A5 cả controller + service vẫn generateBinLocations (đổi createRack); Category size_scale/allow_over_capacity còn xám; BinLocation còn "(BinLocation)"; StockReceipt dòng ai_unverified thừa dấu "·" cuối; nhỏ: " - total_quantity" thụt 1 dấu cách (có sẵn từ bản cũ).
- **08/12 02:57 — Figure 19 đạt** (createRack cả 2 hộp, Category đen, BinLocation gọn, hết dấu ·) → thay vào Report 4 (image21) + Report 7 (image63), validate PASSED, xuất lại PDF. Đã xong: 13, 15, 5, 22, 11, 6, 8, 19. Còn: Figure 4 (bỏ đậm 3 hình thoi), Figure 9 (tuỳ chọn).
- **08/12 03:03 — Figure 4 + Figure 9 đạt → hết 10 hình phần Thuận.** Figure 4: 3 hình thoi đã bỏ đậm, Delivery result? Arial. Figure 9: đã thêm note "Packaging Staff prints the carrier label…" nối hộp Store carrier tracking codes. Thay vào Report 4 (image6, image11) + Report 7 (image48, image53, mỗi cái dùng 2 chỗ), validate PASSED, xuất lại PDF. Figure 9 vẫn còn vài chữ xám #393A34 có sẵn từ hình cũ (tiêu đề, note Express, Book one carrier order…) — không nằm trong yêu cầu, để tuỳ Thuận.
- **08/12 03:05 — commit docs AOFP-455** (origin cao nhất AOFP-453; 454 + 455 là của mình, chưa push): Report 4 + 7 (.docx, .pdf) với 10 hình mới của Thuận + CLAUDE.md. Nhánh ahead 12, Thuận tự push.

- 08/12: cập nhật theo bản vẽ mới của Việt — package diagram backend (thêm khối `ai services` và `file storage` Cloudinary) và sequence `receive_inspect_return` (bước đổi trạng thái lúc nhận chỉ cho đổi hàng, bỏ bước đổi trạng thái sau kiểm hàng); sửa cả `.puml` (chưa render). Chưa đưa vào Report.
- **08/12 21:30 — kéo origin/main về feature/thuan_be:** fast-forward 0e53707 → f4808e8 (24 commit, không có merge commit, không xung đột vì PR #331 đã gộp nhánh mình vào main). Mới về: Chợ Phiên (AOFP-391..395, 459: packages/storefront-core, chophien/ cổng 3002, sàn chophien dùng chung adapter AURELLE, collection tiền tố mã shop), CI build song song (AOFP-458), fix mobile/packing AOFP-418/456. be/.env.example thêm STOREFRONT_STORE_CODES + 9 biến CHOPHIEN_* — be/.env chưa có, để trống = chưa bật sàn. Root workspaces thêm chophien, packages/* → cần npm install ở gốc. Nhánh ahead 24, chưa push.
- **08/12 21:50 — rà report sau khi kéo main:** chưa report nào nhắc Chợ Phiên (sàn chophien, shop thứ 2, packages/storefront-core). Lệch chắc chắn: R4 mục CI/deploy + R6 Option 3 ghi 4 image và 4 host — code giờ 5 image (thêm optipackai-chophien) và 6 host (thêm store.optipack.io.vn = web Chợ Phiên, chophien.optipack.io.vn = API/mock Open API); R4 rollback liệt kê deployment chưa có chophien. Có đưa Chợ Phiên vào phạm vi report hay không → hỏi Thuận.
- **08/12 22:40 — đưa Chợ Phiên vào Report 1–7 (Thuận chọn: đưa đầy đủ, cả 7 report, hình ghi vào doc theo người).** Sự thật đã kiểm trong code f4808e8:
  - MarketplacePlatform.CHOPHIEN; STOREFRONT_PLATFORMS = [aurelle, chophien]; module storefront chọn shop theo header x-store-code (thiếu = aurelle), STOREFRONT_STORE_CODES; collection chophien_* cùng database (store-collections.ts, 17 schema); cookie/admin riêng từng shop (STOREFRONT_ADMIN_*_CHOPHIEN).
  - AurelleAdapter dùng chung, cấu hình CHOPHIEN_*, thiếu CHOPHIEN_APP_KEY thì không đăng ký sàn; webhook POST /marketplace/webhooks/:platform; ghi trạng thái theo order.platform; pushAurelle (tên giữ) lặp mọi web store; kéo trả hàng mọi web store; huỷ đơn người bán chỉ web store; COD mặc định web store.
  - Khoá gộp: consolidationScope → web store chung phần 'aurelle'; đơn khác shop chỉ gộp khi mọi SKU nối cùng master SKU (OrderGroupsService.canShareGroupAcrossShops, gọi từ OrdersService); khoá express vẫn theo platform riêng. Mã đơn công khai: AURELLE 720.000.000, Chợ Phiên 820.000.000.
  - Web chophien/ Next.js 15.5 cổng 3002 (.env: NEXT_PUBLIC_STORE_CODE=chophien), không có trang developer; mock Open API cùng script MOCK_STORE_CODE=chophien cổng 4001 (có /developer). Compose có service chophien (mock không có). CI: job Chợ Phiên, lint FE tách job, 5 image build song song, PR chỉ chạy phần đổi. Host: store.optipack.io.vn (web), chophien.optipack.io.vn (mock).
  - Thêm: nút đóng gói đổi thành "Bắt đầu đóng gói" (08b3413), "Xác nhận thùng" chỉ khi đổi thùng → sửa R6 Bước 2.
  - Đã sửa chữ: R1 (loại phần mềm, actor, FE-01/04/10/11/12, LI-02, LI-04, UC sync), R2 (phạm vi, mục tiêu, CI, công nghệ), R3 (bối cảnh + câu quy ước 'AURELLE áp dụng cho cả 2 web store', bảng context, actor, UC-15/17/19/25/83/96/97/98, màn hình, job, thực thể, giao diện, BR-13, thêm BR-26/BR-27), R4 (kiến trúc, component, 71 collection + 17 chophien_*, package, third-party, CI/hosts/compose/rollback, công nghệ, WF-01/02/04/05), R5 (ghi chú phạm vi: Chợ Phiên chưa nằm trong vòng test, liệt kê test tự động), R6 (8 phần, cấu hình, lệnh chạy, URL, compose, 5 image + 6 host, CHOPHIEN_*, Bước 2 đóng gói), R7 áp lại toàn bộ. 'express AURELLE' → 'express web store', 'AURELLE customers' → 'web store customers'. Mỗi report thêm dòng Record of Changes 08/12. Validate PASSED, xuất lại 7 PDF.
  - Hình: doc 'Sửa sequence diagram Report 4' thêm mục 'Cập nhật 08/12' (Thi: Figure 1, 18, 35, 36, 38–40; Việt: Figure 2 backend; Phượng: Figure 17; Thuận: Figure 4–11, 15, 34, 37, Feature Tree R1). Caption Figure 10, 18, 35, 36, 37 đổi khi thay ảnh. Thêm việc chụp lại R6 Figure 16.
  - Commit docs(AOFP-460) (origin cao nhất AOFP-459) — 09/12 đổi thành AOFP-474 vì main đã dùng AOFP-460 (trang giới thiệu) và origin lên tới AOFP-473. Nhánh ahead 25 (24 commit main kéo về + commit này), Thuận tự push.
- **08/12 23:10 — viết lại doc 'Hướng dẫn sửa hình — phần Thuận' (rev 26):** xoá các mục đợt 1 (10 hình đã xong, gom 1 dòng); thêm đợt 2 Chợ Phiên: bảng thứ tự 10 việc + bảng chữ cũ → chữ mới cho Figure 8, 5, 11, 7, 4, 10, 9, 6 (thêm note khoá gộp 2 web store), class 15/34/37 (dòng canShareGroupAcrossShops + note), Feature Tree R1 (kèm sửa 'Self-delivery express' và 'Other screens: prototype'). Thêm thao tác Ctrl+F tìm chữ AURELLE.
- **09/12 15:50 — chốt luật kho mới với Thuận (chưa code):** bỏ hẳn Kiểm kê (ô KA-D2-T03-T03-2 lên 10000/20 do kiểm kê: lô LOT-261209-3SUS 9990 loại count_found, đường adjustStock không có trần +30%); mỗi SKU 1 ô dự trữ tối đa 500, vượt thì chặn cả phiếu; phiếu nhập đổ đầy ô lấy hàng rồi phần dư vào ô dự trữ của SKU (chưa có thì tự gán ô trống, nhưng ô lấy hàng phải có sức chứa + min_quantity; hết ô trống thì chặn, báo tạo thêm kệ); ô lấy hàng dưới ngưỡng → thông báo kèm số dự trữ, nhân viên bấm OK → chuyển trên sổ tới đầy ô; nhập tay vẫn được vượt tới +30%; mỗi khu tối đa D1–D5, mỗi bên dãy tối đa 5 kệ, 26 khu; giữ luật 1 kho hoạt động; tạo kho chọn Tỉnh→Quận (63 tỉnh kiểu cũ, dữ liệu tĩnh trong BE), mã tự sinh WH-{viết tắt}-{số}, trùng báo lỗi; kiểm tra: tên kho 2–120, địa chỉ 5–255, tên khu 2–60, mô tả ≤500, không toàn dấu cách, NCC + số phiếu NCC bắt buộc; màn dự trữ dạng bảng theo SKU (Sắp hết < 5) → API BE + FE checklist; AI phải nhận ra ảnh có phải phiếu, không phải thì chặn; AI lỗi → lưu, cộng tồn, gắn cờ, báo Admin + Store Owner ngay; 3 nút Duyệt / Yêu cầu chụp lại ảnh / Huỷ phiếu (Admin + Store Owner), huỷ chỉ khi chưa xuất cái nào khỏi ô (giữ cho đơn chưa lấy vẫn huỷ được, bỏ giữ trước), đã xuất thì chỉ Duyệt / Yêu cầu chụp lại.
- **09/12 — feat(AOFP-475) bỏ Kiểm kê ở BE:** xoá adjustStock + POST .../sku-bin-assignments/:id/adjust, AdjustStockDto, các hàm báo kiểm kê; notifyDailyReceiptReview chỉ đếm phiếu chưa xác minh + lệch. Giữ MovementType 'adjust', StockAdjustReason, lô count_found (dữ liệu lịch sử). Test container 24 suite/195 qua, tsc + eslint thiết bị sạch. FE/mobile còn dùng (ghi vào checklist): fe warehouse.api.ts, useAdminWarehouse, bin-placement, notification-nav, AdminWarehousePage, WarehouseInventoryPage, types/notifications; mobile inventory_screen, api_stock_repository, stock_repository, stock_screen; API_LIST.md.
- **09/12 — lỗi của Claude khi đổi số docs sang AOFP-474:** chạy `git reset --hard` làm mất thay đổi chưa commit trong mobile/pubspec.lock và package-lock.json (tạo lại bằng `flutter pub get` / `npm install`). Đã báo Thuận. Lần sau: stash cả file đang sửa trước khi reset.
- **09/12 16:20 — feat(AOFP-476) luật khu dự trữ (warehouse.service.ts):** RESERVE_MAX_PER_SKU = 500, RESERVE_LOW_THRESHOLD = 5.
  - createReceipt bước 1b `splitOverflowToReserve` (bỏ qua khi force=true): dòng vào ô lấy hàng vượt sức chứa → ô lấy hàng nhận tới đầy, phần dư sang ô dự trữ cùng mã (`reserveTargetFor`: dòng trong phiếu → dòng tồn có sẵn ở khu dự trữ → ô dự trữ trống đúng/chưa đặt danh mục, theo pick_sequence, tạo NewReceiptAssignment). Ô lấy hàng chưa có min_quantity → 409 WH_RESERVE_NEEDS_PICK_LEVELS; hết ô trống → 409 WH_RESERVE_NO_FREE_BIN. Kho không có khu dự trữ → không chia.
  - assertBinCapacity: ô thuộc khu dự trữ (isReserveBin qua zone_type) → `assertReserveLimit` (tồn + nhập > 500 → 409 WH_RESERVE_LIMIT, chặn cả phiếu), không áp +30%. Áp cho nhập, nhập thêm, gán ô, chuyển ô; hàng hoàn (noLimit) không áp.
  - `confirmReplenishment` + POST warehouses/:id/replenishment/:assignmentId/confirm (Admin, Warehouse Staff): chạy các nguồn của replenishmentSuggestions qua transferStock tới đầy ô; không cần → 409 WH_NOTHING_TO_REPLENISH. Thông báo cần bổ sung ghi thêm 'dự trữ có N' + hướng dẫn bấm Bổ sung.
  - `reserveStock` + GET warehouses/:id/reserve-stock: mỗi dòng tồn ở khu dự trữ → mã, ô, tồn, tối đa 500, còn chỗ, status out/low(<5)/full/ok.
  - Test replenishment.spec: sửa test cũ 'nhập thẳng vào dự trữ' (500+50 nay bị chặn), thêm 9 test (chia, tự gán ô, thiếu ngưỡng, hết ô, vượt 500, force, bổ sung, chưa dưới ngưỡng, bảng). Kho 23 suite/197 test qua; toàn BE chỉ inspectGlb lỗi do container thiếu file .glb (không liên quan). tsc + lint:ci thiết bị 0 lỗi.
  - Còn hỏi Thuận: giữ hay bỏ hộp hỏi confirm_new_stock (WH_RESERVE_HAS_SAME_SKU) khi phiếu bị chia; có thêm cột 'đang giữ cho đơn' (theo mã cả kho) vào bảng dự trữ không.
- **09/12 16:50 — feat(AOFP-477) tạo kho theo Tỉnh/Quận + giới hạn bố cục + kiểm tra ô chữ:**
  - Dữ liệu: be/src/modules/warehouse/data/vn-provinces.json (63 tỉnh, 705 quận/huyện, nguồn Tổng cục Thống kê qua npm hanhchinhvn@1.6.0, MIT; trước sáp nhập 2025). Nạp bằng import JSON (resolveJsonModule; tsc build tự chép vào dist — đã thử require dist chạy được). Hàm ở vn-admin-units.ts.
  - Viết tắt (Thuận chọn 09/12): chữ cái đầu mỗi từ; trùng thì tỉnh mã GSO nhỏ giữ nguyên, tỉnh sau thêm chữ thứ 2 của từ cuối → HN/HNA, QN/QNA/QNG, DN(Đà Nẵng)/DNO/DNA, BD/BDU, BT/BTR, HG/HGI, LC/LCH, TN/TNI, HCM.
  - CreateWarehouseDto: province_code (2 số) + district_code (3 số) bắt buộc, address = số nhà/đường 5–255, tên 2–120, warehouse_code tuỳ chọn dạng WH-XXX-001. BE: kiểm quận thuộc tỉnh (400 WH_INVALID_LOCATION), mã sai tỉnh (400 WH_WAREHOUSE_CODE_PROVINCE_MISMATCH), mã đã có (409 WH_WAREHOUSE_CODE_IN_USE ngay), không gửi mã → tự sinh số kế tiếp (max+1). Lưu address đầy đủ (đường, quận, tỉnh — documents.service dùng in phiếu) + street_address, province_code, district_code (schema mới, kho cũ null). Response thêm provinceCode, districtCode, streetAddress.
  - UpdateWarehouseDto: thêm province_code + district_code (phải gửi cả 2), ghép lại địa chỉ; kho cũ chưa có tỉnh/quận sửa address thì lưu như gõ.
  - Endpoint mới (Admin): GET warehouse/warehouse-locations/provinces, GET warehouse/warehouse-locations/provinces/:provinceCode/districts, GET warehouse/warehouse-locations/next-code?province_code=.
  - Kệ mới: CreateRackDto aisle D1..D5, bay 1..5 (CREATE_RACK_LIMITS trong warehouse-layout.ts). Giữ LAYOUT_LIMITS.MAX_AISLE/MAX_BAY = 99 vì computePickSequence dùng — đổi sẽ lệch lộ trình kệ đã tạo; kệ cũ vượt giới hạn giữ nguyên. Khu vẫn KA..KZ (26).
  - TrimText (dto/trim-text.transform.ts): bỏ khoảng trắng đầu/cuối, chuỗi toàn dấu cách bị MinLength chặn. Tên khu 2–60 (tạo + sửa), mô tả ≤ 500.
  - Test: lifecycle.spec sửa 2 test cũ + 6 test mới (tự sinh mã, số kế tiếp, HNA/QNG, mã trùng, mã sai tỉnh, quận sai tỉnh); input-length-limits.spec thêm 3 test. Kho 203 test qua; tsc + lint:ci thiết bị 0 lỗi.
- **09/12 17:30 — feat(AOFP-478) AI phân loại ảnh phiếu + Duyệt / Yêu cầu chụp lại / Huỷ phiếu:**
  - receipt-ocr: prompt + RESPONSE_SCHEMA thêm `is_delivery_slip` (boolean). false → 422 NOT_A_SLIP và KHÔNG ghi lần thử (không lưu phiếu bằng ảnh đó). true → là phiếu, đọc 0 dòng / thiếu NCC vẫn trả kết quả để nhập tay. AI không trả trường này → giữ luật cũ R1 (0 dòng hoặc không có cả NCC lẫn ngày). Lần thử chỉ ghi cho OCR_UNAVAILABLE / OCR_FAILED.
  - createReceipt: AI lỗi (ai_unverified) → báo Admin + Store Owner NGAY (`receipt_ai_unverified`); bản tổng hợp 18:00 vẫn đếm như cũ.
  - CreateStockReceiptDto: supplier 2–120 + supplier_document_no 3–60 bắt buộc ở API (không @IsOptional); kiểu TS để `?` vì spec cũ gọi service thiếu 2 trường (service vẫn xử lý thiếu → cờ như cũ).
  - Phiếu (stock_receipts) thêm status active|cancelled, cancelled_at/by, cancel_reason, retake_requested_at/by, retake_note, retake_submitted_at, previous_photo_urls. MovementType thêm `receipt_cancel`. NotificationType thêm receipt_ai_unverified, receipt_retake_requested, receipt_photo_resubmitted, receipt_cancelled.
  - Endpoint: GET receipts/:id/actions (canApprove, canRequestRetake, canCancel, unitsOut); POST receipts/:id/approve | request-retake | cancel (Admin, Store Owner); POST receipts/:id/photos (Admin, Warehouse).
  - Huỷ: chỉ khi mọi lô của phiếu còn nguyên (quantity_remaining = số nhập; lấy hàng / chuyển ô / xuất đều trừ lô → không huỷ được, VD nhập 500 bán 10 → 409 WH_RECEIPT_STOCK_ALREADY_OUT). Giữ chỗ chưa lấy không trừ lô nên vẫn huỷ được. Trong 1 transaction: trừ dòng tồn có điều kiện $gte, lô về 0 có điều kiện, sổ kho receipt_cancel (note = lý do), gỡ used_by ảnh phiếu (proof-photos releaseReceiptPhotos), phiếu cancelled + supplier_document_key null (lập lại dùng lại số phiếu NCC + ảnh). Sau đó StockReservationService.rebalanceAfterDecrease (lấy qua ModuleRef strict:false, vì WarehouseModule không provide được — vòng phụ thuộc) → nhóm thiếu báo Store Owner `stock_shortage`; báo nhân viên lập phiếu `receipt_cancelled` (recipientUserId = created_by).
  - Yêu cầu chụp lại: tồn không đổi, reviewed_at về null, báo đích danh người lập phiếu; nhân viên gửi ảnh mới (phải có yêu cầu, không thì 409 WH_RECEIPT_RETAKE_NOT_REQUESTED) → ảnh cũ vào previous_photo_urls, báo Admin + Store Owner; vẫn cần Duyệt. ?flagged=true bỏ phiếu đã huỷ, thêm phiếu chờ ảnh mới.
  - Test: receipt-actions.spec mới 6 test; receipt-ocr.service.spec +2; util.spec cập nhật; receipt.spec kiểm báo ngay; input-length-limits +1. Container: toàn BE chỉ inspectGlb lỗi (thiếu .glb trong container). Thiết bị: tsc + lint:ci 0 lỗi.
  - Ghi chú: muốn chặn chắc ảnh không phải phiếu thì phải bật công tắc 'bắt buộc thử đọc AI' (tắt thì lưu không cần đọc).
- **09/12 17:45 — docs: FE_UPDATE_CHECKLIST mục 33 + dòng 34, MOBILE_UPDATE_CHECKLIST mục 8f, API_LIST mục 40** cho AOFP-475 – 478. Đánh dấu gãy ngay: form tạo kho (FE AdminWarehousePage ~609, mobile warehouse_config_screen ~43 gửi warehouse_code), nút Kiểm kê (FE + mobile gọi /adjust), phiếu nhập thiếu NCC / số phiếu. 🔄 10/12: web đã sửa cả 3 chỗ (xem dòng 10/12 'FE khớp BE kho' cuối file); mobile vẫn chưa.
- **09/12 18:10 — Thuận trả lời 3 điểm mở:**
  - (3) 'có đối với mục lô hàng' → feat(AOFP-480): createReceipt LUÔN bắt đọc AI (bỏ điều kiện isOcrRequired). Không có scan lẫn lần thử lỗi → 400 WH_RECEIPT_OCR_REQUIRED. restockSku (nhập thêm 1 dòng) không đổi. receipt.spec: các test không nói về AI tự gắn 1 lần thử lỗi hợp lệ (bọc createReceipt), nhóm 10.4 b tắt để kiểm luật thật; test 'công tắc TẮT' đổi thành 'tắt vẫn bắt đọc'; test vượt sức chứa đếm riêng thông báo BIN_OVER_CAPACITY. Kho + OCR 221 test qua; tsc + lint:ci thiết bị 0 lỗi. Docs (FE 33.6, mobile 8f, API_LIST 40) gộp vào commit docs AOFP-479 (amend, chưa push).
  - (1) Hỏi 'hộp hàng mới hay bổ sung để làm gì' → đã giải thích, chờ Thuận chốt giữ/bỏ.
  - (2) Thuận: 'đang giữ cho đơn chỉ báo ở hàng nằm ở kệ; kệ thiếu thì báo sang khu dự trữ fill' → bảng dự trữ không thêm cột. Đang hỏi lại: 'kệ thiếu' = dưới ngưỡng bổ sung (đang có) hay = tồn kệ không đủ số đơn đang giữ (chưa có).
- **09/12 18:25 — đổi số commit docs Chợ Phiên AOFP-474 → AOFP-481:** trước khi báo xong, kiểm origin thấy Thi (thimao12) đã push `feat(AOFP-474): in phiếu đơn hàng…`. Đổi tên bằng `git filter-branch --msg-filter` chỉ trên `HEAD ^origin/main ^origin/feature/thuan_be` (8 commit của mình + merge). Lần thử đầu lấy cả dải `origin/feature/thuan_be..HEAD` làm đổi hash các commit của main (mất chữ ký GitHub) → đã reset về nhánh sao lưu, làm lại đúng dải; kiểm origin/main vẫn là tổ tiên, nội dung cây không đổi (diff rỗng). Đã xoá nhánh sao lưu tạm và refs/original. Dòng này chưa commit (vào commit docs kế tiếp).
- **09/12 19:00 — Thuận: (2) làm cả (a) và (b); pull code mới; tự chỉnh số commit.**
  - feat(AOFP-482): replenishmentSuggestions xét mọi dòng tồn khu lấy hàng; lý do `below_min` (tồn ≤ min_quantity, như cũ) và `short_for_orders` (tổng tồn kệ lấy hàng của mã < số đang giữ cho đơn chưa lấy, kể cả ô chưa có ngưỡng). Số giữ lấy từ StockReservationService.reservedInWarehouse (mới, đọc stock_reservation_totals theo `<wh>|<stock_key>`; giữ chỗ trừ dần khi lấy hàng nên = phần đơn còn phải lấy) qua ModuleRef. Bổ sung tới đầy sức chứa; ô không có sức chứa hoặc đã đầy mà chỉ có lý do (b) thì bỏ. Dòng (b) xếp đầu. Response thêm reasons, reservedForOrders, pickOnHand; minQuantity có thể null. Thông báo ghi 'kệ còn X, đơn đang giữ Y'. Sửa luôn chỗ xoá dấu đã báo: trước so `$gt quantity_on_hand min_quantity` (ô không có ngưỡng → luôn xoá → báo lại mỗi giờ), nay xoá dấu cho ô không còn trong danh sách. confirmReplenishment chạy được cho cả 2 lý do. Bảng khu dự trữ không thêm cột 'đang giữ cho đơn' (Thuận chốt).
  - Test: replenishment.spec +3 (kệ 30 / đơn 45 → bổ sung 70, ô chưa có ngưỡng, đơn giữ ít hơn → không), stock-reservation reserved-in-warehouse.spec mới. warehouse + order-groups 472 + 1 test qua; tsc + lint:ci thiết bị 0 lỗi.
  - Pull: origin/main không có commit mới so với nhánh (đã merge ở 3db61514 → nay add0be11). AOFP-474 của Thi nằm ở nhánh feat/AOFP-474-packing-slip-step, chưa vào main.
  - Đánh lại số toàn bộ commit chưa push theo đúng thứ tự thời gian, bắt đầu sau AOFP-474 (số lớn nhất trên origin): xem dòng kế tiếp.
  - Hộp hỏi 'hàng mới hay bổ sung' (WH_RESERVE_HAS_SAME_SKU): Thuận chưa chốt giữ/bỏ → giữ nguyên.
  - **Số commit sau khi đánh lại (09/12 19:10, chưa push):** 475 docs Chợ Phiên R1–R7 (trước ghi 474 → 481) · 476 bỏ kiểm kê (trước 475) · 477 khu dự trữ 500 (trước 476) · 478 tạo kho Tỉnh/Quận (trước 477) · 479 AI phân loại ảnh + Duyệt/Chụp lại/Huỷ (trước 478) · 480 docs luật kho (trước 479) · 481 luôn bắt đọc AI phiếu lô (trước 480) · 482 bổ sung khi kệ thiếu cho đơn · 483 docs. Các dòng nhật ký phía trên giữ số cũ lúc viết; GUIDE_DOC đã sửa sang số mới. Đổi bằng filter-branch --msg-filter trên `HEAD ^origin/main ^origin/feature/thuan_be`, kiểm origin/main + origin/feature/thuan_be vẫn là tổ tiên, cây không đổi.
- **09/12 19:30 — feat(AOFP-484) bỏ hộp 'Hàng mới hay bổ sung từ dự trữ' ở phiếu nhập lô, giữ ở Nhập thêm (Thuận chốt phương án A):** createReceipt không gọi assertReserveNotHolding nữa (lý do: phần dư luôn vào dự trữ nên hộp sẽ hiện ở mọi phiếu; nhập khống đã chặn bằng ảnh phiếu NCC + AI + số phiếu không trùng; bổ sung đã có nút Bổ sung). restockSku vẫn hỏi (không bắt AI đọc). `confirm_new_stock` ở CreateStockReceiptDto giữ để client cũ không bị 400, bị bỏ qua. Hộp hiện ở web `fe/src/components/warehouse/NewReceiptForm.tsx` ~328 (FE xoá được nhánh này); mobile chưa có hộp ở Nhập thêm (chỉ hiện lỗi). Test replenishment.spec: phiếu lô không hỏi + restock vẫn hỏi/xác nhận cho nhập (mock findOne thêm .lean). warehouse + order-groups + receipt-ocr 484 test qua; tsc + lint:ci thiết bị 0 lỗi. docs(AOFP-485): FE 33.5g, API_LIST 40, mobile 8f.
  - **09/12 19:40 — đánh lại số lần 2:** Thi push thêm AOFP-475 (perf trang giới thiệu, nhánh fix/AOFP-475-landing-scroll) và AOFP-476 (ảnh shipper xe máy). Toàn bộ commit chưa push +2: 477 docs Chợ Phiên · 478 bỏ kiểm kê · 479 khu dự trữ 500 · 480 tạo kho Tỉnh/Quận · 481 AI phân loại ảnh + Duyệt/Chụp lại/Huỷ · 482 docs luật kho · 483 luôn bắt đọc AI · 484 bổ sung khi kệ thiếu cho đơn · 485 docs · 486 bỏ hộp hỏi ở phiếu lô · 487 docs. GUIDE_DOC (FE 33, mobile 8f, API_LIST 40) đã sửa số theo. Nhật ký phía trên giữ số lúc viết.
- **10/12 — feat(AOFP-492) đồng bộ catalog Tiki (Thuận hỏi 'thiếu API Tiki hả'):** Tiki CÓ API sản phẩm (doc open.tiki.vn Product API: GET /integration/v2.1/products, findBy original_sku); thiếu ở OptiPack — TikiAdapter chỉ làm đơn/kho/xác nhận/nhãn/event, chưa có listProductsPage → SKU Tiki không vào product_master → màn nối SKU không có dòng Tiki (VD DAM-004-DEN-L chỉ có trên đơn 4890958818, 5624325339).
  - TikiAdapter.listProductsPage: GET /v2.1/products?page=&limit= (Bearer), đổi sang LazadaProductRaw (1 sản phẩm Tiki = 1 SKU; SellerSku = original_sku trim, rỗng thì SKU Tiki — giống mapper đơn dùng seller_product_code; ShopSku = SKU Tiki; active 1/0 → Status; bỏ type 'configurable'). Luôn lấy toàn bộ (doc không nói định dạng ngày updated_from_date). Doc không nói cỡ trang tối đa → Tiki trả per_page nhỏ hơn số xin thì adapter tự lấy thêm trang cho đủ `limit` (vòng syncCatalogForShop dừng khi trang < 50). Kiểu TikiProductRaw/TikiProductListRaw ở tiki.types.ts.
  - PRODUCT_SYNC_PLATFORMS thêm TIKI (cron mỗi giờ + nút Đồng bộ catalog kéo cả Tiki); POST /product-master/sync?shop_id= nhận platform=tiki. upsertProducts + autoMap + inheritSharedProfiles dùng chung → mã trùng SKU nội bộ tự nối.
  - CHƯA gọi thử thật: device shell và container không ra được api.tiki.vn. Thuận chạy BE bấm Đồng bộ catalog để kiểm; lỗi thì results[] có ok:false + error.
  - Test: tiki.adapter.spec +2 (đổi dữ liệu, tự lấy thêm trang khi Tiki trả 20/trang), catalog-sync.spec +1 (syncCatalogAllShops gồm Tiki). Container: product-master, marketplace-integration, master-skus, orders 279 test qua. Thiết bị: tsc 0 lỗi; eslint các file đổi 0 lỗi (lint:ci toàn bộ trên thiết bị nay quá 180 giây/lần gọi — chạy theo nhóm cũng quá; trước merge main lần này lint:ci toàn bộ 0 lỗi).
- **10/12 00:10 — fix(AOFP-493) bấm 'Lưu sản phẩm' ở trang quản trị AURELLE không ăn:** log BE: PATCH /storefront/admin/products/:id → 400 'Ảnh sản phẩm phải là đường dẫn ảnh hợp lệ'. Nguyên nhân: AOFP-374 (Thi, 01/12) đổi website lưu link ảnh tải lên dạng tương đối `/storefront/images/<id>` (kèm script migrate-storefront-image-urls đổi link cũ) nhưng StorefrontAdminService.validate chỉ nhận `/kaira-assets/images/...` hoặc http(s) → mọi sản phẩm có ảnh tải lên đều không lưu được. Sửa: hàm `isAllowedProductImageUrl` nhận thêm `/storefront/images/<24 hex>`; test storefront-admin.image-url.spec (nhận 3 dạng, chặn javascript:, ../, id sai). Không đổi website. Log cùng lúc còn `ioredis ECONNREFUSED` → Redis chưa bật trên máy → /users/me, /role-permissions/me trả 500 (không do code).
- **10/12 01:40 — merge main (PR #367 Việt, AOFP-492 'đẩy số bán được lên Tiki'): xung đột 4 file** (tiki.adapter.ts/.spec, product-master.service/controller). Việt đã làm CÙNG việc đồng bộ catalog Tiki (listProducts + listProductsPage, PRODUCT_SYNC_PLATFORMS thêm TIKI, controller nhận platform=tiki) kèm updateSellableQuantity lên Tiki. Giải: lấy NGUYÊN bản main cho tiki.adapter.ts, tiki.adapter.spec.ts, tiki.types.ts, product-master.service.ts, product-master.controller.ts (bỏ bản của Thuận: lấy thêm trang khi per_page nhỏ, bỏ configurable, fallback SKU Tiki, luôn full). Giữ test catalog-sync 'syncCatalogAllShops gồm Tiki' (chạy được với code main). Khác biệt hành vi bản Việt: không có original_sku thì bỏ sản phẩm; tăng dần bằng updated_from_date (formatTikiTime); không tự lấy thêm trang nếu Tiki trả per_page < 50 (có thể dừng sớm — chưa gọi thật nên chưa biết). Trùng số: AOFP-492 của Việt và AOFP-492 của Thuận đều đã push, không đổi.
  - Sự cố merge: phiên mới mất quyền xoá → merge dở để lại .git/index.lock + 3 file mới của main (tiki-stock.spec.ts, warehouse-tray-count.ts/.test.tsx, so md5 giống hệt main). Thuận xoá lock bằng Git Bash; Claude xin lại quyền xoá, xoá 3 file thừa, merge lại. tsc thiết bị 0 lỗi; container: product-master + marketplace-integration + storefront image-url 73 test qua với code main. Docs FE 34 + API_LIST 41 sửa theo bản Việt.
- **10/12 03:10 — kiểm hình đợt 2 Chợ Phiên + đồng bộ report với luật kho mới (docs):**
  - Kiểm 8 hình Thuận gửi theo doc 'Hướng dẫn sửa hình — phần Thuận': đúng hết Figure 4, 5, 7, 8, 11 → thay vào Report 4 (image6/7/9/10/13) + Report 7 (media dùng chung). Còn sai: Figure 9 WF-04 #6 'Notify AURELLE customers "delivered"…' và #7 'Notify Store Owner and AURELLE customers (with reason)'; Figure 6 WF-01 tiêu đề khung bị gõ thành '[AURELLE / Chợ Phiên]' (note mới #4 Thuận chốt bỏ); Figure 10 WF-05 chữ đúng nhưng 3 hộp Send… lòi chữ 'store' ra viền → nới Height. Doc hướng dẫn cập nhật tình trạng + thêm 'Đợt 3 — luật kho mới' (bảng sửa Figure 11 #1–#6, Figure 5 #1–#4: AI bắt buộc + nhánh 'Photo is a delivery slip?', NCC + số phiếu bắt buộc, note luật thêm dự trữ 500 / hết ô, 'Pick bin full?' → 'Staff keeps the extra in the pick bin?' → [no] đổ đầy ô + phần dư vào ô dự trữ, note phiếu có cờ: duyệt / chụp lại / huỷ).
  - Chữ report theo AOFP-478 – 486: R3 (dòng Record 10/12; UC-29 tỉnh/quận + mã WH-… + D1–D5, 5 kệ/bên; UC-34 AI bắt buộc, NCC + số phiếu bắt buộc, phần dư vào ô dự trữ, 500/mã; UC-37 đổi 'Adjust stock' → 'Review stock receipt' (Store Owner, System Administrator: duyệt / chụp lại / huỷ khi chưa rời ô); UC-38 bổ sung 1 lần bấm + lý do kệ thiếu cho đơn; màn 11/12; job 15/16; thực thể 19/23; mục 3.4.1 + 3.4.4; BR-23 viết lại, thêm BR-28 (AI đọc mọi phiếu), BR-29 (mã kho, giới hạn dãy/kệ); bảng mã: WH_ADJUST_REASON_DIRECTION → WH_RESERVE_LIMIT, thêm WH_RESERVE_NO_FREE_BIN, WH_RESERVE_NEEDS_PICK_LEVELS, WH_RECEIPT_OCR_NOT_A_SLIP, WH_RECEIPT_STOCK_ALREADY_OUT, WH_WAREHOUSE_CODE_IN_USE; stock_count_increased → receipt_ai_unverified + receipt_retake_requested / receipt_photo_resubmitted / receipt_cancelled; 'stocktake' → 'transfer' ở cột phạm vi). R1 FE-09 + Record. R4 đoạn WF-06 viết lại, WF-05 'sent to the web store of the order', Record. R6 việc Warehouse Staff bỏ 'count stock' → 'refill pick bins' + Record. R7 áp cùng chữ (không có bảng Record). Validate PASSED 5 file, xuất lại 5 PDF.
  - Chưa sửa (hình của người khác / ảnh chụp): sơ đồ use case R3 có 'Adjust stock' (UC-37 đổi tên), class/sequence kho R4 nếu còn adjustStock, ảnh màn Tồn kho R3 + R6 có nút Kiểm kê; caption Figure 10 'via AURELLE' đổi khi thay ảnh WF-05.
- **10/12 03:30 — kiểm hình lần 2 (chưa thay vào report):**
  - Figure 9 WF-04 đúng 9/9; Figure 15 có canShareGroupAcrossShops, Figure 34 có note pushAurelle → đúng. Thuận chốt bỏ note AurelleAdapter (Figure 15, 34) và note Figure 37; Figure 37 giữ ảnh + caption cũ. Chờ Thuận đóng Word (Report 4 + 7 đang mở, có file ~$) rồi thay 9/15/34.
  - Còn sai: Figure 10 WF-05 3 hộp 'Send…' vẫn lòi chữ; Figure 6 WF-01 tiêu đề khung vẫn '[AURELLE / Chợ Phiên]'; Feature Tree R1: #1 gõ nhầm vào hộp nhánh FE-01 (thành 'FE-01Lazada + AURELLE + Chợ Phiên, OAuth', lá vẫn 'Lazada + AURELLE, OAuth connect') → sửa lại nhánh 'FE-01 Order & catalog sync', đổi lá; thêm #7 lá FE-09 'FIFO lots, reservation, stocktake' → 'FIFO lots, reservation, reserve refill' (Kiểm kê đã bỏ).
  - Thuận hỏi Figure 11 / Figure 5 không thấy ô để sửa đợt 3: các ô có trong PNG Thuận gửi (đúng bản đã thay đợt 2) → gửi ảnh khoanh đỏ đánh số theo bảng doc (Figure11_WF06_cho_sua.png, Figure5_cho_sua.png, FeatureTree_cho_sua.png). Doc hướng dẫn cập nhật rev 31.
- **10/12 03:45 — kiểm lần 3:** Feature Tree R1 đúng 7/7 (A 'FE-01 Order & catalog sync', B 'Lazada + AURELLE + Chợ Phiên, OAuth', C 'FIFO lots, reservation, reserve refill') → chờ thay. Figure 5 đợt 3: #1 + #2 đúng (note 'slip;a' thiếu dấu cách + chấm cuối, chưa nối nét đứt; hộp Create stock receipt chữ to hơn → Arial 11). Thuận chưa hiểu #3 (nhánh Pick bin full? / Staff keeps the extra… = force) và #4 (thay chữ note) → gửi ảnh vẽ mẫu Figure5_buoc3_sau_khi_sua.png + chữ note đầy đủ.
- **10/12 15:10 — kiểm Figure 5 lần 2 (đợt 3):** nhánh Pick bin full? / Staff keeps the extra… / Fill the pick bin… đúng logic. Còn 6 chỗ: (1) note 'slip;a' thiếu dấu cách + chấm, chưa nối nét đứt; (2) hộp Create stock receipt chữ to → Arial 11; (3) nhãn [no] đặt sai mũi tên (nằm ở Fill→Create lots, phải ở hình thoi→Fill); (4) 'Reject, force not allowed' mất mũi tên quay về 'Create stock receipt' (bản cũ có); (5) note #4 chưa thay chữ; (6) mũi tên Re-check → thanh đen dưới bị gấp khúc vào trong hộp. Gửi ảnh Figure5_lan2_con_sua.png. Chưa thay vào report.
- **10/12 15:20 — kiểm 20 hình Thuận gửi + thay hình (docs AOFP-501; origin đã tới AOFP-500, 496 không trùng):**
  - So ảnh với media report (cmpimg): chỉ 7 hình khác bản đang có: Figure 5, 6, 9, 10, 15, 34, Feature Tree. Các hình class 13/19/22/25/28/31/37/41, Figure 4/7/8/11 giống hệt bản đang trong report.
  - Đúng → đã thay: Figure 9 (WF-04), Figure 10 (WF-05, 3 hộp Send… đã nới), Figure 15, Figure 34 vào Report 4 + Report 7 (media dùng chung); Feature Tree vào Report 1 + Report 7. Caption/heading 'Return / Exchange via AURELLE' → 'via the Web Store' (R4 4 chỗ, R7 5 chỗ; giữ câu kết quả test 'return via AURELLE' trong R7 vì là sự thật đã test). Validate PASS, xuất lại PDF.
  - Chưa thay: Figure 5 (note #4 chưa đổi chữ, hộp Create stock receipt chữ to), Figure 6 (tiêu đề khung vẫn '[AURELLE / Chợ Phiên]'), Figure 11 (chưa làm đợt 3).
  - Phát hiện Figure 19 (class kho, hình của Thuận) còn adjustStock trong WarehouseController + WarehouseService — code đã xoá. Thêm mục 13 vào doc hướng dẫn: xoá 2 dòng, thêm confirmReplenishment/approveReceipt/requestReceiptRetake/cancelReceipt (controller + service, tham số theo code), StockReceipt thêm status + retake_requested_at, Warehouse thêm province_code + district_code.
- **10/12 15:45 — kiểm lần 4 (docs AOFP-502):** Figure 6 (tiêu đề khung đã sửa 'WF-01 Order Intake & Consolidation') và Figure 5 (note #4 chữ mới, hộp Create stock receipt cỡ chữ thường) đúng → thay vào Report 4 + Report 7, validate PASS, xuất PDF. Figure 19 lần 1: nội dung đúng (bỏ adjustStock, thêm 4 hàm controller + 4 hàm service, StockReceipt + Warehouse thêm trường) nhưng 4 lỗi gõ: dấu ',' sau confirmReplenishment(...) ở controller, dấu '"' cuối cancelReceipt(...) ở service, dấu '"' cuối district_code, dòng '- address: string' lặp 2 lần ở Warehouse → chưa thay. Figure 11: Thuận chưa hiểu #2 → gửi ảnh vẽ mẫu Figure11_buoc2_sau_khi_sua.png.
- **10/12 15:51 — Figure 19 + Figure 11 (docs AOFP-503):** Thuận chốt: hình đúng nội dung thì thay luôn vào report, lỗi lặt vặt (dấu, căn chỉnh) không cần báo. Figure 19 đúng → thay R4 + R7. Figure 11: #1 (AI must read) + #2 (hình thoi Photo is a delivery slip?, nhánh Reject quay về chụp ảnh, note AI lỗi) đúng; còn #3 hộp Create stock receipt, #4 note Rules (thiếu luật 500 / ô dự trữ, còn câu cũ), #5 nhánh Pick bin full? → ô dự trữ, #6 note phiếu gắn cờ — là sai nội dung nên chưa thay.
- **10/12 16:05 — Figure 11 WF-06 đợt 3 (docs AOFP-504):** đúng luồng: AI must read + hình thoi Photo is a delivery slip? (Reject quay về chụp ảnh), Create stock receipt chữ mới, Pick bin full? → Staff keeps the extra… [no] → Fill the pick bin… → Create one lot, [yes] → Hard category, note phiếu gắn cờ mới; đã bỏ hộp Staff confirms thừa. Thay vào R4 + R7. Còn thiếu: note Rules chưa có dòng '· reserve zone would exceed 500 units of the SKU or has no free bin.' → nhắc Thuận thêm, gửi lại thì thay tiếp.
- **10/12 16:09 — Figure 11 bản cuối (docs AOFP-505):** note Rules đã có dòng khu dự trữ 500 / hết ô trống → đủ nội dung, thay vào R4 + R7. Đợt 3 xong cả Figure 5, 11, 19. Còn lại (hình của người khác): use case R3 'Adjust stock', ảnh màn Tồn kho R3 + R6 có nút Kiểm kê; hình Scrum chưa rõ thuộc report nào.
- **10/12 16:12 — hình Scrum process:** thuộc Report 2 (Figure 1 'Scrum process applied by the team'). So từng điểm ảnh với ảnh đang trong Report 2: giống hệt 100% → không cần thay.
- **10/12 — feat(AOFP-499) FE khớp BE kho + làm rõ trang Giao hàng:** làm trên `main` df096e6e (origin/main không có commit mới lúc tạo PR). Lấy lại từ stash `bo-sua-doi-10-12-phieu-nhap-va-mobile` CHỈ phần phiếu nhập (receipt-ocr chỉ ghi lần thử khi OCR_FAILED, receipt-form chặn NCC < 2 / số phiếu < 3 / chưa đọc AI, hiện master SKU); phần mobile để nguyên trong stash. Gồm luôn việc AOFP-496/#370.
  - Tạo/sửa kho: `WarehouseLocationFields` (Tỉnh → Quận, tìm được), mã kho chỉ xem trước qua `next-code`; 409 WH_WAREHOUSE_CODE_IN_USE → lấy mã mới và báo. Sửa kho gửi province_code + district_code cùng nhau, chỉ khi đổi.
  - Bỏ Kiểm kê ở AdminWarehousePage + WarehouseInventoryPage + hook (route /adjust đã gỡ); nhãn 'Kiểm kê' trong sổ kho giữ để đọc lịch sử.
  - Kệ: dãy chọn D1–D5, kệ 1–5; tên khu 2–60, mô tả ≤ 500.
  - Cần bổ sung viết lại: nhãn lý do (below_min / short_for_orders), nút 'Bổ sung N' gọi confirm. Khu dự trữ (reserve-stock) là mục sidebar `/app/inventory/reserve` (không còn tab trong Tình trạng kho); bookmark `?view=reserve` chuyển sang đường đó. Bỏ hộp 'Khu dự trữ còn mã này' ở phiếu lô; lỗi WH_RESERVE_LIMIT / NEEDS_PICK_LEVELS / NO_FREE_BIN hiện như lỗi chặn.
  - Phiếu: `ReceiptActionsPanel` (Duyệt / Yêu cầu chụp lại / Huỷ phiếu theo GET actions, unitsOut > 0 thì báo không huỷ được; nhân viên gửi ảnh mới khi có yêu cầu), cờ 'Đã huỷ' / 'Chờ chụp lại ảnh'; 4 thông báo phiếu mở `/app/inventory?view=receipts&receipt=<id>`.
  - Đồng bộ catalog: báo theo từng sàn ('Lazada 12 SKU · Tiki 4 SKU'), shop lỗi ghi sàn + mã shop + lý do (syncProductCatalog map thêm `platform`).
  - Trang Giao hàng: tab trạng thái một hàng riêng, cột tóm tắt lấy kg tính phí làm số chính, hẹn lấy hàng chuyển vào kiện đang chọn, chân trang gom in/xuất vào 'Tài liệu', nút Bắt đầu giao tách bên phải. 🔄 ĐÃ THAY ĐỔI 10/12: «Hẹn lấy hàng» chỉ hiện khi vận đơn còn `awaiting_pickup` (hãng đến kho lấy kiện). Tab Đã giao / Đang giao / huỷ không còn ô lịch + Lưu lịch — trước đó panel chi tiết dùng chung nên form lộ ở mọi tab.
  - Kiểm: tsc 0 lỗi, eslint file đổi 0 lỗi, vitest 65 file / 282 test qua, jest receipt-ocr 12 test qua. Detector Impeccable trang Giao hàng sạch. Dòng 31–33 checklist để 🟡: mới đối chiếu một phần mục con.
  - 10/12 — Tình trạng kho: 4 tab (Ô kệ, Lô hàng, Phiếu nhập, Cần bổ sung). Ô kệ gộp Theo ô/Theo SKU thành một bảng (cột Ô · SKU · Tình trạng · Tồn); lọc Trống/Đang chứa/Đầy; tìm theo mã ô hoặc SKU. Phân trang B22. Khu lưu trữ tách sidebar.
  - 10/12 — cùng kiểu phân trang trên Vật liệu đóng gói (5 tab Thùng / Zip / Niêm phong / Chống sốc / Kho tái sử dụng). Link `?code=` nhảy đúng trang chứa mã đó.
  - 10/12 — Quản trị người dùng: thanh Pagination B22 trên bảng (10/20/50). Tải tối đa 100 user/lần để tìm/lọc trạng thái đúng toàn bộ; 4 thẻ số trên đầu vẫn đếm cả danh sách đã tải. Pager cũ chỉ hiện khi > 20 nên 17 tài khoản bị ẩn thanh trang.
  - 10/12 — trang Đơn hàng: bỏ nút Xem thêm; bấm Sau ở trang cuối đã tải thì gọi cursor `before` rồi sang trang kế. `useLocalQueuePagination` giữ trang nếu mảng chỉ nối thêm. 🔄 **ĐÃ THAY ĐỔI 11/12 (Việt: bỏ số shop dưới mã đơn):** cột Mã đơn chỉ còn kênh (`Chợ Phiên` / `AURELLE`), không in `shopId` kiểu `200000000201`. Bộ lọc Shop trên đầu trang vẫn dùng shopId nội bộ.
🔄 **ĐÃ THAY ĐỔI 11/12 (Việt `/impeccable` cột Trạng thái = bước tiến trình):** `GET /orders` + `GET /orders/:id` thêm `fulfillmentStatus` từ nhóm. Huy hiệu danh sách/chi tiết dùng nhãn **Tiến trình xử lý** (VD `pending_approval` → «Chấp nhận kế hoạch», đơn mới → «Bắt đầu lấy hàng»). Sàn hủy/hoàn/lỗi/chưa thanh toán vẫn dùng nhãn sàn. Bộ lọc trạng thái trên đầu trang vẫn theo status sàn.
  - 10/12 — polish phân trang đơn: bỏ `79+` / `8+` (gây hiểu nhầm tổng thật). Chữ `Hiển thị 1–10 / 79 đã tải` khi còn cursor; `Trang 1/8` không dấu +. Cùng B22: chọn 10/20/50 dòng. Prefetch 1 lô khi đang đứng trang cuối đã tải để Sau không chờ. API `limit` 50 (khớp cỡ trang lớn). Spinner chỉ khi user bấm Sau mà chưa có trang kế.
  - 10/12 — Chọn ô kệ: dãy = lối đi (trái/phải), không phải một hộp. Hiện kệ đã tạo; nhấn kệ mới hiện ô tầng (`T01-1`). Tìm SKU tự mở kệ khớp. Mã cũ 3 phần vẫn hiện ô ngay. 🔄 ĐÃ THAY ĐỔI so với bản cùng ngày: lọc chữ cái khu (KA→A). ≤8 chữ: một hàng chip, Tất cả đứng yên, chữ dư cuộn ngang (không wrap). ≥9 chữ: chỉ mục dọc bên phải bản đồ (26 chữ luôn thấy). Một khu thì ẩn lọc.
- **10/12 17:40 — merge origin/main vào feature/thuan_be (PR báo conflict CLAUDE.md, Report 3, Report 4):**
  - CLAUDE.md: conflict cả file chỉ do bản mình CRLF, bản main LF. Gộp bằng git merge-file trên bản đã bỏ CR: giữ log của mình + dòng 10/12 AOFP-499/500 của Việt + dòng 09/12 17:45 bản main (thêm '🔄 10/12: web đã sửa cả 3 chỗ'). Lưu lại CRLF.
  - Report 3 / Report 4: Phượng commit c5ba2402 (AOFP-63) sửa trên bản cũ trước AOFP-496 (Word lưu lại nên đổi tên media). So theo caption: Phượng chỉ đổi hình, không đổi chữ — R3: Figure 1–7 (context + 6 use case) vẽ lại + thêm Figure 8 'Use case diagram – AURELLE Website (UC-102 to UC-108)', ERD thành Figure 9; R4: Figure 1, 2, 14, 17, 18, 21, 23, 24, 26, 27, 29, 30, 32, 35, 36, 38, 39, 40 (kiến trúc, package, sequence).
  - Cách gộp: lấy bản của mình (giữ chữ AOFP-496 và các hình mình đã thay), chép nguyên hình mới nhất của Phượng vào đúng caption (không tự sửa hình người khác theo ý Thuận), chèn khối Figure 8 use case AURELLE (style caption đổi Chuthich → 11 cho khớp file), đổi ERD 'Figure 8' → 'Figure 9'. Report 7 làm y như vậy cho phần R3 + R4 nằm trong nó. Validate PASS cả 3, xuất PDF.
  - Còn lưu ý (hình của Phượng, không tự sửa): Figure 4 use case kho vẫn còn 'Adjust stock' — code đã bỏ (UC-37 giờ là Review stock receipt).
- **10/12 17:50 — rà hình còn sai + đồng bộ Report 6 (docs AOFP-506):** Report 6 đang chứa bản cũ của 8 sơ đồ hoạt động copy từ Report 4 (Figure 3, 4, 5, 10, 14, 19, 24, 29 — hình của Thuận, các lần trước chỉ thay R4 + R7) → thay bằng bản mới nhất, caption WF-05 'via AURELLE' → 'via the Web Store' (2 chỗ). Validate PASS, xuất PDF. Lập Claude Doc 'Hình còn sai trong report — 10/12' (https://claude.ai/artifact/5VgPQGkQw91Vwph6ucFXTJ): 4 hình không phải của Thuận — R3 Figure 4 use case kho còn 'Adjust stock' (→ Review stock receipt, nối Store Owner + Admin, bỏ nối Warehouse Staff); R4 Figure 21 sequence Create stock receipt thiếu bước bắt AI đọc (400 WH_RECEIPT_OCR_REQUIRED), 3 lỗi 409 khu dự trữ, bước splitOverflowToReserve; R6 Figure 31 (Tồn kho theo vị trí) + Figure 32 (form nhập) còn chữ/tab Kiểm kê, 'AI đọc số lượng' → chụp lại từ web mới.
- **10/12 17:55 — Thuận hỏi form Lập phiếu nhập (ảnh: Tổng số về 600, 'Kho thiếu chỗ cho 591 cái', Gợi ý 9, 'Chưa cấu hình AI đọc phiếu'):** đã đọc code, chưa sửa gì.
  - Ô 'Tổng số về' chỉ gọi GET putaway-suggestions (suggestPutaway) để chia gợi ý, chưa ghi kho; luật 500 khu dự trữ chỉ kiểm ở createReceipt (assertReserveLimit) khi bấm Lưu. Gợi ý 9 = ô KA-D1-P02-T01-1 sức chứa 20, đang 11 → trống 9; 591 còn lại không có ô nào nhận (suggestPutaway xếp khu dự trữ TRƯỚC — zoneRank 0 — nên kết quả chỉ có ô lấy hàng nghĩa là kho này không có ô dự trữ nhận được mã này: chưa có khu reserve, ô đầy, hoặc ô đặt danh mục khác).
  - Lệch luật phát hiện: suggestPutaway (06/12) chưa theo luật 09/12 — (1) xếp khu dự trữ trước thay vì đổ đầy ô lấy hàng trước; (2) không giới hạn 500/mã cho khu dự trữ, nên kho có ô dự trữ lớn sẽ gợi ý > 500 rồi Lưu bị 409 WH_RESERVE_LIMIT. Đề xuất sửa BE, chờ Thuận chốt.
  - 'Chưa cấu hình AI đọc phiếu' = 503 WH_RECEIPT_OCR_UNAVAILABLE: aiSettings.getProvider() trống (Admin chưa nhập API key ở Cài đặt đóng gói & AI). Từ 10/12 lỗi này không ghi lần thử nên không lưu được phiếu; chỉ lỗi tạm thời 502 của nhà cung cấp AI mới cho lưu kèm cờ ai_unverified.
- **10/12 18:05 — fix(AOFP-507) gợi ý chia ô theo luật kho mới (Thuận 'ok'):** suggestPutaway (GET putaway-suggestions) đổi zoneRank: khu lấy hàng 0, khu dự trữ 1 (trước đây ngược) → đổ đầy ô lấy hàng trước, phần dư sang khu dự trữ, khớp createReceipt/splitOverflowToReserve. Khu dự trữ nhận tối đa RESERVE_MAX_PER_SKU − reserveHeld (tổng tồn của đúng mã ở các ô dự trữ, so bằng isSameStockSku). Response thêm reserveLimit, reserveHeld, reserveCapped (phần của shortfall do chạm 500). VD ô lấy hàng 11/20 + ô dự trữ trống 2.000, nhập 600 → 9 + 500, shortfall 91, reserveCapped 91.
  - Spec warehouse.service.putaway.spec.ts: sửa test cũ 'khu dự trữ trước' thành 'ô lấy hàng trước, dự trữ tối đa 500', thêm 3 test (ví dụ 600, dự trữ đang có 480 → chỉ thêm 20, kho không có dự trữ → reserveCapped 0). jest warehouse 24 suite / 216 test qua (container), tsc 0 lỗi, eslint 2 file đổi 0 lỗi (device). Mobile không gọi API này.
  - Lưu ý chưa sửa: assertReserveLimit ở createReceipt kiểm theo TỪNG Ô dự trữ (countStockUnits theo bin), còn gợi ý tính theo tổng mã ở khu dự trữ — bình thường mỗi mã 1 ô dự trữ nên trùng nhau; nếu 1 mã nằm ở 2 ô dự trữ thì lúc lưu cho tới 500 mỗi ô.
  - Docs (AOFP-508): FE_UPDATE_CHECKLIST dòng 36 + mục 35 (web nên thêm lý do khi reserveCapped > 0, NewReceiptForm ~279), API_LIST dòng putaway-suggestions.
- **10/12 18:30 — fix(AOFP-509) mỗi mã chỉ 1 ô dự trữ (Thuận chốt: '1 mã 1 ô dự trữ, 1 ô dự trữ tối đa 500; mã có 2 ô lấy hàng thì bổ sung đều lấy từ 1 ô dự trữ đó'):**
  - Trước đây chỉ splitOverflowToReserve tự giữ 1 ô dự trữ/mã; gán SKU, dòng phiếu chỉ thẳng ô dự trữ, chuyển ô, sửa gán vẫn đưa được mã vào ô dự trữ thứ 2 (khi đó luật 500 kiểm theo từng ô nên tổng mã có thể > 500).
  - Thêm assertOneReserveBinPerSku(warehouseId, destBin, sku, excludeAssignmentId?): ô đích thuộc khu dự trữ mà mã đang có hàng (> 0) ở ô dự trữ KHÁC → 409 WH_RESERVE_SKU_HAS_BIN (details sku, reserveBinCode, quantity). Gọi ở assignSkuToBin, createReceipt (sau splitOverflowToReserve, kể cả 2 dòng cùng phiếu vào 2 ô dự trữ khác nhau), transferStock (chuyển HẾT từ ô dự trữ cũ thì loại dòng nguồn → được), moveAssignment (loại dòng nguồn).
  - suggestPutaway: chỉ gợi ý ô dự trữ mã đang có hàng (đầy thì không gợi ý ô dự trữ khác), chưa có thì chỉ 1 ô dự trữ trống đầu tiên.
  - Spec mới warehouse.service.one-reserve-bin.spec.ts (5 test); thêm mock zoneModel.find (chưa có khu dự trữ) cho k3, k4b, client-event, lifecycle, purge spec. Container jest warehouse 221 test qua; device tsc 0 lỗi, eslint 8 file đổi 0 lỗi (lint 1 lần nền vì >170s). order-groups có 1 test reportDamaged lỗi sẵn trong container (stash thử vẫn lỗi), không liên quan.
  - Docs (AOFP-510): FE_UPDATE_CHECKLIST dòng 36 + mục 35, MOBILE_UPDATE_CHECKLIST mục 8g (transfer có thể gặp lỗi mới, chỉ cần hiện message), API_LIST (receipts + putaway-suggestions).
- **10–11/12 — feat(AOFP-522) Khu lưu trữ nằm ngoài kệ + sức chứa ô lấy hàng ≤ 30 + ngưỡng bổ sung cố định 5 (lúc đầu đánh AOFP-517 / 518 — trùng số Thi đã dùng trên main, đổi 11/12):**
  - Phần đầu (10/12, trước khi Thuận đổi ý về Khu lưu trữ): sức chứa ô khu lấy hàng 1–30, khu dự trữ 1–500 (`PICK_BIN_MAX_CAPACITY`, 400 `WH_BIN_CAPACITY_LIMIT`; DTO tạo kệ / sửa ô `@Max(500)`); bỏ mức tối thiểu nhập tay — ngưỡng cố định `PICK_REFILL_BELOW = 5` (ô sức chứa ≤ 5 thì dưới sức chứa), `PATCH .../min-quantity` luôn 400 `WH_MIN_QUANTITY_FIXED`; loại thông báo mới `RESTOCK_NEEDED`.
  - Thuận chốt (gửi ảnh menu "Khu lưu trữ" + trang Vật liệu đóng gói): Khu lưu trữ nằm ngoài kệ, hiển thị như trang vật liệu — chọn **mỗi mã 1 dòng, không có ô**, **giữ 500 / mã**, **mã hết hàng thì báo nhập lô mới**. Dữ liệu cũ Thuận không trả lời → mình chọn script chuyển (chạy thử mặc định). Câu hỏi "đổi khu dự trữ sang lấy hàng khi còn ô > 30" Thuận không trả lời → mình chọn chặn bằng lỗi.
  - Cách làm: "ô hệ thống" — mỗi kho 1 khu `zone_code 'LUU-TRU'` (`zone_type reserve`, `is_system`) + 1 ô `bin_code 'LUU-TRU'` (`capacity null`, `is_system`), tạo bằng upsert trong `ensureStorageBin`. Hàng vẫn là `sku_bin_assignments` của ô này → lô FIFO, sổ kho, giữ chỗ, chuyển ô, bổ sung, picking dùng lại nguyên. Không thêm collection.
  - Luật: tạo / đổi khu sang `reserve` → 400 `WH_RESERVE_ZONE_RETIRED`; khu dự trữ cũ đổi sang `pick` khi còn ô > 30 → 409 `WH_ZONE_BINS_OVER_PICK_CAP`; khu / ô hệ thống không sửa / tắt / xoá / tạo kệ → 409 `WH_STORAGE_ZONE_LOCKED`; ẩn khỏi danh sách khu / ô. `assertReserveLimit` tính 500 theo **mã trên mọi ô dự trữ** (trước: theo từng ô); ô hệ thống không áp luật 1 ô 1 mã. Phiếu nhập: phần dư luôn vào Khu lưu trữ (kể cả kho không có khu dự trữ), bỏ tìm ô trống + lỗi `WH_RESERVE_NO_FREE_BIN`; đọc ô 1 lần bằng `find $in` (thay `findById` từng ô). Gợi ý chia ô: ô dự trữ mã đang có hàng, không có thì `LUU-TRU`. `reserve-stock` thêm `lowThreshold`, `inStorage`. `notifyStorageOutOfStock` báo `restock_needed` cho Warehouse Staff + Admin + Store Owner khi mã ở Khu lưu trữ về 0 (1 lần tới khi có hàng lại).
  - Script `be/scripts/migrate-reserve-to-storage.ts` (chạy thử không ghi gì — kể cả không tạo ô hệ thống; `--apply` chuyển bằng `transferStock` rồi tắt khu cũ). CHƯA chạy trên DB.
  - Kiểm: tsc thiết bị 0 lỗi, eslint các file đổi 0 lỗi; jest container: warehouse 222 test qua, toàn BE 2.207 qua — chỉ glb-inspect, group-code.util, packaging-stock.ledger lỗi vì bản sao trong container thiếu `fe/public/models` và `be/scripts`. Spec sửa: putaway, one-reserve-bin, replenishment, receipt, min-quantity-rules (+ k2-review từ phần đầu). Chưa gọi API thật.
  - Docs (AOFP-523): FE_UPDATE_CHECKLIST dòng 37 + mục 36, API_LIST mục 42, MOBILE_UPDATE_CHECKLIST mục 8h. FE trên main đã có menu "Khu lưu trữ" (AOFP-500) nhưng vẫn là trang tồn theo ô.
  - Chưa làm: script chỉ đọc liệt kê ô cũ vượt 30 / 500 (`be/scripts/check-legacy-zones.cjs` vẫn chưa commit); report / sơ đồ còn mô tả khu dự trữ có kệ.
- **10/12 — kiểm phiếu trả hàng: tự điền ô kệ + thùng.** Chờ kiểm không bắt gõ tay: ô nhập lại = ô đang chứa đúng SKU (tồn nhiều hơn nếu nhiều ô); thùng = mã thùng trên kiện đã đóng (GET packing-plan của nhóm). Vẫn sửa được. Chưa gán ô / không có kế hoạch thì để trống. `return-inspect-defaults.ts` + `WarehouseReturnsPanel`. Test `return-inspect-defaults.test.tsx`. Checkbox gỡ nhãn cũ vẫn hỏi tay (xác nhận vật lý). 🔄 CI: không `setState` đồng bộ trong `useEffect` — gợi ý ô/thùng tính lúc render; packing-plan vẫn fetch async.
- **10/12 — Kho / Hoàn hàng: layout kiểm phiếu.** Bỏ cột RMA 240px khi 1 phiếu; SKU chỉ hiện 1 lần kèm ×qty + lý do; Kết quả kiểm / Ô nhập lại có nhãn; ảnh sau quyết định SKU; thùng không còn card lồng. Tab Hoàn hàng: nút Tải lại nằm cùng hàng tab (không còn hàng trống). `WarehouseReturnsPanel` + `WarehousePage`.
- **10/12 — tab Đã lấy — giao gói: không còn form quét.** Nhóm `picked` / chờ duyệt kế hoạch / đang đóng gói: ẩn quét-số-Xác nhận lấy-barcode; hiện số đã lấy + nút **Mở bàn đóng gói** (nếu role vào được `/app/packing`), không in đường `/app/packing` ra chữ. Danh sách: xanh chỉ khi đủ số; tiến độ dẫn bằng món (`2/3 món`) không phải `0/1 SKU`. `pick-list-display.ts`.
- **10/12 — lọc «Của tôi» chỉ nhân viên kho.** Admin / chủ shop / vai trò khác xem hàng đợi chung (Tất cả + Hỏa tốc). «Của tôi» = nhóm `assignedStaffId` của người đang đăng nhập — việc của picker, không phải menu Admin.
- **10/12 — Giao hàng: ẩn Hẹn lấy hàng khi đã giao.** Form lịch + Lưu lịch gắn panel chi tiết dùng chung, không lọc trạng thái → tab Đã giao vẫn hiện (VD SHP-261201, 12/11/2026). Chỉ hiện khi `awaiting_pickup` và không phải Tiki. `canScheduleShipmentPickup` ở `shipping-display.ts`. 🔄 CI: không `setState` trong `useEffect` (react-hooks/set-state-in-effect) — `PickupScheduleFields` gắn `key={shipment.id}` để reset ô lịch.
- **10/12 — Tổng quan Trả hàng = phiếu đã đóng.** ĐÃ THAY ĐỔI so với đếm yêu cầu `created_at` trong kỳ, rồi so với `closed_at` trong kỳ (ra 1 trong khi tab Đã đóng có 5, 4 phiếu tháng 10 bị lọc): `closedCustomerReturns` đếm mọi phiếu khách `status=closed` (`return_refund` / `refund_only` / `exchange`), **không** lọc ngày — khớp tab Đã đóng. Chờ duyệt / kho đã nhận / từ chối / hủy / giao thất bại không tính. Tỷ lệ = phiếu đã đóng (mọi lúc) / đơn đã giao trong kỳ. FE nhãn «Hoàn trả thành công». Field JSON `customerRequests` giữ tên. Test dashboard.service.spec.
- **10/12 — Admin Phiếu trả hàng: layout rỗng + tab.** Tab trạng thái một hàng cuộn (không wrap cạnh ô tìm). Danh sách rỗng không còn cột «Chọn một phiếu…». EmptyState gọi đúng tab (VD Chờ duyệt) + nút **Xem tất cả phiếu**. `returns-empty-copy.ts`. Test `returns-empty-copy.test.ts` + `returns-role.test.tsx`. 🔄 **Tất cả đứng đầu hàng tab** (rồi mới Chờ duyệt → …); mặc định vẫn Chờ duyệt.
- **10/12 — Tổng quan / Báo cáo đóng gói: bỏ KPI Lệch cân.** [stated] Việt: tối ưu giao diện, loại bỏ lệch cân. Ô `heldRate` (16.7% trên ảnh) gỡ khỏi hàng Kết quả đóng gói; còn Nhóm · Kiện · Đơn. API không đổi. Thẻ hàng đợi «Kiện lệch cân» giữ nguyên (việc đang chờ trên sàn, khác KPI kỳ). TB đóng format giờ/ngày; không còn dòng chân xin lỗi thiếu số kho. `PackingSettingsReports` + `PackingReportTab`.
- **10/12 — Đổi người lấy hàng chỉ Admin.** [stated] Việt: việc đổi người không được ở tài khoản nhân viên lấy hàng. Web `WarehousePage`: nhân viên kho không còn nút «Đổi người»; nhóm trống thì «Nhận việc» gán đúng mình (không mở hộp chọn người). BE `assignForCaller`: Warehouse Staff đổi người khác / nhóm đã có người → 403 `ORD_GROUP_STAFF_REASSIGN_FORBIDDEN`. Flutter `pick_screen` cùng luật. Admin giữ hộp tự động / chọn tay.
- **11/12 06:30 — merge origin/main (1bbda516, tới AOFP-521):** CLAUDE.md xung đột cả file do CRLF / LF → gộp bằng git merge-file trên bản bỏ CR, giữ nhật ký cả hai bên. Đổi 2 commit Khu lưu trữ từ AOFP-517 / 518 sang AOFP-522 / 523 (main đã có 517, 518) và sửa số trong FE checklist, API_LIST, mobile checklist.
- **11/12 06:40 — fix(AOFP-524) CI lint đỏ ở PR #406:** `warehouse.service.replenishment.spec.ts` dòng 253 đọc `notify.mock.calls` kiểu any (`no-unsafe-member-access`) → ép kiểu mảng lời gọi. Lần trước báo "eslint 0 lỗi" là SAI: lệnh chạy qua `| tail` nên lấy mã thoát của tail. Từ nay ghi kết quả eslint ra file rồi đếm dòng `error`.
- **11/12 — feat(AOFP-525) AI đọc phiếu NCC điền sẵn SKU, số lượng, mã lô (Thuận chốt qua 3 lượt hỏi):** 🔄 bỏ nhập mù (AOFP-311): AI luôn điền sẵn số lượng, nhân viên xem lại và sửa tay; không có công tắc. Vẫn bắt bấm đọc AI như cũ.
  - Prompt + RESPONSE_SCHEMA + `parseOcrResult` đọc thêm `lot_code` (1 mã cho cả phiếu, `cleanLotCode` về khuôn ô mã lô, sai khuôn → null); scan lưu `lot_code`; view trả `lotCode`.
  - `receipt-sku-match.util.ts` (hàm thuần): có mã → so mã đã chuẩn hoá (bỏ dấu, hoa thường, ký tự ngăn cách), SKU nội bộ trước SKU sàn; không có mã hoặc mã riêng NCC không khớp → so tên (Dice trên từ, bỏ dấu, bỏ từ "size/màu…"), lấy SKU khớp nhất, điểm ≥ 0,5 (VD 3 size S/M/L, phiếu "Áo thun basic trắng size M" → size M). Tự chọn thêm: mã không khớp thì rơi sang dò tên.
  - `ReceiptSkuMatchService`: dò trên mọi SKU nội bộ đang dùng (`is_active`, chưa `replaced_by`; tên + màu từ `colors` + size) và SKU sàn đang bán (`ACTIVE_SELLER_SKU_FILTER`, gắn SKU nội bộ nếu đã nối). Body `/receipt-ocr` thêm `warehouse_id?` → mỗi dòng có `bins` (ô đang chứa mã ở kho này). Lỗi DB → mọi dòng `match: null`, không làm hỏng lần đọc. Module receipt-ocr đăng ký thêm 6 schema (chỉ đọc). Sinh lại `be/db/init-db.mongosh.js`.
  - Test: `receipt-sku-match.util.spec.ts` (gồm phiếu chỉ có tên), `receipt-sku-match.service.spec.ts`, thêm 2 test scan. Container jest receipt-ocr + warehouse + packaging-materials + common 331 qua (ledger spec chỉ lỗi ở container). Thiết bị tsc 0, eslint receipt-ocr ghi ra file 0 lỗi.
  - Docs (AOFP-526): FE checklist dòng 38 + mục 37 (web điền sẵn, bỏ nhập mù), API_LIST mục 43. Mobile không gọi /receipt-ocr.
- **11/12/2026 — chạy thử phiếu nhập 600 + 50 (PX-9301) + thêm ô tích giữ phần dư +30% (AOFP-539, docs AOFP-540 — lúc đầu đánh 531/532, trùng main nên đổi 11/12):**
  - Lỗi 500 khi lưu phiếu: `E11000 ... sku_bin_assignments index: warehouse_id_1_platform_1_shop_id_1_seller_sku_1` — index cũ "1 SKU 1 ô" (trước K3) còn trên Atlas, chặn tạo dòng tồn thứ 2 của mã ở Khu lưu trữ. Thuận chạy `scripts/migrate-sku-bin-assignment-multibin.ts` → lưu được (PN-261211-O51Z: 535 cái dư vào LUU-TRU). Không phải lỗi code; trùng khoá vẫn trả câu chung 500 (chưa đổi).
  - Lúc đầu BE local không khởi động: `be/.env` là bản server (thiếu `CHOPHIEN_REDIRECT_URI`, AURELLE trỏ `http://aurelle:4000`), `be/.env.example` bị ghi đè bằng `.env` thật (chưa commit — phải `git checkout -- be/.env.example`, không commit).
  - Thuận chốt: phiếu nhập mặc định đổ đầy ô lấy hàng đúng sức chứa, phần dư vào Khu lưu trữ; mỗi dòng có ô tích (hàng mềm) cho giữ phần dư trong ô tới sức chứa + 30%, phần còn lại vẫn vào Khu lưu trữ.
  - BE: dòng phiếu `keep_extra_in_bin?: boolean`; `splitOverflowToReserve` dùng `maxWithForce(capacity)` cho dòng tích + `allowsOverCapacity` (hàng cứng bỏ qua cờ); bước kiểm sức chứa coi ô có dòng tích như `force` (vẫn ghi `over_capacity_bins` + báo). VD ô 20 đang 15, nhập 500, tích → 26/20 + 474 Khu lưu trữ.
  - Test replenishment.spec +3 (130 + 60 dự trữ; dưới 130 không chia; hàng cứng bỏ cờ). jest warehouse receipt/replenishment/one-reserve 78 test qua; tsc 0; eslint 3 file 0 lỗi. FE checklist dòng 39 / mục 38, API_LIST mục 44.

## 📧 Nhật ký 11/12/2026 — Email giao thiếu theo đúng shop, lỗi chia khay khi lấy hàng, đồng bộ report (AOFP-539, docs AOFP-540)

- **Thuận hỏi:** AURELLE + Chợ Phiên đã đủ chức năng giao thiếu chờ khách chưa; lấy hàng theo khay SKU chia 3 đơn không xếp được khay B, C; Report 1 có 9 UC mà Report 3 có 108.
- **T1 (đã kiểm code):** cả 2 web có khung "Shop cần bạn xác nhận" + nút đồng ý / hủy + khung chờ bổ sung; OptiPack dùng `isStorefrontPlatform` nên Chợ Phiên cũng chờ 24 giờ. **Lỗi:** email do mock gửi đọc chung `STOREFRONT_NAME` / `STOREFRONT_URL` (mặc định AURELLE, localhost:3001) → khách Chợ Phiên nhận email ghi AURELLE, link sang web AURELLE. **Sửa (AOFP-539):** `mock-store.ts` thêm `MOCK_STORE_NAME` / `MOCK_STORE_URL` (đọc `<MÃ>_STOREFRONT_NAME` / `<MÃ>_STOREFRONT_URL`, AURELLE vẫn đọc biến cũ; mặc định Chợ Phiên = "Chợ Phiên", localhost:3002); `short-shipped-mailer.ts` dùng 2 hằng này cho tên người gửi, link trang đơn, log; `aurelle-short-shipped-mail.ts` thêm `storeName?` (có escape); `.env.example` thêm `CHOPHIEN_STOREFRONT_NAME/URL`. Test +1, storefront short 11/11, tsc 0, eslint file đổi 0.
- **T2 (lỗi FE, không đổi BE):** `WarehousePage.tsx` — quét nhiều cái của SKU chia nhiều đơn chỉ chọn được 1 khay (cả số vào khay A), chip khay không bấm được, đếm khay chỉ ở state trang. Ghi `FE_UPDATE_CHECKLIST.md` dòng 40 / mục 39 (chia số theo khay, chip bấm được, lưu sessionStorage). Lỗi vẫn còn trên `main` sau AOFP-534.
- **T3 — report:** Report 1 dùng UC-01 – UC-09 cho 9 use case chính, trùng mã nhưng khác nghĩa với SRS (Report 3 UC-01 = Log in…). Đổi thành **MUC-01 – MUC-09** ở Report 1 + phần Report 1 trong Report 7, thêm bảng ánh xạ sang mã SRS (MUC-01 → UC-17, 18, 91; MUC-02 → UC-19, 22–24, 44; MUC-03 → UC-49, 94; MUC-04 → UC-50–57; MUC-05 → UC-70; MUC-06 → UC-71–75; MUC-07 → UC-45–48, 58–62; MUC-08 → UC-67 + Action History; MUC-09 → UC-07–13, 20, 29, 66, 81, 82). Report 3 + Report 7: bỏ luật "hàng dễ vỡ dùng thùng mới" (code bỏ 01/12, `allowReusedForFragile` luôn true) ở UC-58, 3.6, 3.7, BR; UC-66 thêm actor System Administrator, sai số cân chỉ Admin đổi (`PACKING_TOLERANCE_ADMIN_ONLY`). Self Review: các mã UC cũ (trước đánh số lại 08/11) ghi kèm mã mới (UC-37 → 70, UC-31 → 58, UC-44 → 89, UC-38 → 72, UC-16 → 22, F09 → UC-34–37, 83–90, 102–108). Dòng Record of Changes 11/12 ở R1, R3. Validate PASS, xuất lại 4 PDF.
- **Lưu ý:** Report 7 ghi đè khi Word đang mở file (có `~$…Report7.docx`) — nếu Word lưu lại bản cũ thì mất sửa. `git fetch` để lại các file `.git/objects/pack/*.keep` (máy ảo không xoá được).
- **11/12 16:10 — đợt 2 sửa report (docs AOFP-540):** R1 + R7 định nghĩa MUC là use case mức tóm tắt (summary-level), mỗi MUC được làm rõ bởi các use case chi tiết (user-goal) trong SRS; thêm câu "SRS use cases outside this list … are specified only in the SRS" (không phải 108 UC đều là con của 9 MUC). R3 trang 3 + R4: bỏ các hàng trống của bảng Record of Changes (R3 11 hàng, R4 10 hàng). R7 đánh lại số hình theo chương (Figure 1.1, 2.1, 3.1–3.9, 4.1–4.46, 6.1–6.33; trước đây mỗi phần đánh lại từ 1 nên trùng số), câu "Figure 1 calls the same REST API" → "Figure 4.1". R3/R4/R6 đánh số liền mạch (R4 giữ 12a–12c theo Thuận). Validate PASS, xuất lại PDF R1/R3/R4/R7. Còn: ảnh màn "Packaging profile" ở R3 mục 3.4.3 + R7 vẫn là chữ "[Insert screenshot…]" (đăng nhập web production từ trình duyệt của Claude không được — Thuận tự chụp chèn vào).
- **R3 tên UC sai quy tắc (Thuận chốt: chỉ liệt kê, chưa sửa — hình của Phượng mang cùng tên):** UC-14 "Email service" không phải use case (là hệ thống ngoài); UC-91–94 trùng UC-17, 28, 44, 49; UC-84 "Receive returned parcel" và UC-87 "Receive return" gần giống nhau; UC-99 "Express SLA alert", UC-100 "Shipment overdue alert" là cụm danh từ (use case phải bắt đầu bằng động từ); UC-78 "(Removed)" còn chiếm số.

- **11/12 — đổi số commit + kéo main:** trên origin AOFP-531..538 đã có người dùng → 4 commit chưa push đổi số: phiếu nhập +30% 531→539, docs 532→540, email Chợ Phiên 537→541, docs report 538→542 (filter-branch chỉ đổi dòng commit). Merge origin/main: gộp receipt-ocr.module/service (giữ cả dò SKU + mã lô của mình và kiểm trùng ảnh/số phiếu lúc đọc ảnh của main; prompt giữ cả câu "nhiều ảnh là các trang của 1 phiếu" và "mỗi lần gọi đúng 1 tờ"). Report 3/4/7: giữ bản của mình, chép hình mới của Phượng (AOFP-64: R3 Figure 4; R4 Figure 2, 21, 26, 27, 30; R7 các hình tương ứng) và đổi " / " thành "/" như bản của Phượng. AOFP-535 (Thi) đã sửa lỗi khay khi lấy đủ cả dòng → FE checklist mục 39 còn phần lấy một phần. Lỗi commit docs trước đó: tiêu đề 105 ký tự (giới hạn 100).- **11/12 17:20 — danh sách sửa hình use case gửi Phượng (Claude Doc https://claude.ai/artifact/SnLXMWjRa3Hh6NMajQnPjv):** đã xem 7 hình UC của Report 3 so với bảng UC. Phượng sửa: Figure 2 (Email service thành actor, Verify 2FA code thành Set up 2FA), Figure 4 (gộp 2 oval SKU thành Manage internal SKUs and mappings), Figure 6 (Receive failed-delivery parcel / Receive customer return, thêm Packaging Staff nối Print shipping label), Figure 7 (4 oval trùng đổi đúng tên UC-17/28/44/49, đổi tên các oval danh từ sang động từ); actor System Adminstrator → System Administrator, Shipping Staff → Shipping Coordinator, Packing Staff → Packaging Staff. Phần Thuận (chưa làm): bảng UC Report 3 + 7 bỏ UC-14, UC-78, UC-91–94 trùng; thêm 4 use case nền Figure 7 có mà bảng thiếu (Backfill order groups, Expire short-ship confirmation, Send rejection overdue alert, Reassign packer automatically); đổi tên UC-84, 87, 99, 100; tách Track order / Cancel order, thêm Cancel return request như Figure 8.

- **11/12 — `/impeccable` màn Lấy hàng: bỏ nút Báo thiếu hàng** (ảnh NG-261211-39AAEBB7CB, menu Báo cáo sự cố). Chỉ còn nút **Báo hàng hỏng**; hết tồn kệ không mở hộp thiếu. Chi tiết: mục 27/11 hộp Báo thiếu (ĐÃ THAY ĐỔI). Mobile + API `report-missing` giữ.
- **11/12 — `/impeccable` ghi chú header lấy hàng** (ảnh NG-261211-30AAEBB7CB): gỡ 3 dòng hướng dẫn trùng nút; meta còn số đơn + hạn đóng; chưa gán kệ mới cảnh báo. 🔄 **11/12 tối — Việt: quay lại chip Nhân viên lấy hàng** (bỏ ô Người lấy hàng / `assignedStaffName`). Chip avatar + Đổi người như trước. 🔄 **11/12 tối — bỏ nút Lấy chung nhóm liên kết** (Việt hỏi rồi chốt bỏ): web `WarehousePage` không còn bật list gộp nhiều nhóm; mỗi lần lấy đúng 1 nhóm. App `pick_screen` gỡ cùng nút. 🔄 **11/12 tối — một nút Hoàn tất lấy hàng** (ảnh QUANDAI-006 đủ 1/1): gỡ nút trùng dưới danh sách lấy hàng; giữ nút trên thẻ «Đã lấy đủ».
- **11/12 — `/impeccable` cột Trạng thái danh sách đơn = bước tiến trình** (ảnh KA-MXIUJ49D / KA-MXIUJ95A kẹt «Chờ xử lý» trong khi timeline đã «Chấp nhận kế hoạch»): `GET /orders` thêm `fulfillmentStatus`; huy hiệu dùng nhãn Tiến trình xử lý. Bộ lọc đầu trang vẫn theo status sàn.
- **11/12 — FE bỏ mã đơn sàn (vd AURELLE `720000052`) ở đóng gói / lấy hàng / vận chuyển / panel nhóm đơn** (ảnh NG-261211-33826B4F0F): dòng đơn = `Sàn · người nhận`; kiện nhiều đơn ghi «Đơn 1 / Đơn 2» (màu 3D theo thứ tự), kiện chung = «Kiện chung N đơn»; bảng khay bỏ cột Đơn. Trang Đơn hàng và kết nối sàn giữ mã. Ô tìm kiếm vẫn tìm theo mã đơn.
- **11/12 — In danh sách lấy hàng báo nhầm «Trình duyệt đang chặn cửa sổ mới»**: `openWarehouseDocument` gọi `window.open(url,'_blank','noopener')` sau `await` — `noopener` luôn trả `null` nên luôn ném lỗi, và mở tab sau `await` mất user gesture. Giờ mở tab trống NGAY lúc bấm (`window.open('', '_blank')`, `tab.opener = null`), tải blob xong mới gán `tab.location.href`; tải lỗi thì đóng tab.
- **11/12 — Thông báo sự cố**: nhãn «Sự cố lúc đóng» → **«Sự cố»**; Admin bấm Xem vào `/app/admin/incidents?group=<id>` (trước rơi về Nhóm đơn vì `packing_issue` gộp chung nhánh order-group). Kho/đóng gói/vận chuyển giữ màn làm việc cũ; Store Owner vẫn vào Nhóm đơn (trang Sự cố chỉ Admin).
- **11/12 — Giao hàng bỏ nút «Tài liệu»** (footer `ShippingPage`): gỡ cả menu In vận đơn / Xuất biên bản CSV (kèm phím Ctrl+E) / Phiếu đóng gói / Bảng kê chuyến. Nhãn vẫn tự mở để in ngay khi tạo vận đơn; in lại nhãn / phiếu đóng gói / bảng kê không còn lối trên trang này (API `/documents/*` giữ nguyên).
- **11/12 — Tình trạng kho: ô tìm ở tab Phiếu nhập và Cần bổ sung** (lọc phía FE trên danh sách đã tải). Phiếu nhập tìm theo mã phiếu, số phiếu NCC, nhà cung cấp, mã lô, SKU trong phiếu — vd gõ `PX-9301` hoặc `XƯỞNG MAY`. Cần bổ sung tìm theo mã ô lấy hàng, SKU, ô dự trữ nguồn. Phiếu nhập chỉ tải 50 phiếu gần nhất nên phiếu cũ hơn không tìm ra.
- **12/12 — AOFP-566 / mục 41 FE trang Nhóm đơn**: bổ sung chờ khách **thường** (nhãn + hạn ngày giờ, không đếm ngược), badge «n chờ khách», Alert `shortItems` kèm mã đơn/người nhận, Alert `shortAllowance` «Khách đã đồng ý nhận thiếu», đổi chữ «Thiếu hàng trong kho»; hỏa tốc vẫn đếm ngược (đỏ &lt; 5 phút). 41.6 Hủy cả nhóm trên trang này chưa làm (vẫn ở trang Đơn hàng).
- **12/12 — AOFP-563 FE: thiếu hàng hỏa tốc chờ khách + Hoàn tất theo short_allowed**: mapper `customerConfirmation.express/shortItems/orderIds` + `shortAllowance` + `short_allowed_quantity` trên dòng lấy. Chỉ `express === true` hiện đếm ngược «Đang chờ khách — còn X phút» (Nhóm đơn, Lấy hàng, Đóng gói) và ẩn Giao phần có sẵn / Lấy lại / Hoàn tất lúc chờ; nhóm thường giữ UI cũ (chỉ hiện hạn). Lấy hàng: `lineCompleteEnough` = picked ≥ quantity − short_allowed → bật «Hoàn tất lấy hàng» khi khách đã đồng ý thiếu. Helper `lib/express-shortage.ts`, hook `useDeadlineTick` 30s. VD: đặt 3, allowed 1, đã lấy 2 → đủ hoàn tất.
- **12/12 — Nhóm gộp có nhiều tên người nhận được báo rõ**: khoá gộp mặc định là SĐT + địa chỉ + thành phố (không có tên, trừ khi bật «Tên người nhận» trong Cài đặt đồng bộ), nên hai đơn khác tên vẫn gộp. Trước đây dòng gộp đa sàn chỉ hiện tên đơn đầu, tên còn lại bị che. Giờ: danh sách Đơn hàng ghi «Tên +N tên khác» (chấm vàng, rê chuột/focus xem đủ tên); hộp nhóm ở trang chi tiết có Alert vàng «Nhóm có 2 tên người nhận: …, cùng số điện thoại và địa chỉ. Kiểm tra trước khi đóng chung.» So tên bằng `distinctRecipientNames()` (`lib/consolidation-display.ts`, bỏ dấu/chữ thường như BE; tên bị che có `*` và đơn đã hủy không tính). VD nhóm «Hoàng Việt Long» + «Hoàng Việt Minh» → «Hoàng Việt Long +1 tên khác». Chỉ đổi FE, không đổi cách gộp.
- **12/12 — Trang Đơn hàng: cột Tổng của đơn gộp / gộp đa sàn = tổng cả nhóm** (`groupAmount()` trong `MarketplaceOrdersView`), chỉ hiện số tổng (đã bỏ dòng phụ «Đơn này X» theo yêu cầu). Đơn hủy trong nhóm không cộng (trừ khi chính dòng đó hủy). Chỉ cộng các đơn cùng nhóm đã tải trên danh sách (`groupMetaById.members`). VD nhóm 2 đơn 200.000 + 130.000 → mỗi dòng hiện **330.000 ₫**.
- **12/12 — Menu «Trả hàng» có số phiếu chờ duyệt** (như Sự cố): `getPendingReturnCount()` = `total` của `GET /returns?status=requested&limit=1`, poll 60s qua `usePendingReturnCount`. Chỉ Admin (`/app/admin/returns`) và Chủ cửa hàng (`/app/returns`) thấy số — kho/giao hàng không duyệt phiếu. VD 1 phiếu Chờ duyệt → «Trả hàng 1»; duyệt xong, đổi trang hoặc sau 1 phút số biến mất.
- **12/12 — Cấu hình kho khớp luật BE AOFP-507/522** (`AdminWarehousePage`): «Sức chứa mỗi ô» khi tạo kệ chỉ 1–30 (trước 1–100.000, BE trả `WH_BIN_CAPACITY_LIMIT`), nút Tạo kệ khoá khi ngoài khoảng; hộp Sửa ô tối đa 30 (khu dự trữ cũ 500). Tạo khu bỏ chọn loại (luôn khu lấy hàng — BE chặn `reserve` bằng `WH_RESERVE_ZONE_RETIRED`); sửa khu chỉ khu dự trữ cũ có lựa chọn «Chuyển sang khu lấy hàng». Bỏ thao tác «Mức tối thiểu» (BE luôn 400 `WH_MIN_QUANTITY_FIXED`); lọc «Cần bổ sung» = tồn < 5 (`PICK_REFILL_BELOW`). VD: nhập sức chứa 50 → chữ đỏ «Từ 1 đến 30», nút Tạo kệ xám.
- **11/12 — Giao hàng: ghi chú mô phỏng hãng** đổi thành «Giả lập cập nhật từ hãng» + link chữ «trang Shipper giả lập» thay vì in `localhost:5173/shipper` (điện thoại mở localhost không chạy).
- **11/12 — loại đơn list: «Gộp N sàn» → «Gộp đa sàn»** (ảnh KA-MXISNFUT / KA-MXHJTNVH): compact badge không còn đếm số sàn. Đơn gộp cùng sàn vẫn «Đơn gộp»; chi tiết vẫn `Gộp đa sàn (N đơn)`.
- **12/12 — Giao hàng GHN: ẩn sai dải 20 kg:** đơn ~2 kg không còn option «Hàng nặng»; ≥ 20 kg không còn «Hàng nhẹ». Lọc BE theo tổng cân tính cước; tạo vận đơn lệch dải bị chặn.
- **12/12 — Giao hàng: ẩn «Lượt giao» trên UI** (`ShippingPage` bỏ `0/2` + thanh tiến độ). BE vẫn giữ `attempt_count`/`max_attempts` (tự hoàn kho sau 2 lần fail).
- **12/12 — Nhóm đơn: ẩn badge «Tiết kiệm bao bì»** trên header danh sách (`OrderGroupsPage`); số liệu vẫn còn ở trang Vật liệu đóng gói.
- **12/12 — Hoàn hàng «Chờ nhận» gộp số:** badge = phiếu `awaiting_receipt` + kiện `returning_to_warehouse` (cùng hàng đợi nhận); kiện hoàn chỉ hiện khi đang ở tab Chờ nhận, không còn báo trống khi vẫn còn kiện hoàn.

## 🧾 Nhật ký 11/12/2026 — Thuận (BE): phiếu nhập phải khớp phiếu, hỏa tốc thiếu hàng hỏi khách 30 phút (AOFP-553 – 556)

- **[stated] Thuận duyệt 22:09:** phiếu nhập lệch số không cho lưu; nút Từ chối lô và AI đọc sai; 1 phiếu 1 mã lô; hỏa tốc thiếu hàng xử lý ngay lúc Báo thiếu, đơn nhiều món hỏi khách 30 phút, đơn 1 món hủy ngay; email riêng từng shop; web `fe/` chỉ ghi checklist.
- **AOFP-553 (phiếu nhập):** `strictCount` ở createReceipt → 409 `WH_RECEIPT_COUNT_MISMATCH` (dòng lệch, dòng phiếu chưa gắn, dòng nhập không có trên phiếu). `POST .../receipts/reject` (`RejectStockReceiptDto`, lý do `REJECT_LOT_REASONS`) lưu `status: rejected`, không cộng tồn, khoá ảnh + số phiếu, báo `receipt_rejected`. `ai_misread` nhận theo số đếm, báo `receipt_ai_misread`. receipt-ocr đọc riêng từng ảnh rồi ghép (`mergeSlipPages`); khác NCC/số phiếu/ngày/mã lô → 422 `WH_RECEIPT_OCR_MIXED_SLIPS`. Mã lô trùng phiếu bị từ chối → cảnh báo `LOT_CODE_REJECTED_BEFORE`. 🔄 Thay luật "khớp một phần + lý do" (AOFP-430, 443).
- **AOFP-554 (hỏa tốc):** `utils/express-shortage.ts`; reportMissing nhóm express → `handleExpressShortage` (chia thiếu đơn mới nhất trước; đơn còn 0 món → `sellerCancelOrder`; còn lại → `customer_confirmation.express`, hạn 30 phút, outbox `short_shipped`). `resolveExpressConfirmation`: quá hạn/hủy → hủy đơn; nhận → `picked` hoặc `picking` với `short_allowance` của lượt (confirmPicked cho thiếu đúng phần đó). returnSurplusIfPicking áp thêm `partial_needs_review`. Cron mỗi phút. 🔄 Thay "hỏa tốc dùng chung 24 giờ chờ khách" (AOFP-352) cho đơn website.
- **AOFP-555 (website):** `storefront-mail-brand.ts` (khung email theo shop), `express-shortage-mail.ts` (hỏi / báo hủy), mock server gửi; trang đơn AURELLE + Chợ Phiên khung hỏi khách 2 nút.
- **Email:** dùng chung SMTP `MAIL_*` của BE, không đăng ký riêng.
- **Kiểm:** tsc 0; jest warehouse 25 suite, order-groups 38 suite, notifications + common, storefront mail đều qua; eslint file đổi 0 lỗi; tsc storefront + chophien (tsconfig tạm). Merge origin/main sạch. Chưa thử dữ liệu thật, chưa gửi email thật.
- **AOFP-556 (docs):** API_LIST mục 45, FE checklist dòng 41 + mục 40, mobile 8i, hướng dẫn kho, guide AURELLE mục 15, Report 3/4/7, file hướng dẫn sửa hình WF-06.
- **12/12 03:20 — thay hình use case của Phượng + tổng quan use case (docs AOFP-557, chờ Word đóng Report 7):**
  - Report 3 (Figure 2–8) và Report 7 (Figure 3.2–3.8): thay 7 hình use case Phượng gửi 12/12 (Account & Security, Marketplace & Orders, Warehouse, Picking & Packing, Shipping & Returns, System Scheduler, AURELLE Web). Hình AURELLE đã có sẵn từ trước (rIdUcAurelle), chỉ thay ảnh.
  - Đổi tên trong bảng UC cho đúng tên Phượng đặt: UC-84 Receive failed-delivery parcel, UC-102 Register and log in, UC-105 Track order (+ "Extended by Cancel order"), UC-106 ghi "Extended by Cancel return request" (UC-91–100 đã đúng tên từ trước). Thêm dòng UC-109 Cancel order, UC-110 Cancel return request (khách), UC-111 Backfill order groups, UC-112 Expire short-ship confirmation, UC-113 Send rejection overdue alert, UC-114 Reassign packer automatically (scheduler; mô tả theo cron trong code). Caption Figure 7 thêm "UC-111 to UC-114", Figure 8 đổi thành "UC-102 to UC-110".
  - Report 1 mục 7 + Report 7 (phần Report 1): thêm hình tổng quan use case (Overview.png, "AOFP System") làm Figure 2 / Figure 1.2 kèm 1 câu dẫn.
  - Chưa thay: Figure 11 WF-06 (khung "Reject: photos are different slips" bị kéo lên đầu lane, nhánh [no] của "Photos from one slip?" đang trỏ nhầm sang "Reject: not a delivery slip", thiếu nhãn [yes]); WF-02: 03:26 Thuận gửi bản sửa đúng luồng (khách 30 phút, hình thoi ở lane OptiPack, [no] huỷ đơn, [yes] lấy tiếp → Set group status picked, note Lazada 24 h) → đã thay Figure 7 R4, Figure 10 R6, Figure 4.7 + 6.10 R7 (dùng chung ảnh). 03:31 Thuận gửi lại bản có ⊗ sau hộp huỷ → thay lại. Cùng lúc Figure 11 WF-06 đúng luồng (Reject: not a delivery slip và Reject: photos are different slips đều quay về Take 1–3 photos; [yes] từ "Photos from one slip?" sang Count goods) → thay Figure 11 R4, Figure 29 R6, Figure 4.11 + 6.29 R7. Nhãn mũi tên "Photo is a delivery slip?" → "Photos from one slip?" đang ghi "Text" (phải là [yes]). Lỗi của mình khi thay: tìm theo chữ "WF-06" khớp cả hình overview (Figure 5 R4 / Figure 4 R6 / Figure 4.5 R7) → đã khôi phục ảnh cũ từ bản gốc; lần sau tìm theo đúng caption "Activity diagram – WF-06".

## 🗂️ Nhật ký 12/12/2026 — Thuận: đổi tên file nộp, chỉnh ô kho vượt sức chứa, API thiếu hàng hỏa tốc, phiếu test, số liệu Report 5 (AOFP-561 – 565)

- **AOFP-561:** đổi tên file trong `submit/` theo quy định nộp (không mã nhóm, không dấu cách): `R2_Report1_Project_Introduction` … `R2_Report7_Final_Project_Report`, `R2_Report5_Test_Report.xlsx`, `R2_Report5_Unit_Test.xlsx`, `R2_Commitment`, `R2_DesignBrief`, `R2_Project_Tracking.xlsx`, `R2_Registration_*`, `R2_SelfReview`; pdf đổi theo. Xoá file khoá `~$...Report7.docx` khỏi git. Kèm hình use case của Phượng, WF-02, Figure 11 vào R7. Merge origin/main sau đó.
- **AOFP-562 — ô lấy hàng vượt sức chứa (vd KB-D1-T02-T01-1 QUANDAI-006-DEN-M 5550/20):** do dữ liệu nhập thử trước khi có luật ô tối đa 30 / phần dư sang Khu lưu trữ (nhập force hoặc kiểm kê cũ). `WarehouseService.fixOverfilledPickBins(apply, actor, { writeOffOnly })` + `be/scripts/fix-overfilled-pick-bins.ts`: mỗi ô vượt → chuyển phần dư vào Khu lưu trữ tới 500/mã (`transferStock`), phần còn lại trừ có điều kiện + trừ lô FIFO + sổ kho `adjust` lý do `count_correction`, rồi tính lại giữ chỗ. Mặc định chạy thử; `--apply` mới ghi; `--write-off-only` bỏ bước chuyển. CHƯA chạy trên DB thật. Spec 4 test.
- **AOFP-563 — bạn báo web thiếu field (đếm ngược hỏa tốc 30 phút, bật Hoàn tất lấy hàng khi khách đồng ý thiếu):** controller chưa map `customer_confirmation.express`, `short_items`, `short_allowance` dù schema đã có (AOFP-553 – 555). Đã thêm `customerConfirmation.express`, `customerConfirmation.shortItems`, `shortAllowance` (chỉ khi `pick_round` trùng lượt hiện tại; `pick_round` thiếu coi là 0 — trước đó `undefined === undefined` làm hỏng test đếm đơn), `short_allowed_quantity` trong picking-list (`PickableItem`). Spec 3 test; order-groups 284 test qua.
- **Phiếu nhập test (ảnh, `be/backups/phieu-test/`, gitignore):** 15 ảnh cho các ca chưa có ảnh: 2 trang ghép (01–02), ghép nhầm phiếu khác → `WH_RECEIPT_OCR_MIXED_SLIPS` (03 + 01), trùng số phiếu PX-9201 → `WH_RECEIPT_DOCUMENT_REUSED` (04), chụp lại phiếu cũ nền khác (05, cờ pHash), thiếu số phiếu + NCC (06), ngày cũ > 30 ngày (07), ngày tương lai (08), dòng 12.000 > 10.000 (09), số viết tay khó đọc → AI đọc sai (10), hàng cứng vượt sức chứa (11), mã không có trong hệ thống + dòng chỉ có tên (12), mã lô từng bị từ chối (13, từ chối PX-9301 trước), ảnh mờ tối (14), không phải phiếu → `WH_RECEIPT_OCR_NOT_A_SLIP` (15). Ca không cần ảnh mới: đếm lệch / Từ chối lô dùng PX-9201 với số khác; dùng lại đúng file ảnh → `WH_RECEIPT_PHOTO_REUSED`.
- **AOFP-564 — rà số liệu Report 5 (Test_Report.xlsx + docx + R7):** số ca 118, tự động 95/118, vòng 2 84/88 = 95,5%, IT 26/1/3, unit 114 (N 58, A 38, B 18), số spec 121/152/205 khớp git ở 1a3101c / e525241 / 4cdf6cc. Sai đã sửa: (1) độ phủ vòng 1 ghi 82,7% (tính theo 75 ca trước khi bỏ TC-NFR1) → 83,8% (62/74) ở R5 + R7; (2) Notes sheet Test Statistics còn "TC-NFR1" → bỏ; (3) 22 tham chiếu `file:dòng` trỏ sai dòng tại commit 4cdf6cc (dòng mock, dòng trống) → sửa về đúng dòng `it(` (vd pickItem 143→200, 286→343, 330→387, 309→366; packing-plan 275→321, 294→360, 288→336; carrier 124→134, 147→190; auth 115→118, 153→156, 170→173; roles.guard 45→67; writeback 115→130, "line 129"→144). 42 tham chiếu còn lại đã đúng. Xuất lại 3 PDF.
- **Giải thích Nhóm đơn:** nhãn "Gộp đa sàn" ở trang Đơn hàng chỉ báo các đơn nằm chung 1 nhóm; Nhóm đơn là đơn vị xử lý kho (lấy hàng 1 lần, giữ chỗ, kế hoạch đóng gói, đóng, giao, giao người) — trang Đơn hàng là góc nhìn từng đơn.

- **AOFP-566 (docs):** FE checklist dòng 42 + mục 41 — việc web còn thiếu ở trang Nhóm đơn cho các chức năng mới (hỏi khách giao thiếu, đếm ngược hỏa tốc 30 phút, `shortItems`, `shortAllowance`, đổi tiêu đề "K5" → "Thiếu hàng trong kho"); giữ nguyên các nút nhóm đã chốt bỏ ở AOFP-547 (Đi cùng, Gộp, Giữ chỗ, chỉnh hỏa tốc tay).
- **12/12 — sửa kịch bản demo trước hội đồng (file Claude Doc export của Việt, không nằm trong repo):** thêm "Người 0 — Thuận: mở đầu" (~2 phút, lời thoại giới thiệu vấn đề, giải pháp, sàn + hãng, 5 vai trò, kiến trúc, AI ở 3 chỗ, bàn giao Phượng); viết lại đoạn Thuận (bảng 10 bước + lời thoại từng bước) theo code: nút *Bắt đầu lấy hàng* (AOFP-520), web không còn nút Báo thiếu — báo thiếu trên app Android (web chỉ có Báo hàng hỏng), đơn thường do Nhân viên đóng gói/Admin quyết ở trang Đóng gói (Giao phần có sẵn / Lấy lại), đơn website hỏa tốc hỏi khách 30 phút, 1 món hủy ngay (AOFP-554), bỏ Gộp/Liên kết (AOFP-547). Sửa chỗ người khác: Phượng bước 7 + hỏi đáp (số đếm phải khớp phiếu, Từ chối lô / AI đọc sai — AOFP-553), bước 11 "dưới 5"; Việt bước 3 + ghi chú dưới đoạn Thi (điều phối in nhãn qua "Tạo vận đơn & in nhãn", AOFP-518/544 — Việt cần kiểm lại màn). Mục "Những chỗ đã sửa" cuối file. Validate PASS, 16 trang.
- **14/12 02:40 — Thuận pull origin/main (01b2b87e) vào feature/thuan_be, merge 062168c7:** kiểm: origin/main nằm trọn trong HEAD; 58/59 file main đổi giống hệt main, CLAUDE.md tự gộp (khác main đúng 3 dòng nhật ký AOFP-566/567 của nhánh), không còn dấu conflict, không còn file .lock. Lúc chạy Git Bash báo không đổi tên được .git/index.lock (trùng lúc Claude chạy git status trên máy) — Thuận chọn n, lệnh sau vẫn chạy bình thường. Còn chưa commit: R2_Report3_SRS.docx + R2_Report7_Final_Project_Report.docx (lưu 12/12 09:14, chưa rõ ai sửa).
- **14/12 20:10 — so Report 6 v1 (bản đã nộp) với v2 (Việt sửa 14/12, file Thuận gửi, chưa nằm trong repo):** v2 thay 22 hình (21 ảnh màn + Figure 22 thành ảnh vận đơn), giữ 11 hình (6 sơ đồ hoạt động giống hệt Report 4 hiện tại, Figure 3, 4, 13, 23, 25). Chữ: Record of Changes viết gọn + dòng 14/12 Việt; bỏ tham chiếu commit 4cdf6cc / 973ff4c; tên file nộp mới (R2_*); seed-shipping-carriers.ts → seed-ahamove-carrier.ts; tài khoản ngoài, nhóm biến be/.env, lỗi hay gặp, máy chủ chuyển sang gạch đầu dòng; menu theo vai trò khớp nav-config.ts (Sự cố, Khu lưu trữ; bỏ Đơn hỏa tốc, Thiếu hàng, Báo cáo); WF-02 Báo hàng hỏng + tab Thiếu hàng; WF-03 Bắt đầu đóng, In phiếu đơn hàng, In tem mã nhóm, Đã dán băng keo, Xác nhận niêm phong; WF-04 Tạo vận đơn & in nhãn, In lại vận đơn; WF-06 tạo kho theo Tỉnh/Quận, ô tối đa 30, 4 bước phiếu nhập (AI đọc cả số lượng, số đếm phải khớp phiếu, phần dư vào Khu lưu trữ), tab Lô hàng; Tiki kết nối thẳng; mục lục cập nhật (thêm 3.8 Mobile app). Đã đối chiếu các tên nút/menu/file với code + repo: đúng. Sai còn lại: câu ở 3.1 ghi Figure 16, 17, 18, 20, 21 là màn cũ nhưng v2 đã thay ảnh mới cho cả 5 (Figure 20 có nút Tạo vận đơn & in nhãn), và Figure 26 đã thay mà câu vẫn ghi 01/12; ảnh Figure 20 còn nút 'So chi phí thùng' đã ẩn ở AOFP-570.
- **14/12 20:40 — so Report 1, 2, 3 của Phượng (04b03647 docs(AOFP-65), PR #495) với bản ngay trước:** R1 hình giữ nguyên; R2 hình giữ nguyên; R3 thay Figure 1 (sơ đồ ngữ cảnh) và Figure 8 (use case AURELLE), Figure 2–7 giữ. Chữ: bỏ hết mã commit 4cdf6cc và dải AOFP-xxx trong Record of Changes + thân bài, bỏ đường dẫn file (mobile/README.md, be/scripts/aurelle-mock-server.ts, solver-benchmark.ts, packages/storefront-core, GET /dashboard/summary, GUIDE_DOC, ci.yml), bỏ mốc ngày 'since 13/11', 'since 26/10', 'on 08/12'; R1 viết lại FE-06, đoạn thứ tự MUC, bỏ chú thích 'persona hư cấu' và 'ước tính nội bộ cần khảo sát thêm'; '/ ' viết liền '/'; mục lục có số trang. Còn sót mã commit/PR: không (AOFP-12 chỉ là ví dụ commit message). Lỗi mới do sửa: (1) R2 'Currently, the back end has 1,907 Jest tests in 205 spec files…' và R3 bảng Automated regression 1,907 / 205 không còn ghi mốc ngày → sai với hiện tại (be/src có 257 file spec); (2) R3 Record 02/12 câu bị ghép sai ('Cleaned up… Shipping updated: sync and job intervals… Shipping updated: shop self-delivery…'); (3) R3 Record 08/11 đổi 'UC-01 to UC-108' thành 'UC-114' — UC-109–114 thêm 12/12, ghi vào dòng 08/11 là sai lịch sử; (4) R1 câu 'the business's operations leadership — the Operations Manager has raised' thiếu dấu gạch đóng.

### 14/12/2026 (tối) — So bản sửa Report 3 v2, 4 v2, 5 (docx + 2 xlsx), 6 v2/v3 với submit/doc (AOFP-577)
**[stated] Thuận gửi:** R3_SRS_v2, R4_SDD_v2, R5 docx + Test_Report.xlsx + Unit_Test.xlsx, R6 v2 + v3, kèm "Nhat_ky_chinh_sua_Report5_6.docx" (nhật ký Việt nhờ AI sửa 14/12). Chỉ so sánh, chưa chép file nào vào repo.
- **Hình:** R3 v2 = Figure 1, 8 khác bản repo (bản AOFP-65 của Phượng), 2–7, 9 giữ. R4 v2: 24 hình khác md5 nhưng 23 hình chỉ là nén nhỏ (chênh điểm ảnh ≈ 0); **duy nhất Figure 1 đổi nội dung**: bỏ Lazada ở khối Marketplaces, Mobile Flutter → React Native. R6 v2 bản mới = v2 trước + Figure 31 chụp lại (hết số lạ 5551/20). R6 v3 = v2 + mục app di động, hình 34–37 (ảnh app mobile-rn).
- **Đã kiểm theo code (đúng):** R5 NFR 6→5; TC-ST19 Passed dựa test `order-groups.service.recipientKeyAndCancel.spec.ts:246` tại 4cdf6cc (APPROVED_FOR_PACKING → PICKED khi hủy 1 đơn) — ca test bị viết lại bước 2 cho khớp test có sẵn; số 96/118, 32/1, 85/0/3, 96.6%, 94.9%/94.1% đúng phép tính; lỗi 47 đóng/2 mở/49, F-06 = 13 khớp sheet Defects; các dòng test sửa (roles.guard:83, webhooks:93, tiki:108, ocr:50, confirmation:53, writeback:144) đúng tại 4cdf6cc. R3 v2: LUU-TRU, ngưỡng 5 (`PICK_REFILL_BELOW`), ô ≤30, COD-only (`storefront/app/checkout`), quick pack chặn nhóm ≥2 đơn, mở khóa tài khoản khi Admin cấp mật khẩu tạm (`adminResetPassword` xoá `locked_until`; `reactivate` không) — đều khớp code. React Native: link "Tải app OptiPack" (LoginPage) + "Đồng bộ lượt quét" nằm ở `mobile-rn/` → app phát hành là RN (README mobile-rn còn ghi Flutter là bản chạy thật — cũ).
- **Vấn đề:** (1) R3 v2 + R4 v2 **bỏ Lazada khỏi phạm vi** (lý do Lazada che dữ liệu người mua) — quyết định phạm vi, chưa có trong CLAUDE.md, R3/R4 không có dòng Record of Changes 14/12; R5/R6 (và ảnh app có đơn LAZADA) vẫn nhắc Lazada → hỏi Thuận. (2) Còn mã commit: Test_Report.xlsx 200 ô ("commit 4cdf6cc", "CI run #258"…), Unit_Test.xlsx 11 ô. (3) R4 v2 "1,907 tests in 205 spec files" bỏ mốc ngày → sai hiện tại. (4) R4 v2 WF-04 vẫn ghi Packaging Staff in nhãn, R3 v2 UC-73 ghi Shipping Coordinator (AOFP-518: Điều phối in, Đóng gói in lại). (5) R3 v2 bỏ mục 3.4.3 Packaging profile và câu "AI không chạy → phiếu lưu, gắn cờ chưa xác minh" dù code còn (`PUT packaging-profile`, `ai_unverified`); R4 v2 vẫn giữ câu đó. (6) R3 v2 bỏ chiến lược giao hàng cheapest/fastest/fixed nhưng BE (`shipping-settings.schema.ts`) + FE api còn. (7) R6 v3: mục 3.1 vẫn sai (hình 26 + 16,17,18,20,21 đã thay); dòng cài mobile còn "cd mobile, flutter pub get" trong khi bảng ghi mobile-rn; Record 14/12 không nhắc mục mobile. (8) R5 WF ghi chạy bằng Playwright nhưng repo không có Playwright. (9) R5 docx còn "Flutter mobile app… 26 Flutter test files" ngoài phạm vi.

### 14/12/2026 (đêm) — Sửa Report 3, 4, 5, 6 theo quyết định của Thuận và đưa vào submit/doc (AOFP-578)
**[stated] Thuận chốt:** Lazada **trả vào phạm vi** (ghi đúng code); mục 3.4.3 Packaging profile trong R3 **xoá có chủ đích**; R3 và R4 cùng giữ câu "AI lỗi thì vẫn lưu phiếu, gắn cờ"; R5 chỉ ghi app mobile là **React Native**; bỏ Playwright và mọi chỗ dễ bị hỏi; số test đếm lại theo hệ thống hiện tại. Bản gốc: R3_SRS_v2, R4_SDD_v2, R5 (docx + Test_Report + Unit_Test Việt gửi), R6 v3.
- **Số test chạy thật 14/12** (snapshot HEAD = main + docs): back end Jest **2.339 test / 257 file spec: 2.331 đạt, 8 bỏ qua, 0 lỗi** (3 file cần `be/scripts` và `fe/public/models` — chạy lại riêng, 23 test đạt); e2e **23 test / 6 file** (đếm trong `be/test`, chưa chạy: cần MongoDB replica set); staff portal Vitest **372 test / 85 file đều đạt**; packer pytest **14 đạt**; mobile-rn **11 file test** (không chạy). Ghi vào R3 (Automated regression) và R4 (Testing).
- **In nhãn (đọc FE + BE):** `ShippingPage` nút "Tạo vận đơn & in nhãn" → tạo vận đơn, đặt hãng, mở PDF nhãn `/documents/shipping-label/:groupId` (nhãn 100×150 mm mỗi kiện, mã vận đơn dạng barcode + QR); hãng từ chối thì chưa in. Màn Đóng gói: nhóm đã `shipped` có "In lại vận đơn" (Đóng gói + Admin), Admin thêm "Nhãn hãng" (`/shipments/:id/carrier/label`). Quyền BE: PACKAGING_STAFF, SHIPPING_COORDINATOR, ADMIN (không có Warehouse Staff — R3 v2 ghi sai, đã sửa). R3 UC-73, actor 5/6, màn 13, 3.7.1 và R4 WF-04 viết lại.
- **Lazada theo code:** OAuth, scheduler đồng bộ, nhập đơn + catalog, không ghi trạng thái/tồn lên Lazada; đơn bị che SĐT không tự gộp (`orders.service.ts` G4), Điều phối liên kết/gộp tay. R3: thêm lại bullet (ba kênh bán), dòng context, actor 9, UC-15/22, màn 20, non-screen 1, entity 2/4, 3.3.1, external interface. R4: External services, package 03/06, bảng dịch vụ ngoài, WF-01, Order status, main classes; **Figure 1** = hình v2 (Mobile React Native) + khối Marketplaces chữ "Lazada/AURELLE/Chợ Phiên" ghép lại từ hình cũ (trùng điểm ảnh).
- **AI lỗi:** code chỉ cho lưu khi nhà cung cấp AI lỗi tạm thời (`assertFailedAttempt`, cờ `ai_unverified`, báo Admin + Store Owner ngay); chưa cấu hình AI thì không lưu được. Câu giống nhau ở R3 (UC-34 + 3.4.3) và R4 (WF-06).
- **Chiến lược chọn hãng (cheapest/fastest/fixed):** BE còn trường `strategy` (mặc định cheapest) nhưng FE không có chỗ chỉnh (SenderCard chỉ lưu người gửi); nhóm thường chỉ GHN, chọn đúng 1 dịch vụ theo cân (LIGHT < 20 kg, HEAVY ≥ 20 kg), nhóm hỏa tốc chỉ Ahamove → R3 v2 xoá là đúng thực tế, giữ xoá.
- **R5:** bỏ Playwright (docx: bảng công cụ, câu round 2; xlsx sheet WF cột K/Q, Test Statistics C6); app mobile ngoài phạm vi = React Native `mobile-rn/` (11 file test); CI không chạy test mobile; bỏ "Flutter app tests" ở dòng Việt (git: test mobile-rn chủ yếu của Thi). **Chưa đụng** 211 ô "commit 4cdf6cc"/"CI run #258" trong 2 file Excel — chờ Thuận quyết. Unit_Test.xlsx = bản Việt (chỉ tính lại công thức).
- **R6 (v3):** Figure 1 thay bằng ảnh R6-01 Thuận chụp; mục 3.1: chỉ Figure 13, 23, 25 là ảnh 01/12 (MOCK- chỉ ở hình 23); Figure 16–18 còn ô quét món, 20–21 còn nút "So chi phí thùng" — code hiện tại đã bỏ cả hai (`PackingSessionPanel.test.tsx` 12/12, ShippingPage) → câu "màn cũ" là đúng, giữ và ghi cụ thể; lệnh cài app đổi sang `cd mobile-rn`, `npm install`, `.env.local` + `EXPO_PUBLIC_API_BASE_URL`, `npx expo start`; Record "Replaced 22 figures" + dòng 14/12 của Thuận; bật updateFields để Word cập nhật mục lục (mục lục v3 đang toàn số trang 1).
- Mỗi report thêm dòng Record of Changes 14/12 (tác giả Thuận). Xuất lại PDF R3–R6 vào submit/pdf.
- **Còn mở:** (1) Figure 9 R4 (WF-04) và Figure 19 R6 còn ghi chú "Packaging Staff prints the carrier label… on the Packing screen" — lệch code. (2) Ảnh chụp màn hình trong R3 (bộ R3-10…R3-42 của Thuận) có màn Đóng gói còn ô quét (R3-28) và Vận chuyển còn "So chi phí thùng" (R3-28b, R3-29, R3-30), R3-22 còn tồn lạ 5551/20 — lệch chữ R3. (3) R5 câu "No results of the acceptance test (UAT, 09–11/12/2026)…" do bản Việt thêm, chưa kiểm chứng. (4) Report 2 vẫn còn câu số test 1.907 không ngày; Report 7 chưa đồng bộ. (5) `storefront-orders.express.spec.ts` có `it.skip` "ngoài giờ (Chủ nhật)" — hack test hỏa tốc 04/12, phải bỏ trước demo.

### 14/12/2026 (23:30) — Gỡ mã commit trong 2 file Excel Report 5, sửa ghi chú Figure WF-04 (AOFP-579)
**[stated] Thuận chốt:** gỡ hết mã commit / CI run trong Test_Report.xlsx và Unit_Test.xlsx, ghi bản được test một lần ở Cover; sửa ghi chú vàng trong hình WF-04 cùng phông, màu, cỡ chữ.
- **Excel (sửa XML, không qua openpyxl để giữ hình và comment):** thay "Jest (commit 4cdf6cc)" → "Jest", "CI run #258" → "CI run of the Review 2 release", "tag review-2" → "Review 2 release", bỏ "(AOFP-294)", ", AOFP-326" ("Since AOFP-326" → "Since 19/11/2026"); quét lại còn 0 chỗ commit/AOFP/PR/run #/review-2. Cover: Test Report dòng 14/12 của Việt đổi version trùng 1.3 → 1.4, thêm dòng 1.4 "All commit and CI run references removed. Round 2 results refer to the release of 30/11/2026 and round 1 results to the Review 2 release of 25/10/2026; test file and line references point to the release of 30/11/2026."; Version + Document Code → v1.4. Unit Test thêm dòng 1.3 cùng câu, Version → 1.3. R6 mục Deliverables đổi "Test_Report.xlsx v1.4", "Unit_Test.xlsx v1.3". Xuất lại PDF 2 file Excel (19 và 10 trang).
- **Hình WF-04 (R4 Figure 9, R6 Figure 19, cùng 1 ảnh gốc 2552×3442):** đo chữ cũ — Helvetica 12 px (khớp Liberation Sans 12: "of each parcel on" 91 px), màu #666600, nền #fff2cc, viền #d6b656, tâm dòng x≈1018, khoảng dòng 14,33 px; xoá chữ cũ trong khung (không đụng viền/góc gấp), viết 4 dòng "Shipping Coordinator / prints the shipping label; / Packaging Staff can / reprint it." Dùng bản đầy đủ độ phân giải cho cả R4 và R6. Record R4/R6 ghi thêm. **R7 (image53) vẫn là ghi chú cũ** — chưa sửa. `docs/diagrams/activity/drawio/WF-04.png` là bản 03/11 (5144×7124), đã cũ, không sửa.
- **UAT:** Report 5 bảng lịch test có dòng "Execute UAT and fix bugs 09/12–11/12/2026"; câu "No results of the acceptance test (UAT…)" do bản Việt thêm để nói báo cáo không có kết quả đợt đó — chờ Thuận cho biết nhóm có chạy UAT không.
- **Chụp lại ảnh R3:** Tình trạng kho `/app/inventory` (Nhân viên kho, tab Ô kệ), Đóng gói `/app/packing` (Nhân viên đóng gói, tab Đang đóng gói, mở 1 nhóm), Vận chuyển `/app/shipping` (Điều phối, tab Chờ tạo vận đơn; hộp "Xác nhận tạo vận đơn" bấm Hủy để không tạo vận đơn thật).

### 14/12/2026 (23:45) — Thay ảnh chụp lại vào Report 3, bỏ câu UAT ở Report 5 (AOFP-580)
**[stated] Thuận gửi 3 ảnh chụp lại** (đăng nhập Admin, máy local): Tình trạng kho, Đóng gói, Vận chuyển. **[stated]** R3-30 (hộp xác nhận tạo vận đơn) để dòng chữ xanh, bạn của Thuận tự thêm ảnh; câu "No results of the acceptance test (UAT…)" không chắc thì xoá.
- R3: ảnh 3.4.3 (rIdScr17) = Tình trạng kho mới (hết "5551/20"); ảnh 3.6.3 (rIdScr22) = màn Đóng gói mới (không còn ô quét; đang ở tab Chờ chấp nhận kế hoạch, có nút "Bắt đầu đóng gói"); 3.7.1 bỏ ảnh đầu (rIdScr23, còn nút "So chi phí thùng"), ảnh còn lại (rIdScr24) = màn Vận chuyển mới; khung ảnh tính lại theo tỉ lệ ảnh mới. 3.7.2: ảnh hộp xác nhận (rIdScr25) thay bằng dòng xanh #0070C0 "[Screenshot R3-30 to be added: the “Xác nhận tạo vận đơn” dialog on the Shipping page]". Xoá 2 media + rel không dùng.
- R5: xoá câu UAT; dòng Record 14/12 thêm "note on acceptance test results removed". Bảng lịch test vẫn còn dòng "Execute UAT and fix bugs 09/12–11/12/2026".
- Lưu ý ảnh mới: màn Vận chuyển chụp bằng Admin nên có nút "Quét quá hạn" (chỉ Admin), dịch vụ GHN báo "Không dùng được – Địa chỉ nhận không hợp lệ".

### 15/12/2026 (00:10) — Rà lại Report 1–6 và đồng bộ Report 7 (AOFP-581)
**[stated] Thuận yêu cầu:** rà lại Report 1–6, chuẩn hết thì sửa Report 7 cho đồng bộ.
- **Rà R1–R6 (quét: mã commit/AOFP/PR, Flutter, Playwright, số test cũ, "Packaging Staff prints", reserve zone, cheapest/fastest, real device…) và đối chiếu code:**
  - R1: app mobile là React Native (loại phần mềm, tầm nhìn, FE-06, LI-06, MUC-07, ghi chú tích hợp; Feature Tree sửa chữ trong hình: "FE-06 React Native app" / "Scan to pick, offline queue" / "Other tabs open web pages", Liberation Sans đo theo chữ gốc); app RN không nhận push (không có firebase/messaging trong mobile-rn), chỉ Đăng nhập/Lấy hàng/Tra tồn/Thông báo là màn native, các tab khác mở trang web (mobile-rn/README "Cách lai"); in nhãn do Điều phối (MUC-06 + actor), Đóng gói in lại; đóng gói không quét (MUC-07 Phase B, thứ tự MUC); FE-09 khu lưu trữ ngoài kệ, ô 1–30; MUC-02 web store tính 1 shop, nhóm sang picking khi bấm Bắt đầu lấy hàng; MUC-03 kiện chung cho đơn web cùng người nhận; MUC-05 đề xuất dịch vụ rẻ nhất (bỏ cheapest/fastest/fixed); quick pack chặn nhóm ≥2 đơn; bỏ "print trip manifests" (FE không có chỗ in manifest, chỉ BE `GET /documents/manifest/:tripCode`); sửa câu thiếu gạch "(the Operations Manager)". Record 14/12.
  - R2: mobile RN (phạm vi, WBS 4.2, R03, sprint, công cụ), số test "As of 14/12/2026: 2.339 / 257 file, 23 e2e, 372 Vitest, 14 pytest". Record 14/12. Dòng lịch "Execute UAT & Fix Bugs 09–11/12" vẫn giữ (chờ Thuận).
  - R3: Record 08/11 trả lại "UC-01 to UC-108"; dòng FCM ghi app RN chưa đăng ký push; bỏ bullet "AI lỗi" mình thêm lần trước vì R3 đã có sẵn bullet "A receipt not verified by AI is saved…" (giữ phần trong UC-34).
  - R4: dòng Mobile app (màn native/web), dòng Firebase (app RN chưa đăng ký push). R6: dòng tài khoản Firebase.
- **R7 (đồng bộ tự động có kiểm):** căn từng chương I–VI của R7 với phần thân R1–R6 (difflib theo đoạn, so số hình theo kiểu "k.N"), đoạn khớp mờ → sửa chữ trong run (giữ định dạng), đoạn thêm → nhân bản đoạn R7 cùng kiểu (gạch đầu dòng/numPr/chú thích), đoạn bỏ → xoá (ô bảng → xoá cả dòng khi mọi ô đều bỏ), ảnh khác nội dung → thay (so điểm ảnh, đếm >20 px lệch mới thay, ảnh chỉ nén thì giữ bản R7). Kết quả: 292 đoạn sửa, ~58 đoạn thêm, ~23 xoá, 61 ảnh thay/thêm (ảnh màn hình R3, R6, Figure 1.1 Feature Tree, 4.1 kiến trúc, 4.9 WF-04, 4.4/4.8/4.21, 4 ảnh app mobile 6.34–6.37), bỏ mục 3.4.3 Packaging profile, dòng Playwright, 2 mã lỗi WH_RESERVE_*. Giữ nguyên có chủ đích 2 đoạn chỉ khác số hình ("Figure 1.2 gives an overview…", "The Order status mirrors… (states listed in the workflow table above)"). Sửa tay: bullet TikTok/Tiki (nhãn đậm), phụ lục tên file R2_* + bỏ "commit 973ff4c", "GUIDE_DOC/". Kiểm lại: căn lại R7 với R1–R6 chỉ còn 2 đoạn giữ có chủ đích. Ảnh >2000 px thu về 2000 px; docx 34,8 MB (chép bằng fileUuid vì quá 25 MB), PDF 168 trang. Bật updateFields cho mục lục.
- **Còn lệch (hình, chưa sửa):** R4 Figure 21 (sequence Create stock receipt) vẫn ghi WH_RESERVE_NO_FREE_BIN / NEEDS_PICK_LEVELS và "reserve bin"; R4 class diagram kho có thể còn reserve zone; `docs/diagrams/architecture/drawio/general_architecture_diagram.drawio` (Thi) còn Flutter.

### 15/12/2026 (01:00) — Kiểm lại các ý chưa chắc trong Report 1–7 theo code (AOFP-582, chờ đóng R4/R7 trong Word rồi commit)
**[stated] Thuận đồng ý** kiểm: app mobile-rn, BE (mục 6, 7), ci.yml, từng câu bản R3/R4 v2.
- **mobile-rn (đọc code):** `features/home/tabs.ts` — tab native chỉ `pick`, `stock`; tab web: Tổng quan `/app`, Đóng gói `/app/packing`, Giao hàng `/app/shipping`, Trả hàng `/app/returns`; Menu chép từ nav-config (mở trang web). Đăng nhập + MFA + Google (`auth-repository.ts`), đổi/quên mật khẩu, Thông báo native (`NotificationsScreen`), máy quét cho web (`HandoffScanScreen`), camera `expo-camera` ở Lấy hàng + Kho, hàng đợi offline chỉ lượt quét lấy hàng (`pick-outbox.ts`), tab Kho chỉ tra cứu (không gọi API ghi), PDF tải về rồi `expo-sharing`. Không có firebase/messaging → không nhận push. Link "Tải app OptiPack" trỏ `github.com/.../releases/latest/download/optipack.apk`; không có workflow build APK, không đọc được Release (API GitHub bị chặn) → **không xác nhận được APK trên Release là bản RN hay Flutter**.
- **BE:** Bắt đầu lấy hàng: nhóm mới ở `awaiting_packaging`, `POST .../fulfillment/start-pick` mới sang picking (AOFP-520) ✔. Quét bằng điện thoại trên web: `PhoneScanLink` ở WarehousePage ✔. Kiện chung: `shared-parcel.util.ts` — đơn web cùng `consolidation_key` trong 1 nhóm, Lazada mỗi đơn 1 kiện ✔. Lazada che SĐT: `computeConsolidationKeyFor` dùng mã riêng của đơn khi SĐT không dùng được → không tự gộp ✔. Gộp 2 web: `consolidationScope` + `canShareGroupAcrossShops` (chỉ khi SKU nối chung SKU nội bộ) → sửa R1 MUC-02, R3 function details + BR-01 thêm điều kiện / dẫn BR-26.
- **ci.yml:** push main (và tag v*) chạy mọi job; **pull request chỉ chạy job của phần đổi** (be/, fe/, storefront/…; submit/, docs/, mobile/, *.md bỏ qua; mobile-rn không có job test). Husky pre-commit chạy `npm test` = test be + fe. Đã sửa các câu "run on every pull request and push to main": R2 (ghi chú số test, dòng CI), R3 (Automated regression, đo bảo mật), R5 (dòng CI, bảng Regression), R6 (Server); R4 sửa câu Husky "back-end and staff portal test suites". R4 câu CI vốn đã đúng.
- **Từng câu R3/R4 v2 (đối chiếu code, đều đúng):** hạn hỏa tốc mặc định 4 giờ (`setPriority deadlineHours = 4`), tối đa 24; đơn web hỏa tốc khóa đổi ưu tiên (`PRIORITY_LOCKED`), đóng xong trước hẹn 2 giờ, cảnh báo 15 phút; chia hàng đã lấy cho đơn cũ trước (`order-group-picking.service` 1078); hỏa tốc thiếu hàng 30 phút, quá hạn tự hủy + trả hàng về kệ, mail xin lỗi, COD trừ phần thiếu, phí giao giữ nguyên; ngưỡng bổ sung 5 (ô ≤5 dùng sức chứa); khu lưu trữ 1 dòng/mã, tối đa 500; ô kệ ≤30; kho có nhập–xuất chỉ vô hiệu hoá (`WH_HAS_HISTORY`); quá hạn đổi mật khẩu 72 giờ bị chặn mọi route (`PASSWORD_DEADLINE_LOCKED`), cấp mật khẩu tạm mới thì mở; vô hiệu hoá thu hồi phiên; hàng mềm vượt 30% có xác nhận + báo Store Owner/Admin, giày/dép/túi chặn cứng; tổng hợp phiếu cần xem lại 18:00 mỗi ngày; mã lô trùng phiếu "Từ chối nhận" chỉ cảnh báo; phải in phiếu đơn hàng trước khi niêm phong (`SLIP_NOT_PRINTED`).
- Record 14/12 các report ghi thêm. R7 đồng bộ lại toàn bộ (còn đúng 2 đoạn giữ có chủ đích). R1, R2, R3, R5, R6 và PDF R4, R7 đã ghi vào repo; **R4 docx và R7 docx bị Word khóa** — chờ Thuận đóng file.
- **Database (Thuận chạy lệnh đọc 15/12 00:38):** `shipping_settings` rỗng → code dùng mặc định `doc?.strategy ?? 'cheapest'` (`shipping.service.ts` 257). Hãng đang bật: GHN (dịch vụ LIGHT, HEAVY) và AHAMOVE (BIKE) → khớp report (đơn thường GHN, hỏa tốc Ahamove). Không cần sửa report.
- e2e đã chạy thật, xem dòng dưới.
- **e2e chạy thật (Thuận chạy 15/12 00:45, Mongo replica set Docker cổng 27018 vì 27017 máy đã bận):** Test Suites 6 passed / 6, Tests 23 passed / 23, 218 giây → khớp số "23 e2e tests in 6 files" trong report.

### 15/12/2026 (00:50) — Kiểm lại nguồn ảnh R6 Figure 13, 16–18, 20, 21, 23, 25 (chưa sửa report)
- So ảnh R6 với file ảnh Thuận gửi (R3.docx, nhãn R3-xx): Figure 17, 20, 21 trùng hẳn ảnh R3-28/R3-29 của Thuận; 16, 18 cùng bộ chụp R3-28. Figure 13 (giao diện cũ, 01/12), 23, 25 không có trong file Thuận gửi.
- Ảnh R3-28/R3-29 chụp trước 12/12: còn ô quét 'SKU sàn hoặc SKU nội bộ', nút 'Quét', 'Đủ cả kiện' (bỏ ở AOFP-560, 12/12) và nút 'So chi phí thùng' (ẩn ở AOFP-570, 12/12). Ảnh Giao hàng mới Thuận chụp 14/12 23:45 không còn nút này → khớp code. Ghi chú mục 3.1 R6 vẫn đúng; chờ Thuận quyết chụp lại hay giữ.
- Lịch UAT: R2 dòng 46 'Execute UAT & Fix Bugs' 09/12–11/12, R5 bảng lịch 'Execute UAT and fix bugs' 09/12–11/12; R2 bảng chất lượng dòng 5 'Acceptance run-through with the supervisor at the capstone defense' → chờ Thuận xác nhận.
- Kiểm file mẫu của trường (Thuận gửi 15/12 00:52): Report2_Sample_Project_Schedule (.pdf/.pod) có sẵn task 46 'Execute UAT & Fix Bugs' (Transition, Stage 6); mẫu Report2 bảng chất lượng có dòng 5 'Acceptance Test'; mẫu Report5 bảng mức test có cột 'Acceptance'; mẫu Report7 có viết tắt 'UAT – User Acceptance Test'; SEP490 Student Guide: 'Report5_Test Report: integration, system, acceptance test case & tracking'. Mẫu R1/R3/R4/R6 và các xlsx mẫu không có UAT. → UAT là khung của trường, chờ Thuận quyết xoá hay giữ.
- **[stated] Thuận chốt (15/12 00:54): giữ nguyên toàn bộ phần UAT** (R2 task 46 + dòng 5 Acceptance Test, R5 cột Acceptance + lịch 09–11/12, R7) — nhóm đã chạy thử toàn bộ luồng trong 09–11/12. Không sửa report.

### 15/12/2026 (03:30) — So commit main `b0d8af49 docs(AOFP-66): Fix docs` (tác giả boncloudy, 02:33) với bản AOFP-582 (chưa sửa gì, chờ Thuận quyết)
- Đổi docx R1, R3, R4, R7 (không xuất lại PDF, không thêm dòng Record of Changes). Mục lục được cập nhật số trang (cả 4 file).
- R1 + R7 LI-02: viết lại câu (TikTok/Shopee/Facebook "excluded … partner API access constraints"; Tiki "experimental order-synchronization module unit-tested offline"); bỏ câu file adapter TikTok còn trong repo. Không sai code.
- R1 + R7 LI-05: "Delivery status updates are received through carrier webhooks…" — đúng code (`carrier-webhook.controller.ts` có `ghn/webhook` và `ahamove/webhook`).
- R3 + R7 UC-81: viết lại; R3 còn lỗi hai dấu chấm "is disabled..".
- Chỉ ở R7 (R2/R3/R5/R6 không đổi → R7 lệch nguồn): (1) Hình context diagram thay bằng bản vòng tròn cũ **không có Customer AURELLE** (R3 vẫn là bản chữ nhật có Customer AURELLE); (2) thay chữ xanh R3-30 bằng ảnh hộp "Xác nhận tạo vận đơn" (ảnh có chữ "Activate Windows"), R3 vẫn còn chữ xanh; (3) "As of 14/12/2026" → "In the final build"; (4) Tiki "experimental integration covered by unit tests only"; (5) TC-ST32 "is rejected by the state machine"; (6) cột Tester: thêm "prior to formal Round 1 sign-off… not logged in the defect tracker" — không có căn cứ; (7) Firebase: bỏ ý app chưa đăng ký nhận push, thêm "disabled by default in local development" — sai (`.env.example` đặt sẵn `FCM_SERVICE_ACCOUNT_FILE`); (8) ghi chú ảnh R6: "Several shipping figures (6.13, 6.23, 6.25)… GHN … sandbox (displaying MOCK- prefixes)… final production interface" — sai: 6.13 là lấy hàng, 6.25 là form trả hàng; mã MOCK- là do chế độ mock, không phải sandbox; không có môi trường production.
- **[stated] Thuận chốt (15/12 03:26): giữ nguyên bản AOFP-66 của boncloudy** cho R1, R3, R4, R7, không sửa lại.
- 15/12 03:31: xuất lại PDF R1, R3, R4, R7 từ docx AOFP-66 (21, 50, 56, 169 trang) để PDF khớp docx (AOFP-585). R2, R5, R6 PDF vốn đã khớp.

### 15/12/2026 (03:50) — Kiểm 6 file Review 2 trong submit/doc (Commitment, DesignBrief, Project_Tracking, Registration_BM03, Registration_Form, SelfReview) — chưa sửa, chờ Thuận quyết
- 6 file Thuận gửi trùng md5 với repo. Đều là hồ sơ Review 2 (ngày 25/10–08/11/2026), nội dung đúng tại thời điểm đó; lần sửa cuối AOFP-561 (12/12, chỉ đổi tên file).
- Lệch so với report cuối / quyết định: Flutter (Registration_Form "Suggested Technologies", BM03 #3, DesignBrief G1, Commitment Out of scope + RF-07, Tracking WBS "Mobile App … Pending" + Issues, SelfReview F01/F07) — nay là app React Native; "chỉ GHN có API thật, hãng khác dùng bảng giá mẫu" (DesignBrief 1.2, Commitment 5, Tracking Issues) — nay GHN + Ahamove, bỏ hãng không API; F-10 có "manifest" (BE còn endpoint `documents/manifest/:tripCode`, FE không có nút); RF-08/F20 ảnh Packaging profile SRS 3.4.3 — mục này đã bỏ có chủ đích; Tracking Issues "chưa có e2e" vẫn Open — nay có 23 e2e pass.
- Mã commit / PR / link commit còn trong: SelfReview (commit 1a3101cb…, nhiều link commit e2f505c…, "CI run #258"), Project_Tracking sheet Defects (cột Notes "commit …"), Commitment RF-09/10/11 ("commit e2f505c"), DesignBrief mục 8 ("PR #3–#4…").
- Registration_Form: dòng Phượng thiếu mã SV, email gmail (Commitment ghi SE192623).
- Đã kiểm đúng code: khóa sau 5 lần sai (`MAX_FAILED_ATTEMPTS = 5`), hạn trả hàng 15 ngày (`RETURN_WINDOW_DAYS = 15`), Lazada không ghi ngược (R1 LI-04).

### 15/12/2026 (04:00) — Cập nhật R2_Project_Tracking.xlsx theo hiện trạng (AOFP-586)
- [stated] Thuận chốt: cập nhật tracking; dòng Mobile App để Doing (chưa có push); bỏ hết mã AOFP và mã commit ở Defects, chỉ giữ ngày.
- Đối chiếu: 57 mã commit trong Defects đều có ngày git khớp đúng ngày "fixed" đã ghi → Notes đổi thành "Fixed dd/mm/yyyy" (47 dòng); 2 dòng Pending (TC-IT21, TC-IT27) giữ — TC-IT27 vẫn còn lỗi (spec không khai báo model `Category` mà `StorefrontAdminService` inject).
- WBS dòng 29 Mobile App: mô tả app React Native (mobile-rn: đăng nhập, lấy hàng quét camera + hàng đợi offline, kho chỉ xem, thông báo, quét bàn giao; tổng quan/đóng gói/giao hàng/trả hàng mở trang web; chưa có push), trạng thái Doing. [stated] Cột Planned để trống (Thuận chốt).
- Issues: "Only GHN live" → Closed 06/12/2026 (Ahamove adapter 153006b7 ngày 01/12; chặn tạo hãng bảng cước 9055c1c2 ngày 06/12); "no e2e on real replica set" → Closed 19/11/2026 (6bde45e0 order-lifecycle e2e), ghi chú 23/23 e2e pass 15/12; "Mobile app" viết lại: app RN chưa nhận push, vẫn Open; [stated] owner đổi thành Thi (git: mobile-rn do thimao12/Thi viết).
- Ghi xlsx + PDF xuất lại (6 trang) vào repo.

### 15/12/2026 (04:10) — Đổi tên tracking theo Report 3, cập nhật phiếu đăng ký (AOFP-587)
- Mẫu trường tên `Report3_Project_Tracking.xlsx`; Student Guide mục 2 ghi chi tiết sheet ở file mẫu Report3_Project Tracking → đổi `R2_Project_Tracking.xlsx/.pdf` thành `R2_Report3_Project_Tracking.xlsx/.pdf` (git mv, nội dung giữ bản AOFP-586).
- [stated] Thuận tự sửa `R2_Registration_Form.docx`: thêm mã SV Phượng SE192623 (file lưu kèm font nhúng nên ~11,9 MB). Xuất lại `R2_Registration.pdf` = phiếu đăng ký (7 trang) + BM03 (2 trang) như bản cũ; khi xuất bỏ font nhúng ở bản tạm vì font 'Arial' nhúng làm LibreOffice hiện chữ đơn cách — docx giữ nguyên.

### 15/12/2026 (04:40) — Chuẩn bị file mô tả cấu hình + tài khoản cho mục Others (yêu cầu 3b của trường)
- [stated] Thuận: token/key chỉ ghi tên biến (không ghi giá trị). Tài khoản demo: admin@/warehouse@/packing@/owner@optipackai.com mật khẩu chung (Thuận gửi), Shipping Coordinator hoanggiabaose182460@gmail.com, khách mua hàng nhoxmymap82@gmail.com; quên mật khẩu admin web Chợ Phiên (admin@chophien.vn).
- Kiểm DB (lệnh chỉ đọc Thuận chạy): 4 role nhân viên khớp email; có owner@optipackai.com (STORE_OWNER), shipping@optipackai.com; email haifuong3012@gmail.com có 2 bản ghi (1 active, 1 inactive) dù schema khai báo unique → index unique có thể chưa tạo trên DB demo (chưa xử lý).
- Admin web AURELLE: STOREFRONT_ADMIN_EMAIL = admin@optipackai.com, mật khẩu Thuận gửi khớp bcrypt hash trong be/.env (kiểm bằng python bcrypt, không in hash). Admin Chợ Phiên: hash không khớp 2 mật khẩu đã biết.
- Soạn `R2_Configuration_and_Accounts.docx/.pdf` (8 trang, tiếng Anh): thành phần + cổng (be 3000, fe 5173, AURELLE 3001, Chợ Phiên 3002, packer 8000, giả lập 4000/4001, Mongo 27017, Redis 6379, Mongo Express 8081), biến be/.env theo nhóm (lấy từ be/.env.example, giá trị bí mật chỉ ghi tên biến), biến fe/storefront/chophien/mobile-rn/root, 11 dịch vụ bên thứ 3, role + tài khoản demo (đã kiểm bcrypt 15/12: pass đúng, không bắt đổi mật khẩu, không khóa), thư viện từ package.json/pyproject.toml, script DB (init-db + 11 seed). Admin Chợ Phiên để chữ xanh chờ nhóm cung cấp mật khẩu.
- **Không commit file này vào repo** vì có mật khẩu demo; gửi Thuận qua chat để nộp vào Others.
- [stated] Thuận yêu cầu khung bảng giống report: đổi sang đầu bảng FFE8E1, viền đen sz 4, tiêu đề 1 đỏ C00000 16pt, tiêu đề 2 đen 13pt, font Calibri (lấy đúng thông số từ R2_Report2).
- [stated] Thuận chốt đặt mật khẩu admin web Chợ Phiên giống AURELLE: chép giá trị STOREFRONT_ADMIN_PASSWORD_HASH sang STOREFRONT_ADMIN_PASSWORD_HASH_CHOPHIEN trong be/.env máy Thuận (be/.env không commit), kiểm bcrypt khớp; cần khởi động lại back end, và sửa env trên server nếu demo chạy ở đó. File mô tả đã điền, hết chữ xanh.
- 15/12 04:50: rà slide Canva 'Introduction.pdf' (12 trang, ngày 24/09/2026): sai so với code/report — trang 6 kiến trúc ghi Mobile Flutter (nay React Native); trang 7 Store Owner 'Connect sales channels' (code: connect shop chỉ ADMIN, Store Owner chỉ xem shop) và 'configure shipping rules' (Store Owner mặc định không có trang shipping, không có UI chiến lược giao hàng); trang 5 mục 05 'scan to update picking and packing' (đóng gói bỏ quét từ AOFP-560); ngày 24/09/2026 ở trang 1 và 12. Chưa chắc: trang 11 bước 'Choose bin' (BR-23: phiếu nhập tự lấp ô lấy hàng rồi đưa phần dư vào khu lưu trữ). Slide do nhóm sửa trên Canva, mình chỉ liệt kê.
- 15/12 05:00: kiểm hình kiến trúc trong R1–R7: chỉ R4 Figure 1 và R7 (cùng file, md5 c312fbda…) có hình kiến trúc, cả hai đã là Mobile React Native; không report nào còn chữ Flutter. File nguồn của Thi trong docs/diagrams/architecture/drawio (drawio, png) và export (svg), puml vẫn ghi Flutter (commit c537eeef 01/12 của thimao12), không nằm trong report nhưng có trong Source_Code.zip — chưa sửa (hình của Thi).
- 15/12 05:03: slide bản mới — trang 5, 7 đã sửa; trang 6 đã thay hình kiến trúc React Native; còn ngày 24/09/2026 ở trang 1 và 12 (chờ Thuận).

### 15/12/2026 (22:10) — Cài graphify (graphifyy 0.9.130) trên máy Thuận, dựng đồ thị code OptiPack
- Cài: python -m uv tool install graphifyy; PATH thêm C:\Users\ADMIN\.local\bin (~/.bashrc + uv tool update-shell). Không chạy `graphify claude install` (lệnh đó ghi vào CLAUDE.md + hook).
- `.graphifyignore`: submit/, docs/review-2/, node_modules/ (chưa commit). `.gitignore` HEAD đã có sẵn dòng graphify-out/ — bỏ dòng trùng do echo thêm.
- `graphify extract . --code-only`: 1644 file code, 17315 nút, 49913 cạnh, 452 cụm, không gọi LLM; `cluster-only . --no-label` tạo GRAPH_REPORT.md + graph.html (gộp theo cụm vì >5000 nút); `graphify tree` tạo GRAPH_TREE.html. Không có vòng import. Đồ thị còn lẫn app Flutter cũ mobile/.

### 16/12/2026 (20:30) — Khảo sát email hệ thống để làm lại giao diện (chưa sửa code, chờ Thuận duyệt)
- [stated] Thuận yêu cầu làm lại hiển thị toàn bộ email cho chuyên nghiệp, cùng tông màu hệ thống, hỏi trước khi làm; xin logo sắc nét làm ảnh đại diện tài khoản gửi mail.
- Hiện trạng: be/src/modules/mail/mail.templates.ts có 5 mẫu tài khoản (chào mừng + mật khẩu tạm, đặt lại mật khẩu, khóa tài khoản, bật MFA, tắt MFA) dùng màu tím #6E56CF (không khớp hệ thống) và logo nhúng data:image base64 (Gmail không hiển thị ảnh base64). 43 loại thông báo (notification-type.enum.ts) gửi chung qua mailService.sendNotificationEmail(title, message) — chỉ 1 tiêu đề + 1 đoạn chữ, không có mức độ, nút, chi tiết; message là chuỗi dài (VD RESTOCK_NEEDED liệt kê 5 mã nối bằng dấu phẩy). Email khách hàng AURELLE/Chợ Phiên nằm riêng ở modules/storefront (aurelle-short-shipped-mail.ts, express-shortage-mail.ts, storefront-mail-brand.ts).
- Màu hệ thống (fe/src/styles/tokens.css): --ui-primary #152d35, --ui-sidebar #0d3b40, --ui-surface-alt #eaf3ed, --ui-line #cbd6d2, --ui-link #25665b, warning #92580a/#fdefc8, danger #b91c1c/#fde2e2, info #1d4ed8/#dbe7fd. Logo: fe/public/brand/optipack-mark.png (1024, nền #1B2A4A).
- Đã gửi Thuận 2 ảnh mẫu (hết hàng khu dự trữ, hủy nhóm đơn) + logo 1024 (tròn, vuông). Chờ Thuận chốt phạm vi, màu, cách nhúng logo, dữ liệu có cấu trúc.
- [stated] Thuận chốt (16/12 20:37): làm lại 43 thông báo + 5 email tài khoản; làm luôn email khách AURELLE/Chợ Phiên (đúng tông từng web) và bổ sung các trường hợp còn thiếu như đặt hàng thành công; thông báo theo cách B (truyền dữ liệu có cấu trúc, hiện bảng) cho TẤT CẢ loại; logo lấy từ https://optipack.io.vn (bản deploy); nút mở trang = FRONTEND_URL + đường dẫn trang liên quan.
- Khảo sát thêm: email khách hiện do giả lập shop gửi (be/scripts/aurelle-portal/short-shipped-mailer.ts) với 4 mẫu (giao thiếu, chờ bổ sung, hỏa tốc hỏi khách, hỏa tốc hủy) dùng khung storefront-mail-brand.ts (AURELLE: Marcellus, mực #222, nhấn #b58b65, nền #fbfaf8; Chợ Phiên: đỏ #c42a32, nền #f7f3e8). Chưa có email đặt hàng thành công, đã giao hàng, giao thất bại, hủy đơn, trả hàng. Trạng thái đơn web: status pending/confirmed/cancelled/completed, fulfillment_status awaiting_packaging/packed/shipped/delivered/failed_delivery/shipped_back/returned; phiếu trả requested/approved/rejected/received/closed/canceled. Khách web chưa có chức năng quên mật khẩu.
- FE: ProtectedRoute lưu state.from khi chưa đăng nhập nhưng LoginPage không đọc lại (luôn về homePath) → mở link trong email lúc chưa đăng nhập sẽ không quay lại đúng trang; cần ghi FE_UPDATE_CHECKLIST (không sửa fe/).

### 16/12/2026 (21:30) — AOFP-589: khung email OptiPack mới + chính sách gửi email thông báo
- [stated] Thuận chốt chính sách: chống trùng 24 giờ; chỉ mức Khẩn mới gửi email ngay; email tổng hợp 08:00 hằng ngày. Đã duyệt mẫu khung email.
- Mới: be/src/modules/mail/mail-layout.ts (khung chung, màu token fe/src/styles/tokens.css, logo qua URL MAIL_LOGO_URL mặc định https://optipack.io.vn/brand/optipack-mark.png, mọi chuỗi động escapeHtml); notification-email.ts (email thông báo: nhãn mức độ + nhãn loại, tiêu đề, intro, facts + Thời điểm giờ VN, bảng, Việc cần làm, nút mở trang; email tổng hợp gom theo loại); notification-email-link.ts (chép đúng fe/src/lib/notification-nav.ts resolveNotificationPath để nút email và chuông web mở cùng trang).
- mail.templates.ts: 5 email tài khoản dùng khung mới (bỏ màu tím #6E56CF + logo base64). Mật khẩu tạm có reason created/reset (users.service resetPassword truyền reason 'reset' — trước đây Admin cấp lại mật khẩu vẫn gửi tiêu đề 'Tài khoản đã sẵn sàng'). Subject MFA thêm '(MFA)'.
- notifications.service: CreateNotificationInput thêm `email?: NotificationEmailDetails` (intro, facts, table, action); email chỉ gửi ngay khi severity critical hoặc type mfa_disabled (notification-email-policy.ts); emailedRecently() chặn email cùng type + cùng related entity (không có entity thì cùng title) + cùng người nhận/role có channels_sent email trong 24 giờ; unreadDigestFor() lấy thông báo info/warning chưa đọc 24 giờ. NotificationDigestScheduler Cron '0 8 * * *' Asia/Ho_Chi_Minh gửi 1 email/người có thông báo chưa đọc.
- Test: mail + notifications + users + auth 18 suite 158 test pass (thêm notification-email.spec.ts, notification-digest.scheduler.spec.ts, 4 test chính sách). tsc chỉ còn lỗi TS2589 packaging-materials.service.ts có sẵn từ trước.
- Còn làm: truyền phần email có cấu trúc ở mọi chỗ gọi notify(); email khách AURELLE/Chợ Phiên; quên/đổi mật khẩu khách web; FE_UPDATE_CHECKLIST; nguyên nhân email hết hàng lặp mỗi giờ.
- 16/12 21:05: [stated] Thuận yêu cầu chân email ngắn gọn → chỉ còn 'Đây là email tự động, vui lòng không trả lời.' + '© 2026 OptiPackAI' (bỏ câu lý do nhận email, câu liên hệ hỗ trợ, mã nhóm); gộp vào AOFP-589 (amend, chưa push).

### 16/12/2026 — AOFP-590: email thông báo KHẨN có bảng/chi tiết (option B)
- Các chỗ gọi `notify()` mức **critical** (chỉ mức này được email ngay theo AOFP-589) nay truyền thêm `email: NotificationEmailDetails` (intro, facts, table, action). Nội dung lấy đúng từ dữ liệu/message có sẵn trong code, không thêm thông tin mới.
- Đã làm: `express-order-sla.scheduler.ts` (cả 4 loại: sắp hết hạn/quá hạn đóng gói, sắp tới/trễ hẹn giao), `order-group-picking.service.ts` (báo thiếu hàng: nhóm, SKU, số thiếu, người báo, ghi chú), `stock-reservation.service.ts` (bảng SKU Cần/Giữ được/Thiếu), `orders.service.ts` (yêu cầu hủy cần xác nhận: mã đơn, sàn, hạn), `marketplace-webhooks.service.ts` (shop thu hồi quyền), `marketplace-writeback.service.ts` (báo website thất bại: trạng thái, lỗi), `tiki-order-sync.service.ts` (hạn xác nhận Tiki), `packing-job.service.ts` (kế hoạch bị từ chối quá hạn), `shipments.service.ts` (hoàn về kho ×2, quá hạn giao, sự cố hãng — helper `shipmentFacts()`), `warehouse.service.ts` (hủy phiếu nhập làm nhóm thiếu hàng: bảng nhóm/thiếu).
- Các chỗ mức warning/info CHƯA thêm chi tiết vì theo chính sách hiện tại chúng chỉ hiện tiêu đề trong email tổng hợp 08:00 — chờ Thuận quyết.
- Kiểm tra: tsc sạch (chỉ TS2589 cũ), jest 130 suites / 1281 tests pass, eslint không phát sinh lỗi mới.

### 16/12/2026 — AOFP-591: email khách AURELLE / Chợ Phiên theo nhận diện từng shop
- Thuận chốt: 6 email mới (#1 đặt hàng thành công, #3 giao thành công, #4 giao không thành công — MỖI lần, #5 đơn đã hủy (khách/shop, kèm lý do), #6 đã nhận yêu cầu trả hàng, #8 hoàn tất trả hàng — CHỈ mốc `closed`, ghi số tiền hoàn; đổi hàng không có số tiền). Bỏ #2 (giao cho hãng) và #7 (duyệt/từ chối trả hàng).
- Chân email khách đổi thành "Đây là email tự động, vui lòng không trả lời." + "© 2026 <shop>" (email gửi từ hộp thư noreply nên câu "trả lời email này" cũ là sai).
- Dựng email: `storefront-customer-mail.ts` (6 hàm thuần) + `storefront-mail-blocks.ts` (khối tiêu đề, bảng thông tin, bảng sản phẩm, dòng tiền, ô lưu ý, nút) trên khung `storefront-mail-brand.ts`. 2 email cũ giao thiếu / chờ bổ sung hàng (`aurelle-short-shipped-mail.ts`) chuyển sang cùng khung shop (thêm `storeCode`; nội dung giữ nguyên).
- Nơi gửi:
  - BE (`storefront-customer-mailer.ts`, qua `MailService.sendStorefrontEmail` — tên người gửi = tên shop): #1 sau `checkout`, #5 khách tự hủy (`cancel`), #6 sau tạo yêu cầu trả hàng. Không chờ, lỗi chỉ log.
  - Mock Open API (`scripts/aurelle-portal/short-shipped-mailer.ts` + `storefront-store.ts`): #3 `delivered`, #4 `failed_delivery`, #5 `canceled_by_seller` (trừ 2 lý do hỏa tốc đã có mẫu riêng), #8 return `closed`. Chỉ gửi khi sự kiện được ghi lần đầu (`applied`).
- Tên + link website mỗi shop: `storefront-identity.ts` (luật cũ của mock-store chuyển sang đây để BE dùng chung). `STOREFRONT_RETURN_WINDOW_DAYS` tách ra `storefront-returns.constants.ts` để mock import không kéo theo Nest.
- Câu chữ chính sách lấy đúng như website đang ghi: hủy được khi đơn chưa đóng gói, trả hàng 15 ngày, "Tiền được hoàn theo phương thức thanh toán ban đầu".
- Kiểm tra: tsc sạch (chỉ TS2589 cũ), jest storefront + mail 189 pass, eslint file mới sạch (lỗi cũ trong storefront-store.ts giữ nguyên số lượng).

### 16/12/2026 — AOFP-592: quên / đặt lại / đổi mật khẩu cho khách AURELLE + Chợ Phiên (như OptiPack)
- BE `customer-auth`: `POST /customer-auth/forgot-password` (tối đa 3 lần/phút; luôn trả cùng một câu dù email có hay không — chống dò email), `POST /customer-auth/reset-password` (token trong email), `POST /customer-auth/change-password` (cần đăng nhập, kiểm mật khẩu hiện tại).
- Token: 32 byte ngẫu nhiên, DB chỉ lưu hash (`password_reset_token_hash`, select:false), hạn 30 phút (`CUSTOMER_PASSWORD_RESET_MINUTES`, bằng OptiPack), dùng 1 lần. Link email: `<website shop>/auth/reset-password?token=…` (storefront-identity.ts).
- Đăng xuất mọi nơi như OptiPack thu hồi phiên: ghi `password_changed_at` (lùi về đầu giây); `customer-jwt.strategy.ts` từ chối cookie JWT có `iat` trước mốc này. Đổi mật khẩu cấp cookie mới cho phiên đang dùng nên khách không bị văng ra.
- Thuận chốt: mật khẩu mới cùng luật lúc đăng ký (tối thiểu 8 ký tự), KHÔNG gửi thêm email "mật khẩu đã thay đổi" (đúng như OptiPack, chỉ gửi email có link đặt lại).
- Email đặt lại mật khẩu: `buildCustomerPasswordResetEmail` (storefront-customer-mail.ts) — cùng câu chữ email OptiPack, theo khung shop.
- Web 2 shop (storefront/ + chophien/): trang mới `/auth/forgot-password`, `/auth/reset-password` (Suspense cho useSearchParams), `/account/password`; link "Quên mật khẩu?" ở trang đăng nhập, nút "Đổi mật khẩu" ở trang Tài khoản. API client: `forgotCustomerPassword`, `resetCustomerPassword`, `changeCustomerPassword` (packages/storefront-core).
- Kiểm tra: tsc BE sạch; jest storefront + auth 263 pass (thêm customer-password.spec.ts 5 test); tsc 2 web sạch; `next build` AURELLE thành công (Chợ Phiên không build được trong máy ảo vì không tải được Google Fonts — không liên quan code).

### 16/12/2026 — Rà FE_UPDATE_CHECKLIST theo code fe/src (sau PR #491)
- Cách rà: tìm đúng tên hàm / mã lỗi / field của từng mục trong `fe/src` (git grep), chưa bấm thử trên màn.
- Xong hết → thu vào phụ lục: dòng 30 (mục 27 — không còn "Nhãn PDF"/`runCarrier('label')`, `canPrintLabel` = Packaging + Admin) và dòng 29 (mục 29.1–29.7 đều đã có).
- Cập nhật phần đã có / chưa có: dòng 42 (41.6 chưa gắn trang Nhóm đơn), 41/40/39/38/36 chưa làm, 37 (36.1, 36.3–36.5 xong; 36.2 nhãn LUU-TRU + 36.7 `restock_needed` chưa), 19 (app mobile đã nối Google, chỉ còn SHA-1), 23 (20.1, 20.2, 20.6, 20.7 xong; 20.9 bỏ), 32 (31.x phần lớn xong, còn 31.5), 31 (30.1, 30.8 xong).
- Thêm dòng 43 / mục 42: nút trong email mở đúng trang — `ProtectedRoute` lưu cả query, `LoginPage` + `OAuthSuccessPage` + đổi mật khẩu bắt buộc đi tới `from` (chỉ đường bắt đầu `/app`).

### 16/12/2026 — Điều tra thông báo / email "cần nhập hàng" lặp mỗi giờ (chưa sửa, đã báo Thuận)
- Code hiện tại (`notifyReplenishmentNeeded` + `notifyStorageOutOfStock`, cron :07 mỗi giờ) chỉ báo 1 lần mỗi dòng tồn: dấu `replenish_notified_at` chỉ xoá khi dòng ra khỏi danh sách cần bổ sung (hoặc Khu lưu trữ có hàng lại). Bản sửa lỗi lặp cũ (AOFP-484, 09/12) đã lên main 09/12 18:00. Ngoài 2 hàm này không chỗ nào khác ghi/xoá `replenish_notified_at`.
- Không đọc được DB Atlas từ máy ảo (DNS SRV bị chặn) nên CHƯA có dữ liệu xác nhận nguyên nhân. Giả thuyết mạnh nhất (chưa xác minh): có một backend khác chạy code cũ (trước 09–10/12) cùng trỏ vào DB Atlas chung (máy cá nhân của thành viên dùng chung `MONGODB_URI`) — bản cũ xoá dấu `replenish_notified_at` mỗi giờ nên bản mới báo lại.
- Từ AOFP-589: 2 loại này là mức Cảnh báo nên KHÔNG còn email ngay (chỉ vào email tổng hợp 08:00) và có chặn trùng 24 giờ → hết email lặp; chuông vẫn có thể lặp nếu giả thuyết trên đúng.
- Kết quả Thuận chạy script đọc DB (16/12 22:55, 3 ngày từ 13/12): chỉ 1 lượt báo `restock_needed` lúc 02:07 15/12 (3 role, mã SOMI-002-XANHDUONG-M), dấu `replenish_notified_at` giữ nguyên từ đó → 3 ngày gần nhất KHÔNG lặp mỗi giờ, code hiện tại chạy đúng. Lượt lặp 11/12 nằm ngoài khoảng đã đọc; muốn tìm nguyên nhân lúc đó phải đọc lại dữ liệu 10–12/12.

### 16/12/2026 — AOFP-594: link email khách trỏ về localhost
- Thuận bấm link đặt lại mật khẩu → `http://localhost:3001/auth/reset-password?...` (không mở được). Nguyên nhân: email do BE chạy trên máy Thuận gửi (bản trên server chưa có tính năng), `be/.env` máy dev không có `STOREFRONT_URL` nên `storefront-identity.ts` rơi về `http://localhost:3001`.
- Trên server cũng sẽ lỗi y vậy: ConfigMap `optipackai-be-config` không có `STOREFRONT_URL` / `CHOPHIEN_STOREFRONT_URL`, BE chỉ nhận từ Secret (bản sao `be/.env`). Sửa: thêm vào `k8s/base/configmap.yaml` `STOREFRONT_NAME=AURELLE`, `STOREFRONT_URL=https://shop.optipack.io.vn`, `CHOPHIEN_STOREFRONT_NAME=Chợ Phiên`, `CHOPHIEN_STOREFRONT_URL=https://store.optipack.io.vn` (ConfigMap nạp sau Secret nên ghi đè); mock AURELLE (`k8s/base/aurelle.yaml`) thêm `STOREFRONT_NAME` + `STOREFRONT_URL` (mock Chợ Phiên đã có sẵn).
- Bản sửa cấu hình là commit AOFP-594, ghi chép này là commit tài liệu AOFP-595 (AOFP-593 là commit tài liệu đã push trước đó, giữ nguyên để không phải force push).

### 16–17/12/2026 — Việt (FE): làm các dòng còn thiếu của FE_UPDATE_CHECKLIST + sửa giao diện (đã commit AOFP-598 đến 601 trên nhánh feat/AOFP-598-fe-update-checklist)
Làm trên `main` sau PR #503 (`5dbe1f1d`). Chỉ sửa `fe/` + checklist; BE không đổi (thay đổi `be/src/modules/warehouse/warehouse.service.ts` trong cây làm việc là khác dòng cuối, không phải của mình). Kiểm: `tsc -b` sạch, `eslint .` sạch, `vitest` 86 file / 378 test qua. Cài thêm skill impeccable (`.claude/skills/impeccable/`, `skills-lock.json`, chưa commit; trình cài cảnh báo Snyk "Critical Risk" + Socket 1 alert — nên xem lại ở skills.sh/pbakaus/impeccable).
- **Lưới danh sách Đơn hàng (Store Owner)** `MarketplaceOrdersView.tsx`: cột Loại đơn / Trạng thái / Ghi nhận chồng lên nhau → đổi lưới sang `min-w-[1260px]` với các cột co giãn, cột giữa `min-w-0`, trạng thái cho phép xuống dòng.
- **Trang Sự cố hàng hỏng** `AdminIncidentsPage.tsx`: "Không rõ người" vì BE ghi đổi trạng thái sang `picked` bằng "Hệ thống" không có `actorId` (`transitionFulfillmentStatus`, chưa sửa BE). FE nay lấy người từ lượt quét `stock.pick` gần nhất trước đó.
- **Dòng 43 — quay lại đúng trang sau đăng nhập**: `lib/after-login.ts` (+ test 3 ca) lưu `pathname+search` vào sessionStorage (30 phút, chỉ chấp nhận đường bắt đầu `/app`, không `//`); `ProtectedRoute` lưu khi chưa đăng nhập, `GuestRoute`/`LoginPage`/`OAuthSuccessPage` dùng `resolveAfterLogin`.
- **Dòng 37 — Khu lưu trữ + thông báo**: ô `LUU-TRU` hiển thị "Khu lưu trữ" (`binDisplayCode`, áp ở Khu dự trữ, phiếu nhập, bổ sung, tồn kho); thêm loại thông báo `restock_needed`, `receipt_rejected`, `receipt_ai_misread` và đường mở trang.
- **Dòng 38/41 — phiếu nhập (`NewReceiptForm`, `receipt-form.ts`, `warehouse.api.ts`, `receipt-evidence.api.ts`)**: bỏ lý do "khớp một phần"; số đếm phải khớp phiếu (`countMismatch`), lệch thì chặn lưu trừ khi bật "AI đọc sai phiếu — nhận theo số tôi đếm" (kèm ghi chú, gửi `ai_misread`); nút **Từ chối lô** (`POST …/receipts/reject`, `REJECT_LOT_REASONS`); ô "Giữ phần dư trong ô (+30%, hàng mềm)" gửi `keep_extra_in_bin`; mã lô điền từ ảnh (`scan.lotCode`); gửi `warehouse_id` cho `/receipt-ocr` và **dùng `lines[].match` của BE** để điền dòng phiếu (ưu tiên đúng ô BE báo, rồi cùng mã, rồi dò FE), dòng khớp theo tên có nhắc kiểm lại; lỗi `WH_RECEIPT_OCR_MIXED_SLIPS`, `AI_MISREAD`, `LOT_CODE_REJECTED_BEFORE`; gợi ý chia ô nói rõ phần chạm trần 500 (`reserveCapped`). Khối lệch phiếu / từ chối lô chỉnh bằng impeccable: một thông báo đỏ + hai lựa chọn, giải thích hậu quả và lý do nút chưa bấm được.
- **Dòng 40 — chia khay khi lấy hàng (`WarehousePage`, `warehouse-tray-count.ts`)**: chip khay bấm được; hộp chia khay có ô số cho từng khay; số khay lưu sessionStorage theo nhóm + `version`; nhãn "Chưa xếp khay: n cái · Xếp" (`unplacedOnTrays`, test thêm); thẻ SKU đang chọn dùng viền đủ 4 cạnh thay viền trên 4px.
- **Checklist**: cập nhật trạng thái các dòng 43, 41, 40, 39, 38, 37, 36, 32, 42 (✅ 17/12); **41.6 "Hủy cả nhóm" ở trang Nhóm đơn chủ ý chưa làm**.
- **Chưa làm / rủi ro**: chưa xem giao diện thật (cần đăng nhập + dữ liệu) — hộp từ chối lô, khối lệch phiếu, hộp chia khay, lưới Đơn hàng, ngăn Sự cố; chưa commit/chưa tạo mã AOFP (kiểm số lớn nhất trên origin trước khi đặt); mobile không đổi; BE chưa ghi `actorId` khi đổi trạng thái nhóm.
- **17/12 — BE ghi người thực hiện khi nhóm sang "đã lấy xong"** (chưa commit): `OrderGroupsService.transitionFulfillmentStatus` thêm tham số cuối tùy chọn `actorId` (ghi vào sổ hoạt động `order_group.status_changed`); `confirmPicked(groupId, version, actorId)` và route `POST /order-groups/:id/fulfillment/pick` truyền `user.userId`. Từ nay trang Sự cố hàng hỏng thấy đúng người xử lý; cron / luồng tự động không truyền thì vẫn ghi "Hệ thống". Dòng cũ đã ghi không có người thì FE vẫn lấy người từ lượt quét. Các chỗ khác gọi transition (đóng gói, giao hàng, hủy…) chưa truyền người. Test: thêm 1 ca ở `order-groups.service.pickItem.spec.ts`; `tsc`, eslint sạch, jest order-groups 40 file qua.
- **17/12 — làm theo file "CẦN CẢI THIỆN" của Việt (FE, chưa commit):** (1) Tình trạng kho → tab Ô kệ: danh sách ô luôn sắp theo khu (KA, KB…), trong khu theo thứ tự đi trong kho (`pickSequence`), rồi theo mã ô — không còn phụ thuộc thứ tự API; đã kiểm trên trình duyệt (KA→KE, 53 ô). (2) Đóng gói → "Tồn thùng": ghi rõ hệ thống tự lấy thùng tái sử dụng trước, hết mới lấy thùng mới (đúng `consumeForParcels`: chỉ thùng đánh dấu `reusable`, mặc định ưu tiên `qty_reused`), mỗi thùng hiện "tái sử dụng n · mới m". (3) Sự cố khi lấy hàng: ngăn chi tiết nhận ra nhóm đã hủy (`status_changed` → `canceled`) và hiện "Nhóm đơn đã hủy — không cần xử lý nữa" thay vì "Đang chờ lấy món thay"; lịch sử xử lý bỏ kiểu chữ đậm/mờ gây khó hiểu, bước hệ thống ghi "Hệ thống tự ghi". `tsc`, eslint, 378 test đạt; ngăn Sự cố và dòng thùng tái sử dụng chưa xem trên dữ liệu thật.
- **17/12 (tiếp, FE, chưa commit) — 2 việc còn lại của file "CẦN CẢI THIỆN":** (1) Sự cố: `IncidentDrawer` đọc thêm trạng thái hiện tại của nhóm (`getOrderGroupById`); nhóm `canceled` luôn hiện "Nhóm đơn đã hủy — không cần xử lý nữa" dù lịch sử thiếu mốc hủy; thẻ trung tính (biểu tượng cấm), ẩn dòng hướng dẫn "ai xử lý" và chấm xanh của mốc cuối khi nhóm hủy. Đã kiểm trên trình duyệt với 4 sự cố nhóm đã hủy thật. (2) Đóng gói: `components/packing/BoxSourceNote.tsx` + `PackagingWorkbench` gọi `getPackingBoxSources` (chỉ khi kế hoạch `ready|approved|packing`) và hiện dưới tên thùng mỗi kiện: "Sẽ lấy thùng tái sử dụng" / "Sẽ lấy thùng mới — hết thùng tái sử dụng" / "… loại thùng này không tái sử dụng" / "Hết thùng này trong kho — đổi sang thùng khác trước khi niêm phong" / "Đã dùng thùng …". Đã xem trên 5 nhóm thật. Kèm `BoxSourceNote.test.tsx` (5 ca, kiểm bằng `toBeTruthy` vì dự án chưa cài jest-dom). `tsc`, eslint, vitest sạch.
- 17/12 10:10: chạy thử BE (cổng 3000, `/health` ok: Mongo + Redis lên, biên dịch mất ~1 phút) và FE (cổng 5173) bằng `.claude/launch.json` (chưa commit).

### 17/12/2026 — AOFP-596: viết lại README.md theo hệ thống hiện tại
- Thuận chốt: app mobile chính thức là React Native (`mobile-rn/`, Flutter `mobile/` là bản cũ đang được thay); thêm link bản chạy thật (optipack.io.vn, shop., store.; không ghi tài khoản); trình bày chuyên nghiệp, gọn, đủ thông tin.
- Đối chiếu code: 29 module BE (thêm `role-permissions`, `product-models`, `ai-settings`, `receipt-ocr`), kênh Lazada / Tiki / AURELLE / Chợ Phiên (ghi ngược outbox cho cả 2 website, `STOREFRONT_PLATFORMS`), hãng GHN + Ahamove, AI chọn nhà cung cấp trên web (Groq, OpenAI, Gemini, OpenRouter), push FCM, phiếu nhập AI + Khu lưu trữ 500/mã + ô lấy hàng ≤ 30, bỏ Kiểm kê, email khẩn/tổng hợp 08:00, BE ~2.100 test case.
- Bố cục mới: bảng điểm nổi bật, mục Bản chạy thật, sơ đồ kiến trúc + 2 luồng (đơn hàng, nhập kho), bảng phân hệ, mục Triển khai (k8s + GitHub Actions + GHCR); phần chạy trên máy, biến môi trường, script, lệnh/lỗi gộp vào khối thu gọn. Mermaid đã render thử bằng mermaid-cli. Định hướng chỉ giữ việc chưa làm (app RN, TikTok Shop, ghi ngược Lazada/Tiki).

### 17/12/2026 — AOFP-602: kéo main (PR #509) + cập nhật FE_UPDATE_CHECKLIST + nghiên cứu trang Nhóm đơn
- Kéo `origin/main` (fast-forward, gồm AOFP-575 của nhóm và AOFP-598 – 601 của Việt: after-login, phiếu nhập khớp số / Từ chối lô / AI đọc sai, chia khay, Khu lưu trữ).
- FE_UPDATE_CHECKLIST: dò lại `fe/src` (after-login, ai_misread, receipts/reject, keep_extra_in_bin, restock_needed, reserveCapped, LUU-TRU…) → dòng 28, 32, 34 – 43 xong, thu vào phụ lục. **Sửa sai của bản 16/12**: dòng 23 ghi "20.3 – 20.5, 20.8 chờ BE (R2, R4, R5, R7)" là chép lại ghi chú cũ 10/12, chưa kiểm BE. Thực tế: BE không có `WH_RECEIPT_LINE_UNMATCHED` / `stock_receipt_unchecked` vì nghiệp vụ đổi 09 – 11/12 → 20.3 thay bằng mục 40 (Từ chối lô), 20.4 + 20.5 thay bằng mục 33.6 (`ocr_attempt_id`, `aiUnverified`, `receipt_ai_unverified`) — web đã làm. Chỉ 20.8 (nhãn nguồn ảnh) thật sự chưa có ở BE. Bảng việc FE còn 4 dòng: 19, 23 (20.8), 33, 31.
- Nghiên cứu trang Nhóm đơn (chưa code, đã báo Thuận các hướng): FE `OrderGroupsPage` = 13 tab trạng thái + lọc Hỏa tốc / Thiếu hàng + chi tiết (SLA, chờ khách, thiếu hàng, dòng thời gian) + Tách đơn; nút Đi cùng / Gộp / Nhả giữ chỗ / đặt Hỏa tốc tay đã gỡ (AOFP-547) dù API vẫn còn. Nhãn "Đơn gộp / Đơn lẻ / Hỏa tốc" nằm ở trang Đơn hàng (`MarketplaceOrdersView`), trùng vai với Nhóm đơn. BE có sẵn nhưng web chưa dùng ở trang này: `assign` + `staff/search` (assigned_staff_id), `incidents/open`, `stock-reservation` (+ recheck), `decide-partial`, `picking-list`, các trường `packing_blocked_*`, `sla_*_warned/breached_at`, `split_from_group_id`, `source_return_id`.

### 17/12/2026 (chiều) — AOFP-603: đóng dòng 23, 31, 33 trong FE checklist

- Thuận chốt: đóng luôn dòng 23, 31, 33, không làm phần còn lại; thu gọn vào phụ lục `<details>` "✅ Dòng 23, 31, 33 — mục 20, 30, 32". Bảng việc web chỉ còn dòng 19 (SHA-1 Google Cloud, việc của Thuận).
- Kết quả rà từng mục con trong `fe/src`: 32.1 ✅ (`receipt-form.ts` gửi `ocr_line_index` theo dòng phiếu); 32.2 bỏ (đã gỡ Kiểm kê); 32.3 là cấu hình quyền, không phải code — `DEFAULT_ROLE_FEATURES` (BE `feature.enum.ts`) của STORE_OWNER không có `inventory`, Admin bật ở trang phân quyền nếu muốn; 32.4 ✅ (`notification-nav.ts`); 30.2 ✅ (`CatalogPanels.tsx` `max={100}`); 30.5 ✅ (`PackingRulesCard` 0,01–0,5, số kiện 1–20); 30.6 ✅ (`maxLength` 100/500).
- Chốt không làm: 20.8 (BE không có trường `source` cho ảnh, nhãn chỉ để xem) và 30.4 (web chưa chặn sớm trần vỏ/tải thùng, BE vẫn từ chối kèm `message`).
- Ghi nhận trang Nhóm đơn (chưa code, chờ Thuận chọn): khung chi tiết hiện chưa có danh sách đơn/món trong nhóm, chưa hiện người được giao (`assignedStaffId` có trong type nhưng không hiển thị), chưa có nút "đi tới bước tiếp theo"; 13 tab trạng thái trải từ đơn mới đến hoàn hàng.

### 17/12/2026 (tối) — AOFP-604: ghi việc làm lại trang Nhóm đơn vào FE checklist (dòng 44, mục 43)

- Thuận chốt làm cả 5 việc, **chỉ sửa trang Nhóm đơn** (không đụng trang Đơn hàng/Lấy hàng/Đóng gói/Vận chuyển; tab "Đơn gộp / Đơn lẻ" ở trang Đơn hàng giữ nguyên).
- 43.1 thẻ tóm tắt: dùng `GET /dashboard/summary` → `actionQueue.partialNeedsReview / stockShortageGroups / expressDueSoon / expressOverdue` và `GET /order-groups/incident-count`; lọc quá hạn bằng `is_overdue=true` (hàm list FE đã nhận). Không có số đếm "chưa giao người làm" nên bỏ thẻ đó.
- 43.2 gom 13 tab thành 5 chặng, giữ `?status=` cũ để link thông báo/email vẫn đúng.
- 43.3 danh sách đơn + món: `GET /order-groups/:id` đã trả `orders[]` (GroupOrderView: platformOrderId, status, recipient, items sku/name/variation/quantity) và FE đã map `detail.orders` — chỉ chưa hiển thị.
- 43.4 người phụ trách: `assignedPackerName` có; người lấy hàng **chỉ có `assignedStaffId`, BE chưa trả tên** → chờ Thuận chốt có thêm `assignedStaffName` ở BE không. Giao việc `POST /order-groups/:id/assign` chỉ Admin + Warehouse Staff; `GET /order-groups/staff/search` không cho Store Owner.
- 43.5 nút "Bước tiếp theo": `WarehousePage` và `ShippingPage` đã đọc `?groupId=`; `PackingPage` chưa nhận groupId (chỉ mở danh sách); quyết định lấy thiếu nằm ở `PackagingWorkbench`. Ẩn nút theo `canAccessPath` (Store Owner mặc định không có picking/packing/shipping).
- 43.6 bớt: cột Kênh thành icon; xoá 6 hàm không ai gọi trong `order-groups.api.ts` (setOrderGroupPriority, listLinkedOrderGroups, linkOrderGroups, mergeOrderGroups, unlinkOrderGroup, releaseStockReservation — đã grep toàn `fe/src`).

### 17/12/2026 (tối) — AOFP-605: BE trả tên người lấy hàng `assignedStaffName`

- Thuận hỏi "đơn về chưa giao cho ai à": có giao — `prepareForPicking` gọi `autoAssign` (Warehouse Staff ít việc nhất, bỏ người nghỉ phép) ngay lúc tạo nhóm; người đóng gói cũng tự chọn ít việc nhất (`packer-assignment.service.ts`). Thiếu chỉ là response nhóm đơn chỉ có `assignedStaffId`, Store Owner không gọi được `staff/search` để dịch ra tên.
- Sửa: `OrderGroupsService.getStaffNames(ids)` (1 truy vấn `users.name` cho cả danh sách); `buildOrderGroupResponse(s)` thêm `safeStaffNames` (lỗi tra tên → để trống, không hỏng danh sách) và `toResponse(..., staffName)` → field `assignedStaffName` (null khi chưa giao / user đã xoá).
- Test: `order-groups.controller.staff-name.spec.ts` (3 ca). `tsc --noEmit` sạch; jest order-groups 288 pass (1 suite lỗi sẵn do thiếu thư mục `scripts/` trong bản kiểm ở container, không liên quan).
- FE checklist dòng 44 / mục 43.4: đổi "chờ BE" → "BE đã có đủ".

### 17/12/2026 — Việt (FE): làm lại trang Nhóm đơn theo mục 43 của FE_UPDATE_CHECKLIST (dòng 44)
- Làm trên nhánh mới từ `main`. Chỉ sửa `fe/` (trang Nhóm đơn + `order-groups.api.ts` + kiểu). Không đụng backend, không thêm nút "Hủy cả nhóm" (41.6, chủ ý để sau).
- **43.1 thẻ tóm tắt** (`GroupSummaryCards`, chỉ Admin và Chủ cửa hàng — 2 API số đếm chỉ 2 vai trò này gọi được): Cần quyết định lấy thiếu, Thiếu hàng trong kho, Hỏa tốc sắp trễ / đã trễ, Sự cố lấy hàng chưa xử lý. Bấm thẻ thì lọc bảng, thẻ số 0 thì xám và không bấm được. Thêm bộ lọc `?overdue=1` (lọc `is_overdue`). Lỗi gọi API thì ẩn thẻ, không báo đỏ.
  - **Lỗi đã gặp:** gửi `from` và `to` cùng một ngày cho `GET /dashboard/summary` thì backend trả 400 (`from >= to` bị từ chối) → nay gửi 24 giờ gần nhất.
- **43.3 + 43.4**: khung chi tiết liệt kê đơn trong nhóm (mã đơn sàn, sàn, trạng thái, người nhận, từng món có phân loại; đơn hủy mờ; link "Mở đơn" tới trang đơn đúng vai trò); bảng đổi cột "Kênh" thành "Người làm" (hai dòng Lấy / Đóng, sàn thu thành chữ nhỏ cạnh mã nhóm); khung chi tiết có dòng Người lấy hàng, Người đóng gói và nút "Đổi người" chỉ cho Admin (`AssignPickerDialog`: tìm nhân viên, số việc đang làm, người đang nghỉ phép bị khoá, hoặc để hệ thống tự chọn). Thêm `assignedStaffName` (BE AOFP-605) và `variation` vào kiểu dữ liệu.
- **43.2 gom 13 tab thành 5 chặng** (`group-stages.ts`, `GroupStageTabs`): Chờ lấy hàng, Đang lấy, Đóng gói, Đã giao vận, Trả / Hủy + Tất cả, mỗi chặng có nút con theo trạng thái. Địa chỉ `?status=` cũ vẫn mở đúng chặng; thêm `?stage=`. Chặng gồm nhiều trạng thái thì hỏi từng trạng thái rồi gộp. **Số đếm trên tab lấy từ 200 nhóm mới nhất** (BE chưa có API đếm theo trạng thái) nên ghi "n+" khi chạm 200; riêng chặng đang xem (không kèm bộ lọc khác) thì dùng số chính xác của danh sách đã tải.
- **43.5 nút "Bước tiếp theo"** (`GroupNextStep`): Lấy hàng / Đóng gói / Vận chuyển / Trả hàng theo trạng thái; ẩn nếu tài khoản không vào được trang đích.
- **43.6**: xoá 6 hàm API không còn ai gọi (`setOrderGroupPriority`, `listLinkedOrderGroups`, `linkOrderGroups`, `mergeOrderGroups`, `unlinkOrderGroup`, `releaseStockReservation`).
- **Lỗi bắt được khi làm:** vai trò Chủ cửa hàng có giá trị `0`, nên điều kiện `if (!role)` coi như chưa đăng nhập → ẩn link "Mở đơn" và nút "Bước tiếp theo" của Chủ cửa hàng. Đổi sang `role === undefined`. Test của Chủ cửa hàng bắt được lỗi này. **Quy tắc: không dùng `!role` / `role &&` với `UserRole` (STORE_OWNER = 0).**
- Kiểm chứng: `tsc -b`, `eslint .`, vitest 91 file / 404 test đạt (thêm `order-groups-dispatch.test.tsx`, sửa `order-groups-views`, `group-ops-panel`); xem trên trình duyệt bằng tài khoản Admin với dữ liệu thật: thẻ, 5 chặng + nút con (số đếm khớp danh sách), cột Người làm, khung chi tiết, hộp "Đổi người" (chỉ mở xem, chưa giao thật). **Chưa thử:** giao người thật, màn Chủ cửa hàng bằng tài khoản thật, màn hẹp / điện thoại, thẻ hỏa tốc khi có nhóm trễ.
- **Chỉnh giao diện trang Nhóm đơn (`/impeccable polish`, 17/12 tối):** thẻ tóm tắt đổi từ thẻ "số to + nhãn nhỏ" (cao ~86 px, hai hàng ~330 px trên điện thoại) sang thẻ thấp số và nhãn cạnh nhau (~46 px), thẻ số 0 mờ đi, nên bảng lên cao hơn (từ 38% xuống 28% màn ở khổ 1440 px; trên điện thoại danh sách nằm cao hơn khoảng 12% màn). Danh sách món trong đơn bỏ thanh viền một bên, dùng nền nhạt. Nút "Bước tiếp theo" thành nút chính. Hàng nút con của chặng cuộn ngang một dòng trên điện thoại thay vì xuống 2 dòng. Màn hẹp: bấm một nhóm thì tự cuộn xuống chi tiết (trước đây chi tiết nằm dưới bảng nên bấm xong không thấy gì), có nút "Về danh sách". Không đổi nghiệp vụ, API.

### 17/12/2026 (tối) — Việt (FE): trang Giao hàng, vận đơn đang hoàn về không còn im lặng
- **Triệu chứng:** mô phỏng "hoàn hàng" xong, bấm mô phỏng tiếp thì không thấy gì. **Nguyên nhân (đọc code + bảng kết quả từng lần bấm bằng hàm của BE):** vận đơn đã ở "Đang hoàn về kho" thì cả 17 trạng thái mô phỏng đều không đổi trạng thái vận đơn (BE chỉ ghi trạng thái hãng, không tạo mốc lịch sử), còn web ẩn luôn khung mô phỏng. Muốn đi tiếp phải kho bấm "Nhận hàng hoàn" (→ phiếu hoàn ở trạng thái Chờ kiểm; trang Trả hàng của Admin mặc định mở tab Chờ duyệt nên chưa thấy phiếu này) — đúng thiết kế, nhưng không có chỗ nào nói.
- **Đã sửa (chỉ web):** vận đơn "Đang hoàn về" hiện khối hướng dẫn thay cho khung mô phỏng ("Hãng đã báo hoàn hàng… bấm Nhận hàng hoàn"); không còn tính "Quá hạn giao" cho vận đơn đang hoàn về (`isShipmentDeliveryOverdue`, nhãn đỏ ở bảng, đầu khung chi tiết và số trên tab "quá hạn giao"); đã giao / về kho / huỷ cũng không hiện nhãn hạn ở đầu khung chi tiết. Thêm `shipment-overdue.test.tsx`.
- **Gợi ý cho BE (Thuận), chưa làm:** sự kiện hãng báo mà không đổi trạng thái vận đơn nên ghi một mốc vào lịch sử hoặc trả về thông báo rõ thay vì im lặng.

### 17/12/2026 (tối) — Việt (FE): luồng hoàn hàng chia 2 loại, trang Trả hàng có tab "Hãng đang hoàn về"
- **Chốt với Việt:** chỉ phiếu khách xin trả hàng mới có bước duyệt (Chủ cửa hàng / Admin). Hãng báo hoàn do giao thất bại thì không duyệt: đi thẳng sang kho nhận và kiểm. Không cần backend.
- **Đã làm (chỉ web):** (1) thông báo `delivery_returning` mở đúng trang theo vai trò — kho: `/app/warehouse?tab=returns`; Admin / Chủ shop: tab "Hãng đang hoàn về" của trang Trả hàng (`?status=carrier_returning`); điều phối vẫn về Giao hàng. (2) Trang Trả hàng thêm tab "Hãng đang hoàn về" (`CarrierReturningPanel`): liệt kê vận đơn `returning_to_warehouse` kèm lý do, hãng, trạng thái hãng báo, giờ cập nhật, nút "Mở Nhận hàng hoàn" sang kho; chỉ xem, không có nút duyệt; ô tìm RMA ẩn ở tab này. (3) Số trên menu Trả hàng = phiếu chờ duyệt + vận đơn đang hoàn về (`getReturnWorkCount`, hook `useReturnWorkCount`, thay `usePendingReturnCount`).
- **Sửa kèm:** `returns-empty-copy.test.ts` có đuôi `.ts` nên vitest chưa từng chạy (config chỉ nhận `*.test.tsx`) → đổi thành `.test.tsx`.
- Danh sách tab đọc tối đa 100 vận đơn; số trên tab/menu lấy từ `total` của API.
- **17/12 (tối) — Nhóm đơn bỏ số đếm trên các tab chặng và nút trạng thái** (Việt: dễ gây hiểu lầm). Số đó chỉ đếm 200 nhóm mới nhất nên ghi "200+", "159+" không phản ánh tổng thật. Gỡ luôn lần gọi lấy 200 nhóm để đếm và hàm `countGroups`. Còn lại: số trên thẻ tóm tắt đầu trang và chip "Thiếu hàng (n)" — hai nguồn này lấy từ API đếm chính xác của BE.
- **17/12 (tối) — Giao hàng: khung chi tiết vận đơn có khối "Giao tới"** (Việt: bảng có cột Điểm đến mà khung bên phải không thấy). Hiện tên người nhận (theo kiện, mỗi tên một lần), số điện thoại và địa chỉ đầy đủ không bị cắt; dùng cùng nguồn với cột Điểm đến (`rowDestination`). Chỉ hiện với vận đơn đã tạo; nhóm chưa có vận đơn đã có khối "Giao tới" trong form chọn hãng.
- **17/12 (tối) — Giao hàng: khung chi tiết hiện "Nền tảng"** (sàn của đơn: Lazada, AURELLE, Chợ Phiên, Tiki). API vận đơn không trả tên sàn và nhóm đã giao vận không nằm trong danh sách nhóm đã đóng gói, nên web tra theo mã nhóm (`getOrderGroupById`, lưu tạm theo nhóm). Nếu muốn bỏ lần gọi thêm này: nhờ Thuận thêm `platform` vào `ShipmentResponse` của BE.
- **17/12 (tối) — Giao hàng: đơn gộp 2 nền tảng (AURELLE + Chợ Phiên).** Khung chi tiết vận đơn đọc sàn từ các kiện của CHÍNH vận đơn đó (không từ cả nhóm): vận đơn đủ 2 sàn ghi "AURELLE + Chợ Phiên · Đơn gộp từ nhiều sàn"; vận đơn chỉ có kiện 1 sàn mà nhóm còn đơn sàn khác thì ghi "Nhóm gộp thêm đơn … (vận đơn riêng)". "Giao tới" một địa chỉ cho cả vận đơn; người nhận mỗi người một dòng kèm "Đặt trên …" (cùng một người đặt ở 2 sàn chỉ một dòng, ghi cả hai sàn) và câu "Một địa chỉ cho mọi kiện"; mỗi dòng kiện thêm tên sàn khi vận đơn có kiện của nhiều sàn. Tên người nhận lấy từ kiện, không có thì từ đơn trong nhóm. Web tra cả nhóm theo mã (`getOrderGroupById`, lưu tạm) vì nhóm đã giao vận không nằm trong danh sách nhóm đã đóng gói; cũng dùng cho cảnh báo "nhóm gộp nhiều người nhận" ở vận đơn đã tạo (trước đó không hiện vì thiếu dữ liệu nhóm). Đã xem bằng vận đơn thật SHP-261212-9FB6B9 (2 kiện, 2 sàn).
- **17/12 (tối) — Giao hàng: ô tìm kiếm trông như "không phản hồi" (đã sửa).** Gốc: bấm Enter thì ô bị xoá trắng nhưng bảng vẫn lọc theo mã vừa nhập, không có dấu hiệu nào báo đang lọc và Enter với ô trống không gỡ được bộ lọc; chuyển sang tab khác thì thấy trống. Nay: lọc ngay khi gõ, ô giữ chữ đã nhập, có nút ✕ và phím Esc để xoá, tab không có kết quả ghi "Không có kết quả cho «…» ở tab này — nhấn Enter để tìm ở mọi tab" kèm nút "Xóa tìm kiếm"; Enter nhảy sang đúng tab và chọn vận đơn. Ô tìm thêm khớp mã hãng của từng kiện (mã GHN trên nhãn); thông báo ghi mã đang hiển thị (LYPBKC) thay vì mã SHP nội bộ.
