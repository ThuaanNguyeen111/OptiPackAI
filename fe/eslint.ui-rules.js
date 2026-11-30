// Luật giao diện (issue #240) — xem GUIDE_DOC/UI_GUIDELINES.md.

/**
 * Chuỗi class phạm luật: màu bảng Tailwind, `dark:`, biến CSS cũ hoặc nội bộ, cỡ chữ px.
 * Bộ chọn của ESLint bỏ mất dấu gạch chéo ngược, nên mẫu chỉ dùng lớp ký tự.
 * Mẫu cũng không được chứa dấu "/" vì dấu này kết thúc biểu thức.
 */
const BEFORE = '(?<![A-Za-z0-9_-])'
const PROPS = 'bg|text|border|ring|divide|from|to|via|fill|stroke|outline|shadow|accent|caret|decoration|placeholder'
const PALETTE =
  'slate|gray|zinc|neutral|stone|red|rose|pink|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia'

const COLOR_PATTERN = [
  `${BEFORE}(?:${PROPS})-(?:${PALETTE})-[0-9]+`,
  `${BEFORE}dark:[A-Za-z0-9_[-]`,
  'var[(]--(?:ls|ed|app|brand|shell|stage)[-)]',
  `${BEFORE}text-[[][0-9.]+px`,
  `${BEFORE}(?:bg|text|border|ring|fill|stroke)-[[]#[0-9a-fA-F]{3,8}`,
].join('|')

const COLOR_MESSAGE =
  'Dùng lớp token (bg-surface, text-ink, text-xs…) thay cho màu thô, dark:, biến cũ hoặc cỡ chữ px.'

const colorSelectors = [
  { selector: `Literal[value=/${COLOR_PATTERN}/]`, message: COLOR_MESSAGE },
  { selector: `TemplateElement[value.raw=/${COLOR_PATTERN}/]`, message: COLOR_MESSAGE },
]

const HEX_MESSAGE = 'Không viết mã màu trong màn hình, dùng token.'
const HEX_PATTERN = '#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![A-Za-z0-9_-])'

const hexSelectors = [
  { selector: `Literal[value=/${HEX_PATTERN}/]`, message: HEX_MESSAGE },
  { selector: `TemplateElement[value.raw=/${HEX_PATTERN}/]`, message: HEX_MESSAGE },
]

/** Lớp chỉ được dùng bên trong thư viện chung. */
const libraryOnly = (pattern, message) => [
  { selector: `Literal[value=/${pattern}/]`, message },
  { selector: `TemplateElement[value.raw=/${pattern}/]`, message },
]

const layoutSelectors = [
  ...libraryOnly('(?<![A-Za-z0-9_-])animate-spin', 'Dùng Spinner hoặc Button loading trong components/ui.'),
  ...libraryOnly('(?<![A-Za-z0-9_-])fixed inset-0', 'Không tự dựng hộp thoại: dùng Modal, Drawer, ConfirmDialog.'),
  ...libraryOnly(
    '(?<![A-Za-z0-9_-])rounded(?:-[trblxyse]{1,2})?-(?:xl|2xl|3xl)',
    'Chỉ có ba mức bo góc: rounded-md, rounded-lg, rounded-full.',
  ),
  {
    selector: "JSXOpeningElement[name.name='h1']",
    message: 'Tiêu đề trang dùng PageHeader trong components/ui.',
  },
]

const dialogSelectors = [
  {
    selector: "CallExpression[callee.object.name='window'][callee.property.name=/^(confirm|alert|prompt)$/]",
    message: 'Dùng ConfirmDialog / useConfirm / useToast trong components/ui.',
  },
]

const controlSelectors = [
  {
    selector: 'JSXOpeningElement[name.name=/^(button|select|textarea|table)$/]',
    message: 'Dùng Button, Select, Textarea, Table trong components/ui.',
  },
  {
    // Ô chọn tệp và ô giữ giá trị ẩn không có thành phần chung.
    selector:
      "JSXOpeningElement[name.name='input']:not(:has(JSXAttribute[name.name='type'] > Literal[value=/^(file|hidden)$/]))",
    message: 'Dùng Input, NumberInput, Checkbox, Radio, Switch trong components/ui.',
  },
]

/** Phần được giữ nguyên: thư viện chung, trang giới thiệu, file không dùng, test. */
const OUTSIDE_APP = [
  'src/components/ui/**',
  // Cảnh Three.js: màu vật liệu là dữ liệu của cảnh.
  'src/components/packing/scene/**',
  'src/components/landing/**',
  'src/components/marketing/**',
  'src/components/auth/AuthLayout.tsx',
  'src/components/auth/AuthInput.tsx',
  'src/components/layout/Header.tsx',
  'src/pages/LandingPage.tsx',
  'src/__tests__/**',
  'src/**/*.test.{ts,tsx}',
]

/** Nhóm màn đăng nhập có thiết kế riêng (login-scene.css). */
const AUTH_SCREENS = [
  'src/pages/LoginPage.tsx',
  'src/pages/ForgotPasswordPage.tsx',
  'src/pages/ResetPasswordPage.tsx',
  'src/pages/ChangePasswordPage.tsx',
  'src/pages/RegisterPage.tsx',
  'src/pages/OAuthSuccessPage.tsx',
  'src/pages/MarketplaceOAuthSuccessPage.tsx',
  'src/components/auth/**',
]

export const uiRules = [
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [...OUTSIDE_APP, ...AUTH_SCREENS],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...colorSelectors,
        ...hexSelectors,
        ...layoutSelectors,
        ...dialogSelectors,
        ...controlSelectors,
      ],
    },
  },
  {
    // Màn đăng nhập được dùng thẻ riêng nhưng vẫn phải dùng token màu.
    files: AUTH_SCREENS,
    ignores: OUTSIDE_APP,
    rules: {
      'no-restricted-syntax': ['error', ...colorSelectors, ...dialogSelectors],
    },
  },
]
