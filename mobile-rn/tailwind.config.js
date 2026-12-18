// Màu: sinh từ fe/src/styles/tokens.css (npm run tokens), cùng tên lớp với web.
// Bo góc + phông: giống fe/src/index.css. Chỉ kích thước nút/ô là riêng cho mobile (vùng bấm ≥ 48).
const { colors } = require('./src/theme/tokens.json');

/** RN Android không tự chọn file phông theo fontWeight, nên `font-medium` đổi hẳn fontFamily. */
const fontWeights = {
  '.font-normal': 'BeVietnamPro_400Regular',
  '.font-medium': 'BeVietnamPro_500Medium',
  '.font-semibold': 'BeVietnamPro_600SemiBold',
  '.font-bold': 'BeVietnamPro_700Bold',
  // Mã nhóm, mã ô, SKU. Đứng cuối để thắng `font-normal` mặc định của Text.
  '.font-mono': 'JetBrainsMono_700Bold',
};

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  // Không dùng biến thể `dark:`: ThemeProvider đổi bộ biến --ui-*. 'media' làm bản web ném lỗi khi lớp <html> đổi.
  darkMode: 'class',
  corePlugins: { fontWeight: false },
  theme: {
    extend: {
      colors,
      fontFamily: { sans: ['BeVietnamPro_400Regular'] },
      borderRadius: { xs: '4px', sm: '6px', md: '8px', lg: '8px', xl: '16px' },
    },
  },
  plugins: [
    ({ addUtilities }) =>
      addUtilities(Object.fromEntries(Object.entries(fontWeights).map(([cls, fontFamily]) => [cls, { fontFamily }]))),
  ],
};
