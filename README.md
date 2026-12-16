<div align="center">

# OptiPackAI

**Nền tảng vận hành đơn hàng đa kênh và tối ưu đóng gói cho doanh nghiệp bán hàng trực tuyến**

Đồng bộ đơn từ nhiều kênh bán · Gộp đơn theo người nhận · Quản lý kho theo vị trí · Đề xuất đóng gói 3D · Giao hàng và đổi trả khép kín

[![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?style=flat-square&logo=nestjs&logoColor=white)](https://nestjs.com)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![Next.js](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React Native](https://img.shields.io/badge/React%20Native-Expo-000020?style=flat-square&logo=expo&logoColor=white)](https://expo.dev)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/atlas)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Kubernetes](https://img.shields.io/badge/Kubernetes-k8s-326CE5?style=flat-square&logo=kubernetes&logoColor=white)](#triển-khai)
[![License](https://img.shields.io/badge/license-UNLICENSED-lightgrey?style=flat-square)](#giấy-phép)

**Mã dự án:** `AOFP` · **Nhóm:** `FA26SE036` · **Thời gian:** 09/2026 – 03/2027 · **Giảng viên hướng dẫn:** Thân Thị Ngọc Vân

[**Web quản trị**](https://optipack.io.vn) · [**Website AURELLE**](https://shop.optipack.io.vn) · [**Website Chợ Phiên**](https://store.optipack.io.vn)

</div>

---

## Giới thiệu

OptiPackAI là hệ thống quản lý nội bộ cho doanh nghiệp bán hàng trên nhiều kênh thương mại điện tử. Đơn hàng từ các kênh được gom về một nơi, đơn của cùng một người nhận được gộp để đóng chung một kiện, rồi đi qua quy trình kho khép kín: lấy hàng, đóng gói, giao hàng, đổi trả. Trạng thái xử lý và tồn khả dụng được ghi ngược về kênh bán.

Trọng tâm của dự án là **giảm chi phí đóng gói và vận chuyển**: chọn đúng thùng và vật liệu chèn cho từng kiện bằng thuật toán xếp hàng 3D, tái sử dụng vật liệu thu hồi, và rút ngắn quãng đường lấy hàng trong kho.

### Điểm nổi bật

| | |
|---|---|
| **Đa kênh bán hàng** | Lazada, Tiki và 2 website bán hàng AURELLE, Chợ Phiên. Mỗi kênh đi qua một adapter riêng, thêm kênh mới không phải sửa luồng xử lý. |
| **Gộp đơn theo người nhận** | Đơn cùng người nhận, cùng địa chỉ được xử lý thành một nhóm đơn và một kiện hàng; quy tắc gộp viết bằng câu chữ, AI dịch thành điều kiện. |
| **Kho theo vị trí** | Mã vị trí 5 cấp, ô lấy hàng tối đa 30 món, Khu lưu trữ tối đa 500 món mỗi mã, tự nhắc bổ sung ô; Picking List sắp theo lộ trình; sổ kho bất biến, xuất theo lô FIFO. |
| **Nhập kho có kiểm chứng** | Phiếu nhập bắt buộc ảnh phiếu nhà cung cấp; AI đọc phiếu và điền sẵn; số đếm phải khớp số trên phiếu mới được nhập, lệch thì từ chối lô. |
| **Đóng gói 3D** | Tự tính kế hoạch xếp hàng cho cả nhóm đơn (BRKGA), chứng minh tối ưu cho đơn nhỏ (CP-SAT), màn làm việc 3D, hướng dẫn đóng gói từng bước bằng AI. |
| **Giao hàng và đổi trả** | Vận đơn GHN, giao hỏa tốc qua Ahamove, giao chung chuyến cho cùng người nhận; phiếu trả hàng có kiểm định, hàng cách ly, tự tạo đơn đổi hàng. |
| **Thông báo đúng lúc** | Trong ứng dụng, đẩy lên điện thoại (FCM) và email. Việc khẩn gửi email ngay, việc thường gom vào email tổng hợp lúc 08:00. |

---

## Mục lục

- [Bản chạy thật](#bản-chạy-thật)
- [Kiến trúc hệ thống](#kiến-trúc-hệ-thống)
- [Quy trình nghiệp vụ](#quy-trình-nghiệp-vụ)
- [Chức năng theo phân hệ](#chức-năng-theo-phân-hệ)
- [Vai trò người dùng](#vai-trò-người-dùng)
- [Công nghệ sử dụng](#công-nghệ-sử-dụng)
- [Cấu trúc mã nguồn](#cấu-trúc-mã-nguồn)
- [Bắt đầu](#bắt-đầu)
- [Triển khai](#triển-khai)
- [Tài liệu](#tài-liệu)
- [Quy trình phát triển](#quy-trình-phát-triển)
- [Định hướng phát triển](#định-hướng-phát-triển)
- [Nhóm phát triển](#nhóm-phát-triển)
- [Giấy phép](#giấy-phép)

---

## Bản chạy thật

| Thành phần | Địa chỉ | Dành cho |
| ---------- | ------- | -------- |
| Web quản trị OptiPackAI | [optipack.io.vn](https://optipack.io.vn) | Nhân viên kho, đóng gói, điều phối giao hàng, chủ shop, quản trị viên |
| Website bán hàng AURELLE | [shop.optipack.io.vn](https://shop.optipack.io.vn) | Khách mua hàng (thời trang) |
| Website bán hàng Chợ Phiên | [store.optipack.io.vn](https://store.optipack.io.vn) | Khách mua hàng |
| API | `api.optipack.io.vn` | Web, website bán hàng và app mobile gọi tới |

Hãng vận chuyển GHN và Ahamove chạy ở **môi trường staging** (không tạo vận đơn thật). Website AURELLE và Chợ Phiên là kênh bán do nhóm dựng để mô phỏng một sàn có Open API, webhook và cổng nhà phát triển.

---

## Kiến trúc hệ thống

Backend theo mô hình **modular monolith**: một ứng dụng NestJS, mỗi nghiệp vụ là một module có ranh giới rõ ràng. Kết nối kênh bán đi qua lớp **adapter** chuẩn hóa, nên dữ liệu bên trong hệ thống không phụ thuộc định dạng riêng của từng kênh.

```mermaid
flowchart LR
    subgraph Channels["Kênh bán hàng"]
        LZ[Lazada Open Platform]
        TK[Tiki Open API]
        SF[AURELLE · Chợ Phiên<br/>Open API + webhook]
    end

    subgraph Clients["Giao diện"]
        WEB[Web quản trị<br/>React + Vite]
        APP[App nhân viên<br/>React Native · Expo]
        SHOP[Website bán hàng<br/>Next.js]
    end

    subgraph Backend["OptiPackAI Backend · NestJS"]
        MI[Kết nối kênh<br/>OAuth · Adapter · Webhook]
        OG[Đơn hàng · Nhóm đơn<br/>Gộp đơn · Giữ chỗ tồn]
        WH[Kho<br/>Vị trí · Phiếu nhập · Picking]
        PK[Đóng gói 3D<br/>Vật liệu · Hướng dẫn]
        SH[Giao hàng · Đổi trả<br/>Chứng từ PDF]
        WB[Ghi ngược về kênh<br/>Outbox]
        NT[Thông báo<br/>In-app · Push · Email]
    end

    subgraph Services["Dịch vụ ngoài"]
        CR[GHN · Ahamove]
        PKR[packer · CP-SAT<br/>Python OR-Tools]
        AI[Nhà cung cấp AI<br/>Groq · OpenAI · Gemini]
        CL[Cloudinary<br/>ảnh phiếu · ảnh bằng chứng]
        OT[FCM · SMTP]
    end

    subgraph Data["Lưu trữ"]
        DB[(MongoDB Atlas)]
        RD[(Redis)]
    end

    LZ -->|đơn| MI
    TK <-->|đơn · xác nhận đủ hàng| MI
    SF <-->|đơn · trạng thái · tồn| MI
    SHOP --> Backend
    WEB --> Backend
    APP --> Backend
    MI --> OG --> WH
    OG --> PK
    OG --> SH
    OG --> WB --> MI
    OG --> NT
    SH <--> CR
    PK -.-> PKR
    PK -.-> AI
    WH -.->|đọc phiếu NCC| AI
    NT --> OT
    WH -.-> CL
    SH -.-> CL
    Backend --> DB
    Backend --> RD
```

---

## Quy trình nghiệp vụ

**Luồng đơn hàng**

```mermaid
flowchart LR
    A[Đơn mới từ kênh bán] --> B[Gộp theo người nhận]
    B --> C[Giữ chỗ tồn kho]
    C --> D[Lấy hàng theo Picking List]
    D --> E[Kế hoạch đóng gói 3D<br/>BRKGA + CP-SAT]
    E --> F[Duyệt · đổi thùng · chuyển món]
    F --> G[Đóng gói · trừ vật liệu<br/>ghi trạng thái về kênh]
    G --> H[Giao hàng · GHN / Ahamove]
    H --> I[Giao thành công]
    H --> J[Hoàn hàng · đổi trả<br/>kiểm định · nhập lại kho]
```

**Luồng nhập kho**

```mermaid
flowchart LR
    R1[Chụp ảnh phiếu NCC] --> R2[AI đọc phiếu<br/>điền sẵn mã, số lượng]
    R2 --> R3[Nhân viên đếm thật]
    R3 -->|khớp số trên phiếu| R4[Nhập vào ô lấy hàng<br/>phần dư vào Khu lưu trữ]
    R3 -->|lệch| R5[Từ chối lô<br/>báo Admin và chủ shop]
    R4 --> R6[Ô xuống dưới 5 món<br/>nhắc bổ sung từ Khu lưu trữ]
```

Mọi bước chuyển trạng thái của nhóm đơn đều kiểm tra theo bảng chuyển trạng thái hợp lệ và khóa phiên bản (optimistic concurrency), nên nhiều nhân viên thao tác cùng lúc không ghi đè lên nhau.

---

## Chức năng theo phân hệ

| Phân hệ | Chức năng chính |
| ------- | --------------- |
| **Xác thực & phân quyền** | Đăng nhập JWT, xoay vòng refresh token, xác thực hai lớp (TOTP, mã dự phòng), thiết bị tin cậy, đăng nhập Google (web và app), quên / đổi mật khẩu, bắt đổi mật khẩu lần đầu, giới hạn tần suất gọi API. Admin bật / tắt từng trang cho từng vai trò. |
| **Kết nối kênh bán** | OAuth 2.0, mã hóa token khi lưu, tự làm mới token. Lazada (đồng bộ đơn định kỳ), Tiki (app Inhouse, kéo đơn mỗi phút, tự xác nhận đủ hàng), AURELLE và Chợ Phiên (Open API kiểu Lazada, kết nối bằng app key, webhook có chữ ký). Đồng bộ catalog sản phẩm, tự nối SKU sàn với SKU nội bộ. |
| **Đơn hàng & nhóm đơn** | Chuẩn hóa trạng thái đơn, gộp đơn theo người nhận, quy tắc gộp viết bằng câu chữ (AI dịch), phân công nhân viên tự động có tính lịch nghỉ phép, đơn hỏa tốc có hạn xử lý, theo dõi yêu cầu hủy, báo thiếu hàng và hỏi khách xác nhận nhận thiếu. |
| **Kho hàng** | Kho theo Tỉnh / Quận, khu, kệ, ô với mã vị trí 5 cấp; 1 ô 1 mã SKU, sức chứa ô lấy hàng 1–30; Khu lưu trữ ngoài kệ tối đa 500 món mỗi mã; nhắc bổ sung ô; chuyển ô; sổ kho bất biến, xuất theo lô FIFO; Picking List theo lộ trình. |
| **Phiếu nhập** | Phiếu nhiều dòng, bắt buộc ảnh phiếu NCC và số phiếu; AI đọc phiếu điền sẵn nhà cung cấp, mã lô, mã SKU, số lượng; tự chia ô; số đếm phải khớp phiếu; từ chối lô; chống dùng lại ảnh phiếu; Admin duyệt / yêu cầu chụp lại / hủy phiếu. |
| **SKU & tồn kho** | SKU nội bộ liên kết SKU trên nhiều kênh, danh mục và bảng màu chuẩn, gộp tồn của cùng sản phẩm trên nhiều kênh, giữ chỗ tồn theo nhóm đơn. |
| **Đóng gói** | Kế hoạch xếp hàng 3D cho cả nhóm đơn, nhiều kiện mỗi đơn (BRKGA), chứng minh tối ưu bằng CP-SAT cho đơn nhỏ; chỉ dùng số đo do kho xác nhận; thư viện mô hình 3D sản phẩm; màn làm việc 3D, đổi thùng, chuyển món giữa kiện, hướng dẫn đóng gói bằng AI, cân từng kiện, ảnh niêm phong. |
| **Vật liệu đóng gói** | Thùng, túi gói hàng, vật tư chèn; tồn mới / tái sử dụng; tự trừ khi đóng gói, thu hồi khi kiểm hàng hoàn; nhập vật liệu có ảnh phiếu và AI đối chiếu; thống kê chi phí tiết kiệm. |
| **Giao hàng & đổi trả** | Báo giá và tạo vận đơn GHN, giao hỏa tốc qua Ahamove, nhận trạng thái qua webhook; tối đa hai lần giao, cảnh báo quá hạn; giao chung chuyến; phiếu đóng gói, nhãn từng kiện, phiếu bàn giao, bảng kê chuyến (PDF); phiếu trả hàng có kiểm định, hàng cách ly, tự tạo đơn đổi hàng. |
| **Ghi ngược về kênh** | Đẩy trạng thái đơn, trả hàng, đổi hàng và tồn khả dụng lên AURELLE và Chợ Phiên qua hàng đợi outbox có gửi lại tự động; tự xác nhận đủ hàng cho đơn Tiki. Không ghi ngược lên Lazada (phạm vi đồ án). |
| **Website bán hàng** | AURELLE và Chợ Phiên dùng chung lõi (`packages/storefront-core`): tài khoản khách, giỏ hàng, đặt hàng, hủy đơn, theo dõi đơn, trả / đổi hàng, quên mật khẩu; email cho khách theo nhận diện từng shop; cổng nhà phát triển Open API. |
| **Thông báo** | Trong ứng dụng, đẩy lên điện thoại (FCM) và email. Việc khẩn gửi email ngay, chặn gửi trùng trong 24 giờ; việc thường gom vào email tổng hợp lúc 08:00; nút trong email mở đúng trang liên quan. |
| **AI** | Admin chọn nhà cung cấp trên web (Groq, OpenAI, Google Gemini, OpenRouter hoặc tự nhập). Dùng cho hướng dẫn đóng gói, đọc ảnh phiếu nhà cung cấp, dịch quy tắc gộp đơn và chọn khung mô hình 3D. Không có AI thì hệ thống dùng câu mẫu và nhập tay. |
| **Dashboard & lịch sử** | Số liệu vận hành tổng hợp cho chủ shop; nhật ký thao tác theo nhóm đơn, lọc theo vai trò, xuất CSV. |

---

## Vai trò người dùng

| Vai trò | Phạm vi công việc |
| ------- | ----------------- |
| **Admin** | Quản trị người dùng, phân quyền trang theo vai trò, cấu hình kho, kết nối kênh bán, cài đặt AI; toàn quyền hệ thống. |
| **Store Owner** | Theo dõi vận hành và thống kê chi phí, duyệt trả hàng, ưu tiên đơn, duyệt phiếu nhập cần xem lại. |
| **Warehouse Staff** | Lấy hàng, lập phiếu nhập, bổ sung ô, chuyển ô, nhận và kiểm hàng hoàn. |
| **Packaging Staff** | Duyệt / chỉnh kế hoạch đóng gói, đóng gói, cân kiện, in vận đơn, xác nhận hoàn tất. |
| **Shipping Coordinator** | Tạo vận đơn, theo dõi và cập nhật kết quả giao hàng. |

---

## Công nghệ sử dụng

| Lớp | Công nghệ |
| --- | --------- |
| **Backend** | NestJS 11, TypeScript 5, Mongoose 9, Passport JWT, class-validator, `@nestjs/schedule`, `@nestjs/throttler`, Swagger / OpenAPI, Helmet, Nodemailer, otplib |
| **Cơ sở dữ liệu** | MongoDB Atlas (replica set, có transaction), Redis |
| **Web quản trị** | React 19, Vite 8, TypeScript |
| **Website bán hàng** | Next.js 15, React 19 (AURELLE và Chợ Phiên dùng chung `packages/storefront-core`) |
| **App nhân viên** | React Native, Expo, expo-router, NativeWind |
| **Đóng gói 3D** | BRKGA + EMS (TypeScript, trong backend), CP-SAT (Python, OR-Tools, FastAPI) |
| **Tích hợp** | Lazada Open Platform, Tiki Open API, GHN API, Ahamove API, Google OAuth 2.0, Cloudinary (ảnh), Firebase Cloud Messaging (push), SMTP, API AI chuẩn OpenAI |
| **Chất lượng mã** | Jest, Vitest, ESLint, Prettier, Husky, Commitlint; backend hơn 2.000 test case |
| **Hạ tầng** | Docker, Docker Compose, Kubernetes (kustomize), GitHub Actions, GitHub Container Registry, Cloudflare |

---

## Cấu trúc mã nguồn

```
OptiPackAI/
├── be/                         Backend · NestJS
│   ├── src/
│   │   ├── common/             Bộ lọc lỗi, guard, interceptor, tiện ích dùng chung
│   │   ├── config/             Cấu hình theo nhóm (database, jwt, mail, marketplace…)
│   │   ├── health/             GET /health — kiểm tra MongoDB và Redis
│   │   └── modules/            29 module nghiệp vụ (bảng bên dưới)
│   ├── db/                     Database script MongoDB (sinh từ schema)
│   ├── scripts/                Tạo dữ liệu mẫu, chuyển đổi dữ liệu, sàn giả lập
│   └── test/                   Kiểm thử end-to-end
├── fe/                         Web quản trị · React + Vite
├── storefront/                 Website AURELLE + cổng nhà phát triển · Next.js
├── chophien/                   Website Chợ Phiên · Next.js
├── packages/storefront-core/   Lõi dùng chung của 2 website bán hàng
├── mobile-rn/                  App nhân viên · React Native (Expo)
├── mobile/                     App nhân viên bản Flutter cũ (đang được thay bằng mobile-rn)
├── packer/                     Microservice CP-SAT · Python OR-Tools
├── k8s/                        Manifest Kubernetes (kustomize: base + overlays)
├── scripts/                    Script hạ tầng (tạo Secret Kubernetes từ be/.env)
├── docs/                       Thuật toán, ERD, luồng dữ liệu AI, triển khai
├── GUIDE_DOC/                  Tài liệu tích hợp API, kịch bản trình diễn
├── docker-compose.yml
└── package.json                npm workspaces (be, fe, storefront, chophien, packages/*)
```

<details>
<summary><b>29 module backend</b></summary>

| Nhóm | Module |
| ---- | ------ |
| Tài khoản | `auth`, `users`, `role-permissions` |
| Kênh bán | `marketplace-integration`, `marketplace-webhooks`, `marketplace-writeback`, `storefront` |
| Đơn hàng | `orders`, `order-groups` |
| Kho & sản phẩm | `warehouse`, `receipt-ocr`, `master-skus`, `categories`, `product-master`, `product-models` |
| Đóng gói | `packing`, `packaging`, `packaging-materials` |
| Giao hàng | `shipments`, `shipping`, `carriers`, `documents`, `proof-photos` |
| Hỗ trợ | `notifications`, `mail`, `ai-settings`, `dashboard`, `history`, `activity-log` |

</details>

---

## Bắt đầu

Hệ thống gồm nhiều phần chạy độc lập. Chỉ **Backend** là bắt buộc; các phần còn lại bật khi cần.

| Phần | Thư mục | Cổng | Bắt buộc? |
| ---- | ------- | ---- | --------- |
| Backend API | `be/` | `3000` | Có |
| Web quản trị | `fe/` | `5173` | Có, nếu dùng giao diện |
| Website AURELLE | `storefront/` | `3001` | Không |
| Website Chợ Phiên | `chophien/` | `3002` | Không |
| Sàn giả lập AURELLE (Open API) | `be/scripts/aurelle-mock-server.ts` | `4000` | Không, chỉ khi test kết nối AURELLE |
| Sàn giả lập Chợ Phiên | cùng script, `MOCK_STORE_CODE=chophien` | `4001` | Không |
| Service CP-SAT | `packer/` | `8000` | Không, thiếu thì vẫn tính đóng gói bằng BRKGA |
| App nhân viên | `mobile-rn/` | Expo | Không |

### Yêu cầu

| Công cụ | Phiên bản | Dùng cho |
| ------- | --------- | -------- |
| Node.js | ≥ 20 | Backend, web, website bán hàng, app |
| npm | ≥ 10 | Cài thư viện (npm workspaces) |
| MongoDB | Cụm MongoDB Atlas hoặc replica set cục bộ (bắt buộc cho transaction) | Cơ sở dữ liệu |
| Redis | Redis 7 hoặc tương thích (Memurai trên Windows) | Bộ nhớ đệm, trạng thái tạm |
| Python | ≥ 3.12 (tùy chọn) | Service CP-SAT `packer/` |
| Docker Desktop | mới nhất (tùy chọn) | Chạy bằng container / Kubernetes |

### Chạy trên máy

```bash
# 1. Lấy mã nguồn và cài thư viện (chỉ chạy ở thư mục gốc)
git clone https://github.com/ThuaanNguyeen111/OptiPackAI.git
cd OptiPackAI
npm install

# 2. Tạo file cấu hình rồi điền giá trị (xem bảng biến môi trường bên dưới)
cp be/.env.example be/.env
cp fe/.env.example fe/.env
cp storefront/.env.example storefront/.env

# 3. Bật Redis (hoặc cài Redis / Memurai trên máy)
npm run docker:infra

# 4. Tạo tài khoản quản trị đầu tiên
cd be && npm run seed:admin && cd ..

# 5. Chạy Backend + Web quản trị + Website AURELLE
npm run dev
```

| Dịch vụ | Địa chỉ |
| ------- | ------- |
| Backend API | `http://localhost:3000` |
| Swagger UI | `http://localhost:3000/api/docs` |
| Kiểm tra sức khỏe | `http://localhost:3000/health` |
| Web quản trị | `http://localhost:5173` |
| Website AURELLE | `http://localhost:3001` |

<details>
<summary><b>Phần tùy chọn: Chợ Phiên, sàn giả lập, CP-SAT, Lazada, app nhân viên</b></summary>

**Website Chợ Phiên**

```bash
cd chophien && npm run dev        # http://localhost:3002
```

**Sàn giả lập AURELLE** (khi cần test kết nối bằng app key)

```bash
npm run dev:aurelle               # cổng 4000; đọc dữ liệu website thật từ MONGODB_URI
```

Điền `AURELLE_APP_KEY`, `AURELLE_APP_SECRET` (cấp từ cổng nhà phát triển giả lập) trong `be/.env`. Chợ Phiên chạy cùng script với `MOCK_STORE_CODE=chophien`, cổng 4001, cặp khóa `CHOPHIEN_APP_KEY` / `CHOPHIEN_APP_SECRET`.

**Service CP-SAT** (kiểm chứng phương án đóng gói của đơn nhỏ có tối ưu không)

```bash
cd packer
python -m venv .venv
.venv/Scripts/python -m pip install -e ".[dev]"               # macOS/Linux: .venv/bin/python
.venv/Scripts/python -m uvicorn packer.main:app --port 8000
```

Đặt `PACKER_URL=http://127.0.0.1:8000` trong `be/.env` rồi khởi động lại backend. Để trống `PACKER_URL` thì backend vẫn tính kế hoạch đóng gói, chỉ không có nhãn tối ưu.

**Kết nối Lazada thật** — Lazada chỉ nhận callback OAuth dạng HTTPS công khai, nên khi chạy trên máy cần đường hầm:

```bash
ngrok http --url=<domain-cố-định-của-bạn> 3000
```

và khai báo cùng địa chỉ cho `LAZADA_REDIRECT_URI` (trong `be/.env` lẫn Lazada ISV Console).

**App nhân viên** — hướng dẫn đầy đủ ở [`mobile-rn/README.md`](mobile-rn/README.md):

```bash
cd mobile-rn
npm install
npx expo start
```

**Tạo trước collection và index** (cho một cụm MongoDB mới; bình thường Mongoose tự tạo):

```bash
cd be && npm run db:script && cd ..
mongosh "<MONGODB_URI>" be/db/init-db.mongosh.js
```

</details>

<details>
<summary><b>Chạy toàn bộ bằng Docker Compose</b></summary>

Build context là thư mục gốc (npm workspaces). MongoDB mặc định vẫn dùng Atlas qua `MONGODB_URI` trong `be/.env`.

```bash
npm run docker:up      # build + chạy redis, packer, be, fe, storefront, chophien
npm run docker:logs
npm run docker:down
```

Dùng MongoDB cục bộ (replica set `rs0`, kèm Mongo Express cổng `8081`): `npm run docker:dev`, rồi đổi `MONGODB_URI` trong `be/.env`.

> [!NOTE]
> `VITE_API_URL` (web quản trị) và `NEXT_PUBLIC_API_URL` (website bán hàng) được nhúng vào bản build. Đổi địa chỉ backend thì phải build lại image.

</details>

<details>
<summary><b>Biến môi trường chính (<code>be/.env</code>)</b></summary>

| Nhóm | Biến | Mô tả |
| ---- | ---- | ----- |
| Ứng dụng | `PORT`, `CORS_ORIGIN`, `FRONTEND_URL` | Cổng chạy, nguồn được gọi API, địa chỉ web quản trị (dùng cho link trong email) |
| Cơ sở dữ liệu | `MONGODB_URI` | Chuỗi kết nối MongoDB |
| Redis | `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | Kết nối Redis |
| Xác thực | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | Khóa ký và thời hạn token |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Đăng nhập bằng Google |
| Email | `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`, `MAIL_LOGO_URL` | Máy chủ SMTP, logo trong email |
| Bảo mật | `TOKEN_ENCRYPTION_KEY` | Mã hóa token kênh bán khi lưu |
| Lazada | `LAZADA_APP_KEY`, `LAZADA_APP_SECRET`, `LAZADA_REDIRECT_URI`, `LAZADA_API_BASE_URL` | Ứng dụng trên Lazada Open Platform |
| Tiki | `TIKI_CLIENT_ID`, `TIKI_CLIENT_SECRET`, `TIKI_SANDBOX` | App Inhouse trên open.tiki.vn |
| AURELLE | `AURELLE_APP_KEY`, `AURELLE_APP_SECRET`, `AURELLE_REDIRECT_URI`, `AURELLE_*_BASE_URL`, `AURELLE_WEBHOOK_URL`, `AURELLE_SELLER_ID` | Kết nối sàn AURELLE bằng app key + webhook |
| Chợ Phiên | `CHOPHIEN_APP_KEY`, `CHOPHIEN_APP_SECRET`, `CHOPHIEN_REDIRECT_URI`, `CHOPHIEN_*_BASE_URL`, `CHOPHIEN_SELLER_ID`, `STOREFRONT_STORE_CODES` | Kết nối sàn Chợ Phiên; bật website Chợ Phiên trong backend |
| Website bán hàng | `STOREFRONT_NAME`, `STOREFRONT_URL`, `CHOPHIEN_STOREFRONT_NAME`, `CHOPHIEN_STOREFRONT_URL` | Tên và địa chỉ website dùng trong email gửi khách |
| AI | `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `AI_VISION_MODEL`, `AI_TIMEOUT_MS` | Giá trị mặc định; Admin đổi được trên web (Cài đặt AI). Để trống thì dùng câu mẫu |
| CP-SAT | `PACKER_URL`, `PACKER_ENABLED`, `PACKER_TIMEOUT_MS` | Service Python kiểm chứng tối ưu; để trống `PACKER_URL` thì tắt |
| Vận chuyển | `CARRIER_MODE`, `GHN_BASE_URL`, `GHN_TOKEN`, `GHN_SHOP_ID`, `GHN_WEBHOOK_SECRET`, `AHAMOVE_MODE`, `AHAMOVE_BASE_URL`, `AHAMOVE_API_KEY` | GHN và Ahamove (staging); `mock` thì không gọi mạng |
| Ảnh | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Ảnh phiếu, ảnh bằng chứng; để trống thì tải ảnh trả 503 |
| Push | `FCM_SERVICE_ACCOUNT_FILE` | File service account Firebase để đẩy thông báo lên app |
| Khác | `SWAGGER_ENABLED`, `THROTTLE_LIMIT_PER_MINUTE` | Bật / tắt Swagger, giới hạn số lần gọi API mỗi phút |

Danh sách đầy đủ kèm giá trị mẫu trong [`be/.env.example`](be/.env.example).

</details>

<details>
<summary><b>Dữ liệu mẫu và script vận hành (<code>be/scripts/</code>)</b></summary>

Chạy trong thư mục `be/` bằng `npx ts-node -r tsconfig-paths/register scripts/<tên>.ts`. Script đọc `be/.env` và ghi vào **cơ sở dữ liệu đang cấu hình** — kiểm tra `MONGODB_URI` trước khi chạy. Script chuyển đổi dữ liệu mặc định chỉ chạy thử, thêm `--apply` mới ghi.

| Script | Việc làm |
| ------ | -------- |
| `seed-admin.ts` (`npm run seed:admin`) | Tạo tài khoản quản trị đầu tiên |
| `init-db.ts` (`npm run db:script`) | Sinh database script từ schema; `--apply` để tạo thẳng collection và index còn thiếu |
| `seed-packaging-boxes.ts`, `seed-packaging-mailers.ts`, `seed-packaging-materials.ts` | Thùng, túi gói hàng, vật tư chèn mẫu |
| `seed-ghn-carrier.ts`, `seed-ahamove-carrier.ts` | Tạo hãng GHN, Ahamove sau khi cấu hình biến |
| `seed-chophien-catalog.ts` | Chép 12 sản phẩm của AURELLE sang Chợ Phiên (cùng SKU, để đơn hai sàn gộp được) |
| `seed-ai-guide-demo.ts`, `seed-3d-view-demo.ts`, `seed-packing-rules-demo.ts` | Dữ liệu demo đóng gói 3D (`--clean` để xóa) |
| `migrate-*.ts`, `backfill-*.ts` | Chuyển đổi dữ liệu cũ sau khi nâng cấp — đọc chú thích đầu file |
| `pack-benchmark.ts`, `solver-benchmark.ts`, `cpsat-benchmark.ts` | Đo chất lượng / tốc độ bộ giải đóng gói (không ghi dữ liệu) |
| `aurelle-mock-server.ts`, `aurelle-conformance.ts`, `aurelle-webhook-smoke-test.ts` | Sàn giả lập và bộ kiểm tra tương thích Open API |

</details>

<details>
<summary><b>Lệnh thường dùng và lỗi hay gặp</b></summary>

| Lệnh (thư mục gốc) | Mô tả |
| ------------------ | ----- |
| `npm run dev` | Chạy Backend + Web quản trị + Website AURELLE |
| `npm run dev:be` / `dev:fe` / `dev:storefront` | Chạy riêng từng phần |
| `npm run dev:aurelle` | Sàn giả lập AURELLE (cổng 4000) |
| `npm run build` | Build toàn bộ |
| `npm run lint` / `npm run lint:ci` | Kiểm tra mã nguồn (có / không tự sửa) |
| `npm run test` | Kiểm thử Backend (Jest) + Web (Vitest); Husky chạy lệnh này trước mỗi commit |
| `npm run docker:up` / `docker:down` / `docker:logs` | Chạy / tắt / xem log bằng Docker |
| `npm run docker:infra` | Chỉ chạy Redis |
| `npm run docker:dev` | MongoDB cục bộ + Mongo Express + Redis |

| Lệnh (thư mục `be/`) | Mô tả |
| -------------------- | ----- |
| `npm run start:dev` | Backend với hot-reload |
| `npx tsc --noEmit` | Kiểm tra kiểu (CI chạy riêng bước này) |
| `npm run test` / `test:cov` / `test:e2e` | Kiểm thử đơn vị / độ bao phủ / end-to-end |

| Hiện tượng | Cách xử lý |
| ---------- | ---------- |
| Backend log `ioredis ECONNREFUSED` liên tục | Redis chưa chạy: `npm run docker:infra` hoặc bật Memurai |
| Lỗi transaction khi duyệt / đóng gói | MongoDB không phải replica set: dùng Atlas hoặc `npm run docker:dev` |
| Kế hoạch đóng gói ghi "CP-SAT chưa được bật" | Chưa chạy `packer/` hoặc thiếu `PACKER_URL`; không ảnh hưởng chức năng |
| Hướng dẫn đóng gói toàn câu mẫu | Chưa cấu hình AI (biến `AI_API_KEY` hoặc trang Cài đặt AI) |
| Link trong email trỏ về `localhost` | Thiếu `FRONTEND_URL`, `STOREFRONT_URL`, `CHOPHIEN_STOREFRONT_URL` trong `be/.env` |
| Lazada báo sai redirect | `LAZADA_REDIRECT_URI` phải trùng địa chỉ ngrok và cấu hình trên Lazada ISV Console |
| Commit bị chặn | Husky chạy toàn bộ test; Commitlint yêu cầu dạng `type(AOFP-<số>): ...`, dòng đầu ≤ 100 ký tự |

</details>

---

## Triển khai

Bản chạy thật nằm trên một cụm **Kubernetes**, mỗi phần là một Deployment: `be`, `fe`, `storefront`, `chophien`, `packer`, `redis`, cùng 2 sàn giả lập AURELLE và Chợ Phiên. HTTPS qua Cloudflare.

- **GitHub Actions** kiểm tra từng phần có thay đổi (backend, test, e2e, web, 2 website bán hàng, packer, manifest k8s).
- Hợp nhất vào `main` thì build image, đẩy lên **GitHub Container Registry** và tự triển khai lên cụm.
- Cấu hình không bí mật nằm trong `k8s/base/configmap.yaml`; bí mật nằm trong Secret tạo từ `be/.env` trên máy chủ, không commit vào repo.

Chạy thử Kubernetes trên máy: [`k8s/README.md`](k8s/README.md). Quy trình triển khai thật: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

---

## Tài liệu

Swagger UI (`/api/docs`) là nguồn tham chiếu chính thức cho request và response của từng endpoint. Route không dùng tiền tố phiên bản, ví dụ `POST /auth/login`.

| Tài liệu | Phạm vi |
| -------- | ------- |
| [`API_LIST.md`](GUIDE_DOC/API_LIST.md) | Toàn bộ endpoint kèm vai trò được phép |
| [`INTEGRATION_GUIDE.md`](GUIDE_DOC/INTEGRATION_GUIDE.md) | Xác thực và người dùng |
| [`INTEGRATION_GUIDE_ORDERS.md`](GUIDE_DOC/INTEGRATION_GUIDE_ORDERS.md) | Kết nối kênh bán và đơn hàng |
| [`INTEGRATION_GUIDE_FULFILLMENT.md`](GUIDE_DOC/INTEGRATION_GUIDE_FULFILLMENT.md) | Nhóm đơn, lấy hàng, đóng gói |
| [`INTEGRATION_GUIDE_PACKING.md`](GUIDE_DOC/INTEGRATION_GUIDE_PACKING.md) | Kế hoạch đóng gói 3D, phiên đóng gói, cân kiện |
| [`INTEGRATION_GUIDE_WAREHOUSE.md`](GUIDE_DOC/INTEGRATION_GUIDE_WAREHOUSE.md) | Kho, vị trí, tồn kho, Picking List |
| [`STOCK_RECEIPT_OCR_HANDOFF.md`](GUIDE_DOC/STOCK_RECEIPT_OCR_HANDOFF.md) | Phiếu nhập có ảnh và AI đọc phiếu |
| [`INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md`](GUIDE_DOC/INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md) | SKU nội bộ và giữ chỗ tồn kho |
| [`INTEGRATION_GUIDE_SHIPPING.md`](GUIDE_DOC/INTEGRATION_GUIDE_SHIPPING.md) | Giao hàng và trả hàng |
| [`GHN_INTEGRATION_GUIDE.md`](GUIDE_DOC/GHN_INTEGRATION_GUIDE.md) · [`AHAMOVE_INTEGRATION_GUIDE.md`](GUIDE_DOC/AHAMOVE_INTEGRATION_GUIDE.md) | Kết nối hãng vận chuyển |
| [`INTEGRATION_GUIDE_PACKAGING_MATERIALS.md`](GUIDE_DOC/INTEGRATION_GUIDE_PACKAGING_MATERIALS.md) | Vật liệu đóng gói và tái sử dụng |
| [`INTEGRATION_GUIDE_OPERATIONS_UTILITIES.md`](GUIDE_DOC/INTEGRATION_GUIDE_OPERATIONS_UTILITIES.md) | Quá hạn giao, hàng cách ly, đổi hàng |
| [`DEMO_PLAYBOOK.md`](GUIDE_DOC/DEMO_PLAYBOOK.md) | Kịch bản trình diễn toàn hệ thống |
| [`docs/ERD.md`](docs/ERD.md) · [`docs/AI_DATA_FLOW.md`](docs/AI_DATA_FLOW.md) | Sơ đồ dữ liệu, luồng dữ liệu gửi AI |
| [`FE_UPDATE_CHECKLIST.md`](GUIDE_DOC/FE_UPDATE_CHECKLIST.md) · [`MOBILE_UPDATE_CHECKLIST.md`](GUIDE_DOC/MOBILE_UPDATE_CHECKLIST.md) | Việc phía web và app cần làm để khớp backend |

---

## Quy trình phát triển

**Nhánh:** `main` là mã nguồn ổn định và được tự triển khai; mỗi thành viên làm trên nhánh `feature/<tên>` và hợp nhất qua Pull Request.

**Quy ước commit:** theo [Conventional Commits](https://www.conventionalcommits.org), phạm vi là mã ticket Jira, Commitlint kiểm tra tự động.

```
<type>(AOFP-<số>): <mô tả ngắn, viết thường>

feat(AOFP-48): pool stock by master sku with fallback and add stock reservation
fix(AOFP-15): resolve duplicate order detection
```

Type hợp lệ: `feat` `fix` `docs` `style` `refactor` `perf` `test` `build` `ci` `chore` `revert`.

**Trước khi hợp nhất:** Husky chạy kiểm thử trước mỗi commit; Pull Request cần ít nhất một thành viên duyệt; mã phải qua `tsc`, ESLint và toàn bộ kiểm thử trên CI.

---

## Định hướng phát triển

- **Hoàn thiện app nhân viên React Native** — làm nốt nhập kho, chuyển ô, hoàn hàng bằng màn riêng; đẩy thông báo FCM trên app mới; thay hẳn bản Flutter.
- **Mở rộng kênh bán** — kết nối TikTok Shop qua lớp adapter hiện có (đang hoãn vì yêu cầu giấy phép kinh doanh của TikTok).
- **Ghi ngược đầy đủ về Lazada và Tiki** — trạng thái đơn và tồn khả dụng như đang làm với AURELLE và Chợ Phiên.

---

## Nhóm phát triển

| Vai trò | Thành viên | Liên hệ |
| ------- | ---------- | ------- |
| Giảng viên hướng dẫn | Thân Thị Ngọc Vân | vanttn@fpt.edu.vn |
| Trưởng nhóm · Backend | Nguyễn Phương Mỹ Thuận | ThuanNPMSE171113@fpt.edu.vn |
| Backend Developer | Lê Đức Trung Thi | thildtde180553@fpt.edu.vn |
| Frontend Developer | Huỳnh Quốc Việt | viethqse182482@fpt.edu.vn |
| Frontend Developer | Phan Huỳnh Hải Phượng | haifuong2408@gmail.com |

---

## Giấy phép

**UNLICENSED** — Phần mềm độc quyền, phát triển trong khuôn khổ Đồ án tốt nghiệp FA26SE036, Trường Đại học FPT. Không được sao chép, phân phối hoặc sử dụng khi chưa có sự cho phép của nhóm phát triển.
